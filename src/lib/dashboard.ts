import type { Product, Sale } from '../types';
import { addDays, formatDayMonth, formatWeekdayShort, startOfDay } from './dates';
import { roundQty } from './money';

export interface DailyPoint {
  dayStart: number;
  weekday: string;
  dayLabel: string;
  total: number;
  count: number;
  isToday: boolean;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function buildDailySeries(sales: Sale[], days: number, now: number): DailyPoint[] {
  const today = startOfDay(now);
  const first = startOfDay(addDays(today, -(days - 1)));
  const points: DailyPoint[] = [];
  for (let i = 0; i < days; i++) {
    const dayStart = addDays(first, i);
    const next = addDays(dayStart, 1);
    const daySales = sales.filter((sale) => sale.createdAt >= dayStart && sale.createdAt < next);
    points.push({
      dayStart,
      weekday: formatWeekdayShort(dayStart),
      dayLabel: formatDayMonth(dayStart),
      total: round2(daySales.reduce((sum, sale) => sum + sale.total, 0)),
      count: daySales.length,
      isToday: dayStart === today,
    });
  }
  return points;
}

export interface SalesSummary {
  total: number;
  count: number;
  average: number;
  items: number;
}

export function sumSales(sales: Sale[]): SalesSummary {
  const total = round2(sales.reduce((sum, sale) => sum + sale.total, 0));
  const count = sales.length;
  const items = roundQty(sales.reduce((sum, sale) => sum + sale.items.reduce((qty, item) => qty + item.quantity, 0), 0));
  return { total, count, average: count > 0 ? round2(total / count) : 0, items };
}

export function salesInRange(sales: Sale[], from: number, to: number): Sale[] {
  return sales.filter((sale) => sale.createdAt >= from && sale.createdAt <= to);
}

export interface TopProduct {
  productId: string;
  name: string;
  variantLabel?: string;
  quantity: number;
  revenue: number;
}

export function topProducts(sales: Sale[], limit = 5): TopProduct[] {
  const map = new Map<string, TopProduct>();
  for (const sale of sales) {
    for (const item of sale.items) {
      const current = map.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        variantLabel: item.variantLabel,
        quantity: 0,
        revenue: 0,
      };
      current.quantity = roundQty(current.quantity + item.quantity);
      current.revenue = round2(current.revenue + item.lineTotal);
      map.set(item.productId, current);
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue || b.quantity - a.quantity || a.name.localeCompare(b.name, 'fr'))
    .slice(0, limit);
}

export function lowStockProducts(products: Product[]): Product[] {
  return products
    .filter((product) => product.active && product.stock <= product.minStock + 1e-9)
    .sort((a, b) => {
      const aOut = a.stock <= 0 ? 0 : 1;
      const bOut = b.stock <= 0 ? 0 : 1;
      if (aOut !== bOut) return aOut - bOut;
      const aRatio = a.minStock > 0 ? a.stock / a.minStock : 0;
      const bRatio = b.minStock > 0 ? b.stock / b.minStock : 0;
      if (aRatio !== bRatio) return aRatio - bRatio;
      return a.name.localeCompare(b.name, 'fr');
    });
}

export function productDisplayName(product: Pick<Product, 'name' | 'variantLabel'>): string {
  return product.variantLabel ? `${product.name} — ${product.variantLabel}` : product.name;
}
