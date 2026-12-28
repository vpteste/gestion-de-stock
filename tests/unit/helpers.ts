import { db, resetDatabase } from '../../src/db/db';
import { setupApp } from '../../src/services/auth';
import type { ProductBundleInput, ProductVariantInput } from '../../src/services/products';
import { saveProductBundle } from '../../src/services/products';
import type { SessionUser } from '../../src/types';

export async function reset(): Promise<void> {
  await resetDatabase();
}

export interface AdminFixture {
  actor: SessionUser;
  userId: string;
  recoveryKey: string;
}

export async function setupAdmin(overrides: Partial<Parameters<typeof setupApp>[0]> = {}): Promise<AdminFixture> {
  const result = await setupApp({
    businessName: 'Boutique Test',
    adminName: 'Awa Admin',
    username: 'admin',
    password: 'admin123',
    confirmPassword: 'admin123',
    currency: 'XOF',
    loadDemo: false,
    ...overrides,
  });
  return { actor: result.user, userId: result.user.id, recoveryKey: result.recoveryKey };
}

export function variant(overrides: Partial<ProductVariantInput> = {}): ProductVariantInput {
  return {
    label: '',
    sku: 'SKU-001',
    price: 1000,
    minStock: 2,
    initialStock: 0,
    ...overrides,
  };
}

export function singleProduct(overrides: Partial<ProductBundleInput> = {}): ProductBundleInput {
  return {
    name: 'Produit test',
    description: 'Description test',
    category: 'Divers',
    unit: 'pièce',
    hasVariants: false,
    variants: [variant()],
    ...overrides,
  };
}

export async function addProduct(
  actor: SessionUser,
  overrides: Partial<ProductBundleInput> = {},
  variantOverrides: Partial<ProductVariantInput> = {},
) {
  const input = singleProduct(overrides);
  input.variants = [{ ...input.variants[0], ...variantOverrides }];
  const result = await saveProductBundle(actor, input);
  return result.products[0];
}

export async function count(table: keyof typeof db): Promise<number> {
  // @ts-expect-error Dexie tables are dynamic here.
  return db[table].count();
}
