import { toCsv } from '../lib/csv';
import { productDisplayName } from '../lib/dashboard';
import { formatDateShort, formatTime } from '../lib/dates';
import { formatQuantity } from '../lib/money';
import type { Customer, PaymentMethod, Product, Sale, StockMovement, Supplier } from '../types';
import { PRODUCT_CSV_HEADERS, serializeProductRow } from './products';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Espèces',
  card: 'Carte',
  mobile: 'Mobile',
  other: 'Autre',
};

export const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  reception: 'Réception',
  sale: 'Vente',
  return: 'Retour client',
  damage: 'Casse / perte',
  adjustment: 'Ajustement',
};

export function productsToCsv(products: Product[]): string {
  return toCsv([[...PRODUCT_CSV_HEADERS], ...products.map(serializeProductRow)], ';');
}

export function salesToCsv(sales: Sale[]): string {
  const header = [
    'numero_recu',
    'date',
    'heure',
    'client',
    'vendeur',
    'mode_paiement',
    'articles',
    'sous_total',
    'remise',
    'total',
    'montant_recu',
    'monnaie_rendue',
    'points_gagnes',
  ];
  const rows = sales.map((sale) => [
    sale.receiptNumber,
    formatDateShort(sale.createdAt),
    formatTime(sale.createdAt),
    sale.customerName ?? '',
    sale.userName,
    PAYMENT_METHOD_LABELS[sale.paymentMethod],
    sale.items
      .map((item) => `${formatQuantity(item.quantity)} × ${item.name}${item.variantLabel ? ` (${item.variantLabel})` : ''}`)
      .join(' | '),
    sale.subtotal,
    sale.discountAmount,
    sale.total,
    sale.amountPaid,
    sale.changeGiven,
    sale.pointsEarned,
  ]);
  return toCsv([header, ...rows], ';');
}

export function movementsToCsv(movements: StockMovement[]): string {
  const header = [
    'date',
    'heure',
    'produit',
    'sku',
    'type',
    'quantite',
    'stock_avant',
    'stock_apres',
    'motif',
    'utilisateur',
  ];
  const rows = movements.map((movement) => [
    formatDateShort(movement.createdAt),
    formatTime(movement.createdAt),
    movement.productName,
    movement.sku,
    MOVEMENT_TYPE_LABELS[movement.type] ?? movement.type,
    movement.quantity,
    movement.stockBefore,
    movement.stockAfter,
    movement.reason,
    movement.userName,
  ]);
  return toCsv([header, ...rows], ';');
}

export function customersToCsv(customers: Customer[]): string {
  const header = [
    'nom',
    'telephone',
    'email',
    'adresse',
    'points_fidelite',
    'total_depense',
    'visites',
    'derniere_visite',
    'actif',
  ];
  const rows = customers.map((customer) => [
    customer.name,
    customer.phone,
    customer.email,
    customer.address,
    customer.loyaltyPoints,
    customer.totalSpent,
    customer.visitCount,
    customer.lastVisitAt ? `${formatDateShort(customer.lastVisitAt)} ${formatTime(customer.lastVisitAt)}` : '',
    customer.active ? 'oui' : 'non',
  ]);
  return toCsv([header, ...rows], ';');
}

export function suppliersToCsv(suppliers: Supplier[]): string {
  const header = ['nom', 'contact', 'telephone', 'email', 'adresse', 'notes', 'actif'];
  const rows = suppliers.map((supplier) => [
    supplier.name,
    supplier.contactName,
    supplier.phone,
    supplier.email,
    supplier.address,
    supplier.notes,
    supplier.active ? 'oui' : 'non',
  ]);
  return toCsv([header, ...rows], ';');
}

/** Résumé texte d'une ligne de vente (pour les listes et le reçu). */
export function saleItemLabel(item: { name: string; variantLabel?: string }): string {
  return productDisplayName(item);
}
