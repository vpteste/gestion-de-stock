import { db } from '../db/db';
import { productDisplayName, lowStockProducts } from '../lib/dashboard';
import { dayStamp } from '../lib/dates';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import {
  calculatePoints,
  formatMoney,
  formatQuantity,
  roundMoney,
  roundQty,
} from '../lib/money';
import type {
  Customer,
  DiscountType,
  PaymentMethod,
  Product,
  Sale,
  SaleItem,
  SessionUser,
  StockMovement,
} from '../types';
import { actorFromUser, authorizeActor, makeAudit } from './internal';
import { getSettings } from './settings';

const EPSILON = 1e-9;
const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'card', 'mobile', 'other'];

export interface SaleInputItem {
  productId: string;
  quantity: number;
  lineDiscountType?: DiscountType | null;
  lineDiscountValue?: number;
}

export interface CreateSaleInput {
  items: SaleInputItem[];
  customerId?: string;
  globalDiscountType?: DiscountType | null;
  globalDiscountValue?: number;
  paymentMethod: PaymentMethod;
  /** Montant reçu en espèces. Ignoré (paiement exact) pour les autres modes. */
  amountPaid?: number;
  note?: string;
}

export interface SaleResult {
  sale: Sale;
  customer?: Customer;
  lowStockAlerts: Product[];
}

function validateDiscount(
  type: DiscountType | null | undefined,
  rawValue: number | undefined,
  base: number,
  currency: string,
  label: string,
): { type: DiscountType | null; value: number; amount: number } {
  if (type === undefined || type === null) return { type: null, value: 0, amount: 0 };
  if (type !== 'percent' && type !== 'amount') {
    throw new AppError('VALIDATION', `${label} : le type de remise est invalide.`);
  }
  const value = rawValue;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION', `${label} : la valeur de la remise est invalide.`);
  }
  if (value < 0) throw new AppError('VALIDATION', `${label} : la remise ne peut pas être négative.`);
  if (type === 'percent') {
    if (value > 100) throw new AppError('VALIDATION', `${label} : la remise en pourcentage ne peut pas dépasser 100 %.`);
    return { type, value, amount: roundMoney((base * value) / 100, currency) };
  }
  if (roundMoney(value, currency) > base + EPSILON) {
    throw new AppError('VALIDATION', `${label} : la remise ne peut pas dépasser le sous-total (${formatMoney(base, currency)}).`);
  }
  return { type: 'amount', value: roundMoney(value, currency), amount: Math.min(base, roundMoney(value, currency)) };
}

export async function createSale(
  actor: SessionUser,
  input: CreateSaleInput,
  options: { now?: number } = {},
): Promise<SaleResult> {
  if (!input || typeof input !== 'object') throw new AppError('VALIDATION', 'Vente invalide.');
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new AppError('VALIDATION', 'Le panier est vide : ajoutez au moins un article.');
  }
  if (!PAYMENT_METHODS.includes(input.paymentMethod)) {
    throw new AppError('VALIDATION', 'Le mode de paiement sélectionné est invalide.');
  }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 300) : '';
  const now = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();

  return db.transaction(
    'rw',
    [db.users, db.products, db.stockMovements, db.sales, db.customers, db.settings, db.counters, db.auditLogs],
    async () => {
      const user = await authorizeActor(actor, ['admin', 'cashier']);
      const settings = await getSettings();
      const currency = settings.currency;

      const seen = new Set<string>();
      for (const item of input.items) {
        if (!item || typeof item.productId !== 'string' || item.productId.trim() === '') {
          throw new AppError('VALIDATION', 'Un article du panier est invalide.');
        }
        if (seen.has(item.productId)) {
          throw new AppError('VALIDATION', 'Un même article figure plusieurs fois dans le panier.');
        }
        seen.add(item.productId);
      }

      interface PreparedLine {
        product: Product;
        item: SaleItem;
      }
      const prepared: PreparedLine[] = [];

      for (const item of input.items) {
        const rawQuantity = item.quantity;
        if (typeof rawQuantity !== 'number' || !Number.isFinite(rawQuantity)) {
          throw new AppError('VALIDATION', 'La quantité d’un article est invalide.');
        }
        if (rawQuantity <= 0) throw new AppError('VALIDATION', 'La quantité doit être strictement positive.');
        const quantity = roundQty(rawQuantity);
        if (quantity <= 0) throw new AppError('VALIDATION', 'La quantité doit être strictement positive.');

        const product = await db.products.get(item.productId);
        if (!product || !product.active) {
          throw new AppError(
            'PRODUCT_UNAVAILABLE',
            'Un article du panier n’est plus disponible dans le catalogue. Retirez-le pour continuer.',
          );
        }

        const displayName = productDisplayName(product);
        if (quantity > product.stock + EPSILON) {
          throw new AppError(
            'INSUFFICIENT_STOCK',
            `Stock insuffisant pour « ${displayName} » : ${formatQuantity(product.stock)} ${product.unit} disponible(s), ${formatQuantity(quantity)} demandé(s).`,
          );
        }

        const lineSubtotal = roundMoney(product.price * quantity, currency);
        const discount = validateDiscount(
          item.lineDiscountType,
          item.lineDiscountValue,
          lineSubtotal,
          currency,
          `Remise sur « ${displayName} »`,
        );
        const lineTotal = roundMoney(Math.max(0, lineSubtotal - discount.amount), currency);

        prepared.push({
          product,
          item: {
            productId: product.id,
            name: product.name,
            variantLabel: product.variantLabel,
            sku: product.sku,
            unit: product.unit,
            quantity,
            unitPrice: product.price,
            lineDiscountType: discount.type,
            lineDiscountValue: discount.value,
            lineDiscountAmount: discount.amount,
            lineTotal,
          },
        });
      }

      const subtotal = roundMoney(
        prepared.reduce((sum, line) => sum + line.item.lineTotal, 0),
        currency,
      );
      const globalDiscount = validateDiscount(
        input.globalDiscountType,
        input.globalDiscountValue,
        subtotal,
        currency,
        'Remise globale',
      );
      const total = roundMoney(Math.max(0, subtotal - globalDiscount.amount), currency);

      let amountPaid: number;
      let changeGiven: number;
      if (input.paymentMethod === 'cash') {
        const rawPaid = input.amountPaid;
        if (typeof rawPaid !== 'number' || !Number.isFinite(rawPaid)) {
          throw new AppError('INSUFFICIENT_PAYMENT', 'Le montant reçu en espèces est obligatoire.');
        }
        amountPaid = roundMoney(rawPaid, currency);
        if (amountPaid + EPSILON < total) {
          throw new AppError(
            'INSUFFICIENT_PAYMENT',
            `Le montant reçu (${formatMoney(amountPaid, currency)}) est inférieur au total à payer (${formatMoney(total, currency)}).`,
          );
        }
        changeGiven = roundMoney(Math.max(0, amountPaid - total), currency);
      } else {
        amountPaid = total;
        changeGiven = 0;
      }

      let customer: Customer | undefined;
      let pointsEarned = 0;
      if (input.customerId !== undefined && input.customerId !== null && input.customerId !== '') {
        const found = await db.customers.get(input.customerId);
        if (!found || !found.active) {
          throw new AppError('CUSTOMER_NOT_FOUND', 'Le client sélectionné est introuvable ou archivé.');
        }
        pointsEarned = settings.loyaltyEnabled ? calculatePoints(total, settings.loyaltyThreshold) : 0;
        customer = {
          ...found,
          loyaltyPoints: found.loyaltyPoints + pointsEarned,
          totalSpent: roundMoney(found.totalSpent + total, currency),
          visitCount: found.visitCount + 1,
          lastVisitAt: now,
          updatedAt: now,
        };
      }

      const prefix = settings.receiptPrefix || 'V';
      const counterKey = `receipt:${prefix}:${dayStamp(now)}`;
      const counter = await db.counters.get(counterKey);
      const sequence = (counter?.value ?? 0) + 1;
      const receiptNumber = `${prefix}-${dayStamp(now)}-${String(sequence).padStart(4, '0')}`;

      const saleId = newId();
      const sale: Sale = {
        id: saleId,
        receiptNumber,
        createdAt: now,
        userId: user.id,
        userName: user.name,
        customerId: customer?.id,
        customerName: customer?.name,
        items: prepared.map((line) => line.item),
        subtotal,
        discountType: globalDiscount.type,
        discountValue: globalDiscount.value,
        discountAmount: globalDiscount.amount,
        total,
        paymentMethod: input.paymentMethod,
        amountPaid,
        changeGiven,
        note: note === '' ? undefined : note,
        pointsEarned,
      };

      // À partir d'ici, toutes les écritures sont dans la même transaction : une erreur annule tout.
      await db.counters.put({ key: counterKey, value: sequence });

      const updatedProducts: Product[] = [];
      for (const line of prepared) {
        const product = line.product;
        const stockAfter = roundQty(product.stock - line.item.quantity);
        if (stockAfter < -EPSILON) {
          throw new AppError(
            'INSUFFICIENT_STOCK',
            `Stock insuffisant pour « ${productDisplayName(product)} ».`,
          );
        }
        const safeAfter = Math.max(0, stockAfter);
        const updated: Product = { ...product, stock: safeAfter, updatedAt: now };
        await db.products.put(updated);
        updatedProducts.push(updated);

        const movement: StockMovement = {
          id: newId(),
          productId: product.id,
          productName: productDisplayName(product),
          sku: product.sku,
          type: 'sale',
          quantity: -line.item.quantity,
          stockBefore: product.stock,
          stockAfter: safeAfter,
          reason: `Vente ${receiptNumber}`,
          referenceId: saleId,
          userId: user.id,
          userName: user.name,
          createdAt: now,
        };
        await db.stockMovements.add(movement);
      }

      await db.sales.add(sale);
      if (customer) {
        await db.customers.put(customer);
        await db.auditLogs.add(
          makeAudit(actorFromUser(user), {
            action: 'customer_points_earned',
            category: 'customers',
            summary: `${customer.name} : +${pointsEarned} point(s), total dépensé ${formatMoney(customer.totalSpent, currency)}`,
            entityType: 'customer',
            entityId: customer.id,
            metadata: { saleId, pointsEarned, totalSpent: customer.totalSpent },
            createdAt: now,
          }),
        );
      }

      await db.auditLogs.add(
        makeAudit(actorFromUser(user), {
          action: 'sale_created',
          category: 'sales',
          summary: `Vente ${receiptNumber} — ${formatMoney(total, currency)}${customer ? ` — ${customer.name}` : ''}`,
          entityType: 'sale',
          entityId: saleId,
          metadata: {
            receiptNumber,
            total,
            paymentMethod: input.paymentMethod,
            itemCount: prepared.length,
            customerId: customer?.id,
            lowStock: updatedProducts.filter((product) => product.stock <= product.minStock + EPSILON).map((p) => p.id),
          },
          createdAt: now,
        }),
      );

      return { sale, customer, lowStockAlerts: lowStockProducts(updatedProducts) };
    },
  );
}
