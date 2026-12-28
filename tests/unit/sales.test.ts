import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { createSale } from '../../src/services/sales';
import { createCustomer, setCustomerActive } from '../../src/services/customers';
import { archiveProductBundle, saveProductBundle } from '../../src/services/products';
import { updateSettings } from '../../src/services/settings';
import { createUser, updateUser } from '../../src/services/users';
import type { Product, SessionUser } from '../../src/types';
import { addProduct, reset, setupAdmin, variant } from './helpers';

let admin: SessionUser;
const now = new Date(2026, 11, 27, 10, 0, 0).getTime();

async function makeProduct(name: string, sku: string, price: number, stock: number, minStock = 2, unit = 'pièce'): Promise<Product> {
  return addProduct(admin, { name, unit }, { sku, price, initialStock: stock, minStock });
}

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
});

describe('vente atomique et stock', () => {
  it('enregistre la vente, décrémente le stock et crée les mouvements', async () => {
    const ramette = await makeProduct('Ramette papier A4', 'PAP-A4', 3500, 24, 6);
    const marteau = await makeProduct('Marteau charpentier', 'OUT-MAR', 6500, 4, 4);
    const result = await createSale(
      admin,
      {
        items: [
          { productId: ramette.id, quantity: 2 },
          { productId: marteau.id, quantity: 1 },
        ],
        paymentMethod: 'cash',
        amountPaid: 15000,
      },
      { now },
    );

    const sale = result.sale;
    expect(sale.receiptNumber).toBe('V-20261227-0001');
    expect(sale.createdAt).toBe(now);
    expect(sale.items).toHaveLength(2);
    expect(sale.items[0]).toMatchObject({
      productId: ramette.id,
      name: 'Ramette papier A4',
      sku: 'PAP-A4',
      quantity: 2,
      unitPrice: 3500,
      lineTotal: 7000,
      lineDiscountType: null,
    });
    expect(sale).toMatchObject({ subtotal: 13500, total: 13500, amountPaid: 15000, changeGiven: 1500, paymentMethod: 'cash' });
    expect(sale.userId).toBe(admin.id);

    expect((await db.products.get(ramette.id))?.stock).toBe(22);
    expect((await db.products.get(marteau.id))?.stock).toBe(3);
    expect(result.lowStockAlerts.map((p) => p.id)).toEqual([marteau.id]);
    expect(result.lowStockAlerts[0].stock).toBe(3);

    const movements = await db.stockMovements.where('type').equals('sale').toArray();
    expect(movements).toHaveLength(2);
    expect(movements.find((m) => m.productId === ramette.id)).toMatchObject({
      quantity: -2,
      stockBefore: 24,
      stockAfter: 22,
      referenceId: sale.id,
      reason: 'Vente V-20261227-0001',
    });
    const logs = await db.auditLogs.toArray();
    expect(logs.some((log) => log.action === 'sale_created' && log.entityId === sale.id && log.category === 'sales')).toBe(true);
  });

  it('numérote les reçus par jour et par préfixe', async () => {
    const product = await makeProduct('Article', 'ART-1', 1000, 20);
    const input = { items: [{ productId: product.id, quantity: 1 }], paymentMethod: 'cash' as const, amountPaid: 1000 };
    const first = await createSale(admin, input, { now });
    const second = await createSale(admin, input, { now: now + 3600_000 });
    const nextDay = await createSale(admin, input, { now: now + 86_400_000 });
    expect(first.sale.receiptNumber).toBe('V-20261227-0001');
    expect(second.sale.receiptNumber).toBe('V-20261227-0002');
    expect(nextDay.sale.receiptNumber).toBe('V-20261228-0001');
    await updateSettings(admin, { receiptPrefix: 'tk' });
    const prefixed = await createSale(admin, input, { now: now + 86_400_000 + 3600_000 });
    expect(prefixed.sale.receiptNumber).toBe('TK-20261228-0001');
  });

  it('ne laisse aucune écriture partielle si un article manque de stock', async () => {
    const a = await makeProduct('Produit A', 'A', 1000, 5);
    const b = await makeProduct('Produit B', 'B', 1000, 1);
    const logsBefore = await db.auditLogs.count();
    await expect(
      createSale(
        admin,
        {
          items: [
            { productId: a.id, quantity: 2 },
            { productId: b.id, quantity: 3 },
          ],
          paymentMethod: 'cash',
          amountPaid: 5000,
        },
        { now },
      ),
    ).rejects.toMatchObject({ code: 'INSUFFICIENT_STOCK' });

    expect((await db.products.get(a.id))?.stock).toBe(5);
    expect((await db.products.get(b.id))?.stock).toBe(1);
    expect(await db.sales.count()).toBe(0);
    expect(await db.stockMovements.where('type').equals('sale').count()).toBe(0);
    expect(await db.counters.count()).toBe(0);
    expect(await db.auditLogs.count()).toBe(logsBefore);
  });

  it('refuse un article inconnu ou archivé', async () => {
    const base = { paymentMethod: 'cash' as const, amountPaid: 1000 };
    await expect(createSale(admin, { ...base, items: [{ productId: 'inconnu', quantity: 1 }] }, { now })).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
    const archived = await makeProduct('Archivé', 'ARCH', 1000, 0);
    await archiveProductBundle(admin, archived.id);
    await expect(createSale(admin, { ...base, items: [{ productId: archived.id, quantity: 1 }] }, { now })).rejects.toMatchObject({
      code: 'PRODUCT_UNAVAILABLE',
    });
  });

  it('gère les quantités décimales', async () => {
    const cable = await makeProduct('Câble 2,5 mm²', 'CAB-25', 400, 10.5, 2, 'm');
    const result = await createSale(
      admin,
      { items: [{ productId: cable.id, quantity: 2.25 }], paymentMethod: 'cash', amountPaid: 900 },
      { now },
    );
    expect(result.sale.total).toBe(900);
    expect(result.sale.items[0].quantity).toBe(2.25);
    expect((await db.products.get(cable.id))?.stock).toBe(8.25);
  });

  it('refuse les paniers et quantités invalides', async () => {
    const product = await makeProduct('Article', 'ART-2', 1000, 10);
    const base = { paymentMethod: 'cash' as const, amountPaid: 5000 };
    const invalidInputs = [
      { ...base, items: [] },
      { ...base, items: [{ productId: product.id, quantity: 0 }] },
      { ...base, items: [{ productId: product.id, quantity: -1 }] },
      { ...base, items: [{ productId: product.id, quantity: Number.NaN }] },
      { ...base, items: [{ productId: product.id, quantity: 11 }] },
      {
        ...base,
        items: [
          { productId: product.id, quantity: 2 },
          { productId: product.id, quantity: 3 },
        ],
      },
    ];
    for (const input of invalidInputs) {
      await expect(createSale(admin, input, { now })).rejects.toBeTruthy();
    }
    expect(await db.sales.count()).toBe(0);
    expect((await db.products.get(product.id))?.stock).toBe(10);
  });
});

describe('prix, remises et paiement', () => {
  it('recalcule les totaux à partir des prix en base et applique les remises', async () => {
    const ramette = await makeProduct('Ramette', 'PAP', 3500, 10);
    const marteau = await makeProduct('Marteau', 'MAR', 6500, 5);
    const result = await createSale(
      admin,
      {
        items: [
          { productId: ramette.id, quantity: 2, lineDiscountType: 'percent', lineDiscountValue: 10, unitPrice: 1 } as never,
          { productId: marteau.id, quantity: 1 },
        ],
        globalDiscountType: 'amount',
        globalDiscountValue: 1000,
        paymentMethod: 'cash',
        amountPaid: 12000,
        note: 'Client pressé',
      },
      { now },
    );
    const sale = result.sale;
    expect(sale.items[0]).toMatchObject({
      unitPrice: 3500,
      lineDiscountType: 'percent',
      lineDiscountValue: 10,
      lineDiscountAmount: 700,
      lineTotal: 6300,
    });
    expect(sale).toMatchObject({
      subtotal: 12800,
      discountType: 'amount',
      discountValue: 1000,
      discountAmount: 1000,
      total: 11800,
      amountPaid: 12000,
      changeGiven: 200,
      note: 'Client pressé',
    });
    expect((await db.products.get(ramette.id))?.stock).toBe(8);
  });

  it('applique une remise globale en pourcentage', async () => {
    const product = await makeProduct('Article', 'ART-P', 2500, 10);
    const result = await createSale(
      admin,
      {
        items: [{ productId: product.id, quantity: 2 }],
        globalDiscountType: 'percent',
        globalDiscountValue: 15,
        paymentMethod: 'card',
      },
      { now },
    );
    expect(result.sale).toMatchObject({ subtotal: 5000, discountAmount: 750, total: 4250, amountPaid: 4250, changeGiven: 0 });
  });

  it('refuse les remises hors bornes sans rien modifier', async () => {
    const product = await makeProduct('Article', 'ART-R', 1000, 10);
    const base = { items: [{ productId: product.id, quantity: 2 }], paymentMethod: 'cash' as const, amountPaid: 5000 };
    const invalid = [
      { ...base, globalDiscountType: 'percent' as const, globalDiscountValue: 101 },
      { ...base, globalDiscountType: 'percent' as const, globalDiscountValue: -1 },
      { ...base, globalDiscountType: 'amount' as const, globalDiscountValue: 2001 },
      { ...base, globalDiscountType: 'amount' as const, globalDiscountValue: -10 },
      { ...base, globalDiscountType: 'autre' as never, globalDiscountValue: 10 },
      { ...base, items: [{ productId: product.id, quantity: 2, lineDiscountType: 'amount' as const, lineDiscountValue: 2001 }] },
      { ...base, items: [{ productId: product.id, quantity: 2, lineDiscountType: 'percent' as const, lineDiscountValue: 150 }] },
    ];
    for (const input of invalid) {
      await expect(createSale(admin, input, { now })).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    expect(await db.sales.count()).toBe(0);
    expect((await db.products.get(product.id))?.stock).toBe(10);
  });

  it('accepte une vente à zéro après remise totale', async () => {
    const product = await makeProduct('Offert', 'OFFERT', 1000, 5);
    const result = await createSale(
      admin,
      {
        items: [{ productId: product.id, quantity: 1 }],
        globalDiscountType: 'percent',
        globalDiscountValue: 100,
        paymentMethod: 'cash',
        amountPaid: 0,
      },
      { now },
    );
    expect(result.sale.total).toBe(0);
    expect(result.sale.changeGiven).toBe(0);
    expect((await db.products.get(product.id))?.stock).toBe(4);
  });

  it('refuse un paiement espèces insuffisant ou absent', async () => {
    const product = await makeProduct('Article', 'ART-C', 3500, 5);
    const items = [{ productId: product.id, quantity: 1 }];
    await expect(createSale(admin, { items, paymentMethod: 'cash', amountPaid: 2000 }, { now })).rejects.toMatchObject({
      code: 'INSUFFICIENT_PAYMENT',
    });
    await expect(createSale(admin, { items, paymentMethod: 'cash' }, { now })).rejects.toMatchObject({
      code: 'INSUFFICIENT_PAYMENT',
    });
    await expect(createSale(admin, { items, paymentMethod: 'cash', amountPaid: Number.NaN }, { now })).rejects.toMatchObject({
      code: 'INSUFFICIENT_PAYMENT',
    });
    await expect(createSale(admin, { items, paymentMethod: 'bitcoin' as never, amountPaid: 3500 }, { now })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(await db.sales.count()).toBe(0);
    expect((await db.products.get(product.id))?.stock).toBe(5);
  });

  it('considère les paiements non espèces comme exacts', async () => {
    const product = await makeProduct('Article', 'ART-M', 3500, 5);
    for (const method of ['card', 'mobile', 'other'] as const) {
      const result = await createSale(
        admin,
        { items: [{ productId: product.id, quantity: 1 }], paymentMethod: method, amountPaid: 999999 },
        { now },
      );
      expect(result.sale).toMatchObject({ total: 3500, amountPaid: 3500, changeGiven: 0, paymentMethod: method });
    }
  });
});

describe('clients, fidélité et rôles', () => {
  it('cumule les points et le total dépensé du client dans la même transaction', async () => {
    const product = await makeProduct('Article', 'ART-F', 3500, 20);
    const customer = await createCustomer(admin, { name: 'Awa Diallo', phone: '+221 77 123 45 67' });
    const first = await createSale(
      admin,
      {
        items: [{ productId: product.id, quantity: 3 }],
        customerId: customer.id,
        paymentMethod: 'cash',
        amountPaid: 11000,
      },
      { now },
    );
    expect(first.sale.pointsEarned).toBe(10);
    expect(first.sale.customerName).toBe('Awa Diallo');
    expect(first.customer).toMatchObject({ loyaltyPoints: 10, totalSpent: 10500, visitCount: 1, lastVisitAt: now });

    const later = now + 86_400_000;
    const second = await createSale(
      admin,
      { items: [{ productId: product.id, quantity: 1 }], customerId: customer.id, paymentMethod: 'card' },
      { now: later },
    );
    expect(second.sale.pointsEarned).toBe(3);
    expect((await db.customers.get(customer.id))!).toMatchObject({
      loyaltyPoints: 13,
      totalSpent: 14000,
      visitCount: 2,
      lastVisitAt: later,
    });
  });

  it('désactive les points si la fidélité est désactivée', async () => {
    const product = await makeProduct('Article', 'ART-F2', 3500, 20);
    const customer = await createCustomer(admin, { name: 'Client' });
    await updateSettings(admin, { loyaltyEnabled: false });
    const result = await createSale(
      admin,
      { items: [{ productId: product.id, quantity: 2 }], customerId: customer.id, paymentMethod: 'cash', amountPaid: 7000 },
      { now },
    );
    expect(result.sale.pointsEarned).toBe(0);
    expect((await db.customers.get(customer.id))?.loyaltyPoints).toBe(0);
  });

  it('refuse un client inconnu ou archivé', async () => {
    const product = await makeProduct('Article', 'ART-F3', 3500, 20);
    const items = [{ productId: product.id, quantity: 1 }];
    await expect(
      createSale(admin, { items, customerId: 'inconnu', paymentMethod: 'cash', amountPaid: 3500 }, { now }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });
    const customer = await createCustomer(admin, { name: 'Ancien client' });
    await setCustomerActive(admin, customer.id, false);
    await expect(
      createSale(admin, { items, customerId: customer.id, paymentMethod: 'cash', amountPaid: 3500 }, { now }),
    ).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' });
    expect((await db.products.get(product.id))?.stock).toBe(20);
  });

  it('autorise un caissier actif à vendre et refuse un caissier désactivé', async () => {
    const product = await makeProduct('Article', 'ART-U', 2000, 10);
    const cashier = await createUser(admin, { name: 'Moussa Caissier', username: 'moussa', role: 'cashier', password: 'secret123' });
    const input = { items: [{ productId: product.id, quantity: 1 }], paymentMethod: 'cash' as const, amountPaid: 2000 };
    const result = await createSale(cashier, input, { now });
    expect(result.sale.userId).toBe(cashier.id);
    expect(result.sale.userName).toBe('Moussa Caissier');
    const saleMovement = (await db.stockMovements.where('type').equals('sale').toArray())[0];
    expect(saleMovement.userName).toBe('Moussa Caissier');
    const saleLog = (await db.auditLogs.toArray()).find((log) => log.action === 'sale_created')!;
    expect(saleLog.userRole).toBe('cashier');

    await updateUser(admin, cashier.id, { active: false });
    await expect(createSale(cashier, input, { now })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(createSale({ ...admin, id: 'inconnu' }, input, { now })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('signale les produits qui atteignent ou passent sous le seuil', async () => {
    const seuil = await makeProduct('Produit seuil', 'SEUIL', 1000, 6, 5);
    const tranquille = await makeProduct('Produit tranquille', 'TRANQ', 1000, 10, 5);
    const first = await createSale(
      admin,
      {
        items: [
          { productId: seuil.id, quantity: 1 },
          { productId: tranquille.id, quantity: 1 },
        ],
        paymentMethod: 'cash',
        amountPaid: 2000,
      },
      { now },
    );
    expect(first.lowStockAlerts.map((p) => p.id)).toEqual([seuil.id]);
    expect(first.lowStockAlerts[0].stock).toBe(5);
    expect(first.lowStockAlerts[0].minStock).toBe(5);
  });

  it('refuse une vente si un produit est retiré du catalogue entre-temps', async () => {
    const created = await saveProductBundle(admin, {
      name: 'Affiche',
      unit: 'affiche',
      hasVariants: true,
      variants: [variant({ label: 'A4', sku: 'AFF-4', initialStock: 0 })],
    });
    const row = created.products[0];
    await archiveProductBundle(admin, row.id);
    await expect(
      createSale(admin, { items: [{ productId: row.id, quantity: 1 }], paymentMethod: 'cash', amountPaid: 0 }, { now }),
    ).rejects.toMatchObject({ code: 'PRODUCT_UNAVAILABLE' });
  });
});
