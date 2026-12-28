import { db } from '../db/db';
import { productDisplayName } from '../lib/dashboard';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import { formatQuantity, roundQty } from '../lib/money';
import type { Product, SessionUser, StockMovement, MovementType } from '../types';
import { actorFromUser, authorizeActor, makeAudit } from './internal';

export type ManualMovementType = Exclude<MovementType, 'sale'>;

export interface StockMovementInput {
  productId: string;
  type: ManualMovementType;
  /** Quantité positive pour reception, return et damage. */
  quantity?: number;
  /** Stock compté pour un ajustement d'inventaire. */
  targetStock?: number;
  reason?: string;
  referenceId?: string;
}

const MOVEMENT_LABEL: Record<ManualMovementType, string> = {
  reception: 'Réception',
  return: 'Retour client',
  damage: 'Casse / perte',
  adjustment: 'Ajustement d’inventaire',
};

const EPSILON = 1e-9;

function validateReason(reason: unknown, fallback: string): string {
  if (reason === undefined || reason === null) return fallback;
  if (typeof reason !== 'string') throw new AppError('VALIDATION', 'Le motif est invalide.');
  const trimmed = reason.trim();
  if (trimmed.length > 160) throw new AppError('VALIDATION', 'Le motif ne doit pas dépasser 160 caractères.');
  return trimmed === '' ? fallback : trimmed;
}

export async function applyStockMovement(
  actor: SessionUser,
  input: StockMovementInput,
): Promise<{ movement: StockMovement; product: Product }> {
  if (!input || typeof input.productId !== 'string' || input.productId.trim() === '') {
    throw new AppError('VALIDATION', 'Le produit est obligatoire.');
  }
  const type = input.type;
  if (type !== 'reception' && type !== 'return' && type !== 'damage' && type !== 'adjustment') {
    throw new AppError('VALIDATION', 'Ce type de mouvement n’est pas autorisé manuellement.');
  }
  return db.transaction('rw', [db.users, db.products, db.stockMovements, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const product = await db.products.get(input.productId);
    if (!product) throw new AppError('NOT_FOUND', 'Produit introuvable.');
    if (!product.active) {
      throw new AppError('PRODUCT_UNAVAILABLE', 'Ce produit est archivé. Restaurez-le avant de modifier son stock.');
    }

    const before = product.stock;
    let delta: number;
    let reason: string;
    let targetStock: number | undefined;

    if (type === 'adjustment') {
      targetStock = input.targetStock;
      if (typeof targetStock !== 'number' || !Number.isFinite(targetStock)) {
        throw new AppError('VALIDATION', 'Le stock inventorié doit être un nombre valide.');
      }
      targetStock = roundQty(targetStock);
      if (targetStock < 0) {
        throw new AppError('VALIDATION', 'Le stock inventorié ne peut pas être négatif.');
      }
      delta = roundQty(targetStock - before);
      if (Math.abs(delta) <= EPSILON) {
        throw new AppError('VALIDATION', 'Le stock inventorié est identique au stock actuel : aucun ajustement nécessaire.');
      }
      reason = validateReason(input.reason, MOVEMENT_LABEL.adjustment);
    } else {
      const quantity = input.quantity;
      if (typeof quantity !== 'number' || !Number.isFinite(quantity)) {
        throw new AppError('VALIDATION', 'La quantité est obligatoire et doit être un nombre valide.');
      }
      const rounded = roundQty(quantity);
      if (rounded <= 0) {
        throw new AppError('VALIDATION', 'La quantité doit être strictement positive.');
      }
      if (type === 'reception' || type === 'return') {
        delta = rounded;
      } else {
        delta = -rounded;
        if (rounded > before + EPSILON) {
          throw new AppError(
            'INSUFFICIENT_STOCK',
            `Stock insuffisant pour ${productDisplayName(product)} : ${formatQuantity(before)} ${product.unit} disponible(s).`,
          );
        }
      }
      reason = validateReason(input.reason, MOVEMENT_LABEL[type]);
    }

    const after = roundQty(before + delta);
    if (after < -EPSILON) {
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `Stock insuffisant pour ${productDisplayName(product)} : ${formatQuantity(before)} ${product.unit} disponible(s).`,
      );
    }
    const stockAfter = Math.max(0, after);
    const now = Date.now();

    const updated: Product = { ...product, stock: stockAfter, updatedAt: now };
    await db.products.put(updated);

    const movement: StockMovement = {
      id: newId(),
      productId: product.id,
      productName: productDisplayName(product),
      sku: product.sku,
      type,
      quantity: delta,
      stockBefore: before,
      stockAfter,
      reason,
      referenceId: input.referenceId,
      userId: user.id,
      userName: user.name,
      createdAt: now,
    };
    await db.stockMovements.add(movement);

    const sign = delta > 0 ? '+' : '';
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'stock_movement',
        category: 'stock',
        summary: `${MOVEMENT_LABEL[type]} — ${productDisplayName(product)} : ${sign}${formatQuantity(delta)} ${product.unit}`,
        entityType: 'product',
        entityId: product.id,
        metadata: { movementId: movement.id, type, quantity: delta, stockBefore: before, stockAfter, reason },
        createdAt: now,
      }),
    );

    return { movement, product: updated };
  });
}
