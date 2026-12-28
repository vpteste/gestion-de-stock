import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { productDisplayName } from '../lib/dashboard';
import { errorMessage } from '../lib/errors';
import { searchProducts } from '../lib/fuzzy';
import {
  computeCart,
  computeChange,
  formatQuantity,
  getCurrencyDecimals,
  parseNumberInput,
  roundQty,
} from '../lib/money';
import { useMediaQuery } from '../lib/useMediaQuery';
import { createCustomer } from '../services/customers';
import { createSale, type SaleResult } from '../services/sales';
import type { Customer, DiscountType, PaymentMethod, Product } from '../types';
import { useApp } from '../state/AppContext';

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_CUSTOMERS: Customer[] = [];
const WIDE_QUERY = '(min-width: 1240px)';

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Espèces' },
  { value: 'card', label: 'Carte' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'other', label: 'Autre' },
];

interface CartLine {
  productId: string;
  quantity: number;
  lineDiscountType: DiscountType | null;
  lineDiscountValue: number;
  discountOpen: boolean;
}

/** Pas d'incrément adapté à l'unité : entier pour les pièces, fractions pour les unités mesurables. */
function stepForUnit(unit: string): number {
  const normalized = unit.trim().toLowerCase();
  if (['kg', 'litre', 'l', 'm'].includes(normalized)) return 0.5;
  if (['g', 'cm'].includes(normalized)) return 10;
  return 1;
}

/** Montants « ronds » supérieurs au total, pour proposer rapidement l'appoint en espèces. */
function roundUpAmounts(total: number, currency: string): number[] {
  if (total <= 0) return [];
  const decimals = getCurrencyDecimals(currency);
  const steps = decimals === 0 ? [500, 1000, 5000, 10000] : decimals === 3 ? [0.5, 1, 5] : [5, 10, 20, 50];
  const values: number[] = [];
  for (const step of steps) {
    const value = Math.ceil((total + 1e-9) / step) * step;
    if (value > total + 1e-9 && !values.some((existing) => Math.abs(existing - value) < 1e-9)) values.push(value);
  }
  return values.slice(0, 3);
}

interface QuantityInputProps {
  value: number;
  max: number;
  label: string;
  onChange: (next: number, exceeded: boolean) => void;
}

/** Champ de quantité : saisie libre (décimales avec virgule ou point), validée à la sortie du champ. */
function QuantityInput({ value, max, label, onChange }: QuantityInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = parseNumberInput(draft);
    setDraft(null);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    const rounded = roundQty(parsed);
    if (rounded > max + 1e-9) onChange(max, true);
    else onChange(rounded, false);
  };
  return (
    <input
      className="input qty-input"
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={draft ?? formatQuantity(value)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          setDraft(null);
        }
      }}
    />
  );
}

interface DiscountFieldsProps {
  type: DiscountType | null;
  value: number;
  base: number;
  currency: string;
  labelPrefix: string;
  onChange: (type: DiscountType | null, value: number) => void;
}

/** Contrôles de remise réutilisés pour une ligne du panier et pour la remise globale. */
function DiscountFields({ type, value, base, currency, labelPrefix, onChange }: DiscountFieldsProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const parsed = parseNumberInput(draft);
    setDraft(null);
    if (!type) return;
    if (!Number.isFinite(parsed) || parsed < 0) {
      onChange(type, 0);
      return;
    }
    onChange(type, type === 'percent' ? Math.min(100, parsed) : Math.min(base, parsed));
  };
  return (
    <div className="discount-fields">
      <select
        className="select select-sm"
        aria-label={`${labelPrefix} : type`}
        value={type ?? 'none'}
        onChange={(event) => {
          const next = event.target.value as 'none' | DiscountType;
          setDraft(null);
          onChange(next === 'none' ? null : next, next === 'none' ? 0 : value);
        }}
      >
        <option value="none">Sans remise</option>
        <option value="percent">Pourcentage (%)</option>
        <option value="amount">Montant ({currency})</option>
      </select>
      {type ? (
        <div className="input-suffix input-suffix-sm">
          <input
            className="input input-sm"
            type="text"
            inputMode="decimal"
            aria-label={type === 'percent' ? `${labelPrefix} : pourcentage` : `${labelPrefix} : montant`}
            placeholder="0"
            value={draft ?? (value === 0 ? '' : String(value))}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit();
              }
            }}
          />
          <span className="input-suffix-text" aria-hidden="true">
            {type === 'percent' ? '%' : currency}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Caisse : recherche instantanée, panier, remises, client, paiement et reçu immédiat. */
export function PosPage() {
  const { user, settings, notify, confirm, amountsHidden, formatAmount } = useApp();
  const products = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const customers = useLiveQuery(() => db.customers.toArray(), [], EMPTY_CUSTOMERS);
  const wide = useMediaQuery(WIDE_QUERY);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [lines, setLines] = useState<CartLine[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [newCustomerOpen, setNewCustomerOpen] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('');
  const [customerError, setCustomerError] = useState<string | null>(null);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [globalDiscount, setGlobalDiscount] = useState<{ type: DiscountType | null; value: number }>({
    type: null,
    value: 0,
  });
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [cashDraft, setCashDraft] = useState('');
  const [cashTouched, setCashTouched] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);
  const [lastSale, setLastSale] = useState<SaleResult | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const currency = settings?.currency ?? 'XOF';
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  // Le panier reflète toujours le catalogue réel : lignes retirées ou quantités plafonnées au stock disponible.
  useEffect(() => {
    setLines((current) => {
      let changed = false;
      const next: CartLine[] = [];
      for (const line of current) {
        const product = productById.get(line.productId);
        if (!product || !product.active || product.stock <= 0) {
          changed = true;
          continue;
        }
        if (line.quantity > product.stock + 1e-9) {
          changed = true;
          next.push({ ...line, quantity: product.stock });
        } else {
          next.push(line);
        }
      }
      return changed ? next : current;
    });
  }, [productById]);

  useEffect(() => {
    if (customerId && !customers.some((customer) => customer.id === customerId && customer.active)) {
      setCustomerId('');
    }
  }, [customers, customerId]);

  useEffect(() => {
    if (wide) setCartSheetOpen(false);
  }, [wide]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeProducts = useMemo(() => products.filter((product) => product.active), [products]);
  const activeCustomers = useMemo(
    () => customers.filter((customer) => customer.active).sort((a, b) => a.name.localeCompare(b.name, 'fr')),
    [customers],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(activeProducts.map((product) => product.category).filter((value): value is string => Boolean(value)))).sort(
        (a, b) => a.localeCompare(b, 'fr'),
      ),
    [activeProducts],
  );
  const results = useMemo(() => {
    const pool = category === 'all' ? activeProducts : activeProducts.filter((product) => (product.category ?? '') === category);
    return searchProducts(pool, query, 60);
  }, [activeProducts, category, query]);
  const lineStateById = useMemo(() => new Map(lines.map((line) => [line.productId, line])), [lines]);

  // Recalcul des totaux exactement comme le service de vente (prix issus du catalogue local).
  const pricedInputs = lines
    .map((line) => ({ line, product: productById.get(line.productId) }))
    .filter((entry): entry is { line: CartLine; product: Product } => Boolean(entry.product));
  const cartInputs = pricedInputs.map(({ line, product }) => ({
    product,
    quantity: line.quantity,
    lineDiscountType: line.lineDiscountType,
    lineDiscountValue: line.lineDiscountValue,
  }));
  const subtotalOnly = computeCart(cartInputs, null, currency);
  const totals = computeCart(
    cartInputs,
    globalDiscount.type ? { type: globalDiscount.type, value: globalDiscount.value } : null,
    currency,
  );
  const cartHasItems = totals.lines.length > 0;
  const total = totals.total;

  // Montant reçu en espèces : suit le total tant que le caissier ne l'a pas saisi lui-même.
  // Quand les montants sont masqués, le champ reste vide : le caissier saisit ou utilise « Exact ».
  useEffect(() => {
    if (paymentMethod !== 'cash' || cashTouched) return;
    setCashDraft(cartHasItems && !amountsHidden ? String(total) : '');
  }, [paymentMethod, cashTouched, cartHasItems, total, amountsHidden]);

  const parsedPaid = paymentMethod === 'cash' ? parseNumberInput(cashDraft) : total;
  const paidValid = Number.isFinite(parsedPaid);
  const changeInfo = computeChange(paidValid ? parsedPaid : 0, total, currency);
  const sufficient = cartHasItems && (paymentMethod !== 'cash' || (paidValid && changeInfo.sufficient));
  const canCheckout = sufficient && !submitting;
  const quickAmounts = paymentMethod === 'cash' && cartHasItems ? roundUpAmounts(total, currency) : [];

  if (!user || !settings) return null;

  const isAdmin = user.role === 'admin';
  const displayName = (product: Product) => productDisplayName(product);

  const addToCart = (product: Product): boolean => {
    if (!product.active) return false;
    if (product.stock <= 0) {
      notify(`« ${displayName(product)} » est en rupture de stock.`, 'error');
      return false;
    }
    const step = stepForUnit(product.unit);
    const existing = lineStateById.get(product.id);
    if (existing) {
      const next = roundQty(existing.quantity + step);
      if (next > product.stock + 1e-9) {
        notify(`Stock maximum atteint pour « ${displayName(product)} » (${formatQuantity(product.stock)} ${product.unit}).`, 'info');
        return false;
      }
      setLines((current) => current.map((line) => (line.productId === product.id ? { ...line, quantity: next } : line)));
      return true;
    }
    const initial = roundQty(Math.min(step, product.stock));
    setLines((current) =>
      current.some((line) => line.productId === product.id)
        ? current
        : [...current, { productId: product.id, quantity: initial, lineDiscountType: null, lineDiscountValue: 0, discountOpen: false }],
    );
    return true;
  };

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    const normalized = raw.toLowerCase();
    const pool = category === 'all' ? activeProducts : activeProducts.filter((product) => (product.category ?? '') === category);
    const matches = searchProducts(pool, raw, 20);
    const exact = matches.find(
      (product) => (product.barcode ?? '').toLowerCase() === normalized || product.sku.toLowerCase() === normalized,
    );
    const target = exact ?? (matches.length === 1 ? matches[0] : null);
    if (!target) {
      if (matches.length > 1) notify('Plusieurs produits correspondent : précisez la recherche ou cliquez sur un produit.', 'info');
      else notify(`Aucun produit trouvé pour « ${raw} ».`, 'info');
      return;
    }
    const added = addToCart(target);
    if (added) setQuery('');
  };

  const changeQuantity = (productId: string, next: number, exceeded: boolean) => {
    const product = productById.get(productId);
    if (!product) return;
    if (exceeded) {
      notify(`Quantité limitée au stock disponible : ${formatQuantity(product.stock)} ${product.unit}.`, 'info');
    }
    setLines((current) => current.map((line) => (line.productId === productId ? { ...line, quantity: next } : line)));
  };

  const incrementLine = (line: CartLine) => {
    const product = productById.get(line.productId);
    if (!product) return;
    const next = roundQty(line.quantity + stepForUnit(product.unit));
    if (next > product.stock + 1e-9) {
      notify(`Stock maximum atteint pour « ${displayName(product)} » (${formatQuantity(product.stock)} ${product.unit}).`, 'info');
      return;
    }
    setLines((current) => current.map((entry) => (entry.productId === line.productId ? { ...entry, quantity: next } : entry)));
  };

  const decrementLine = (line: CartLine) => {
    const product = productById.get(line.productId);
    if (!product) return;
    const step = stepForUnit(product.unit);
    const next = roundQty(line.quantity - step);
    if (next <= 1e-9) {
      removeLine(line.productId);
      return;
    }
    setLines((current) => current.map((entry) => (entry.productId === line.productId ? { ...entry, quantity: next } : entry)));
  };

  const removeLine = (productId: string) => {
    setLines((current) => current.filter((line) => line.productId !== productId));
  };

  const toggleDiscount = (productId: string) => {
    setLines((current) =>
      current.map((line) => (line.productId === productId ? { ...line, discountOpen: !line.discountOpen } : line)),
    );
  };

  const updateLineDiscount = (productId: string, type: DiscountType | null, value: number) => {
    setLines((current) =>
      current.map((line) =>
        line.productId === productId ? { ...line, lineDiscountType: type, lineDiscountValue: type ? value : 0 } : line,
      ),
    );
  };

  const handleClearCart = async () => {
    const accepted = await confirm({
      title: 'Vider le panier ?',
      message: 'Tous les articles du panier seront retirés. Le catalogue et le stock ne changent pas.',
      confirmLabel: 'Vider le panier',
      cancelLabel: 'Conserver',
      tone: 'danger',
    });
    if (!accepted) return;
    setLines([]);
    setGlobalDiscount({ type: null, value: 0 });
    setSubmitError(null);
  };

  const handleCreateCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (creatingCustomer) return;
    setCustomerError(null);
    setCreatingCustomer(true);
    try {
      const created = await createCustomer(user, { name: newCustomerName, phone: newCustomerPhone });
      setCustomerId(created.id);
      setNewCustomerOpen(false);
      setNewCustomerName('');
      setNewCustomerPhone('');
      notify(`Client « ${created.name} » créé et sélectionné.`);
    } catch (caught) {
      setCustomerError(errorMessage(caught));
    } finally {
      setCreatingCustomer(false);
    }
  };

  const resetSaleForm = () => {
    setLines([]);
    setCustomerId('');
    setNewCustomerOpen(false);
    setNewCustomerName('');
    setNewCustomerPhone('');
    setCustomerError(null);
    setGlobalDiscount({ type: null, value: 0 });
    setPaymentMethod('cash');
    setCashDraft('');
    setCashTouched(false);
    setSubmitError(null);
  };

  const handleCheckout = async () => {
    if (!canCheckout) {
      if (cartHasItems && paymentMethod === 'cash' && !sufficient) {
        setSubmitError('Le montant reçu est inférieur au total à payer.');
      }
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    try {
      const result = await createSale(user, {
        items: totals.lines.map((line) => ({
          productId: line.product.id,
          quantity: line.quantity,
          lineDiscountType: line.lineDiscountType,
          lineDiscountValue: line.lineDiscountValue,
        })),
        customerId: customerId || undefined,
        globalDiscountType: totals.discountType,
        globalDiscountValue: totals.discountValue,
        paymentMethod,
        amountPaid: paymentMethod === 'cash' ? parsedPaid : undefined,
      });
      resetSaleForm();
      setCartSheetOpen(false);
      setQuery('');
      setLastSale(result);
    } catch (caught) {
      setSubmitError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  const paymentHint = (() => {
    if (paymentMethod !== 'cash' || !cartHasItems) return null;
    if (cashDraft.trim() === '') return { tone: 'muted' as const, text: 'Saisissez le montant reçu en espèces.' };
    if (!paidValid) return { tone: 'danger' as const, text: 'Montant reçu invalide.' };
    if (!changeInfo.sufficient) {
      return {
        tone: 'danger' as const,
        text: amountsHidden ? 'Le montant reçu est insuffisant.' : `Il manque ${formatAmount(total - parsedPaid, currency)}.`,
      };
    }
    return {
      tone: 'ok' as const,
      text: amountsHidden ? 'Montant reçu valide.' : `Monnaie à rendre : ${formatAmount(changeInfo.change, currency)}`,
    };
  })();

  const renderCart = () => (
    <div className="cart-panel">
      <div className="cart-head">
        <div className="cart-head-title">
          <h2>Panier</h2>
          <span className="badge badge-neutral">
            {formatQuantity(totals.totalQuantity)} article{totals.totalQuantity > 1 ? 's' : ''}
          </span>
        </div>
        {cartHasItems ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleClearCart}>
            <Icon name="trash" size={16} />
            Vider
          </button>
        ) : null}
      </div>

      <div className="cart-customer">
        <div className="cart-customer-row">
          <div className="field field-inline">
            <label className="label" htmlFor="pos-customer">
              Client
            </label>
            <select
              id="pos-customer"
              className="select"
              value={customerId}
              onChange={(event) => setCustomerId(event.target.value)}
            >
              <option value="">Client de passage</option>
              {activeCustomers.map((customer) => (
                <option key={customer.id} value={customer.id}>
                  {customer.name}
                  {customer.phone ? ` · ${customer.phone}` : ''}
                </option>
              ))}
            </select>
          </div>
          {!newCustomerOpen ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm cart-new-customer"
              onClick={() => {
                setNewCustomerOpen(true);
                setCustomerError(null);
              }}
            >
              <Icon name="plus" size={16} />
              Nouveau client
            </button>
          ) : null}
        </div>
        {newCustomerOpen ? (
          <form className="inline-form" onSubmit={handleCreateCustomer} noValidate>
            {customerError ? (
              <div className="alert alert-error" role="alert">
                <Icon name="alert" size={18} />
                <span>{customerError}</span>
              </div>
            ) : null}
            <div className="field">
              <label className="label" htmlFor="pos-new-customer-name">
                Nom du client
              </label>
              <input
                id="pos-new-customer-name"
                className="input"
                type="text"
                value={newCustomerName}
                onChange={(event) => setNewCustomerName(event.target.value)}
                maxLength={100}
                placeholder="Ex. Awa Diallo"
                autoComplete="off"
                required
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="pos-new-customer-phone">
                Téléphone <span className="label-optional">(facultatif)</span>
              </label>
              <input
                id="pos-new-customer-phone"
                className="input"
                type="tel"
                value={newCustomerPhone}
                onChange={(event) => setNewCustomerPhone(event.target.value)}
                maxLength={40}
                placeholder="Ex. +221 77 000 00 00"
                autoComplete="off"
              />
            </div>
            <div className="inline-form-actions">
              <button type="submit" className="btn btn-primary btn-sm" disabled={creatingCustomer}>
                {creatingCustomer ? 'Création…' : 'Créer et sélectionner'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setNewCustomerOpen(false);
                  setCustomerError(null);
                }}
              >
                Annuler
              </button>
            </div>
          </form>
        ) : null}
      </div>

      {!cartHasItems ? (
        <div className="cart-empty">
          <span className="cart-empty-icon" aria-hidden="true">
            <Icon name="cart" size={28} />
          </span>
          <p className="cart-empty-title">Votre panier est vide</p>
          <p className="cart-empty-text">Recherchez un produit ou scannez un code-barres pour l’ajouter.</p>
        </div>
      ) : (
        <>
          <ul className="cart-lines" aria-label="Articles du panier">
            {totals.lines.map((priced) => {
              const product = priced.product;
              const line = lineStateById.get(product.id);
              if (!line) return null;
              const name = displayName(product);
              return (
                <li key={product.id} className="cart-line">
                  <div className="cart-line-main">
                    <div className="cart-line-info">
                      <p className="cart-line-name">{name}</p>
                      <p className="cart-line-meta">
                        {formatAmount(product.price, currency)} / {product.unit}
                      </p>
                    </div>
                    <div className="cart-line-total">
                      <span className="cart-line-amount">{formatAmount(priced.lineTotal, currency)}</span>
                      {priced.lineDiscountAmount > 0 ? (
                        <span className="cart-line-save">−{formatAmount(priced.lineDiscountAmount, currency)}</span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="icon-btn cart-remove"
                      onClick={() => removeLine(product.id)}
                      aria-label={`Retirer ${name} du panier`}
                    >
                      <Icon name="trash" size={18} />
                    </button>
                  </div>
                  <div className="cart-line-controls">
                    <div className="stepper" role="group" aria-label={`Quantité de ${name}`}>
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => decrementLine(line)}
                        aria-label={`Diminuer la quantité de ${name}`}
                      >
                        <Icon name="minus" size={16} />
                      </button>
                      <QuantityInput
                        value={line.quantity}
                        max={product.stock}
                        label={`Quantité de ${name}`}
                        onChange={(next, exceeded) => changeQuantity(product.id, next, exceeded)}
                      />
                      <button
                        type="button"
                        className="stepper-btn"
                        onClick={() => incrementLine(line)}
                        disabled={line.quantity >= product.stock - 1e-9}
                        aria-label={`Augmenter la quantité de ${name}`}
                      >
                        <Icon name="plus" size={16} />
                      </button>
                    </div>
                    <span className="cart-stock-hint">
                      Stock : {formatQuantity(product.stock)} {product.unit}
                    </span>
                    <button
                      type="button"
                      className={`btn btn-ghost btn-sm cart-discount-toggle${line.lineDiscountType ? ' is-on' : ''}`}
                      aria-expanded={line.discountOpen}
                      onClick={() => toggleDiscount(product.id)}
                    >
                      <Icon name="tag" size={16} />
                      {line.lineDiscountType && priced.lineDiscountAmount > 0
                        ? `Remise −${formatAmount(priced.lineDiscountAmount, currency)}`
                        : 'Remise'}
                    </button>
                  </div>
                  {line.discountOpen ? (
                    <DiscountFields
                      type={line.lineDiscountType}
                      value={line.lineDiscountValue}
                      base={priced.lineSubtotal}
                      currency={currency}
                      labelPrefix={`Remise pour ${name}`}
                      onChange={(type, value) => updateLineDiscount(product.id, type, value)}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className="cart-summary">
            <div className="cart-global-discount">
              <span className="cart-summary-label">Remise globale</span>
              <DiscountFields
                type={globalDiscount.type}
                value={globalDiscount.value}
                base={subtotalOnly.subtotal}
                currency={currency}
                labelPrefix="Remise globale"
                onChange={(type, value) => setGlobalDiscount({ type, value })}
              />
            </div>
            <div className="summary-row">
              <span>Sous-total</span>
              <span>{formatAmount(totals.subtotal, currency)}</span>
            </div>
            {totals.discountAmount > 0 ? (
              <div className="summary-row summary-row-discount">
                <span>Remise globale</span>
                <span>−{formatAmount(totals.discountAmount, currency)}</span>
              </div>
            ) : null}
            <div className="summary-total">
              <span>Total à payer</span>
              <strong>{formatAmount(totals.total, currency)}</strong>
            </div>
          </div>

          <div className="cart-payment">
            <div className="segmented" role="group" aria-label="Mode de paiement">
              {PAYMENT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`segmented-btn${paymentMethod === option.value ? ' is-active' : ''}`}
                  aria-pressed={paymentMethod === option.value}
                  onClick={() => {
                    setPaymentMethod(option.value);
                    setSubmitError(null);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {paymentMethod === 'cash' ? (
              <div className="cash-block">
                <div className="cash-row">
                  <div className="field field-inline">
                    <label className="label" htmlFor="pos-cash">
                      Montant reçu
                    </label>
                    <input
                      id="pos-cash"
                      className="input"
                      type="text"
                      inputMode="decimal"
                      value={cashDraft}
                      onChange={(event) => {
                        setCashDraft(event.target.value);
                        setCashTouched(true);
                      }}
                      placeholder="0"
                      autoComplete="off"
                      aria-describedby="pos-payment-hint"
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary cash-exact"
                    onClick={() => {
                      setCashDraft(String(total));
                      // Montants masqués : « Exact » fige le montant saisi, sans le réafficher.
                      setCashTouched(amountsHidden);
                    }}
                  >
                    Exact
                  </button>
                </div>
                {!amountsHidden && quickAmounts.length > 0 ? (
                  <div className="quick-amounts" role="group" aria-label="Montants rapides">
                    {quickAmounts.map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setCashDraft(String(amount));
                          setCashTouched(true);
                        }}
                      >
                        {formatAmount(amount, currency)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {paymentHint ? (
              <p
                id="pos-payment-hint"
                className={`payment-hint payment-hint-${paymentHint.tone}`}
                role={paymentHint.tone === 'danger' ? 'alert' : undefined}
              >
                {paymentHint.text}
              </p>
            ) : (
              <p id="pos-payment-hint" className="sr-only">
                Paiement par {PAYMENT_OPTIONS.find((option) => option.value === paymentMethod)?.label}. Le montant reçu
                est égal au total.
              </p>
            )}

            {submitError ? (
              <div className="alert alert-error" role="alert">
                <Icon name="alert" size={18} />
                <span>{submitError}</span>
              </div>
            ) : null}

            <button
              type="button"
              className="btn btn-accent btn-lg btn-block"
              onClick={handleCheckout}
              disabled={!canCheckout}
            >
              <Icon name="check" size={20} />
              {submitting ? 'Enregistrement…' : `Encaisser ${formatAmount(totals.total, currency)}`}
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="page pos-page">
      <header className="page-head">
        <div>
          <h1>Caisse</h1>
          <p className="page-sub">Recherchez, ajoutez au panier et encaissez en quelques secondes.</p>
        </div>
        <span className="pos-shortcut-hint">
          <kbd>F2</kbd> Rechercher un produit
        </span>
      </header>

      <div className="pos-layout">
        <section className="pos-picker" aria-label="Produits">
          <form className="pos-search" onSubmit={handleSearchSubmit} role="search">
            <span className="pos-search-icon" aria-hidden="true">
              <Icon name="search" size={20} />
            </span>
            <input
              ref={searchRef}
              id="pos-search"
              className="input pos-search-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher un produit, un code-barres…"
              aria-label="Rechercher un produit ou scanner un code-barres"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              autoFocus
            />
            <kbd className="search-kbd" aria-hidden="true">
              F2
            </kbd>
          </form>
          <p className="sr-only" aria-live="polite">
            {results.length} produit{results.length > 1 ? 's' : ''} trouvé{results.length > 1 ? 's' : ''}
          </p>

          {categories.length > 0 ? (
            <div className="chip-row" role="group" aria-label="Filtrer par catégorie">
              <button
                type="button"
                className={`chip${category === 'all' ? ' is-active' : ''}`}
                aria-pressed={category === 'all'}
                onClick={() => setCategory('all')}
              >
                Tous
              </button>
              {categories.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={`chip${category === item ? ' is-active' : ''}`}
                  aria-pressed={category === item}
                  onClick={() => setCategory(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          ) : null}

          {results.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon" aria-hidden="true">
                <Icon name={activeProducts.length === 0 ? 'box' : 'search'} size={26} />
              </span>
              <p className="empty-state-title">
                {activeProducts.length === 0 ? 'Aucun produit disponible' : 'Aucun produit ne correspond'}
              </p>
              <p className="empty-state-text">
                {activeProducts.length === 0
                  ? isAdmin
                    ? 'Ajoutez des produits au catalogue pour commencer à vendre.'
                    : 'Demandez à un administrateur d’ajouter des produits au catalogue.'
                  : 'Essayez un autre mot-clé, une autre catégorie ou vérifiez l’orthographe.'}
              </p>
              {activeProducts.length === 0 && isAdmin ? (
                <Link to="/produits/nouveau" className="btn btn-primary">
                  <Icon name="plus" size={18} />
                  Nouveau produit
                </Link>
              ) : null}
            </div>
          ) : (
            <ul className="product-grid">
              {results.map((product) => {
                const out = product.stock <= 0;
                const low = !out && product.stock <= product.minStock + 1e-9;
                const name = displayName(product);
                return (
                  <li key={product.id}>
                    <button
                      type="button"
                      className="product-tile"
                      onClick={() => addToCart(product)}
                      disabled={out}
                      aria-label={`Ajouter ${name} au panier, ${formatAmount(product.price, currency)}, ${
                        out ? 'rupture de stock' : `stock ${formatQuantity(product.stock)} ${product.unit}`
                      }`}
                    >
                      <span className="tile-media">
                        {product.image ? (
                          <img src={product.image} alt="" loading="lazy" />
                        ) : (
                          <span className="tile-letter" aria-hidden="true">
                            {(product.name.trim()[0] ?? '?').toUpperCase()}
                          </span>
                        )}
                        <span className={`tile-badge badge ${out ? 'badge-danger' : low ? 'badge-warn' : 'badge-neutral'}`}>
                          {out
                            ? 'Rupture'
                            : low
                              ? `Stock bas · ${formatQuantity(product.stock)}`
                              : `${formatQuantity(product.stock)} ${product.unit}`}
                        </span>
                      </span>
                      <span className="tile-body">
                        <span className="tile-name">{product.name}</span>
                        {product.variantLabel ? <span className="tile-variant">{product.variantLabel}</span> : null}
                        <span className="tile-price">{formatAmount(product.price, currency)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {wide ? (
          <aside className="pos-aside" aria-label="Panier">
            <div className="card cart-card">{renderCart()}</div>
          </aside>
        ) : (
          <>
            <div className="cart-bar">
              <div className="cart-bar-info">
                <span className="cart-bar-count">
                  {cartHasItems
                    ? `${formatQuantity(totals.totalQuantity)} article${totals.totalQuantity > 1 ? 's' : ''}`
                    : 'Panier vide'}
                </span>
                <strong className="cart-bar-total">{formatAmount(totals.total, currency)}</strong>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCartSheetOpen(true)}
                disabled={!cartHasItems}
              >
                <Icon name="cart" size={18} />
                Voir le panier
              </button>
            </div>
            {cartSheetOpen ? (
              <Modal title="Panier" sheet onClose={() => setCartSheetOpen(false)} className="cart-sheet">
                {renderCart()}
              </Modal>
            ) : null}
          </>
        )}
      </div>

      {lastSale ? (
        <Modal
          title="Vente enregistrée"
          size="sm"
          onClose={() => setLastSale(null)}
          footer={
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setLastSale(null)}>
                Nouvelle vente
              </button>
              <Link to={`/recu/${lastSale.sale.id}`} className="btn btn-primary" onClick={() => setLastSale(null)}>
                <Icon name="receipt" size={18} />
                Voir le reçu
              </Link>
            </div>
          }
        >
          <div className="success-panel">
            <span className="success-icon" aria-hidden="true">
              <Icon name="check" size={34} strokeWidth={2.6} />
            </span>
            <p className="success-receipt mono">{lastSale.sale.receiptNumber}</p>
            <p className="success-total">{formatAmount(lastSale.sale.total, currency)}</p>
            <dl className="success-details">
              <div>
                <dt>Mode de paiement</dt>
                <dd>{PAYMENT_OPTIONS.find((option) => option.value === lastSale.sale.paymentMethod)?.label}</dd>
              </div>
              {lastSale.sale.paymentMethod === 'cash' ? (
                <div>
                  <dt>Montant reçu</dt>
                  <dd>{formatAmount(lastSale.sale.amountPaid, currency)}</dd>
                </div>
              ) : null}
              {lastSale.sale.changeGiven > 0 ? (
                <div className="success-change">
                  <dt>Monnaie à rendre</dt>
                  <dd>{formatAmount(lastSale.sale.changeGiven, currency)}</dd>
                </div>
              ) : null}
              {lastSale.sale.customerName ? (
                <div>
                  <dt>Client</dt>
                  <dd>
                    {lastSale.sale.customerName}
                    {lastSale.sale.pointsEarned > 0 ? ` · +${lastSale.sale.pointsEarned} point(s)` : ''}
                  </dd>
                </div>
              ) : null}
            </dl>
            {lastSale.lowStockAlerts.length > 0 ? (
              <div className="success-alerts" role="status">
                <p className="success-alerts-title">
                  <Icon name="alert" size={16} />
                  Stock bas après cette vente
                </p>
                <ul>
                  {lastSale.lowStockAlerts.map((product) => (
                    <li key={product.id}>
                      {displayName(product)} : {formatQuantity(product.stock)} {product.unit}
                      {product.stock <= 0 ? ' (rupture)' : ''}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
