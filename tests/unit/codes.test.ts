import { describe, expect, it } from 'vitest';
import {
  ean13CheckDigit,
  generateBarcode,
  generateProductCodes,
  generateSku,
  isValidEan13,
} from '../../src/lib/codes';

/** Générateur pseudo-aléatoire déterministe pour des tests reproductibles. */
function seededRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe('SKU aléatoire', () => {
  it('respecte le format REF- + 6 caractères non ambigus', () => {
    const sku = generateSku([], seededRng(7));
    expect(sku).toMatch(/^REF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(sku).not.toMatch(/[IO01]/);
  });

  it('évite les SKU déjà utilisés, sans tenir compte de la casse', () => {
    const rng = seededRng(11);
    const first = generateSku([], rng);
    const second = generateSku([first.toLowerCase()], rng);
    expect(second).not.toBe(first);
    const third = generateSku([first, second], rng);
    expect([first, second]).not.toContain(third);
  });

  it('reste unique sur un grand tirage', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const sku = generateSku(taken);
      expect(taken.has(sku)).toBe(false);
      taken.add(sku);
    }
  });
});

describe('code-barres EAN-13 aléatoire', () => {
  it('calcule la clé de contrôle EAN-13', () => {
    // Exemple classique : 4006381333931 → clé 1.
    expect(ean13CheckDigit('400638133393')).toBe(1);
    expect(ean13CheckDigit('200000000000')).toBe(8);
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
  });

  it('génère 13 chiffres valides dans la plage interne 200…', () => {
    const code = generateBarcode([], seededRng(3));
    expect(code).toMatch(/^200\d{10}$/);
    expect(code).toHaveLength(13);
    expect(isValidEan13(code)).toBe(true);
  });

  it('évite les codes-barres déjà utilisés', () => {
    const rng = seededRng(5);
    const first = generateBarcode([], rng);
    const second = generateBarcode([first], rng);
    expect(second).not.toBe(first);
    expect(isValidEan13(second)).toBe(true);
  });

  it('reste unique sur un grand tirage', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 300; i += 1) {
      const code = generateBarcode(taken);
      expect(taken.has(code)).toBe(false);
      expect(isValidEan13(code)).toBe(true);
      taken.add(code);
    }
  });
});

describe('paire de codes pour un nouveau produit', () => {
  it('génère un SKU et un code-barres absents des listes existantes', () => {
    const codes = generateProductCodes(['REF-AAAAAA'], ['200000000008']);
    expect(codes.sku).toMatch(/^REF-[A-Z2-9]{6}$/);
    expect(codes.sku).not.toBe('REF-AAAAAA');
    expect(isValidEan13(codes.barcode)).toBe(true);
    expect(codes.barcode).not.toBe('200000000008');
  });
});
