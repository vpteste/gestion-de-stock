import { db } from '../db/db';
import { normalizeText } from '../lib/fuzzy';
import type { AuditCategory, AuditLog, SessionUser } from '../types';
import { authorizeActor } from './internal';

export const AUDIT_CATEGORIES: { value: AuditCategory; label: string }[] = [
  { value: 'auth', label: 'Connexions' },
  { value: 'sales', label: 'Ventes' },
  { value: 'catalog', label: 'Catalogue' },
  { value: 'stock', label: 'Stock' },
  { value: 'customers', label: 'Clients' },
  { value: 'users', label: 'Utilisateurs' },
  { value: 'settings', label: 'Paramètres' },
  { value: 'data', label: 'Données' },
];

export const AUDIT_CATEGORY_LABELS: Record<AuditCategory, string> = Object.fromEntries(
  AUDIT_CATEGORIES.map((entry) => [entry.value, entry.label]),
) as Record<AuditCategory, string>;

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  setup: 'Installation',
  login: 'Connexion',
  login_failed: 'Échec de connexion',
  logout: 'Déconnexion',
  sale_created: 'Vente enregistrée',
  product_created: 'Produit créé',
  product_updated: 'Produit modifié',
  product_archived: 'Produit archivé',
  product_restored: 'Produit restauré',
  products_imported: 'Import de produits',
  stock_movement: 'Mouvement de stock',
  customer_created: 'Client créé',
  customer_updated: 'Client modifié',
  customer_archived: 'Client archivé',
  customer_restored: 'Client réactivé',
  customer_points_earned: 'Points de fidélité',
  supplier_created: 'Fournisseur créé',
  supplier_updated: 'Fournisseur modifié',
  supplier_archived: 'Fournisseur archivé',
  supplier_restored: 'Fournisseur réactivé',
  gestion_unlocked: 'Gestion déverrouillée',
  gestion_unlock_failed: 'Échec de déverrouillage',
  recovery_key_created: 'Clé de secours créée',
  recovery_key_regenerated: 'Clé de secours régénérée',
  recovery_key_regeneration_failed: 'Échec de régénération de clé',
  password_recovered: 'Mot de passe récupéré',
  password_recovery_failed: 'Échec de récupération de mot de passe',
  user_created: 'Utilisateur créé',
  user_updated: 'Utilisateur modifié',
  password_changed: 'Mot de passe modifié',
  settings_updated: 'Paramètres modifiés',
  backup_exported: 'Sauvegarde exportée',
  backup_restored: 'Sauvegarde restaurée',
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export interface AuditFilters {
  category?: AuditCategory | 'all';
  search?: string;
  from?: number;
  to?: number;
  limit?: number;
}

export async function listAuditLogs(actor: SessionUser, filters: AuditFilters = {}): Promise<AuditLog[]> {
  await authorizeActor(actor, ['admin']);
  const logs = await db.auditLogs.orderBy('createdAt').reverse().toArray();
  const search = normalizeText(filters.search ?? '');
  const result: AuditLog[] = [];
  const limit = filters.limit ?? 500;
  for (const log of logs) {
    if (filters.category && filters.category !== 'all' && log.category !== filters.category) continue;
    if (filters.from !== undefined && log.createdAt < filters.from) continue;
    if (filters.to !== undefined && log.createdAt > filters.to) continue;
    if (search) {
      const haystack = normalizeText(
        `${log.summary} ${log.userName} ${log.userRole} ${auditActionLabel(log.action)} ${log.action}`,
      );
      if (!haystack.includes(search)) continue;
    }
    result.push(log);
    if (result.length >= limit) break;
  }
  return result;
}
