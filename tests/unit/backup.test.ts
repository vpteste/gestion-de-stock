import { beforeEach, describe, expect, it } from 'vitest';
import { DB_VERSION, db } from '../../src/db/db';
import { createBackup, restoreBackup, validateBackup } from '../../src/services/backup';
import { addProduct, reset, setupAdmin, variant } from './helpers';

describe('sauvegarde et restauration', () => {
  let admin: Awaited<ReturnType<typeof setupAdmin>>['actor'];
  let rawBackup: ReturnType<typeof JSON.parse>;

  beforeEach(async () => {
    await reset();
    admin = (await setupAdmin({ loadDemo: true })).actor;
    const backup = await createBackup(admin);
    rawBackup = JSON.parse(JSON.stringify(backup));
  });

  it('exporte toutes les tables et met à jour la date de dernière sauvegarde', async () => {
    expect(rawBackup).toMatchObject({ app: 'stockfacile', formatVersion: 1, schemaVersion: DB_VERSION });
    for (const table of ['settings', 'products', 'stockMovements', 'sales', 'customers', 'users', 'auditLogs', 'counters', 'suppliers']) {
      expect(Array.isArray(rawBackup.data[table])).toBe(true);
    }
    expect(rawBackup.data.products.length).toBe(await db.products.count());
    expect(rawBackup.data.sales.length).toBe(5);
    expect(rawBackup.data.users.length).toBe(1);
    expect(rawBackup.data.settings[0].lastBackupAt).toBeTypeOf('number');
    expect(rawBackup.data.auditLogs.some((log: { action: string }) => log.action === 'backup_exported')).toBe(true);
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'backup_exported')!;
    expect(log.category).toBe('data');
  });

  it('refuse la sauvegarde à un caissier', async () => {
    const { createUser } = await import('../../src/services/users');
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(createBackup(cashier)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('valide une sauvegarde structurellement correcte', () => {
    expect(validateBackup(rawBackup).data.sales).toHaveLength(5);
  });

  it('rejette les sauvegardes invalides', () => {
    const clone = () => JSON.parse(JSON.stringify(rawBackup));
    const invalid: unknown[] = [
      null,
      {},
      { ...clone(), app: 'autre-app' },
      { ...clone(), formatVersion: 99 },
      { ...clone(), schemaVersion: 999 },
      { ...clone(), data: undefined },
      { ...clone(), data: { ...clone().data, products: 'pas un tableau' } },
      { ...clone(), data: { ...clone().data, settings: [] } },
      {
        ...clone(),
        data: { ...clone().data, products: [{ ...clone().data.products[0], price: 'abc' }] },
      },
      {
        ...clone(),
        data: { ...clone().data, users: clone().data.users.map((user: { active: boolean }) => ({ ...user, active: false })) },
      },
      {
        ...clone(),
        data: { ...clone().data, sales: [clone().data.sales[0], clone().data.sales[0]] },
      },
    ];
    for (const candidate of invalid) {
      expect(() => validateBackup(candidate)).toThrowError(/./);
      try {
        validateBackup(candidate);
      } catch (error) {
        expect(error).toMatchObject({ code: 'INVALID_BACKUP' });
      }
    }
  });

  it('restaure intégralement les données et remplace les modifications ultérieures', async () => {
    const backupProducts = rawBackup.data.products.length;
    await addProduct(admin, { name: 'Produit après sauvegarde' }, { sku: 'APRES-1', initialStock: 100 });
    const { updateSettings } = await import('../../src/services/settings');
    await updateSettings(admin, { businessName: 'Nom modifié après sauvegarde' });
    expect(await db.products.count()).toBe(backupProducts + 1);

    await restoreBackup(admin, rawBackup);

    expect(await db.products.count()).toBe(backupProducts);
    expect((await db.products.toArray()).some((p) => p.sku === 'APRES-1')).toBe(false);
    expect((await db.settings.get('app'))?.businessName).not.toBe('Nom modifié après sauvegarde');
    expect(await db.sales.count()).toBe(5);
    const logs = await db.auditLogs.toArray();
    const restoreLog = logs.find((entry) => entry.action === 'backup_restored')!;
    expect(restoreLog).toMatchObject({ category: 'data', userId: admin.id });
    expect(logs).toHaveLength(rawBackup.data.auditLogs.length + 1);
  });

  it('refuse la restauration à un non-administrateur ou avec un fichier invalide', async () => {
    const { createUser } = await import('../../src/services/users');
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const before = await db.products.count();
    await expect(restoreBackup(cashier, rawBackup)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(restoreBackup(admin, { app: 'x' })).rejects.toMatchObject({ code: 'INVALID_BACKUP' });
    expect(await db.products.count()).toBe(before);
    expect((await db.auditLogs.toArray()).some((entry) => entry.action === 'backup_restored')).toBe(false);
  });

  it('restaure une sauvegarde provenant d’une autre installation', async () => {
    const previousInstallation = JSON.parse(JSON.stringify(await createBackup(admin)));
    await reset();
    const other = (await setupAdmin({ businessName: 'Autre installation', adminName: 'Autre Admin', username: 'autre' })).actor;
    await addProduct(other, { name: 'Produit local' }, { sku: 'DIST-1', initialStock: 2 });
    await restoreBackup(other, previousInstallation);
    expect((await db.products.toArray()).some((p) => p.sku === 'DIST-1')).toBe(false);
    expect((await db.auditLogs.toArray()).some((entry) => entry.action === 'backup_restored' && entry.userId === other.id)).toBe(true);
    expect((await db.products.toArray()).some((p) => p.sku === 'PAP-A4-80')).toBe(true);
  });
});

describe('fournisseurs dans la sauvegarde', () => {
  let admin: Awaited<ReturnType<typeof setupAdmin>>['actor'];

  beforeEach(async () => {
    await reset();
    admin = (await setupAdmin()).actor;
  });

  it('exporte et restaure les fournisseurs ainsi que le lien des produits', async () => {
    const { createSupplier } = await import('../../src/services/suppliers');
    const supplier = await createSupplier(admin, { name: 'Fournisseur sauvegardé', phone: '77 111 22 33' });
    await addProduct(admin, { name: 'Produit lié', supplierId: supplier.id }, { sku: 'LINK-1' });
    const backup = JSON.parse(JSON.stringify(await createBackup(admin)));
    expect(backup.data.suppliers).toHaveLength(1);
    expect(backup.data.suppliers[0]).toMatchObject({ name: 'Fournisseur sauvegardé', phone: '77 111 22 33' });
    expect(backup.data.products.find((product: { sku: string }) => product.sku === 'LINK-1').supplierId).toBe(supplier.id);

    await db.suppliers.clear();
    await restoreBackup(admin, backup);
    expect(await db.suppliers.count()).toBe(1);
    expect((await db.products.toArray()).find((product) => product.sku === 'LINK-1')?.supplierId).toBe(supplier.id);
  });

  it('rejette une table suppliers invalide', async () => {
    const clone = JSON.parse(JSON.stringify(await createBackup(admin)));
    clone.data.suppliers = 'pas un tableau';
    expect(() => validateBackup(clone)).toThrowError(/fournisseurs|suppliers/i);
    try {
      validateBackup(clone);
    } catch (error) {
      expect(error).toMatchObject({ code: 'INVALID_BACKUP' });
    }
  });

  it('accepte une ancienne sauvegarde (schéma 1) sans table fournisseurs', async () => {
    await addProduct(admin, { name: 'Produit local' }, { sku: 'LEGACY-1' });
    const legacy = JSON.parse(JSON.stringify(await createBackup(admin)));
    legacy.schemaVersion = 1;
    delete legacy.data.suppliers;
    const validated = validateBackup(legacy);
    expect(validated.data.suppliers).toEqual([]);
    await db.products.clear();
    await restoreBackup(admin, legacy);
    expect(await db.suppliers.count()).toBe(0);
    expect(await db.products.count()).toBe(legacy.data.products.length);
    expect((await db.products.toArray()).some((product) => product.sku === 'LEGACY-1')).toBe(true);
  });
});

describe('produits en déclinaisons dans la sauvegarde', () => {
  it('conserve les variantes et leurs identifiants', async () => {
    await reset();
    const admin = (await setupAdmin()).actor;
    const { saveProductBundle } = await import('../../src/services/products');
    const created = await saveProductBundle(admin, {
      name: 'T-shirt',
      unit: 'pièce',
      hasVariants: true,
      variants: [variant({ label: 'M', sku: 'TS-M', initialStock: 2 }), variant({ label: 'L', sku: 'TS-L', initialStock: 1 })],
    });
    const backup = JSON.parse(JSON.stringify(await createBackup(admin)));
    const restoredProductIds = backup.data.products.map((p: { id: string }) => p.id);
    expect(restoredProductIds).toEqual(expect.arrayContaining(created.products.map((p) => p.id)));
    await restoreBackup(admin, backup);
    const rows = await db.products.where('groupId').equals(created.products[0].groupId as string).toArray();
    expect(rows).toHaveLength(2);
  });
});
