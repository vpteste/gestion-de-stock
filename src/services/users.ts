import { db } from '../db/db';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import { hashPassword, validatePassword, verifyPassword } from '../lib/password';
import type { Role, SessionUser, User, UserSummary } from '../types';
import {
  actorFromUser,
  authorizeActor,
  makeAudit,
  normalizeUsername,
  requireText,
  validateUsername,
} from './internal';

export interface CreateUserInput {
  name: string;
  username: string;
  role: Role;
  password: string;
}

export interface UpdateUserInput {
  name?: string;
  username?: string;
  role?: Role;
  active?: boolean;
}

const ROLE_LABEL: Record<Role, string> = { admin: 'administrateur', cashier: 'caissier' };

function publicUser(user: User): UserSummary {
  const { passwordHash: _passwordHash, ...summary } = user;
  return summary;
}

function normalizeRole(value: unknown): Role {
  if (value !== 'admin' && value !== 'cashier') {
    throw new AppError('VALIDATION', 'Le rôle sélectionné est invalide.');
  }
  return value;
}

export async function listUsers(actor: SessionUser): Promise<UserSummary[]> {
  await authorizeActor(actor, ['admin']);
  const users = await db.users.orderBy('createdAt').toArray();
  return users.map(publicUser);
}

export async function createUser(actor: SessionUser, input: CreateUserInput): Promise<UserSummary> {
  await authorizeActor(actor, ['admin']);
  const name = requireText(input.name, 'Le nom de l’utilisateur', 100);
  const username = normalizeUsername(input.username ?? '');
  const usernameError = validateUsername(username);
  if (usernameError) throw new AppError('VALIDATION', usernameError);
  const role = normalizeRole(input.role);
  const passwordError = validatePassword(input.password ?? '');
  if (passwordError) throw new AppError('VALIDATION', passwordError);

  const passwordHash = await hashPassword(input.password);

  return db.transaction('rw', [db.users, db.auditLogs], async () => {
    const admin = await authorizeActor(actor, ['admin']);
    const existing = await db.users.where('username').equals(username).first();
    if (existing) throw new AppError('DUPLICATE_USERNAME', 'Cet identifiant est déjà utilisé.');
    const now = Date.now();
    const user: User = {
      id: newId(),
      name,
      username,
      role,
      passwordHash,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.users.add(user);
    await db.auditLogs.add(
      makeAudit(actorFromUser(admin), {
        action: 'user_created',
        category: 'users',
        summary: `Utilisateur créé : ${name} (${ROLE_LABEL[role]})`,
        entityType: 'user',
        entityId: user.id,
        metadata: { username, role },
        createdAt: now,
      }),
    );
    return publicUser(user);
  });
}

export async function updateUser(actor: SessionUser, userId: string, patch: UpdateUserInput): Promise<UserSummary> {
  return db.transaction('rw', [db.users, db.auditLogs], async () => {
    const admin = await authorizeActor(actor, ['admin']);
    const target = await db.users.get(userId);
    if (!target) throw new AppError('NOT_FOUND', 'Utilisateur introuvable.');

    if (target.id === admin.id) {
      if (patch.role !== undefined && patch.role !== target.role) {
        throw new AppError('VALIDATION', 'Vous ne pouvez pas modifier votre propre rôle.');
      }
      if (patch.active !== undefined && patch.active !== target.active) {
        throw new AppError('VALIDATION', 'Vous ne pouvez pas désactiver votre propre compte.');
      }
    }

    const next: User = { ...target };
    if ('name' in patch) next.name = requireText(patch.name, 'Le nom de l’utilisateur', 100);
    if ('username' in patch) {
      const username = normalizeUsername(patch.username ?? '');
      const usernameError = validateUsername(username);
      if (usernameError) throw new AppError('VALIDATION', usernameError);
      if (username !== target.username) {
        const conflict = await db.users.where('username').equals(username).first();
        if (conflict) throw new AppError('DUPLICATE_USERNAME', 'Cet identifiant est déjà utilisé.');
      }
      next.username = username;
    }
    if ('role' in patch) next.role = normalizeRole(patch.role);
    if ('active' in patch) {
      if (typeof patch.active !== 'boolean') throw new AppError('VALIDATION', 'Le statut du compte est invalide.');
      next.active = patch.active;
    }

    if (target.role === 'admin' && target.active && (next.role !== 'admin' || !next.active)) {
      const activeAdmins = await db.users.where('role').equals('admin').toArray();
      const remaining = activeAdmins.filter((user) => user.active && user.id !== target.id);
      if (remaining.length === 0) {
        throw new AppError('VALIDATION', 'Il doit rester au moins un administrateur actif.');
      }
    }

    next.updatedAt = Date.now();
    await db.users.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(admin), {
        action: 'user_updated',
        category: 'users',
        summary: `Utilisateur modifié : ${next.name}`,
        entityType: 'user',
        entityId: next.id,
        metadata: { fields: Object.keys(patch), role: next.role, active: next.active },
        createdAt: next.updatedAt,
      }),
    );
    return publicUser(next);
  });
}

export async function resetPassword(
  actor: SessionUser,
  userId: string,
  newPassword: string,
  currentPassword?: string,
): Promise<void> {
  await authorizeActor(actor, ['admin']);
  const passwordError = validatePassword(newPassword ?? '');
  if (passwordError) throw new AppError('VALIDATION', passwordError);

  const target = await db.users.get(userId);
  if (!target) throw new AppError('NOT_FOUND', 'Utilisateur introuvable.');
  if (target.id === actor.id) {
    if (!currentPassword) {
      throw new AppError('VALIDATION', 'Le mot de passe actuel est obligatoire pour changer votre propre mot de passe.');
    }
    const valid = await verifyPassword(currentPassword, target.passwordHash);
    if (!valid) throw new AppError('INVALID_CREDENTIALS', 'Le mot de passe actuel est incorrect.');
  }

  const passwordHash = await hashPassword(newPassword);

  await db.transaction('rw', [db.users, db.auditLogs], async () => {
    const admin = await authorizeActor(actor, ['admin']);
    const stored = await db.users.get(userId);
    if (!stored) throw new AppError('NOT_FOUND', 'Utilisateur introuvable.');
    const now = Date.now();
    await db.users.update(userId, { passwordHash, updatedAt: now });
    await db.auditLogs.add(
      makeAudit(actorFromUser(admin), {
        action: 'password_changed',
        category: 'users',
        summary: stored.id === admin.id ? 'Mot de passe modifié par l’utilisateur' : `Mot de passe réinitialisé pour ${stored.name}`,
        entityType: 'user',
        entityId: stored.id,
        createdAt: now,
      }),
    );
  });
}
