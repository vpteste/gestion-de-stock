export type Role = 'admin' | 'cashier';

export interface SessionUser {
  id: string;
  name: string;
  username: string;
  role: Role;
}

export interface User extends SessionUser {
  passwordHash: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type UserSummary = Omit<User, 'passwordHash'>;

export interface Product {
  id: string;
  name: string;
  /** Libellé de déclinaison (ex. « A4 », « M / Bleu »). Absent pour un produit simple. */
  variantLabel?: string;
  /** Identifiant commun aux déclinaisons d'un même produit. */
  groupId?: string;
  description: string;
  sku: string;
  barcode?: string;
  category?: string;
  /** Fournisseur principal (carnet de fournisseurs). */
  supplierId?: string;
  unit: string;
  price: number;
  costPrice?: number;
  stock: number;
  minStock: number;
  image?: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export type MovementType = 'reception' | 'sale' | 'return' | 'damage' | 'adjustment';

export interface StockMovement {
  id: string;
  productId: string;
  /** Nom affichable, déclinaison incluse. */
  productName: string;
  sku: string;
  type: MovementType;
  /** Quantité signée : positive en entrée, négative en sortie. */
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  reason: string;
  referenceId?: string;
  userId: string;
  userName: string;
  createdAt: number;
}

export type DiscountType = 'percent' | 'amount';
export type PaymentMethod = 'cash' | 'card' | 'mobile' | 'other';

export interface SaleItem {
  productId: string;
  name: string;
  variantLabel?: string;
  sku: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineDiscountType: DiscountType | null;
  lineDiscountValue: number;
  lineDiscountAmount: number;
  lineTotal: number;
}

export interface Sale {
  id: string;
  receiptNumber: string;
  createdAt: number;
  userId: string;
  userName: string;
  customerId?: string;
  customerName?: string;
  items: SaleItem[];
  subtotal: number;
  discountType: DiscountType | null;
  discountValue: number;
  discountAmount: number;
  total: number;
  paymentMethod: PaymentMethod;
  amountPaid: number;
  changeGiven: number;
  note?: string;
  pointsEarned: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  loyaltyPoints: number;
  totalSpent: number;
  visitCount: number;
  lastVisitAt?: number;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  active: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface Settings {
  id: 'app';
  businessName: string;
  address: string;
  phone: string;
  email: string;
  logo?: string;
  primaryColor: string;
  accentColor: string;
  currency: string;
  receiptPrefix: string;
  receiptFooter: string;
  loyaltyEnabled: boolean;
  loyaltyThreshold: number;
  /** Hachage PBKDF2 de la clé de secours administrateur (jamais la clé en clair). */
  recoveryKeyHash?: string;
  lastBackupAt?: number;
  updatedAt: number;
}

export type AuditCategory =
  | 'auth'
  | 'sales'
  | 'catalog'
  | 'stock'
  | 'customers'
  | 'users'
  | 'settings'
  | 'data';

export interface AuditLog {
  id: string;
  action: string;
  category: AuditCategory;
  summary: string;
  entityType?: string;
  entityId?: string;
  userId?: string;
  userName: string;
  userRole: Role | 'system';
  createdAt: number;
  metadata?: Record<string, unknown>;
}

export interface Counter {
  key: string;
  value: number;
}

export interface CartLineInput {
  productId: string;
  quantity: number;
  lineDiscountType?: DiscountType | null;
  lineDiscountValue?: number;
}

export interface PricedCartLine {
  product: Product;
  quantity: number;
  unitPrice: number;
  lineSubtotal: number;
  lineDiscountType: DiscountType | null;
  lineDiscountValue: number;
  lineDiscountAmount: number;
  lineTotal: number;
}
