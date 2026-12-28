import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/db/db';
import { seedDemoData } from '../../src/db/seed';
import { reset, setupAdmin } from './helpers';

const DAY = 24 * 3_600_000;

describe('seedDemoData', () => {
  beforeEach(async () => {
    await reset();
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  for (const [label, moment] of [
    ['juste après minuit', new Date(2026, 11, 28, 0, 12, 0).getTime()],
    ['en milieu de matinée', new Date(2026, 11, 28, 10, 30, 0).getTime()],
    ['en fin de journée', new Date(2026, 11, 28, 23, 52, 0).getTime()],
  ] as const) {
    it(`crée 5 ventes dont 3 aujourd'hui, toutes datées du présent ou du passé (${label})`, async () => {
      vi.setSystemTime(moment);
      const { actor } = await setupAdmin();
      await seedDemoData(actor);

      const todayStart = new Date(moment);
      todayStart.setHours(0, 0, 0, 0);

      const sales = await db.sales.orderBy('createdAt').toArray();
      expect(sales).toHaveLength(5);
      expect(sales.reduce((sum, sale) => sum + sale.total, 0)).toBe(48_600);

      const today = sales.filter((sale) => sale.createdAt >= todayStart.getTime());
      expect(today).toHaveLength(3);
      expect(today.reduce((sum, sale) => sum + sale.total, 0)).toBe(28_600);

      // Aucune vente dans le futur (le graphique et le KPI « Ventes du jour » restent justes).
      for (const sale of sales) {
        expect(sale.createdAt).toBeLessThanOrEqual(moment);
        expect(sale.createdAt).toBeGreaterThanOrEqual(todayStart.getTime() - DAY);
      }

      // Les numéros de reçu suivent l'ordre chronologique des ventes.
      const sortedNumbers = sales.map((sale) => sale.receiptNumber);
      expect([...sortedNumbers].sort()).toEqual(sortedNumbers);

      const movements = await db.stockMovements.toArray();
      expect(movements).toHaveLength(18);
      for (const movement of movements) {
        expect(movement.createdAt).toBeLessThanOrEqual(moment);
      }

      const activeProducts = (await db.products.toArray()).filter((product) => product.active);
      expect(activeProducts).toHaveLength(10);
      expect(await db.customers.count()).toBe(3);
    });
  }
});
