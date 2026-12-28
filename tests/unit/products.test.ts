import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { createUser } from '../../src/services/users';
import {
  archiveProductBundle,
  getProductBundle,
  importProductsCsv,
  restoreProduct,
  saveProductBundle,
} from '../../src/services/products';
import { applyStockMovement } from '../../src/services/stock';
import type { SessionUser } from '../../src/types';
import { addProduct, reset, setupAdmin, singleProduct, variant } from './helpers';

let admin: SessionUser;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
});

describe('création et modification de produits', () => {
  it('crée un produit simple avec stock initial tracé', async () => {
    const result = await saveProductBundle(admin, {
      name: 'Ramette papier A4 80g',
      description: '500 feuilles',
      category: 'Papier',
      unit: 'rame',
      image: 'data:image/jpeg;base64,AAAA',
      hasVariants: false,
      variants: [variant({ sku: 'PAP-A4-80', barcode: '3245678909999', price: 3500, costPrice: 2800, minStock: 6, initialStock: 24 })],
    });

    expect(result.products).toHaveLength(1);
    expect(result.archivedVariantIds).toEqual([]);
    const product = result.products[0];
    expect(product).toMatchObject({
      name: 'Ramette papier A4 80g',
      sku: 'PAP-A4-80',
      price: 3500,
      costPrice: 2800,
      stock: 24,
      minStock: 6,
      active: true,
      unit: 'rame',
    });
    expect(product.groupId).toBeUndefined();
    expect(product.variantLabel).toBeUndefined();

    const movements = await db.stockMovements.toArray();
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      productId: product.id,
      type: 'adjustment',
      quantity: 24,
      stockBefore: 0,
      stockAfter: 24,
      reason: 'Stock initial',
      userId: admin.id,
    });
    expect((await db.auditLogs.toArray()).some((log) => log.action === 'product_created')).toBe(true);
  });

  it('ne crée pas de mouvement pour un stock initial nul', async () => {
    await addProduct(admin, {}, { sku: 'ZERO-1', initialStock: 0 });
    expect(await db.stockMovements.count()).toBe(0);
  });

  it('refuse un SKU en double sans tenir compte de la casse', async () => {
    await addProduct(admin, {}, { sku: 'SKU-001' });
    await expect(addProduct(admin, { name: 'Autre' }, { sku: ' sku-001 ' })).rejects.toMatchObject({ code: 'DUPLICATE_SKU' });
    expect(await db.products.count()).toBe(1);
    expect(await db.stockMovements.count()).toBe(0);
  });

  it('refuse un code-barres déjà utilisé par un produit actif', async () => {
    await addProduct(admin, {}, { sku: 'A', barcode: '123456' });
    await expect(addProduct(admin, {}, { sku: 'B', barcode: '123456' })).rejects.toMatchObject({ code: 'DUPLICATE_BARCODE' });
  });

  it('valide les champs obligatoires et les nombres', async () => {
    const invalid = [
      { name: '  ' },
      { unit: '' },
      { variants: [variant({ sku: '' })] },
      { variants: [variant({ price: -1 })] },
      { variants: [variant({ price: Number.NaN })] },
      { variants: [variant({ minStock: -2 })] },
      { variants: [variant({ initialStock: -1 })] },
    ];
    for (const patch of invalid) {
      await expect(saveProductBundle(admin, singleProduct(patch as never))).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    await expect(
      saveProductBundle(admin, singleProduct({ hasVariants: true, variants: [variant({ label: '' })] })),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await db.products.count()).toBe(0);
  });

  it('refuse un caissier et ne modifie rien', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(addProduct(cashier, {}, { sku: 'NO-CASH' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.products.count()).toBe(0);
    expect(await db.stockMovements.count()).toBe(0);
    expect((await db.auditLogs.toArray()).some((log) => log.action === 'product_created')).toBe(false);
  });
});

describe('déclinaisons', () => {
  it('crée un groupe de déclinaisons partageant le même groupId', async () => {
    const result = await saveProductBundle(admin, {
      name: 'Affiche couleur',
      description: 'Impression haute définition',
      category: 'Impression',
      unit: 'affiche',
      hasVariants: true,
      variants: [
        variant({ label: 'A2', sku: 'AFF-A2', price: 3000, minStock: 2, initialStock: 12 }),
        variant({ label: 'A3', sku: 'AFF-A3', price: 1500, minStock: 3, initialStock: 18 }),
        variant({ label: 'A4', sku: 'AFF-A4', price: 800, minStock: 3, initialStock: 0 }),
      ],
    });
    expect(result.products).toHaveLength(3);
    const groupIds = new Set(result.products.map((p) => p.groupId));
    expect(groupIds.size).toBe(1);
    expect(result.products[0].groupId).toBeTruthy();
    expect(result.products.map((p) => p.variantLabel)).toEqual(['A2', 'A3', 'A4']);
    expect(await db.stockMovements.count()).toBe(2);
  });

  it('refuse des libellés de déclinaison en double', async () => {
    await expect(
      saveProductBundle(admin, {
        name: 'Affiche',
        unit: 'affiche',
        hasVariants: true,
        variants: [variant({ label: 'A4', sku: 'A' }), variant({ label: 'a4', sku: 'B' })],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('modifie le groupe, ajoute une déclinaison et conserve le stock existant', async () => {
    const created = await saveProductBundle(admin, {
      name: 'Affiche couleur',
      unit: 'affiche',
      hasVariants: true,
      variants: [
        variant({ label: 'A2', sku: 'AFF-A2', price: 3000, minStock: 2, initialStock: 12 }),
        variant({ label: 'A3', sku: 'AFF-A3', price: 1500, minStock: 3, initialStock: 18 }),
      ],
    });
    const [a2, a3] = created.products;
    const updated = await saveProductBundle(admin, {
      id: a2.id,
      name: 'Affiche premium',
      description: 'Papier 250 g',
      unit: 'affiche',
      hasVariants: true,
      variants: [
        { id: a2.id, label: 'A2', sku: 'AFF-A2', price: 3500, minStock: 2, initialStock: 999 },
        { id: a3.id, label: 'A3', sku: 'AFF-A3', price: 1500, minStock: 3 },
        variant({ label: 'A1', sku: 'AFF-A1', price: 5500, minStock: 1, initialStock: 4 }),
      ],
    });
    expect(updated.products).toHaveLength(3);
    const newA2 = updated.products.find((p) => p.id === a2.id)!;
    const newA3 = updated.products.find((p) => p.id === a3.id)!;
    const newA1 = updated.products.find((p) => p.variantLabel === 'A1')!;
    expect(newA2).toMatchObject({ name: 'Affiche premium', price: 3500, stock: 12 });
    expect(newA3.stock).toBe(18);
    expect(newA1).toMatchObject({ groupId: a2.groupId, stock: 4, variantLabel: 'A1' });
    expect(await db.stockMovements.count()).toBe(3);
  });

  it('retire une déclinaison sans stock et refuse si son stock n’est pas nul', async () => {
    const created = await saveProductBundle(admin, {
      name: 'Affiche',
      unit: 'affiche',
      hasVariants: true,
      variants: [
        variant({ label: 'A2', sku: 'AFF-A2', price: 3000, initialStock: 5 }),
        variant({ label: 'A3', sku: 'AFF-A3', price: 1500, initialStock: 0 }),
      ],
    });
    const [a2, a3] = created.products;
    const base = {
      id: a2.id,
      name: 'Affiche',
      unit: 'affiche',
      hasVariants: true,
    };
    await expect(
      saveProductBundle(admin, { ...base, variants: [{ id: a3.id, label: 'A3', sku: 'AFF-A3', price: 1500, minStock: 2 }] }),
    ).rejects.toMatchObject({ code: 'STOCK_NOT_ZERO' });
    expect((await db.products.get(a2.id))?.active).toBe(true);
    expect((await db.products.get(a3.id))?.active).toBe(true);

    const updated = await saveProductBundle(admin, {
      ...base,
      variants: [{ id: a2.id, label: 'A2', sku: 'AFF-A2', price: 3000, minStock: 2 }],
    });
    expect(updated.archivedVariantIds).toEqual([a3.id]);
    expect((await db.products.get(a3.id))?.active).toBe(false);
    expect((await db.products.get(a2.id))?.active).toBe(true);
  });

  it('ne permet pas de changer le mode simple/déclinaisons après création', async () => {
    const simple = await addProduct(admin, {}, { sku: 'SIMPLE-1', initialStock: 0 });
    await expect(
      saveProductBundle(admin, {
        id: simple.id,
        name: simple.name,
        unit: simple.unit,
        hasVariants: true,
        variants: [{ id: simple.id, label: 'M', sku: 'SIMPLE-1', price: 1000, minStock: 2 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    const grouped = await saveProductBundle(admin, {
      name: 'T-shirt',
      unit: 'pièce',
      hasVariants: true,
      variants: [variant({ label: 'M', sku: 'TS-M' }), variant({ label: 'L', sku: 'TS-L' })],
    });
    await expect(
      saveProductBundle(admin, {
        id: grouped.products[0].id,
        name: 'T-shirt',
        unit: 'pièce',
        hasVariants: false,
        variants: [{ id: grouped.products[0].id, label: '', sku: 'TS-M', price: 1000, minStock: 2 }],
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });
});

describe('archivage et restauration', () => {
  it('refuse d’archiver un produit dont le stock n’est pas nul', async () => {
    const product = await addProduct(admin, {}, { sku: 'ARCH-1', initialStock: 3 });
    await expect(archiveProductBundle(admin, product.id)).rejects.toMatchObject({ code: 'STOCK_NOT_ZERO' });
    expect((await db.products.get(product.id))?.active).toBe(true);
  });

  it('archive un produit à stock nul puis le restaure', async () => {
    const product = await addProduct(admin, {}, { sku: 'ARCH-2', initialStock: 2 });
    await applyStockMovement(admin, { productId: product.id, type: 'adjustment', targetStock: 0, reason: 'Inventaire' });
    await archiveProductBundle(admin, product.id);
    expect((await db.products.get(product.id))?.active).toBe(false);
    await expect(archiveProductBundle(admin, product.id)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect((await getProductBundle(product.id)).root.active).toBe(false);

    const restored = await restoreProduct(admin, product.id);
    expect(restored.active).toBe(true);
    const logs = (await db.auditLogs.toArray()).map((log) => log.action);
    expect(logs).toContain('product_archived');
    expect(logs).toContain('product_restored');
  });

  it('archive tout un groupe seulement si toutes les déclinaisons sont à zéro', async () => {
    const created = await saveProductBundle(admin, {
      name: 'Affiche',
      unit: 'affiche',
      hasVariants: true,
      variants: [
        variant({ label: 'A2', sku: 'G-A2', initialStock: 2 }),
        variant({ label: 'A3', sku: 'G-A3', initialStock: 0 }),
      ],
    });
    const [a2, a3] = created.products;
    await expect(archiveProductBundle(admin, a2.id)).rejects.toMatchObject({ code: 'STOCK_NOT_ZERO' });
    await applyStockMovement(admin, { productId: a2.id, type: 'adjustment', targetStock: 0 });
    await archiveProductBundle(admin, a3.id);
    expect((await db.products.get(a2.id))?.active).toBe(false);
    expect((await db.products.get(a3.id))?.active).toBe(false);
  });

  it('refuse l’archivage par un caissier', async () => {
    const product = await addProduct(admin, {}, { sku: 'ARCH-3', initialStock: 0 });
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(archiveProductBundle(cashier, product.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('import CSV produits', () => {
  const csv = [
    'sku;nom;variante;description;categorie;unite;code_barres;prix_vente;prix_achat;stock;seuil_alerte;actif',
    'IMP-1;Clé plate 10;petite;Acier;Outillage;pièce;111222;1500;1000;12;3;oui',
    'IMP-2;Clé plate 10;grande;Acier;Outillage;pièce;111333;2500;1800;4;2;oui',
  ].join('\n');

  it('importe de nouveaux produits avec stock initial tracé', async () => {
    const result = await importProductsCsv(admin, csv);
    expect(result).toMatchObject({ created: 2, updated: 0 });
    expect(result.errors).toEqual([]);
    const products = await db.products.toArray();
    expect(products.map((p) => p.sku).sort()).toEqual(['IMP-1', 'IMP-2']);
    expect(products.find((p) => p.sku === 'IMP-1')).toMatchObject({ price: 1500, costPrice: 1000, stock: 12, minStock: 3, variantLabel: 'petite' });
    const movements = await db.stockMovements.toArray();
    expect(movements).toHaveLength(2);
    expect(movements.every((m) => m.type === 'adjustment' && m.reason === 'Stock initial')).toBe(true);
    expect((await db.auditLogs.toArray()).some((log) => log.action === 'products_imported')).toBe(true);
  });

  it('met à jour les produits existants sans jamais écraser leur stock', async () => {
    await importProductsCsv(admin, csv);
    const update = [
      'sku;nom;variante;description;categorie;unite;code_barres;prix_vente;prix_achat;stock;seuil_alerte;actif',
      'IMP-1;Clé plate 10 renforcée;petite;Nouvelle description;Outillage;pièce;111222;1800;1100;999;4;oui',
    ].join('\n');
    const result = await importProductsCsv(admin, update);
    expect(result).toMatchObject({ created: 0, updated: 1 });
    const product = (await db.products.toArray()).find((p) => p.sku === 'IMP-1')!;
    expect(product).toMatchObject({ name: 'Clé plate 10 renforcée', price: 1800, stock: 12, minStock: 4 });
    expect(await db.stockMovements.count()).toBe(2);
  });

  it('signale les lignes invalides et importe les lignes valides', async () => {
    const mixed = [
      'sku;nom;prix_vente;stock',
      'OK-1;Produit valide;1000;5',
      ';Sans SKU;1000;5',
      'BAD-1;Prix négatif;-5;2',
      'OK-1;Doublon;2000;2',
      'BAD-2;Sans nom;',
    ].join('\n');
    const result = await importProductsCsv(admin, mixed);
    expect(result.created).toBe(1);
    expect(result.errors).toHaveLength(4);
    expect(result.errors.map((e) => e.line)).toEqual([3, 4, 5, 6]);
    expect(await db.products.count()).toBe(1);
  });

  it('accepte un CSV virgule et les en-têtes anglais simples', async () => {
    const text = 'sku,name,price,stock,min_stock,unit\nEN-1,Article anglais,1000,3,1,pièce';
    const result = await importProductsCsv(admin, text);
    expect(result).toMatchObject({ created: 1, errors: [] });
    const product = (await db.products.toArray())[0];
    expect(product).toMatchObject({ name: 'Article anglais', price: 1000, stock: 3, minStock: 1 });
  });

  it('refuse un import par un caissier', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(importProductsCsv(cashier, csv)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.products.count()).toBe(0);
  });
});
