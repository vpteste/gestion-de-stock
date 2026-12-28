import { DB_VERSION, db } from '../db/db';
import { APP_VERSION } from '../lib/constants';
import { AppError } from '../lib/errors';
import type {
  AuditLog,
  Counter,
  Customer,
  Product,
  Sale,
  SessionUser,
  Settings,
  StockMovement,
  Supplier,
  User,
} from '../types';
import { actorFromUser, authorizeActor, makeAudit } from './internal';
import { getSettings } from './settings';

export const BACKUP_APP = 'stockfacile';
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupData {
  settings: Settings[];
  users: User[];
  products: Product[];
  stockMovements: StockMovement[];
  sales: Sale[];
  customers: Customer[];
  suppliers: Supplier[];
  auditLogs: AuditLog[];
  counters: Counter[];
}

export interface BackupFile {
  app: typeof BACKUP_APP;
  formatVersion: number;
  schemaVersion: number;
  appVersion: string;
  exportedAt: number;
  data: BackupData;
}

const TABLE_NAMES: (keyof BackupData)[] = [
  'settings',
  'users',
  'products',
  'stockMovements',
  'sales',
  'customers',
  'suppliers',
  'auditLogs',
  'counters',
];

/** Version de schéma à partir de laquelle la table `suppliers` existe. */
const SUPPLIERS_SCHEMA_VERSION = 2;

/** Exporte toutes les tables et enregistre la date de dernière sauvegarde. */
export async function createBackup(actor: SessionUser): Promise<BackupFile> {
  return db.transaction('rw', db.tables, async () => {
    const user = await authorizeActor(actor, ['admin']);
    const now = Date.now();
    const current = await getSettings();
    const settings: Settings = { ...current, lastBackupAt: now };
    await db.settings.put(settings);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'backup_exported',
        category: 'data',
        summary: 'Sauvegarde exportée',
        entityType: 'data',
        createdAt: now,
      }),
    );

    const data: BackupData = {
      settings: [settings],
      users: await db.users.toArray(),
      products: await db.products.toArray(),
      stockMovements: await db.stockMovements.toArray(),
      sales: await db.sales.toArray(),
      customers: await db.customers.toArray(),
      suppliers: await db.suppliers.toArray(),
      auditLogs: await db.auditLogs.toArray(),
      counters: await db.counters.toArray(),
    };

    return {
      app: BACKUP_APP,
      formatVersion: BACKUP_FORMAT_VERSION,
      schemaVersion: DB_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now,
      data,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function fail(message: string): never {
  throw new AppError('INVALID_BACKUP', `Sauvegarde invalide : ${message}`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, label: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) fail(`${label} est manquant ou invalide.`);
  return value as string;
}

function requireFinite(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(`${label} doit être un nombre valide.`);
  return value as number;
}

function requireBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') fail(`${label} doit être un booléen.`);
  return value as boolean;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`la table « ${label} » est manquante ou invalide.`);
  return value as unknown[];
}

function assertUnique(values: string[], label: string): void {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) fail(`${label} contient un doublon (${value}).`);
    seen.add(value);
  }
}

function hasValidImage(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && (value === '' || value.startsWith('data:image/')));
}

/** Valide la structure complète d'une sauvegarde et renvoie l'objet typé. Lève INVALID_BACKUP sinon. */
export function validateBackup(candidate: unknown): BackupFile {
  if (!isRecord(candidate)) fail('le fichier ne contient pas un objet JSON.');
  if (candidate.app !== BACKUP_APP) fail('ce fichier n’a pas été créé par StockFacile.');
  if (candidate.formatVersion !== BACKUP_FORMAT_VERSION) {
    fail(`version de format non prise en charge (${String(candidate.formatVersion)}).`);
  }
  const schemaVersion = candidate.schemaVersion;
  if (typeof schemaVersion !== 'number' || !Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > DB_VERSION) {
    fail(`version de schéma non prise en charge (${String(schemaVersion)}).`);
  }
  const exportedAt = requireFinite(candidate.exportedAt, 'La date d’export');
  if (!isRecord(candidate.data)) fail('les données sont manquantes.');
  const data = candidate.data as Record<string, unknown>;
  for (const table of TABLE_NAMES) {
    // Rétrocompatibilité : les sauvegardes schéma 1 n'avaient pas le carnet de fournisseurs.
    if (table === 'suppliers' && schemaVersion < SUPPLIERS_SCHEMA_VERSION && data.suppliers === undefined) continue;
    requireArray(data[table], table);
  }

  // Paramètres
  const settingsRows = data.settings as unknown[];
  if (settingsRows.length !== 1) fail('les paramètres doivent contenir exactement une ligne.');
  const settings = settingsRows[0];
  if (!isRecord(settings)) fail('les paramètres sont invalides.');
  if (settings.id !== 'app') fail('la ligne de paramètres doit avoir l’identifiant « app ».');
  requireString(settings.businessName, 'Le nom de l’entreprise');
  const currency = requireString(settings.currency, 'La devise');
  if (!/^[A-Z]{3}$/.test(currency)) fail('la devise est invalide.');
  for (const colorKey of ['primaryColor', 'accentColor']) {
    const color = requireString(settings[colorKey], `La couleur ${colorKey}`);
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) fail(`la couleur ${colorKey} est invalide.`);
  }
  const receiptPrefix = requireString(settings.receiptPrefix, 'Le préfixe de reçu');
  if (!/^[A-Z0-9]{1,8}$/.test(receiptPrefix)) fail('le préfixe de reçu est invalide.');
  requireBoolean(settings.loyaltyEnabled, 'Le réglage de fidélité');
  requireFinite(settings.loyaltyThreshold, 'Le seuil de fidélité');
  requireFinite(settings.updatedAt, 'La date de mise à jour des paramètres');
  if (!hasValidImage(settings.logo)) fail('le logo est invalide.');
  if (settings.recoveryKeyHash !== undefined) {
    requireString(settings.recoveryKeyHash, 'La clé de secours hachée');
  }
  if (settings.lastBackupAt !== undefined) requireFinite(settings.lastBackupAt, 'La date de dernière sauvegarde');

  // Utilisateurs
  const users = data.users as unknown[];
  if (users.length === 0) fail('aucun utilisateur dans la sauvegarde.');
  const userIds: string[] = [];
  const usernames: string[] = [];
  let activeAdmins = 0;
  let activeUsers = 0;
  for (const entry of users) {
    if (!isRecord(entry)) fail('un utilisateur est invalide.');
    const id = requireString(entry.id, 'L’identifiant d’un utilisateur');
    userIds.push(id);
    const username = requireString(entry.username, 'Un nom d’utilisateur').toLowerCase();
    usernames.push(username);
    requireString(entry.name, 'Le nom d’un utilisateur');
    if (entry.role !== 'admin' && entry.role !== 'cashier') fail('un rôle utilisateur est invalide.');
    requireString(entry.passwordHash, 'Un mot de passe haché');
    const active = requireBoolean(entry.active, 'Le statut d’un utilisateur');
    if (active) {
      activeUsers += 1;
      if (entry.role === 'admin') activeAdmins += 1;
    }
  }
  assertUnique(userIds, 'La table users');
  assertUnique(usernames, 'La table users (identifiants)');
  if (activeAdmins === 0) fail('aucun administrateur actif : la restauration vous bloquerait hors de l’application.');
  if (activeUsers === 0) fail('aucun utilisateur actif dans la sauvegarde.');

  // Produits
  const products = data.products as unknown[];
  const productIds: string[] = [];
  for (const entry of products) {
    if (!isRecord(entry)) fail('un produit est invalide.');
    productIds.push(requireString(entry.id, 'L’identifiant d’un produit'));
    requireString(entry.name, 'Le nom d’un produit');
    requireString(entry.sku, 'Le SKU d’un produit');
    requireString(entry.unit, 'L’unité d’un produit');
    requireFinite(entry.price, 'Le prix d’un produit');
    if ((entry.price as number) < 0) fail('un prix de produit est négatif.');
    requireFinite(entry.stock, 'Le stock d’un produit');
    if ((entry.stock as number) < 0) fail('un stock de produit est négatif.');
    requireFinite(entry.minStock, 'Le seuil d’un produit');
    requireBoolean(entry.active, 'Le statut d’un produit');
    requireFinite(entry.createdAt, 'La date de création d’un produit');
    requireFinite(entry.updatedAt, 'La date de mise à jour d’un produit');
    if (!hasValidImage(entry.image)) fail('l’image d’un produit est invalide.');
    if (entry.supplierId !== undefined) requireString(entry.supplierId, 'Le fournisseur d’un produit');
  }
  assertUnique(productIds, 'La table products');

  // Fournisseurs (absents des sauvegardes schéma 1)
  const suppliers: Supplier[] =
    schemaVersion >= SUPPLIERS_SCHEMA_VERSION || data.suppliers !== undefined
      ? (data.suppliers as Supplier[] | undefined) ?? []
      : [];
  const supplierIds: string[] = [];
  for (const entry of suppliers as unknown[]) {
    if (!isRecord(entry)) fail('un fournisseur est invalide.');
    supplierIds.push(requireString(entry.id, 'L’identifiant d’un fournisseur'));
    requireString(entry.name, 'Le nom d’un fournisseur');
    requireBoolean(entry.active, 'Le statut d’un fournisseur');
    requireFinite(entry.createdAt, 'La date de création d’un fournisseur');
    requireFinite(entry.updatedAt, 'La date de mise à jour d’un fournisseur');
  }
  assertUnique(supplierIds, 'La table suppliers');

  // Clients
  const customers = data.customers as unknown[];
  const customerIds: string[] = [];
  for (const entry of customers) {
    if (!isRecord(entry)) fail('un client est invalide.');
    customerIds.push(requireString(entry.id, 'L’identifiant d’un client'));
    requireString(entry.name, 'Le nom d’un client');
    requireFinite(entry.loyaltyPoints, 'Les points d’un client');
    requireFinite(entry.totalSpent, 'Le total dépensé d’un client');
    requireBoolean(entry.active, 'Le statut d’un client');
  }
  assertUnique(customerIds, 'La table customers');

  // Ventes
  const sales = data.sales as unknown[];
  const saleIds: string[] = [];
  const receiptNumbers: string[] = [];
  for (const entry of sales) {
    if (!isRecord(entry)) fail('une vente est invalide.');
    saleIds.push(requireString(entry.id, 'L’identifiant d’une vente'));
    receiptNumbers.push(requireString(entry.receiptNumber, 'Le numéro de reçu d’une vente'));
    requireFinite(entry.createdAt, 'La date d’une vente');
    requireFinite(entry.total, 'Le total d’une vente');
    if ((entry.total as number) < 0) fail('le total d’une vente est négatif.');
    requireFinite(entry.subtotal, 'Le sous-total d’une vente');
    requireFinite(entry.amountPaid, 'Le montant reçu d’une vente');
    requireFinite(entry.changeGiven, 'La monnaie rendue d’une vente');
    requireString(entry.userId, 'Le vendeur d’une vente');
    requireString(entry.userName, 'Le nom du vendeur d’une vente');
    if (!['cash', 'card', 'mobile', 'other'].includes(entry.paymentMethod as string)) {
      fail('un mode de paiement est invalide.');
    }
    if (!Array.isArray(entry.items)) fail('les articles d’une vente sont invalides.');
    for (const item of entry.items as unknown[]) {
      if (!isRecord(item)) fail('un article de vente est invalide.');
      requireString(item.productId, 'L’identifiant d’un article vendu');
      requireString(item.name, 'Le nom d’un article vendu');
      requireFinite(item.quantity, 'La quantité d’un article vendu');
      requireFinite(item.unitPrice, 'Le prix unitaire d’un article vendu');
      requireFinite(item.lineTotal, 'Le total d’une ligne de vente');
    }
    if (entry.customerId !== undefined) requireString(entry.customerId, 'Le client d’une vente');
  }
  assertUnique(saleIds, 'La table sales');
  assertUnique(receiptNumbers, 'La table sales (numéros de reçu)');

  // Mouvements de stock
  const movements = data.stockMovements as unknown[];
  const movementIds: string[] = [];
  for (const entry of movements) {
    if (!isRecord(entry)) fail('un mouvement de stock est invalide.');
    movementIds.push(requireString(entry.id, 'L’identifiant d’un mouvement'));
    requireString(entry.productId, 'Le produit d’un mouvement');
    requireString(entry.productName, 'Le nom du produit d’un mouvement');
    if (!['reception', 'sale', 'return', 'damage', 'adjustment'].includes(entry.type as string)) {
      fail('un type de mouvement est invalide.');
    }
    requireFinite(entry.quantity, 'La quantité d’un mouvement');
    requireFinite(entry.stockBefore, 'Le stock avant d’un mouvement');
    requireFinite(entry.stockAfter, 'Le stock après d’un mouvement');
    requireFinite(entry.createdAt, 'La date d’un mouvement');
  }
  assertUnique(movementIds, 'La table stockMovements');

  // Journal d'audit
  const logs = data.auditLogs as unknown[];
  const logIds: string[] = [];
  for (const entry of logs) {
    if (!isRecord(entry)) fail('une entrée du journal d’audit est invalide.');
    logIds.push(requireString(entry.id, 'L’identifiant d’une entrée d’audit'));
    requireString(entry.action, 'L’action d’une entrée d’audit');
    requireString(entry.summary, 'Le résumé d’une entrée d’audit', true);
    requireFinite(entry.createdAt, 'La date d’une entrée d’audit');
  }
  assertUnique(logIds, 'La table auditLogs');

  // Compteurs
  const counters = data.counters as unknown[];
  const keys: string[] = [];
  for (const entry of counters) {
    if (!isRecord(entry)) fail('un compteur est invalide.');
    keys.push(requireString(entry.key, 'La clé d’un compteur'));
    requireFinite(entry.value, 'La valeur d’un compteur');
  }
  assertUnique(keys, 'La table counters');

  return {
    app: BACKUP_APP,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion,
    appVersion: typeof candidate.appVersion === 'string' ? candidate.appVersion : 'inconnue',
    exportedAt,
    data: { ...(data as unknown as BackupData), suppliers },
  };
}

/**
 * Remplace intégralement les données locales par celles de la sauvegarde, dans une seule transaction.
 * L'identité de l'administrateur qui restaure est conservée dans le journal d'audit.
 */
export async function restoreBackup(actor: SessionUser, candidate: unknown): Promise<BackupFile> {
  const backup = validateBackup(candidate);
  await db.transaction('rw', db.tables, async () => {
    const user = await authorizeActor(actor, ['admin']);
    const now = Date.now();
    for (const table of db.tables) await table.clear();
    await db.settings.bulkPut(backup.data.settings);
    await db.users.bulkPut(backup.data.users);
    await db.products.bulkPut(backup.data.products);
    await db.customers.bulkPut(backup.data.customers);
    await db.suppliers.bulkPut(backup.data.suppliers);
    await db.sales.bulkPut(backup.data.sales);
    await db.stockMovements.bulkPut(backup.data.stockMovements);
    await db.auditLogs.bulkPut(backup.data.auditLogs);
    await db.counters.bulkPut(backup.data.counters);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'backup_restored',
        category: 'data',
        summary: `Sauvegarde restaurée du ${new Date(backup.exportedAt).toLocaleString('fr-FR')} : ${backup.data.products.length} produits, ${backup.data.sales.length} ventes, ${backup.data.customers.length} clients`,
        entityType: 'data',
        metadata: {
          exportedAt: backup.exportedAt,
          schemaVersion: backup.schemaVersion,
          products: backup.data.products.length,
          sales: backup.data.sales.length,
          customers: backup.data.customers.length,
        },
        createdAt: now,
      }),
    );
  });
  return backup;
}
