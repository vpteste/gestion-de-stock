import { describe, expect, it } from 'vitest';
import {
  calculatePoints,
  computeCart,
  computeChange,
  computeLineTotal,
  formatMaskedMoney,
  formatMoney,
  formatQuantity,
  getCurrencyDecimals,
  parseNumberInput,
  roundMoney,
  roundQty,
} from '../../src/lib/money';
import type { Product } from '../../src/types';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'p1',
    name: 'Ramette papier A4',
    description: '',
    sku: 'PAP-A4',
    unit: 'rame',
    price: 3500,
    stock: 20,
    minStock: 5,
    active: true,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('monnaie et quantités', () => {
  it('arrondit selon les décimales de la devise', () => {
    expect(getCurrencyDecimals('XOF')).toBe(0);
    expect(getCurrencyDecimals('EUR')).toBe(2);
    expect(getCurrencyDecimals('TND')).toBe(3);
    expect(roundMoney(10.4, 'XOF')).toBe(10);
    expect(roundMoney(10.5, 'XOF')).toBe(11);
    expect(roundMoney(10.555, 'EUR')).toBe(10.56);
    expect(roundQty(1.23456)).toBe(1.235);
    expect(roundQty(2.0004)).toBe(2);
  });

  it('formate la monnaie en français', () => {
    const formatted = formatMoney(3500, 'XOF');
    expect(formatted).toContain('3');
    expect(formatted).toContain('500');
    expect(formatted).toMatch(/F\s?CFA/);
    expect(formatMoney(12.5, 'EUR')).toContain('12,50');
  });

  it('formate les quantités sans zéros inutiles', () => {
    expect(formatQuantity(2)).toBe('2');
    expect(formatQuantity(2.5)).toBe('2,5');
    expect(formatQuantity(1.234)).toBe('1,234');
  });

  it('lit les nombres saisis avec espaces ou virgule', () => {
    expect(parseNumberInput('1 234,56')).toBe(1234.56);
    expect(parseNumberInput('1500')).toBe(1500);
    expect(parseNumberInput('12,5')).toBe(12.5);
    expect(parseNumberInput('  2 000 ')).toBe(2000);
    expect(parseNumberInput('')).toBeNaN();
    expect(parseNumberInput('abc')).toBeNaN();
  });
});

describe('remises et totaux', () => {
  it('calcule une remise de ligne en pourcentage', () => {
    const line = computeLineTotal(3500, 2, 'percent', 10, 'XOF');
    expect(line.lineSubtotal).toBe(7000);
    expect(line.lineDiscountAmount).toBe(700);
    expect(line.lineTotal).toBe(6300);
  });

  it('borne une remise de ligne en montant au sous-total', () => {
    const line = computeLineTotal(1500, 1, 'amount', 5000, 'XOF');
    expect(line.lineDiscountAmount).toBe(1500);
    expect(line.lineTotal).toBe(0);
  });

  it('calcule le panier avec remises ligne et globale', () => {
    const cart = computeCart(
      [
        { product: product(), quantity: 2, lineDiscountType: 'percent', lineDiscountValue: 10 },
        { product: product({ id: 'p2', name: 'Marteau', price: 6500 }), quantity: 1 },
      ],
      { type: 'amount', value: 1000 },
      'XOF',
    );
    expect(cart.lines[0].lineTotal).toBe(6300);
    expect(cart.lines[1].lineTotal).toBe(6500);
    expect(cart.subtotal).toBe(12800);
    expect(cart.discountAmount).toBe(1000);
    expect(cart.total).toBe(11800);
    expect(cart.totalQuantity).toBe(3);
  });

  it('plafonne la remise globale au sous-total', () => {
    const cart = computeCart(
      [{ product: product({ price: 1000 }), quantity: 1 }],
      { type: 'percent', value: 150 },
      'XOF',
    );
    expect(cart.discountAmount).toBe(1000);
    expect(cart.total).toBe(0);

    const cartAmount = computeCart(
      [{ product: product({ price: 1000 }), quantity: 1 }],
      { type: 'amount', value: 99999 },
      'XOF',
    );
    expect(cartAmount.total).toBe(0);
  });

  it('accepte les quantités décimales (poids, longueur)', () => {
    const cart = computeCart(
      [{ product: product({ id: 'cable', price: 450, unit: 'm' }), quantity: 2.5 }],
      null,
      'XOF',
    );
    expect(cart.subtotal).toBe(1125);
    expect(cart.total).toBe(1125);
    expect(cart.totalQuantity).toBe(2.5);
  });

  it('calcule la monnaie à rendre', () => {
    expect(computeChange(5000, 3500, 'XOF')).toEqual({ change: 1500, sufficient: true });
    expect(computeChange(2000, 3500, 'XOF')).toEqual({ change: 0, sufficient: false });
    expect(computeChange(3500, 3500, 'XOF')).toEqual({ change: 0, sufficient: true });
  });

  it('calcule les points de fidélité', () => {
    expect(calculatePoints(13500, 1000)).toBe(13);
    expect(calculatePoints(999, 1000)).toBe(0);
    expect(calculatePoints(13500, 0)).toBe(0);
  });

  it('masque les montants tout en gardant la devise', () => {
    expect(formatMaskedMoney('XOF')).toBe('•••• F CFA');
    expect(formatMaskedMoney('EUR')).toBe('•••• €');
    expect(formatMaskedMoney('USD')).toBe('•••• $US');
    expect(formatMaskedMoney('xof')).toBe('•••• F CFA');
    expect(formatMaskedMoney('ZZZ')).toBe('•••• ZZZ');
    for (const currency of ['XOF', 'EUR', 'USD', 'MAD']) {
      const masked = formatMaskedMoney(currency);
      expect(masked).not.toMatch(/\d/);
      expect(masked.startsWith('••••')).toBe(true);
    }
  });
});
