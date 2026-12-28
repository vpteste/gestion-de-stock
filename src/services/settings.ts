import { db } from '../db/db';
import { CURRENCY_CODES, DEFAULT_SETTINGS } from '../lib/constants';
import { AppError } from '../lib/errors';
import type { SessionUser, Settings } from '../types';
import { actorFromUser, authorizeActor, finiteNumber, makeAudit, optionalEmail, optionalText, requireText } from './internal';

export type SettingsUpdate = Partial<
  Pick<
    Settings,
    | 'businessName'
    | 'address'
    | 'phone'
    | 'email'
    | 'logo'
    | 'primaryColor'
    | 'accentColor'
    | 'currency'
    | 'receiptPrefix'
    | 'receiptFooter'
    | 'loyaltyEnabled'
    | 'loyaltyThreshold'
  >
>;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const MAX_LOGO_LENGTH = 400_000;

export function defaultSettingsRow(now = Date.now()): Settings {
  return { id: 'app', ...DEFAULT_SETTINGS, updatedAt: now };
}

export async function getSettings(): Promise<Settings> {
  const existing = await db.settings.get('app');
  if (existing) return existing;
  const defaults = defaultSettingsRow();
  await db.settings.put(defaults);
  return defaults;
}

function validateColor(value: unknown, label: string): string {
  if (typeof value !== 'string' || !HEX_COLOR.test(value.trim())) {
    throw new AppError('VALIDATION', `${label} doit être une couleur hexadécimale valide (ex. #0B5D4B).`);
  }
  return value.trim();
}

export async function updateSettings(actor: SessionUser, patch: SettingsUpdate): Promise<Settings> {
  return db.transaction('rw', [db.users, db.settings, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const current = await getSettings();
    const now = Date.now();
    const next: Settings = { ...current, updatedAt: now };

    if ('businessName' in patch) next.businessName = requireText(patch.businessName, 'Le nom de l’entreprise', 100);
    if ('address' in patch) next.address = optionalText(patch.address, 'L’adresse', 200) ?? '';
    if ('phone' in patch) next.phone = optionalText(patch.phone, 'Le téléphone', 40) ?? '';
    if ('email' in patch) next.email = optionalEmail(patch.email);
    if ('logo' in patch) {
      if (patch.logo === undefined || patch.logo === null || patch.logo === '') {
        next.logo = undefined;
      } else if (typeof patch.logo !== 'string' || !patch.logo.startsWith('data:image/') || patch.logo.length > MAX_LOGO_LENGTH) {
        throw new AppError('VALIDATION', 'Le logo doit être une image valide de moins de 300 Ko.');
      } else {
        next.logo = patch.logo;
      }
    }
    if ('primaryColor' in patch) next.primaryColor = validateColor(patch.primaryColor, 'La couleur principale');
    if ('accentColor' in patch) next.accentColor = validateColor(patch.accentColor, 'La couleur d’accent');
    if ('currency' in patch) {
      if (typeof patch.currency !== 'string' || !CURRENCY_CODES.includes(patch.currency.toUpperCase())) {
        throw new AppError('VALIDATION', 'La devise sélectionnée n’est pas prise en charge.');
      }
      next.currency = patch.currency.toUpperCase();
    }
    if ('receiptPrefix' in patch) {
      const prefix = typeof patch.receiptPrefix === 'string' ? patch.receiptPrefix.trim().toUpperCase() : '';
      if (!/^[A-Z0-9]{1,8}$/.test(prefix)) {
        throw new AppError('VALIDATION', 'Le préfixe de reçu doit contenir 1 à 8 lettres ou chiffres.');
      }
      next.receiptPrefix = prefix;
    }
    if ('receiptFooter' in patch) next.receiptFooter = optionalText(patch.receiptFooter, 'Le message de bas de reçu', 200) ?? '';
    if ('loyaltyEnabled' in patch) {
      if (typeof patch.loyaltyEnabled !== 'boolean') throw new AppError('VALIDATION', 'Le réglage de fidélité est invalide.');
      next.loyaltyEnabled = patch.loyaltyEnabled;
    }
    if ('loyaltyThreshold' in patch) {
      const threshold = finiteNumber(patch.loyaltyThreshold, 'Le seuil de fidélité');
      if (threshold < 1 || threshold > 1_000_000_000) {
        throw new AppError('VALIDATION', 'Le seuil de fidélité doit être supérieur ou égal à 1.');
      }
      next.loyaltyThreshold = threshold;
    }

    const changed = (Object.keys(patch) as (keyof SettingsUpdate)[]).filter((key) => {
      if (key === 'logo') return current.logo !== next.logo;
      return current[key] !== next[key];
    });

    await db.settings.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'settings_updated',
        category: 'settings',
        summary: changed.length > 0 ? `Paramètres modifiés : ${changed.join(', ')}` : 'Paramètres enregistrés sans changement',
        entityType: 'settings',
        entityId: 'app',
        metadata: { fields: changed },
        createdAt: now,
      }),
    );
    return next;
  });
}
