import Dexie, { type Table } from 'dexie';
import type {
  AuditLog,
  Counter,
  Customer,
  Product,
  Sale,
  Settings,
  StockMovement,
  Supplier,
  User,
} from '../types';

export const DB_NAME = 'stockfacile';
export const DB_VERSION = 2;

/**
 * Base locale unique de l'application.
 *
 * Migrations : ne jamais modifier une version publiée. Ajouter par exemple :
 *   this.version(2).stores({ products: 'id, name, sku, ...' }).upgrade(tx =>
 *     tx.table('products').toCollection().modify(product => { ... })
 *   );
 */
export class StockFacileDB extends Dexie {
  settings!: Table<Settings, string>;
  users!: Table<User, string>;
  products!: Table<Product, string>;
  stockMovements!: Table<StockMovement, string>;
  sales!: Table<Sale, string>;
  customers!: Table<Customer, string>;
  suppliers!: Table<Supplier, string>;
  auditLogs!: Table<AuditLog, string>;
  counters!: Table<Counter, string>;

  constructor(name = DB_NAME) {
    super(name);
    this.version(1).stores({
      settings: 'id',
      users: 'id, &username, role, createdAt',
      products: 'id, name, sku, barcode, category, groupId, updatedAt',
      stockMovements: 'id, productId, type, createdAt, referenceId',
      sales: 'id, &receiptNumber, createdAt, customerId, userId, paymentMethod',
      customers: 'id, name, phone, createdAt',
      auditLogs: 'id, createdAt, action, category, userId',
      counters: 'key',
    });
    // Version 2 : carnet de fournisseurs + lien produit → fournisseur (index supplierId).
    this.version(2).stores({
      settings: 'id',
      users: 'id, &username, role, createdAt',
      products: 'id, name, sku, barcode, category, groupId, supplierId, updatedAt',
      stockMovements: 'id, productId, type, createdAt, referenceId',
      sales: 'id, &receiptNumber, createdAt, customerId, userId, paymentMethod',
      customers: 'id, name, phone, createdAt',
      suppliers: 'id, name, createdAt',
      auditLogs: 'id, createdAt, action, category, userId',
      counters: 'key',
    });
  }
}

export const db = new StockFacileDB();

/** Réinitialise complètement la base (tests uniquement). */
export async function resetDatabase(): Promise<void> {
  if (db.isOpen()) db.close();
  await db.delete();
  await db.open();
}
