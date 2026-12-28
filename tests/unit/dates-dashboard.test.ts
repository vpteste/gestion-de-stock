import { describe, expect, it } from 'vitest';
import { addDays, formatBackupAge, startOfDay } from '../../src/lib/dates';
import { buildDailySeries, lowStockProducts, sumSales, topProducts } from '../../src/lib/dashboard';
import type { Product, Sale, SaleItem } from '../../src/types';

const now = new Date(2026, 11, 27, 15, 30, 0).getTime();

function sale(partial: Partial<Sale> & Pick<Sale, 'id' | 'createdAt' | 'total'>): Sale {
  const items: SaleItem[] = partial.items ?? [
    {
      productId: 'p1',
      name: 'Produit',
      sku: 'SKU',
      unit: 'pièce',
      quantity: 1,
      unitPrice: partial.total,
      lineDiscountType: null,
      lineDiscountValue: 0,
      lineDiscountAmount: 0,
      lineTotal: partial.total,
    },
  ];
  return {
    receiptNumber: `V-${partial.id}`,
    userId: 'u1',
    userName: 'Admin',
    items,
    subtotal: partial.total,
    discountType: null,
    discountValue: 0,
    discountAmount: 0,
    paymentMethod: 'cash',
    amountPaid: partial.total,
    changeGiven: 0,
    pointsEarned: 0,
    ...partial,
  };
}

function product(partial: Partial<Product> & Pick<Product, 'id' | 'name' | 'stock' | 'minStock'>): Product {
  return {
    description: '',
    sku: partial.id.toUpperCase(),
    unit: 'pièce',
    price: 1000,
    active: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

describe('dates', () => {
  it('borne les journées en heure locale et ajoute des jours calendaires', () => {
    const start = startOfDay(now);
    const d = new Date(start);
    expect([d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()]).toEqual([0, 0, 0, 0]);
    const next = addDays(start, 1);
    expect(new Date(next).getDate()).toBe(28);
  });

  it('décrit l’âge d’une sauvegarde', () => {
    expect(formatBackupAge(undefined, now)).toMatch(/Jamais/);
    expect(formatBackupAge(startOfDay(now) + 3600_000, now)).toMatch(/Aujourd’hui|Aujourd'hui/);
    expect(formatBackupAge(addDays(startOfDay(now), -2), now)).toMatch(/2 jours/);
    expect(formatBackupAge(addDays(startOfDay(now), -12), now)).toMatch(/12 jours/);
  });
});

describe('tableau de bord', () => {
  it('construit une série de 7 jours qui se termine aujourd’hui', () => {
    const sales = [
      sale({ id: 'today-1', createdAt: now - 3600_000, total: 5000 }),
      sale({ id: 'today-2', createdAt: now - 7200_000, total: 2500 }),
      sale({ id: 'yesterday', createdAt: now - 86400_000, total: 7000 }),
      sale({ id: 'old', createdAt: now - 9 * 86400_000, total: 99000 }),
    ];
    const series = buildDailySeries(sales, 7, now);
    expect(series).toHaveLength(7);
    expect(series[6].isToday).toBe(true);
    expect(series[6].total).toBe(7500);
    expect(series[6].count).toBe(2);
    expect(series[5].total).toBe(7000);
    expect(series.reduce((acc, point) => acc + point.total, 0)).toBe(14500);
  });

  it('agrège total, nombre de ventes, articles et panier moyen', () => {
    const sales = [
      sale({
        id: 'a',
        createdAt: now,
        total: 8000,
        items: [
          {
            productId: 'p1',
            name: 'A',
            sku: 'A',
            unit: 'pièce',
            quantity: 2,
            unitPrice: 3000,
            lineDiscountType: null,
            lineDiscountValue: 0,
            lineDiscountAmount: 0,
            lineTotal: 6000,
          },
          {
            productId: 'p2',
            name: 'B',
            sku: 'B',
            unit: 'pièce',
            quantity: 1,
            unitPrice: 2000,
            lineDiscountType: null,
            lineDiscountValue: 0,
            lineDiscountAmount: 0,
            lineTotal: 2000,
          },
        ],
      }),
      sale({ id: 'b', createdAt: now, total: 2000 }),
    ];
    const result = sumSales(sales);
    expect(result.total).toBe(10000);
    expect(result.count).toBe(2);
    expect(result.average).toBe(5000);
    expect(result.items).toBe(4);
    expect(sumSales([])).toEqual({ total: 0, count: 0, average: 0, items: 0 });
  });

  it('classe les meilleures ventes par chiffre d’affaires', () => {
    const sales = [
      sale({
        id: 'a',
        createdAt: now,
        total: 9000,
        items: [
          {
            productId: 'p1',
            name: 'Ramette',
            sku: 'R',
            unit: 'rame',
            quantity: 2,
            unitPrice: 3500,
            lineDiscountType: null,
            lineDiscountValue: 0,
            lineDiscountAmount: 0,
            lineTotal: 7000,
          },
          {
            productId: 'p2',
            name: 'Sac',
            sku: 'S',
            unit: 'pièce',
            quantity: 10,
            unitPrice: 200,
            lineDiscountType: null,
            lineDiscountValue: 0,
            lineDiscountAmount: 0,
            lineTotal: 2000,
          },
        ],
      }),
      sale({
        id: 'b',
        createdAt: now,
        total: 6500,
        items: [
          {
            productId: 'p3',
            name: 'Marteau',
            sku: 'M',
            unit: 'pièce',
            quantity: 1,
            unitPrice: 6500,
            lineDiscountType: null,
            lineDiscountValue: 0,
            lineDiscountAmount: 0,
            lineTotal: 6500,
          },
        ],
      }),
    ];
    const top = topProducts(sales, 2);
    expect(top.map((t) => t.productId)).toEqual(['p1', 'p3']);
    expect(top[0]).toMatchObject({ quantity: 2, revenue: 7000 });
  });

  it('trie les alertes stock : ruptures, puis ratio stock/seuil croissant', () => {
    const products = [
      product({ id: 'ok', name: 'OK', stock: 10, minStock: 2 }),
      product({ id: 'low', name: 'Low', stock: 3, minStock: 5 }),
      product({ id: 'edge', name: 'Edge', stock: 5, minStock: 5 }),
      product({ id: 'out', name: 'Out', stock: 0, minStock: 3 }),
      product({ id: 'archived', name: 'Archivé', stock: 0, minStock: 2, active: false }),
    ];
    expect(lowStockProducts(products).map((p) => p.id)).toEqual(['out', 'low', 'edge']);
  });
});
