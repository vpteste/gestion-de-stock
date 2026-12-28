import { db } from '../db/db';
import { CURRENCY_CODES, DEFAULT_SETTINGS } from '../lib/constants';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import { hashPassword, validatePassword, verifyPassword } from '../lib/password';
import { generateRecoveryKey, normalizeRecoveryKey } from '../lib/recovery';
import type { SessionUser, Settings, User } from '../types';
import {
  actorFromUser,
  authorizeActor,
  makeAudit,
  normalizeUsername,
  toSessionUser,
  validateUsername,
  requireText,
} from './internal';
import { seedDemoData } from '../db/seed';
import { defaultSettingsRow, getSettings } from './settings';

export interface SetupInput {
  businessName: string;
  adminName: string;
  username: string;
  password: string;
  confirmPassword: string;
  currency?: string;
  loadDemo?: boolean;
}

export interface SetupResult {
  user: SessionUser;
  settings: Settings;
  /** Clé de secours en clair, affichée une seule fois à la configuration. Seul son hachage est stocké. */
  recoveryKey: string;
}

export async function setupApp(input: SetupInput): Promise<SetupResult> {
  if ((await db.users.count()) > 0) {
    throw new AppError('ALREADY_SETUP', 'L’application est déjà configurée. Connectez-vous avec votre compte.');
  }

  const businessName = requireText(input.businessName, 'Le nom de l’entreprise', 100);
  const adminName = requireText(input.adminName, 'Le nom de l’administrateur', 100);
  const username = normalizeUsername(input.username ?? '');
  const usernameError = validateUsername(username);
  if (usernameError) throw new AppError('VALIDATION', usernameError);
  const passwordError = validatePassword(input.password ?? '');
  if (passwordError) throw new AppError('VALIDATION', passwordError);
  if (input.password !== input.confirmPassword) {
    throw new AppError('VALIDATION', 'Les deux mots de passe ne correspondent pas.');
  }
  const currency = (input.currency ?? DEFAULT_SETTINGS.currency).toUpperCase();
  if (!CURRENCY_CODES.includes(currency)) {
    throw new AppError('VALIDATION', 'La devise sélectionnée n’est pas prise en charge.');
  }

  const recoveryKey = generateRecoveryKey();
  const [passwordHash, recoveryKeyHash] = await Promise.all([
    hashPassword(input.password),
    hashPassword(normalizeRecoveryKey(recoveryKey)!),
  ]);

  const result = await db.transaction('rw', [db.users, db.settings, db.auditLogs], async () => {
    if ((await db.users.count()) > 0) {
      throw new AppError('ALREADY_SETUP', 'L’application est déjà configurée. Connectez-vous avec votre compte.');
    }
    const now = Date.now();
    const user: User = {
      id: newId(),
      name: adminName,
      username,
      role: 'admin',
      passwordHash,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    const settings: Settings = { ...defaultSettingsRow(now), businessName, currency, recoveryKeyHash };
    await db.settings.put(settings);
    await db.users.add(user);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'setup',
        category: 'auth',
        summary: `Installation initialisée : ${businessName}`,
        entityType: 'settings',
        entityId: 'app',
        createdAt: now,
      }),
    );
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'recovery_key_created',
        category: 'auth',
        summary: 'Clé de secours administrateur générée',
        entityType: 'settings',
        entityId: 'app',
        createdAt: now,
      }),
    );
    return { user: toSessionUser(user), settings, recoveryKey };
  });

  if (input.loadDemo) {
    const settings = await seedDemoData(result.user);
    return { ...result, settings };
  }
  return result;
}

export async function login(usernameInput: string, password: string): Promise<SessionUser> {
  const username = normalizeUsername(usernameInput ?? '');
  const user = await db.users.where('username').equals(username).first();
  if (!user || !user.active) {
    await db.auditLogs.add(
      makeAudit(
        { name: username || '(vide)', role: 'system' },
        {
          action: 'login_failed',
          category: 'auth',
          summary: `Échec de connexion : ${username || '(vide)'}`,
        },
      ),
    );
    throw new AppError('INVALID_CREDENTIALS', 'Identifiant ou mot de passe incorrect.');
  }

  const valid = await verifyPassword(password ?? '', user.passwordHash);
  if (!valid) {
    await db.auditLogs.add(
      makeAudit(
        { name: username, role: 'system' },
        {
          action: 'login_failed',
          category: 'auth',
          summary: `Échec de connexion : ${username}`,
        },
      ),
    );
    throw new AppError('INVALID_CREDENTIALS', 'Identifiant ou mot de passe incorrect.');
  }

  await db.auditLogs.add(
    makeAudit(actorFromUser(user), {
      action: 'login',
      category: 'auth',
      summary: `Connexion de ${user.name}`,
      entityType: 'user',
      entityId: user.id,
    }),
  );
  return toSessionUser(user);
}

export async function logout(actor: SessionUser | null | undefined): Promise<void> {
  if (!actor) return;
  await db.auditLogs.add(
    makeAudit(
      { id: actor.id, name: actor.name, role: actor.role },
      {
        action: 'logout',
        category: 'auth',
        summary: `Déconnexion de ${actor.name}`,
        entityType: 'user',
        entityId: actor.id,
      },
    ),
  );
}

/**
 * Vérifie le mot de passe de l'administrateur connecté avant de déverrouiller la section Gestion.
 * Journalise chaque succès et chaque échec.
 */
export async function verifyAdminPassword(actor: SessionUser, password: string): Promise<void> {
  const user = actor?.id ? await db.users.get(actor.id) : undefined;
  if (!user || !user.active) {
    throw new AppError('UNAUTHENTICATED', 'Votre session a expiré. Reconnectez-vous.');
  }
  if (user.role !== 'admin') {
    throw new AppError('FORBIDDEN', 'Action non autorisée : vous n’avez pas les droits nécessaires.');
  }
  const valid = await verifyPassword(password ?? '', user.passwordHash);
  const now = Date.now();
  if (!valid) {
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'gestion_unlock_failed',
        category: 'auth',
        summary: `Déverrouillage de la Gestion refusé pour ${user.name}`,
        entityType: 'user',
        entityId: user.id,
        createdAt: now,
      }),
    );
    throw new AppError('INVALID_PASSWORD', 'Mot de passe incorrect.');
  }
  await db.auditLogs.add(
    makeAudit(actorFromUser(user), {
      action: 'gestion_unlocked',
      category: 'auth',
      summary: `Gestion déverrouillée par ${user.name}`,
      entityType: 'user',
      entityId: user.id,
      createdAt: now,
    }),
  );
}

export interface RecoverAdminInput {
  username: string;
  recoveryKey: string;
  newPassword: string;
  confirmPassword: string;
}

const INVALID_RECOVERY_MESSAGE = 'Identifiant ou clé de secours incorrect.';

/**
 * Réinitialise le mot de passe d'un administrateur actif avec la clé de secours de l'application.
 * Message générique pour ne pas révéler si l'identifiant existe ou a le bon rôle ; chaque échec est journalisé.
 */
export async function recoverAdminPassword(input: RecoverAdminInput): Promise<void> {
  const username = normalizeUsername(input.username ?? '');
  const settings = await getSettings();
  const recoveryKeyHash = settings.recoveryKeyHash;
  if (!recoveryKeyHash) {
    throw new AppError('RECOVERY_NOT_CONFIGURED', 'Aucune clé de secours n’est définie pour cette application.');
  }

  const user = username ? await db.users.where('username').equals(username).first() : undefined;
  const canonical = normalizeRecoveryKey(input.recoveryKey ?? '');
  const validKey = canonical ? await verifyPassword(canonical, recoveryKeyHash) : false;

  if (!user || !user.active || user.role !== 'admin' || !validKey) {
    await db.auditLogs.add(
      makeAudit(
        { name: username || '(vide)', role: 'system' },
        {
          action: 'password_recovery_failed',
          category: 'auth',
          summary: `Échec de récupération de mot de passe : ${username || '(vide)'}`,
        },
      ),
    );
    throw new AppError('INVALID_RECOVERY', INVALID_RECOVERY_MESSAGE);
  }

  const passwordError = validatePassword(input.newPassword ?? '');
  if (passwordError) throw new AppError('VALIDATION', passwordError);
  if (input.newPassword !== input.confirmPassword) {
    throw new AppError('VALIDATION', 'Les deux mots de passe ne correspondent pas.');
  }

  const passwordHash = await hashPassword(input.newPassword);

  await db.transaction('rw', [db.users, db.settings, db.auditLogs], async () => {
    const stored = await db.users.get(user.id);
    const storedSettings = await db.settings.get('app');
    if (!stored || !stored.active || stored.role !== 'admin' || storedSettings?.recoveryKeyHash !== recoveryKeyHash) {
      throw new AppError('INVALID_RECOVERY', INVALID_RECOVERY_MESSAGE);
    }
    const now = Date.now();
    await db.users.update(stored.id, { passwordHash, updatedAt: now });
    await db.auditLogs.add(
      makeAudit(actorFromUser(stored), {
        action: 'password_recovered',
        category: 'auth',
        summary: `Mot de passe réinitialisé avec la clé de secours : ${stored.name}`,
        entityType: 'user',
        entityId: stored.id,
        createdAt: now,
      }),
    );
  });
}

/**
 * Régénère la clé de secours administrateur. Exige le mot de passe actuel de l'administrateur connecté.
 * L'ancienne clé devient immédiatement invalide ; la nouvelle clé en clair est renvoyée une seule fois.
 */
export async function regenerateRecoveryKey(actor: SessionUser, currentPassword: string): Promise<string> {
  const admin = await authorizeActor(actor, ['admin']);
  const valid = await verifyPassword(currentPassword ?? '', admin.passwordHash);
  if (!valid) {
    await db.auditLogs.add(
      makeAudit(actorFromUser(admin), {
        action: 'recovery_key_regeneration_failed',
        category: 'auth',
        summary: `Régénération de la clé de secours refusée pour ${admin.name}`,
        entityType: 'settings',
        entityId: 'app',
      }),
    );
    throw new AppError('INVALID_PASSWORD', 'Mot de passe incorrect.');
  }

  const recoveryKey = generateRecoveryKey();
  const recoveryKeyHash = await hashPassword(normalizeRecoveryKey(recoveryKey)!);

  await db.transaction('rw', [db.users, db.settings, db.auditLogs], async () => {
    const current = await authorizeActor(actor, ['admin']);
    const settings = await getSettings();
    const now = Date.now();
    await db.settings.put({ ...settings, recoveryKeyHash, updatedAt: now });
    await db.auditLogs.add(
      makeAudit(actorFromUser(current), {
        action: 'recovery_key_regenerated',
        category: 'auth',
        summary: `Clé de secours administrateur régénérée par ${current.name}`,
        entityType: 'settings',
        entityId: 'app',
        createdAt: now,
      }),
    );
  });
  return recoveryKey;
}

export async function getSessionUser(id: string): Promise<SessionUser | null> {
  const user = await db.users.get(id);
  if (!user || !user.active) return null;
  return toSessionUser(user);
}

export async function isConfigured(): Promise<boolean> {
  return (await db.users.count()) > 0;
}

export { getSettings };
