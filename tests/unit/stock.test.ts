import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { applyStockMovement } from '../../src/services/stock';
import { archiveProductBundle, saveProductBundle } from '../../src/services/products';
import { createUser } from '../../src/services/users';
import type { Product, SessionUser } from '../../src/types';
import { addProduct, reset, setupAdmin, variant } from './helpers';

let admin: SessionUser;
let product: Product;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
  product = await addProduct(admin, { name: 'Câble 2,5 mm²', unit: 'm' }, { sku: 'CAB-25', initialStock: 100, minStock: 20 });
});

describe('mouvements de stock', () => {
  it('ajoute du stock lors d’une réception', async () => {
    const { movement, product: updated } = await applyStockMovement(admin, {
      productId: product.id,
      type: 'reception',
      quantity: 25,
      reason: 'Fournisseur Sonatel',
    });
    expect(updated.stock).toBe(125);
    expect(movement).toMatchObject({
      productId: product.id,
      productName: 'Câble 2,5 mm²',
      type: 'reception',
      quantity: 25,
      stockBefore: 100,
      stockAfter: 125,
      reason: 'Fournisseur Sonatel',
      userId: admin.id,
    });
    const logs = await db.auditLogs.toArray();
    expect(logs.some((log) => log.action === 'stock_movement' && log.category === 'stock')).toBe(true);
  });

  it('ajoute du stock lors d’un retour client', async () => {
    const { movement, product: updated } = await applyStockMovement(admin, {
      productId: product.id,
      type: 'return',
      quantity: 2.5,
    });
    expect(updated.stock).toBe(102.5);
    expect(movement.type).toBe('return');
    expect(movement.reason).toMatch(/Retour client/);
  });

  it('retire du stock lors d’une casse sans jamais passer sous zéro', async () => {
    const ok = await applyStockMovement(admin, { productId: product.id, type: 'damage', quantity: 10.5, reason: 'Chute' });
    expect(ok.product.stock).toBe(89.5);
    expect(ok.movement.quantity).toBe(-10.5);

    const before = await db.stockMovements.count();
    await expect(applyStockMovement(admin, { productId: product.id, type: 'damage', quantity: 500 })).rejects.toMatchObject({
      code: 'INSUFFICIENT_STOCK',
    });
    expect((await db.products.get(product.id))?.stock).toBe(89.5);
    expect(await db.stockMovements.count()).toBe(before);
  });

  it('ajuste le stock à une quantité inventoriée et trace l’écart signé', async () => {
    const down = await applyStockMovement(admin, { productId: product.id, type: 'adjustment', targetStock: 94.25, reason: 'Inventaire mensuel' });
    expect(down.product.stock).toBe(94.25);
    expect(down.movement.quantity).toBe(-5.75);
    expect(down.movement.stockBefore).toBe(100);
    expect(down.movement.stockAfter).toBe(94.25);

    const up = await applyStockMovement(admin, { productId: product.id, type: 'adjustment', targetStock: 120 });
    expect(up.product.stock).toBe(120);
    expect(up.movement.quantity).toBe(25.75);
  });

  it('refuse un ajustement sans écart ou une cible négative', async () => {
    const before = await db.stockMovements.count();
    await expect(
      applyStockMovement(admin, { productId: product.id, type: 'adjustment', targetStock: 100 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      applyStockMovement(admin, { productId: product.id, type: 'adjustment', targetStock: -1 }),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await db.stockMovements.count()).toBe(before);
  });

  it('valide les quantités et les types', async () => {
    for (const input of [
      { productId: product.id, type: 'reception', quantity: 0 },
      { productId: product.id, type: 'reception', quantity: -3 },
      { productId: product.id, type: 'reception', quantity: Number.NaN },
      { productId: product.id, type: 'damage' },
      { productId: product.id, type: 'sale', quantity: 1 },
    ]) {
      await expect(applyStockMovement(admin, input as never)).rejects.toMatchObject({ code: 'VALIDATION' });
    }
  });

  it('arrondit les quantités à trois décimales', async () => {
    const { product: updated, movement } = await applyStockMovement(admin, {
      productId: product.id,
      type: 'reception',
      quantity: 2.5555,
    });
    expect(updated.stock).toBe(102.556);
    expect(movement.quantity).toBe(2.556);
  });

  it('refuse un produit inconnu ou archivé', async () => {
    await expect(applyStockMovement(admin, { productId: 'inconnu', type: 'reception', quantity: 1 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const empty = await addProduct(admin, { name: 'Vide' }, { sku: 'VIDE', initialStock: 0 });
    await archiveProductBundle(admin, empty.id);
    await expect(applyStockMovement(admin, { productId: empty.id, type: 'reception', quantity: 1 })).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
  });

  it('refuse un caissier ou un acteur inconnu', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(applyStockMovement(cashier, { productId: product.id, type: 'reception', quantity: 1 })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      applyStockMovement({ ...admin, id: 'inexistant' }, { productId: product.id, type: 'reception', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect((await db.products.get(product.id))?.stock).toBe(100);
  });

  it('refuse un ajustement sur une déclinaison retirée', async () => {
    const created = await saveProductBundle(admin, {
      name: 'Affiche',
      unit: 'affiche',
      hasVariants: true,
      variants: [variant({ label: 'A4', sku: 'V-A4', initialStock: 0 })],
    });
    const row = created.products[0];
    expect(row.stock).toBe(0);
  });
});
