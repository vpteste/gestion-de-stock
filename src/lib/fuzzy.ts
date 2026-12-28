import type { Product } from '../types';

export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = current;
  }
  return previous[b.length];
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0;
  for (const char of haystack) {
    if (char === needle[index]) index++;
    if (index === needle.length) return true;
  }
  return index === needle.length;
}

function maxTypos(length: number): number {
  if (length <= 3) return 0;
  if (length <= 6) return 1;
  return 2;
}

function tokenScore(query: string, candidate: string): number {
  if (candidate === query) return 100;
  if (candidate.startsWith(query)) return 78 + Math.min(12, (query.length / candidate.length) * 12);
  if (candidate.includes(query)) return 55 + Math.min(10, (query.length / candidate.length) * 10);

  const allowed = maxTypos(query.length);
  if (allowed > 0 && Math.abs(candidate.length - query.length) <= allowed) {
    const distance = levenshtein(query, candidate);
    if (distance <= allowed) return 48 - distance * 12;
  }

  if (query.length >= 3 && isSubsequence(query, candidate)) {
    return 22 + Math.min(8, (query.length / candidate.length) * 8);
  }
  return 0;
}

interface SearchDoc {
  product: Product;
  normalizedSku: string;
  normalizedBarcode: string;
  normalizedName: string;
  fullText: string;
  tokens: string[];
}

function buildDoc(product: Product): SearchDoc {
  const normalizedName = normalizeText(product.name);
  const fields = [product.name, product.variantLabel ?? '', product.sku, product.barcode ?? '', product.category ?? ''].map(normalizeText);
  const tokens = Array.from(new Set(fields.flatMap((field) => field.split(' ').filter(Boolean))));
  return {
    product,
    normalizedSku: normalizeText(product.sku),
    normalizedBarcode: normalizeText(product.barcode ?? ''),
    normalizedName,
    fullText: fields.filter(Boolean).join(' '),
    tokens,
  };
}

function scoreDoc(doc: SearchDoc, rawQuery: string, queryTokens: string[]): number {
  const query = normalizeText(rawQuery);
  if (!query) return 1;

  const exactIdentifier = query === doc.normalizedBarcode || query === doc.normalizedSku;
  if (exactIdentifier) return 2000;

  let tokenTotal = 0;
  for (const token of queryTokens) {
    let best = 0;
    for (const candidate of doc.tokens) {
      const score = tokenScore(token, candidate);
      if (score > best) best = score;
      if (best === 100) break;
    }
    if (best === 0) return 0;
    tokenTotal += best;
  }

  let score = tokenTotal / queryTokens.length;
  if (doc.fullText.includes(query)) score += 25;
  if (doc.normalizedName.startsWith(query)) score += 18;
  if (doc.normalizedBarcode.includes(query) && /^\d+$/.test(query)) score += 30;
  return score;
}

export function fuzzyScore(query: string, product: Product): number {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery) return 1;
  return scoreDoc(buildDoc(product), query, normalizedQuery.split(' ').filter(Boolean));
}

export function searchProducts(products: Product[], query: string, limit = 50): Product[] {
  const normalizedQuery = normalizeText(query);
  const active = products.filter((product) => product.active);
  if (!normalizedQuery) {
    return active
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
      .slice(0, limit);
  }

  const queryTokens = normalizedQuery.split(' ').filter(Boolean);
  return active
    .map((product) => ({ product, score: scoreDoc(buildDoc(product), query, queryTokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name, 'fr'))
    .slice(0, limit)
    .map((entry) => entry.product);
}
