import { describe, expect, it } from 'vitest';
import { levenshtein, normalizeText, searchProducts } from '../../src/lib/fuzzy';
import type { Product } from '../../src/types';

function product(partial: Partial<Product> & Pick<Product, 'id' | 'name' | 'sku'>): Product {
  return {
    description: '',
    unit: 'pièce',
    price: 1000,
    stock: 10,
    minStock: 2,
    active: true,
    createdAt: 1,
    updatedAt: 1,
    ...partial,
  };
}

const catalogue: Product[] = [
  product({ id: '1', name: 'Marteau charpentier', sku: 'OUT-MAR-01', barcode: '3245678901234', category: 'Outillage' }),
  product({ id: '2', name: 'Ramette papier A4 80g', sku: 'PAP-A4-80', barcode: '3245678909999', category: 'Papier' }),
  product({ id: '3', name: 'Câble électrique 2,5 mm²', sku: 'ELC-CAB-25', category: 'Électricité' }),
  product({ id: '4', name: 'Affiche couleur', variantLabel: 'A3', sku: 'IMP-AFF-A3', category: 'Impression' }),
  product({ id: '5', name: 'Peinture acrylique blanche', sku: 'PEI-BLA-5L', category: 'Peinture' }),
  product({ id: '6', name: 'Produit archivé', sku: 'OLD-1', active: false }),
];

describe('recherche floue', () => {
  it('normalise accents, casse et ponctuation', () => {
    expect(normalizeText('Câble ÉLECTRIQUE 2,5 mm²')).toBe('cable electrique 2 5 mm');
  });

  it('calcule la distance de Levenshtein', () => {
    expect(levenshtein('marteau', 'marteu')).toBe(1);
    expect(levenshtein('paper', 'papier')).toBe(1);
    expect(levenshtein('', 'abc')).toBe(3);
  });

  it('tolère les fautes de frappe', () => {
    expect(searchProducts(catalogue, 'marteu').map((p) => p.id)).toEqual(['1']);
    expect(searchProducts(catalogue, 'ramet').map((p) => p.id)).toEqual(['2']);
    expect(searchProducts(catalogue, 'peintur').map((p) => p.id)).toEqual(['5']);
  });

  it('ignore les accents et l’ordre des mots', () => {
    expect(searchProducts(catalogue, 'cable electrique').map((p) => p.id)).toEqual(['3']);
    expect(searchProducts(catalogue, 'a4 papier').map((p) => p.id)).toEqual(['2']);
    expect(searchProducts(catalogue, 'affich a3').map((p) => p.id)).toEqual(['4']);
  });

  it('retrouve un code-barres ou un SKU exact en premier', () => {
    expect(searchProducts(catalogue, '3245678901234')[0].id).toBe('1');
    expect(searchProducts(catalogue, 'pap-a4-80')[0].id).toBe('2');
    expect(searchProducts(catalogue, '3245678909999')[0].id).toBe('2');
  });

  it('exclut les produits archivés et les requêtes sans résultat', () => {
    expect(searchProducts(catalogue, 'archivé')).toEqual([]);
    expect(searchProducts(catalogue, 'zzzzzz')).toEqual([]);
    expect(searchProducts(catalogue, '   ')).toHaveLength(5);
  });

  it('respecte la limite de résultats', () => {
    expect(searchProducts(catalogue, 'a', 2)).toHaveLength(2);
  });
});
