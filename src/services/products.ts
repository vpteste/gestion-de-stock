import { db } from '../db/db';
import { DEFAULT_PRODUCT_UNIT } from '../lib/constants';
import { parseCsvRecords } from '../lib/csv';
import { productDisplayName } from '../lib/dashboard';
import { AppError, errorMessage } from '../lib/errors';
import { newId } from '../lib/ids';
import { formatQuantity, parseNumberInput, roundMoney, roundQty } from '../lib/money';
import type { Product, SessionUser, StockMovement } from '../types';
import { actorFromUser, authorizeActor, makeAudit } from './internal';
import { getSettings } from './settings';

const EPSILON = 1e-9;
const MAX_IMAGE_LENGTH = 400_000;

export interface ProductVariantInput {
  /** Identifiant d'une déclinaison existante (modification uniquement). */
  id?: string;
  /** Libellé de déclinaison. Vide pour un produit simple. */
  label: string;
  sku: string;
  barcode?: string;
  price: number;
  costPrice?: number;
  minStock: number;
  /** Stock initial, utilisé uniquement à la création. */
  initialStock?: number;
  image?: string;
}

export interface ProductBundleInput {
  /** Identifiant d'une des lignes du produit à modifier. Absent à la création. */
  id?: string;
  name: string;
  description?: string;
  category?: string;
  /** Fournisseur commun au produit. `''` retire le fournisseur (modification). */
  supplierId?: string;
  unit: string;
  /** Image commune au produit (data URL). `''` retire l'image existante. */
  image?: string;
  hasVariants: boolean;
  variants: ProductVariantInput[];
}

export interface SaveProductBundleResult {
  products: Product[];
  archivedVariantIds: string[];
}

export interface ProductBundle {
  root: Product;
  variants: Product[];
}

function requiredText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new AppError('VALIDATION', `${label} est obligatoire.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError('VALIDATION', `${label} ne doit pas dépasser ${maxLength} caractères.`);
  }
  return trimmed;
}

function optionalText(value: unknown, label: string, maxLength: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new AppError('VALIDATION', `${label} est invalide.`);
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new AppError('VALIDATION', `${label} ne doit pas dépasser ${maxLength} caractères.`);
  }
  return trimmed;
}

function optionalBarcode(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new AppError('VALIDATION', 'Le code-barres est invalide.');
  const trimmed = value.trim();
  if (trimmed === '') return undefined;
  if (trimmed.length > 64) throw new AppError('VALIDATION', 'Le code-barres ne doit pas dépasser 64 caractères.');
  return trimmed;
}

function validateImage(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !value.startsWith('data:image/') || value.length > MAX_IMAGE_LENGTH) {
    throw new AppError('VALIDATION', `${label} doit être une image valide de moins de 300 Ko.`);
  }
  return value;
}

function moneyField(value: unknown, label: string, currency: string, required: boolean): number | undefined {
  if (value === undefined || value === null || value === '') {
    if (required) throw new AppError('VALIDATION', `${label} est obligatoire.`);
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION', `${label} doit être un nombre valide.`);
  }
  if (value < 0) throw new AppError('VALIDATION', `${label} ne peut pas être négatif.`);
  return roundMoney(value, currency);
}

function quantityField(value: unknown, label: string): number {
  if (value === undefined || value === null) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION', `${label} doit être un nombre valide.`);
  }
  if (value < 0) throw new AppError('VALIDATION', `${label} ne peut pas être négatif.`);
  return roundQty(value);
}

interface NormalizedVariant {
  id?: string;
  label: string;
  sku: string;
  barcode?: string;
  price: number;
  costPrice?: number;
  minStock: number;
  initialStock: number;
  hasInitialStockField: boolean;
  image?: string;
  hasImageField: boolean;
}

interface NormalizedBundle {
  id?: string;
  name: string;
  description: string;
  category?: string;
  unit: string;
  image: string | undefined;
  hasImageField: boolean;
  hasVariants: boolean;
  variants: NormalizedVariant[];
}

function normalizeBundle(input: ProductBundleInput, currency: string): NormalizedBundle {
  if (!input || typeof input !== 'object') throw new AppError('VALIDATION', 'Données du produit invalides.');
  const name = requiredText(input.name, 'Le nom du produit', 120);
  const unit = requiredText(input.unit, 'L’unité', 30);
  const description = optionalText(input.description, 'La description', 1000);
  const categoryRaw = optionalText(input.category, 'La catégorie', 60);
  if (typeof input.hasVariants !== 'boolean') throw new AppError('VALIDATION', 'Le mode du produit est invalide.');
  const hasVariants = input.hasVariants;
  const hasImageField = input.image !== undefined;
  const image = hasImageField ? validateImage(input.image, 'L’image du produit') : undefined;

  if (!Array.isArray(input.variants) || input.variants.length === 0) {
    throw new AppError('VALIDATION', 'Le produit doit contenir au moins une déclinaison.');
  }
  if (input.variants.length > 100) throw new AppError('VALIDATION', 'Le produit ne peut pas dépasser 100 déclinaisons.');
  if (!hasVariants && input.variants.length !== 1) {
    throw new AppError('VALIDATION', 'Un produit simple ne doit contenir qu’une seule ligne.');
  }

  const seenLabels = new Set<string>();
  const seenSkus = new Set<string>();
  const seenBarcodes = new Set<string>();
  const variants: NormalizedVariant[] = input.variants.map((variant, index) => {
    if (!variant || typeof variant !== 'object') {
      throw new AppError('VALIDATION', `La ligne ${index + 1} est invalide.`);
    }
    let label = '';
    if (hasVariants) {
      label = requiredText(variant.label, 'Le libellé de la déclinaison', 60);
      const key = label.toLowerCase();
      if (seenLabels.has(key)) throw new AppError('VALIDATION', `La déclinaison « ${label} » est présente plusieurs fois.`);
      seenLabels.add(key);
    }
    const sku = requiredText(variant.sku, 'Le SKU', 60);
    const skuKey = sku.toLowerCase();
    if (seenSkus.has(skuKey)) throw new AppError('VALIDATION', `Le SKU « ${sku} » est présent plusieurs fois.`);
    seenSkus.add(skuKey);

    const barcode = optionalBarcode(variant.barcode);
    if (barcode) {
      const barcodeKey = barcode.toLowerCase();
      if (seenBarcodes.has(barcodeKey)) {
        throw new AppError('VALIDATION', `Le code-barres « ${barcode} » est présent plusieurs fois.`);
      }
      seenBarcodes.add(barcodeKey);
    }

    const hasImageField = variant.image !== undefined;
    const variantImage = hasImageField ? validateImage(variant.image, 'L’image de la déclinaison') : undefined;

    return {
      id: typeof variant.id === 'string' && variant.id.trim() !== '' ? variant.id : undefined,
      label,
      sku,
      barcode,
      price: moneyField(variant.price, 'Le prix de vente', currency, true) as number,
      costPrice: moneyField(variant.costPrice, 'Le prix d’achat', currency, false),
      minStock: quantityField(variant.minStock, 'Le seuil d’alerte'),
      initialStock: quantityField(variant.initialStock, 'Le stock initial'),
      hasInitialStockField: variant.initialStock !== undefined,
      image: variantImage,
      hasImageField,
    };
  });

  return {
    id: typeof input.id === 'string' && input.id.trim() !== '' ? input.id : undefined,
    name,
    description,
    category: categoryRaw === '' ? undefined : categoryRaw,
    unit,
    image,
    hasImageField,
    hasVariants,
    variants,
  };
}

function resolveImage(
  variant: NormalizedVariant,
  bundle: NormalizedBundle,
  existing: Product | undefined,
): string | undefined {
  if (variant.hasImageField) return variant.image;
  if (bundle.hasImageField) return bundle.image;
  return existing?.image;
}

async function addInitialStockMovement(
  user: { id: string; name: string },
  product: Product,
  createdAt: number,
): Promise<void> {
  if (product.stock <= EPSILON) return;
  const movement: StockMovement = {
    id: newId(),
    productId: product.id,
    productName: productDisplayName(product),
    sku: product.sku,
    type: 'adjustment',
    quantity: product.stock,
    stockBefore: 0,
    stockAfter: product.stock,
    reason: 'Stock initial',
    userId: user.id,
    userName: user.name,
    createdAt,
  };
  await db.stockMovements.add(movement);
}

function buildNewProduct(
  fields: {
    name: string;
    description: string;
    category?: string;
    supplierId?: string;
    unit: string;
    groupId?: string;
    variantLabel?: string;
    sku: string;
    barcode?: string;
    price: number;
    costPrice?: number;
    stock: number;
    minStock: number;
    image?: string;
  },
  now: number,
  id = newId(),
): Product {
  return {
    id,
    name: fields.name,
    variantLabel: fields.variantLabel,
    groupId: fields.groupId,
    description: fields.description,
    sku: fields.sku,
    barcode: fields.barcode,
    category: fields.category,
    supplierId: fields.supplierId,
    unit: fields.unit,
    price: fields.price,
    costPrice: fields.costPrice,
    stock: fields.stock,
    minStock: fields.minStock,
    image: fields.image,
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

function assertUniqueSku(products: Product[], sku: string, ignoredIds: Set<string>): void {
  const key = sku.toLowerCase();
  const conflict = products.find((product) => !ignoredIds.has(product.id) && product.sku.trim().toLowerCase() === key);
  if (conflict) throw new AppError('DUPLICATE_SKU', `Le SKU « ${sku} » est déjà utilisé par « ${productDisplayName(conflict)} ».`);
}

function assertUniqueBarcode(products: Product[], barcode: string | undefined, ignoredIds: Set<string>): void {
  if (!barcode) return;
  const key = barcode.toLowerCase();
  const conflict = products.find(
    (product) => !ignoredIds.has(product.id) && product.active && product.barcode?.trim().toLowerCase() === key,
  );
  if (conflict) {
    throw new AppError('DUPLICATE_BARCODE', `Le code-barres « ${barcode} » est déjà utilisé par « ${productDisplayName(conflict)} ».`);
  }
}

/**
 * Résout le fournisseur d'un produit : vide → aucun ; inconnu → refus ;
 * archivé → accepté uniquement s'il était déjà lié au produit.
 */
async function resolveSupplierId(value: unknown, existingSupplierId: string | undefined): Promise<string | undefined> {
  if (value === undefined) return existingSupplierId;
  if (value === null) return undefined;
  if (typeof value !== 'string') throw new AppError('VALIDATION', 'Le fournisseur est invalide.');
  const id = value.trim();
  if (id === '') return undefined;
  const supplier = await db.suppliers.get(id);
  if (!supplier) throw new AppError('NOT_FOUND', 'Fournisseur introuvable.');
  if (!supplier.active && supplier.id !== existingSupplierId) {
    throw new AppError('VALIDATION', `Le fournisseur « ${supplier.name} » est archivé. Choisissez un fournisseur actif.`);
  }
  return supplier.id;
}

export async function saveProductBundle(actor: SessionUser, input: ProductBundleInput): Promise<SaveProductBundleResult> {
  return db.transaction('rw', [db.users, db.products, db.stockMovements, db.auditLogs, db.settings, db.suppliers], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const settings = await getSettings();
    const bundle = normalizeBundle(input, settings.currency);
    const now = Date.now();
    const allProducts = await db.products.toArray();

    if (!bundle.id) {
      for (const variant of bundle.variants) {
        assertUniqueSku(allProducts, variant.sku, new Set());
        assertUniqueBarcode(allProducts, variant.barcode, new Set());
      }
      const supplierId = await resolveSupplierId(input.supplierId, undefined);

      const groupId = bundle.hasVariants ? newId() : undefined;
      const created: Product[] = [];
      for (const variant of bundle.variants) {
        const product = buildNewProduct(
          {
            name: bundle.name,
            description: bundle.description,
            category: bundle.category,
            supplierId,
            unit: bundle.unit,
            groupId,
            variantLabel: bundle.hasVariants ? variant.label : undefined,
            sku: variant.sku,
            barcode: variant.barcode,
            price: variant.price,
            costPrice: variant.costPrice,
            stock: variant.initialStock,
            minStock: variant.minStock,
            image: resolveImage(variant, bundle, undefined),
          },
          now,
        );
        await db.products.add(product);
        await addInitialStockMovement(user, product, now);
        created.push(product);
      }

      await db.auditLogs.add(
        makeAudit(actorFromUser(user), {
          action: 'product_created',
          category: 'catalog',
          summary: `Produit créé : ${bundle.name}${bundle.hasVariants ? ` (${created.length} déclinaisons)` : ''}`,
          entityType: 'product',
          entityId: created[0].id,
          metadata: { productIds: created.map((product) => product.id), variantCount: created.length },
          createdAt: now,
        }),
      );
      return { products: created, archivedVariantIds: [] };
    }

    const root = await db.products.get(bundle.id);
    if (!root) throw new AppError('NOT_FOUND', 'Produit introuvable.');
    if (!root.active) {
      throw new AppError('VALIDATION', 'Ce produit est archivé. Restaurez-le avant de le modifier.');
    }
    const isGrouped = Boolean(root.groupId);
    if (isGrouped !== bundle.hasVariants) {
      throw new AppError(
        'VALIDATION',
        'Impossible de passer d’un produit simple à un produit à déclinaisons (ou inversement). Supprimez le produit et recréez-le.',
      );
    }

    const siblings = isGrouped
      ? await db.products.where('groupId').equals(root.groupId as string).toArray()
      : [root];
    const activeSiblings = siblings.filter((product) => product.active);
    const activeById = new Map(activeSiblings.map((product) => [product.id, product]));

    if (!isGrouped && bundle.variants.length !== 1) {
      throw new AppError('VALIDATION', 'Un produit simple ne doit contenir qu’une seule ligne.');
    }
    const submittedExistingIds: string[] = [];
    for (const variant of bundle.variants) {
      if (!variant.id) continue;
      if (!activeById.has(variant.id)) {
        throw new AppError('VALIDATION', 'Une déclinaison ne appartient pas à ce produit ou a déjà été retirée.');
      }
      if (submittedExistingIds.includes(variant.id)) {
        throw new AppError('VALIDATION', 'Une déclinaison est présente plusieurs fois.');
      }
      submittedExistingIds.push(variant.id);
    }
    if (!isGrouped) {
      const only = bundle.variants[0];
      if (only.id && only.id !== root.id) {
        throw new AppError('VALIDATION', 'La ligne ne correspond pas à ce produit.');
      }
      if (!submittedExistingIds.includes(root.id)) submittedExistingIds.push(root.id);
    }

    const submittedSet = new Set(submittedExistingIds);
    const removed = activeSiblings.filter((product) => !submittedSet.has(product.id));
    for (const product of removed) {
      if (product.stock > EPSILON) {
        throw new AppError(
          'STOCK_NOT_ZERO',
          `Impossible de retirer « ${productDisplayName(product)} » : son stock actuel est de ${formatQuantity(product.stock)} ${product.unit}. Mettez-le à zéro avant de le retirer.`,
        );
      }
    }

    const ignoredIds = new Set(submittedExistingIds);
    for (const variant of bundle.variants) {
      assertUniqueSku(allProducts, variant.sku, ignoredIds);
      assertUniqueBarcode(allProducts, variant.barcode, ignoredIds);
    }
    const supplierId = await resolveSupplierId(input.supplierId, root.supplierId);

    const archivedVariantIds: string[] = [];
    for (const product of removed) {
      archivedVariantIds.push(product.id);
      await db.products.put({ ...product, active: false, updatedAt: now });
    }

    const resulting: Product[] = [];
    const addedProducts: Product[] = [];
    for (const variant of bundle.variants) {
      const existing = variant.id ? activeById.get(variant.id) : undefined;
      const fields = {
        name: bundle.name,
        description: bundle.description,
        category: bundle.category,
        supplierId,
        unit: bundle.unit,
        variantLabel: isGrouped ? variant.label : undefined,
        sku: variant.sku,
        barcode: variant.barcode,
        price: variant.price,
        costPrice: variant.costPrice,
        minStock: variant.minStock,
        image: resolveImage(variant, bundle, existing),
      };
      if (existing) {
        const updated: Product = { ...existing, ...fields, updatedAt: now };
        await db.products.put(updated);
        resulting.push(updated);
      } else {
        const product = buildNewProduct(
          {
            ...fields,
            groupId: root.groupId,
            stock: variant.initialStock,
          },
          now,
        );
        await db.products.add(product);
        await addInitialStockMovement(user, product, now);
        addedProducts.push(product);
        resulting.push(product);
      }
    }

    const logs = [
      makeAudit(actorFromUser(user), {
        action: 'product_updated',
        category: 'catalog',
        summary: `Produit modifié : ${bundle.name}${isGrouped ? ` (${resulting.length} déclinaisons)` : ''}`,
        entityType: 'product',
        entityId: root.id,
        metadata: {
          productIds: resulting.map((product) => product.id),
          added: addedProducts.length,
          removed: archivedVariantIds.length,
        },
        createdAt: now,
      }),
    ];
    for (const product of addedProducts) {
      logs.push(
        makeAudit(actorFromUser(user), {
          action: 'product_created',
          category: 'catalog',
          summary: `Déclinaison ajoutée : ${productDisplayName(product)}`,
          entityType: 'product',
          entityId: product.id,
          createdAt: now,
        }),
      );
    }
    for (const id of archivedVariantIds) {
      const product = activeById.get(id);
      if (!product) continue;
      logs.push(
        makeAudit(actorFromUser(user), {
          action: 'product_archived',
          category: 'catalog',
          summary: `Déclinaison retirée : ${productDisplayName(product)}`,
          entityType: 'product',
          entityId: product.id,
          createdAt: now,
        }),
      );
    }
    await db.auditLogs.bulkAdd(logs);

    return { products: resulting, archivedVariantIds };
  });
}

export async function getProductBundle(productId: string): Promise<ProductBundle> {
  const row = await db.products.get(productId);
  if (!row) throw new AppError('NOT_FOUND', 'Produit introuvable.');
  if (!row.groupId) return { root: row, variants: [row] };
  const rows = await db.products.where('groupId').equals(row.groupId).toArray();
  const activeRows = rows
    .filter((product) => product.active)
    .sort(
      (a, b) =>
        a.createdAt - b.createdAt ||
        (a.variantLabel ?? '').localeCompare(b.variantLabel ?? '', 'fr', { numeric: true }),
    );
  const root = activeRows[0] ?? rows.slice().sort((a, b) => a.createdAt - b.createdAt)[0];
  return { root, variants: activeRows.length > 0 ? activeRows : [root] };
}

export async function archiveProductBundle(actor: SessionUser, productId: string): Promise<Product[]> {
  return db.transaction('rw', [db.users, db.products, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const row = await db.products.get(productId);
    if (!row) throw new AppError('NOT_FOUND', 'Produit introuvable.');
    const siblings = row.groupId ? await db.products.where('groupId').equals(row.groupId).toArray() : [row];
    const activeSiblings = siblings.filter((product) => product.active);
    if (!row.active || activeSiblings.length === 0) {
      throw new AppError('VALIDATION', 'Ce produit est déjà archivé.');
    }
    const withStock = activeSiblings.filter((product) => product.stock > EPSILON);
    if (withStock.length > 0) {
      const detail = withStock
        .map((product) => `${productDisplayName(product)} : ${formatQuantity(product.stock)} ${product.unit}`)
        .join(', ');
      throw new AppError(
        'STOCK_NOT_ZERO',
        `Impossible d’archiver « ${row.name} » : le stock doit être à zéro (${detail}).`,
      );
    }
    const now = Date.now();
    const updated = activeSiblings.map((product) => ({ ...product, active: false, updatedAt: now }));
    await db.products.bulkPut(updated);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'product_archived',
        category: 'catalog',
        summary: `Produit archivé : ${productDisplayName(row)}${activeSiblings.length > 1 ? ` (${activeSiblings.length} déclinaisons)` : ''}`,
        entityType: 'product',
        entityId: row.id,
        metadata: { productIds: updated.map((product) => product.id) },
        createdAt: now,
      }),
    );
    return updated;
  });
}

export async function restoreProduct(actor: SessionUser, productId: string): Promise<Product> {
  return db.transaction('rw', [db.users, db.products, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const row = await db.products.get(productId);
    if (!row) throw new AppError('NOT_FOUND', 'Produit introuvable.');
    if (row.active) throw new AppError('VALIDATION', 'Ce produit est déjà actif.');
    const siblings = row.groupId ? await db.products.where('groupId').equals(row.groupId).toArray() : [row];
    const now = Date.now();
    const updated = siblings.map((product) => ({ ...product, active: true, updatedAt: now }));
    await db.products.bulkPut(updated);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'product_restored',
        category: 'catalog',
        summary: `Produit restauré : ${productDisplayName(row)}`,
        entityType: 'product',
        entityId: row.id,
        createdAt: now,
      }),
    );
    return updated.find((product) => product.id === row.id) as Product;
  });
}

/* ------------------------------------------------------------------ */
/* Import CSV                                                          */
/* ------------------------------------------------------------------ */

export const PRODUCT_CSV_HEADERS = [
  'sku',
  'nom',
  'variante',
  'description',
  'categorie',
  'unite',
  'code_barres',
  'prix_vente',
  'prix_achat',
  'stock',
  'seuil_alerte',
  'actif',
] as const;

export interface ImportError {
  line: number;
  message: string;
}

export interface ImportProductsResult {
  created: number;
  updated: number;
  errors: ImportError[];
  total: number;
}

const HEADER_ALIASES: Record<string, string[]> = {
  sku: ['sku', 'code', 'code_produit', 'reference', 'ref'],
  name: ['nom', 'name', 'libelle', 'produit'],
  variantLabel: ['variante', 'variant', 'declinaison'],
  description: ['description'],
  category: ['categorie', 'category'],
  unit: ['unite', 'unit'],
  barcode: ['code_barres', 'code_barre', 'barcode', 'ean'],
  price: ['prix_vente', 'prix', 'price', 'sale_price', 'prix_unitaire'],
  costPrice: ['prix_achat', 'prix_revient', 'cost', 'cost_price', 'cout_achat'],
  stock: ['stock', 'quantite', 'quantity', 'stock_initial', 'initial_stock'],
  minStock: ['seuil_alerte', 'seuil', 'min_stock', 'minstock', 'stock_min'],
};

type ImportField =
  | 'sku'
  | 'name'
  | 'variantLabel'
  | 'description'
  | 'category'
  | 'unit'
  | 'barcode'
  | 'price'
  | 'costPrice'
  | 'stock'
  | 'minStock';

function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function mapHeader(header: string[]): Partial<Record<ImportField, number>> {
  const lookup = new Map<string, ImportField>();
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) lookup.set(alias, field as ImportField);
  }
  const mapping: Partial<Record<ImportField, number>> = {};
  header.forEach((cell, index) => {
    const field = lookup.get(normalizeHeader(cell));
    if (field && mapping[field] === undefined) mapping[field] = index;
  });
  return mapping;
}

export function parseOptionalBoolean(value: string): boolean | undefined {
  const normalized = normalizeHeader(value);
  if (normalized === '') return undefined;
  if (['oui', 'true', '1', 'yes', 'actif', 'o'].includes(normalized)) return true;
  if (['non', 'false', '0', 'no', 'inactif', 'n'].includes(normalized)) return false;
  return undefined;
}

export function serializeProductRow(product: Product): (string | number)[] {
  return [
    product.sku,
    product.name,
    product.variantLabel ?? '',
    product.description,
    product.category ?? '',
    product.unit,
    product.barcode ?? '',
    product.price,
    product.costPrice ?? '',
    product.stock,
    product.minStock,
    product.active ? 'oui' : 'non',
  ];
}

interface ParsedImportRow {
  line: number;
  sku: string;
  name: string;
  variantLabel?: string;
  description?: string;
  category?: string;
  categoryPresent: boolean;
  unit?: string;
  barcode?: string;
  barcodePresent: boolean;
  price: number;
  costPrice?: number;
  costPricePresent: boolean;
  stock: number;
  minStock?: number;
  minStockPresent: boolean;
}

function parseImportRow(
  cells: string[],
  mapping: Partial<Record<ImportField, number>>,
  line: number,
): { row?: ParsedImportRow; errors: string[] } {
  const errors: string[] = [];
  const cell = (field: ImportField): string | undefined => {
    const index = mapping[field];
    if (index === undefined) return undefined;
    return (cells[index] ?? '').trim();
  };
  const present = (field: ImportField): boolean => mapping[field] !== undefined;

  const sku = cell('sku') ?? '';
  if (sku === '') errors.push('Le SKU est obligatoire.');
  if (sku.length > 60) errors.push('Le SKU ne doit pas dépasser 60 caractères.');

  const name = cell('name') ?? '';
  if (name === '') errors.push('Le nom est obligatoire.');
  if (name.length > 120) errors.push('Le nom ne doit pas dépasser 120 caractères.');

  const priceRaw = cell('price') ?? '';
  const price = parseNumberInput(priceRaw);
  if (priceRaw === '' || !Number.isFinite(price) || price < 0) {
    errors.push('Le prix de vente est invalide.');
  }

  const stockRaw = cell('stock');
  const stock = stockRaw === undefined || stockRaw === '' ? 0 : parseNumberInput(stockRaw);
  if (!Number.isFinite(stock) || stock < 0) errors.push('Le stock initial est invalide.');

  const minStockRaw = cell('minStock');
  const minStockPresent = present('minStock');
  const minStock = minStockRaw === undefined || minStockRaw === '' ? undefined : parseNumberInput(minStockRaw);
  if (minStock !== undefined && (!Number.isFinite(minStock) || minStock < 0)) {
    errors.push('Le seuil d’alerte est invalide.');
  }

  const costRaw = cell('costPrice');
  const costPricePresent = present('costPrice');
  const costPrice = costRaw === undefined || costRaw === '' ? undefined : parseNumberInput(costRaw);
  if (costPrice !== undefined && (!Number.isFinite(costPrice) || costPrice < 0)) {
    errors.push('Le prix d’achat est invalide.');
  }

  const variantLabelRaw = cell('variantLabel');
  const variantLabel = variantLabelRaw === undefined || variantLabelRaw === '' ? undefined : variantLabelRaw;
  if (variantLabel && variantLabel.length > 60) errors.push('La variante ne doit pas dépasser 60 caractères.');

  const description = cell('description');
  if (description && description.length > 1000) errors.push('La description ne doit pas dépasser 1000 caractères.');
  const category = cell('category');
  if (category && category.length > 60) errors.push('La catégorie ne doit pas dépasser 60 caractères.');
  const unitRaw = cell('unit');
  if (unitRaw && unitRaw.length > 30) errors.push('L’unité ne doit pas dépasser 30 caractères.');

  const barcodeRaw = cell('barcode');
  const barcode = barcodeRaw === undefined || barcodeRaw === '' ? undefined : barcodeRaw;
  if (barcode && barcode.length > 64) errors.push('Le code-barres ne doit pas dépasser 64 caractères.');

  if (errors.length > 0 || !Number.isFinite(price) || !Number.isFinite(stock)) return { errors };
  return {
    errors,
    row: {
      line,
      sku,
      name,
      variantLabel,
      description,
      category,
      categoryPresent: present('category'),
      unit: unitRaw === undefined || unitRaw === '' ? undefined : unitRaw,
      barcode,
      barcodePresent: present('barcode'),
      price,
      costPrice: costPrice !== undefined && Number.isFinite(costPrice) ? costPrice : undefined,
      costPricePresent,
      stock: roundQty(stock),
      minStock: minStock !== undefined && Number.isFinite(minStock) ? roundQty(minStock) : undefined,
      minStockPresent,
    },
  };
}

export async function importProductsCsv(actor: SessionUser, text: string): Promise<ImportProductsResult> {
  await authorizeActor(actor, ['admin']);
  if (typeof text !== 'string' || text.trim() === '') {
    throw new AppError('VALIDATION', 'Le fichier CSV est vide.');
  }
  const records = parseCsvRecords(text);
  if (records.length === 0) throw new AppError('VALIDATION', 'Le fichier CSV est vide.');
  const mapping = mapHeader(records[0].cells);
  if (mapping.sku === undefined || mapping.name === undefined || mapping.price === undefined) {
    throw new AppError('VALIDATION', 'Le fichier CSV doit contenir au moins les colonnes sku, nom et prix_vente (ou price).');
  }
  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) throw new AppError('VALIDATION', 'Le fichier CSV ne contient aucune ligne de produit.');

  const errors: ImportError[] = [];
  const seenSkus = new Set<string>();
  const groupNameToId = new Map<string, string>();
  let created = 0;
  let updated = 0;

  for (const record of dataRecords) {
    const { row, errors: rowErrors } = parseImportRow(record.cells, mapping, record.line);
    if (!row || rowErrors.length > 0) {
      errors.push({ line: record.line, message: rowErrors.join(' ') || 'Ligne invalide.' });
      continue;
    }
    const skuKey = row.sku.toLowerCase();
    if (seenSkus.has(skuKey)) {
      errors.push({ line: row.line, message: `Le SKU « ${row.sku} » apparaît plusieurs fois dans le fichier.` });
      continue;
    }

    try {
      await db.transaction('rw', [db.users, db.products, db.stockMovements, db.auditLogs, db.settings], async () => {
        const user = await authorizeActor(actor, ['admin']);
        const settings = await getSettings();
        const now = Date.now();
        const products = await db.products.toArray();
        const existing = products.find((product) => product.sku.trim().toLowerCase() === skuKey);
        const price = roundMoney(row.price, settings.currency);
        const costPrice = row.costPrice !== undefined ? roundMoney(row.costPrice, settings.currency) : undefined;

        if (existing) {
          const conflict = row.barcode
            ? products.find(
                (product) =>
                  product.id !== existing.id &&
                  product.active &&
                  product.barcode?.trim().toLowerCase() === row.barcode?.toLowerCase(),
              )
            : undefined;
          if (conflict) {
            throw new AppError('DUPLICATE_BARCODE', `Le code-barres « ${row.barcode} » est déjà utilisé par « ${productDisplayName(conflict)} ».`);
          }
          const next: Product = {
            ...existing,
            name: row.name,
            sku: row.sku,
            price,
            updatedAt: now,
          };
          if (row.description !== undefined) next.description = row.description;
          if (row.categoryPresent) next.category = row.category === '' ? undefined : row.category;
          if (row.unit !== undefined) next.unit = row.unit;
          if (row.barcodePresent) next.barcode = row.barcode;
          if (row.costPricePresent) next.costPrice = costPrice;
          if (row.minStockPresent && row.minStock !== undefined) next.minStock = row.minStock;
          if (existing.groupId) {
            const label = row.variantLabel ?? existing.variantLabel ?? '';
            if (label === '') throw new AppError('VALIDATION', 'Le libellé de la déclinaison est obligatoire.');
            const clash = products.find(
              (product) =>
                product.id !== existing.id &&
                product.active &&
                product.groupId === existing.groupId &&
                (product.variantLabel ?? '').toLowerCase() === label.toLowerCase(),
            );
            if (clash) throw new AppError('VALIDATION', `La déclinaison « ${label} » existe déjà pour ce produit.`);
            next.variantLabel = label;
          }
          await db.products.put(next);
          updated += 1;
          return;
        }

        const conflict = row.barcode
          ? products.find((product) => product.active && product.barcode?.trim().toLowerCase() === row.barcode?.toLowerCase())
          : undefined;
        if (conflict) {
          throw new AppError('DUPLICATE_BARCODE', `Le code-barres « ${row.barcode} » est déjà utilisé par « ${productDisplayName(conflict)} ».`);
        }

        let groupId: string | undefined;
        if (row.variantLabel) {
          const nameKey = row.name.toLowerCase();
          const existingGroupId = groupNameToId.get(nameKey);
          const sibling = products.find(
            (product) => product.groupId && product.active && product.name.trim().toLowerCase() === nameKey,
          );
          groupId = existingGroupId ?? sibling?.groupId ?? newId();
          groupNameToId.set(nameKey, groupId);
          const clash = products.find(
            (product) =>
              product.groupId === groupId &&
              product.active &&
              (product.variantLabel ?? '').toLowerCase() === row.variantLabel?.toLowerCase(),
          );
          if (clash) {
            throw new AppError('VALIDATION', `La déclinaison « ${row.variantLabel} » existe déjà pour « ${row.name} ».`);
          }
        }

        const product = buildNewProduct(
          {
            name: row.name,
            description: row.description ?? '',
            category: row.category === '' ? undefined : row.category,
            unit: row.unit ?? DEFAULT_PRODUCT_UNIT,
            groupId,
            variantLabel: row.variantLabel,
            sku: row.sku,
            barcode: row.barcode,
            price,
            costPrice,
            stock: row.stock,
            minStock: row.minStock ?? 0,
          },
          now,
        );
        await db.products.add(product);
        await addInitialStockMovement(user, product, now);
        created += 1;
      });
      seenSkus.add(skuKey);
    } catch (error) {
      errors.push({ line: row.line, message: errorMessage(error) });
    }
  }

  if (created > 0 || updated > 0) {
    await db.transaction('rw', [db.users, db.auditLogs], async () => {
      const user = await authorizeActor(actor, ['admin']);
      await db.auditLogs.add(
        makeAudit(actorFromUser(user), {
          action: 'products_imported',
          category: 'catalog',
          summary: `Import CSV : ${created} créé(s), ${updated} mis à jour, ${errors.length} erreur(s)`,
          entityType: 'product',
          metadata: { created, updated, errors: errors.length },
        }),
      );
    });
  }

  return { created, updated, errors, total: dataRecords.length };
}
