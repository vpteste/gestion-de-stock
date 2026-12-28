/**
 * Génération de codes produit aléatoires : SKU / référence et code-barres EAN-13.
 * Aucun doublon avec les codes déjà utilisés ; les tirages sont reproductibles en test via `rng`.
 */

const SKU_PREFIX = 'REF-';
/** Alphabet sans caractères ambigus (I, O, 0, 1). */
const SKU_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SKU_LENGTH = 6;
const BARCODE_PREFIX = '200';
const BARCODE_RANDOM_DIGITS = 9;
const MAX_ATTEMPTS = 500;

export type RandomSource = () => number;

function defaultRng(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    return buffer[0] / 4294967296;
  }
  return Math.random();
}

function lowerSet(values: Iterable<string> = []): Set<string> {
  const set = new Set<string>();
  for (const value of values) {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (normalized) set.add(normalized);
  }
  return set;
}

function pick(alphabet: string, rng: RandomSource): string {
  const index = Math.min(alphabet.length - 1, Math.max(0, Math.floor(rng() * alphabet.length)));
  return alphabet[index];
}

/** Clé de contrôle EAN-13 pour les 12 premiers chiffres. */
export function ean13CheckDigit(first12: string): number {
  if (!/^\d{12}$/.test(first12)) throw new Error('L’EAN-13 attend 12 chiffres.');
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    sum += Number(first12[index]) * (index % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  return ean13CheckDigit(value.slice(0, 12)) === Number(value[12]);
}

/** Génère un SKU aléatoire `REF-XXXXXX` absent de `taken` (comparaison insensible à la casse). */
export function generateSku(taken: Iterable<string> = [], rng: RandomSource = defaultRng): string {
  const used = lowerSet(taken);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    let suffix = '';
    for (let index = 0; index < SKU_LENGTH; index += 1) suffix += pick(SKU_ALPHABET, rng);
    const sku = `${SKU_PREFIX}${suffix}`;
    if (!used.has(sku.toLowerCase())) return sku;
  }
  throw new Error('Impossible de générer un SKU unique.');
}

/** Génère un code-barres EAN-13 valide (plage interne 200…) absent de `taken`. */
export function generateBarcode(taken: Iterable<string> = [], rng: RandomSource = defaultRng): string {
  const used = lowerSet(taken);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    let first12 = BARCODE_PREFIX;
    for (let index = 0; index < BARCODE_RANDOM_DIGITS; index += 1) first12 += String(Math.floor(rng() * 10) % 10);
    const barcode = `${first12}${ean13CheckDigit(first12)}`;
    if (!used.has(barcode)) return barcode;
  }
  throw new Error('Impossible de générer un code-barres unique.');
}

/** Génère une paire SKU + code-barres pour un nouveau produit ou une nouvelle déclinaison. */
export function generateProductCodes(
  takenSkus: Iterable<string> = [],
  takenBarcodes: Iterable<string> = [],
  rng: RandomSource = defaultRng,
): { sku: string; barcode: string } {
  return {
    sku: generateSku(takenSkus, rng),
    barcode: generateBarcode(takenBarcodes, rng),
  };
}
