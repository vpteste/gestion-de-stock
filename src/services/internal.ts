import { db } from '../db/db';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import type { AuditCategory, AuditLog, Role, SessionUser, User } from '../types';

export interface AuditActor {
  id?: string;
  name: string;
  role: Role | 'system';
}

export function toSessionUser(user: User): SessionUser {
  return { id: user.id, name: user.name, username: user.username, role: user.role };
}

export function actorFromUser(user: User): AuditActor {
  return { id: user.id, name: user.name, role: user.role };
}

export function actorFromSession(user: SessionUser): AuditActor {
  return { id: user.id, name: user.name, role: user.role };
}

/**
 * Vérifie en base que l'acteur existe, est actif et possède l'un des rôles autorisés.
 * À appeler à l'intérieur des transactions d'écriture : le rôle de la session ne suffit pas.
 */
export async function authorizeActor(actor: SessionUser | null | undefined, roles: Role[]): Promise<User> {
  if (!actor?.id) throw new AppError('UNAUTHENTICATED', 'Votre session a expiré. Reconnectez-vous.');
  const user = await db.users.get(actor.id);
  if (!user || !user.active) throw new AppError('UNAUTHENTICATED', 'Votre session a expiré. Reconnectez-vous.');
  if (!roles.includes(user.role)) {
    throw new AppError('FORBIDDEN', 'Action non autorisée : vous n’avez pas les droits nécessaires.');
  }
  return user;
}

export interface AuditInput {
  action: string;
  category: AuditCategory;
  summary: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  createdAt?: number;
}

export function makeAudit(actor: AuditActor, input: AuditInput): AuditLog {
  return {
    id: newId(),
    action: input.action,
    category: input.category,
    summary: input.summary,
    entityType: input.entityType,
    entityId: input.entityId,
    userId: actor.id,
    userName: actor.name,
    userRole: actor.role,
    createdAt: input.createdAt ?? Date.now(),
    metadata: input.metadata,
  };
}

export function requireText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('VALIDATION', `${label} est obligatoire.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError('VALIDATION', `${label} ne doit pas dépasser ${maxLength} caractères.`);
  }
  return trimmed;
}

export function optionalText(value: unknown, label: string, maxLength: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new AppError('VALIDATION', `${label} est invalide.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError('VALIDATION', `${label} ne doit pas dépasser ${maxLength} caractères.`);
  }
  return trimmed === '' ? undefined : trimmed;
}

export function finiteNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION', `${label} doit être un nombre valide.`);
  }
  return value;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function optionalEmail(value: unknown, label = 'L’adresse e-mail'): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new AppError('VALIDATION', `${label} est invalide.`);
  const trimmed = value.trim();
  if (trimmed === '') return '';
  if (trimmed.length > 120 || !EMAIL_PATTERN.test(trimmed)) {
    throw new AppError('VALIDATION', `${label} est invalide.`);
  }
  return trimmed;
}

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

export function validateUsername(value: string): string | null {
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(value)) {
    return 'L’identifiant doit contenir 3 à 30 caractères : lettres minuscules, chiffres, point, tiret ou underscore.';
  }
  return null;
}
