import type { DiscountType, PricedCartLine, Product } from '../types';

const ZERO_DECIMAL_CURRENCIES = new Set(['XOF', 'XAF', 'GNF', 'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'PYG', 'RWF', 'UGX', 'KMF', 'DJF']);
const THREE_DECIMAL_CURRENCIES = new Set(['TND', 'KWD', 'BHD', 'OMR', 'JOD', 'LYD']);

export function getCurrencyDecimals(currency: string): number {
  const code = currency.toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** decimals;
  return (Math.sign(value) * Math.round((Math.abs(value) + Number.EPSILON) * factor)) / factor;
}

export function roundMoney(value: number, currency = 'XOF'): number {
  return roundTo(value, getCurrencyDecimals(currency));
}

export function roundQty(value: number): number {
  return roundTo(value, 3);
}

export function parseNumberInput(input: string | number): number {
  if (typeof input === 'number') return Number.isFinite(input) ? input : Number.NaN;
  const cleaned = input.trim().replace(/[\s\u00a0\u202f']/g, '').replace(',', '.');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return Number.NaN;
  return Number(cleaned);
}

export function formatMoney(value: number, currency = 'XOF'): string {
  if (!Number.isFinite(value)) return '—';
  const decimals = getCurrencyDecimals(currency);
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  } catch {
    return `${formatQuantity(value)} ${currency}`;
  }
}

/** Montant masqué : des puces suivies du symbole de la devise (ex. « •••• F CFA »). */
export function formatMaskedMoney(currency = 'XOF'): string {
  const currencyPart = formatMoney(0, currency)
    .replace(/[\d.,\u2212-]/g, '')
    .replace(/[\u00a0\u202f]/g, ' ')
    .trim();
  return currencyPart === '' ? '••••' : `•••• ${currencyPart}`;
}

/** Variante sans espaces insécables, pour les générateurs PDF (polices WinAnsi). */
export function formatMoneyPdf(value: number, currency = 'XOF'): string {
  return formatMoney(value, currency).replace(/[\u00a0\u202f\u2011]/g, ' ');
}

export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(value);
}

function clampDiscount(type: DiscountType | null | undefined, value: number | undefined, base: number): { type: DiscountType | null; value: number; amount: number } {
  const safeBase = Math.max(0, base);
  if (!type) return { type: null, value: 0, amount: 0 };
  const raw = Number.isFinite(value) ? (value as number) : 0;
  if (type === 'percent') {
    const clamped = Math.min(100, Math.max(0, raw));
    return { type, value: clamped, amount: roundTo((safeBase * clamped) / 100, 3) };
  }
  const clamped = Math.min(safeBase, Math.max(0, raw));
  return { type: 'amount', value: clamped, amount: clamped };
}

export interface LineTotal {
  lineSubtotal: number;
  lineDiscountType: DiscountType | null;
  lineDiscountValue: number;
  lineDiscountAmount: number;
  lineTotal: number;
}

export function computeLineTotal(
  unitPrice: number,
  quantity: number,
  discountType?: DiscountType | null,
  discountValue?: number,
  currency = 'XOF',
): LineTotal {
  const subtotal = roundMoney(Math.max(0, unitPrice) * Math.max(0, quantity), currency);
  const discount = clampDiscount(discountType, discountValue, subtotal);
  const amount = roundMoney(discount.amount, currency);
  return {
    lineSubtotal: subtotal,
    lineDiscountType: discount.type,
    lineDiscountValue: discount.value,
    lineDiscountAmount: amount,
    lineTotal: roundMoney(Math.max(0, subtotal - amount), currency),
  };
}

export interface CartInputLine {
  product: Product;
  quantity: number;
  lineDiscountType?: DiscountType | null;
  lineDiscountValue?: number;
}

export interface CartTotals {
  lines: PricedCartLine[];
  subtotal: number;
  discountType: DiscountType | null;
  discountValue: number;
  discountAmount: number;
  total: number;
  totalQuantity: number;
}

export function computeCart(
  lines: CartInputLine[],
  globalDiscount: { type: DiscountType; value: number } | null | undefined,
  currency = 'XOF',
): CartTotals {
  const priced: PricedCartLine[] = lines.map((line) => {
    const quantity = roundQty(Math.max(0, line.quantity));
    const total = computeLineTotal(line.product.price, quantity, line.lineDiscountType, line.lineDiscountValue, currency);
    return {
      product: line.product,
      quantity,
      unitPrice: line.product.price,
      lineSubtotal: total.lineSubtotal,
      lineDiscountType: total.lineDiscountType,
      lineDiscountValue: total.lineDiscountValue,
      lineDiscountAmount: total.lineDiscountAmount,
      lineTotal: total.lineTotal,
    };
  });

  const subtotal = roundMoney(
    priced.reduce((sum, line) => sum + line.lineTotal, 0),
    currency,
  );
  const global = clampDiscount(globalDiscount?.type ?? null, globalDiscount?.value, subtotal);
  const discountAmount = roundMoney(global.amount, currency);
  const total = roundMoney(Math.max(0, subtotal - discountAmount), currency);
  const totalQuantity = roundQty(priced.reduce((sum, line) => sum + line.quantity, 0));

  return {
    lines: priced,
    subtotal,
    discountType: global.type,
    discountValue: global.value,
    discountAmount,
    total,
    totalQuantity,
  };
}

export function computeChange(amountPaid: number, total: number, currency = 'XOF'): { change: number; sufficient: boolean } {
  const paid = roundMoney(Number.isFinite(amountPaid) ? amountPaid : 0, currency);
  const due = roundMoney(total, currency);
  const sufficient = paid + 1e-9 >= due;
  return { change: sufficient ? roundMoney(Math.max(0, paid - due), currency) : 0, sufficient };
}

export function calculatePoints(total: number, threshold: number): number {
  if (!Number.isFinite(total) || !Number.isFinite(threshold) || threshold <= 0 || total <= 0) return 0;
  return Math.floor((total + 1e-9) / threshold);
}
