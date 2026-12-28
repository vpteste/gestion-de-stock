import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { productDisplayName, sumSales } from '../lib/dashboard';
import { DAY_MS, dateStamp, formatDateTime, startOfDay } from '../lib/dates';
import { downloadTextFile } from '../lib/download';
import { normalizeText } from '../lib/fuzzy';
import { formatQuantity } from '../lib/money';
import { PAYMENT_METHOD_LABELS, salesToCsv } from '../services/exporters';
import { useApp } from '../state/AppContext';
import type { Sale } from '../types';

const EMPTY_SALES: Sale[] = [];

type Period = 'today' | '7d' | '30d' | 'all';

const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Aujourd’hui' },
  { value: '7d', label: '7 derniers jours' },
  { value: '30d', label: '30 derniers jours' },
  { value: 'all', label: 'Tout l’historique' },
];

/** Historique des ventes : filtres, détail des lignes, accès au reçu et export CSV. */
export function SalesPage() {
  const { user, settings, notify, formatAmount } = useApp();
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], EMPTY_SALES);
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState<Period>('30d');
  const [payment, setPayment] = useState<string>('all');
  const [selected, setSelected] = useState<Sale | null>(null);

  const filtered = useMemo(() => {
    const now = Date.now();
    const from =
      period === 'today'
        ? startOfDay(now)
        : period === '7d'
          ? startOfDay(now - 6 * DAY_MS)
          : period === '30d'
            ? startOfDay(now - 29 * DAY_MS)
            : 0;
    const normalized = normalizeText(query);
    return sales.filter((sale) => {
      if (sale.createdAt < from) return false;
      if (payment !== 'all' && sale.paymentMethod !== payment) return false;
      if (!normalized) return true;
      const haystack = normalizeText(
        [
          sale.receiptNumber,
          sale.customerName ?? '',
          sale.userName,
          PAYMENT_METHOD_LABELS[sale.paymentMethod],
          ...sale.items.map((item) => `${item.name} ${item.variantLabel ?? ''} ${item.sku}`),
        ].join(' '),
      );
      return haystack.includes(normalized);
    });
  }, [sales, period, payment, query]);

  if (!user || !settings) return null;
  const currency = settings.currency;
  const isAdmin = user.role === 'admin';
  const summary = sumSales(filtered);

  const handleExport = () => {
    downloadTextFile(`ventes-${dateStamp(Date.now())}.csv`, salesToCsv(filtered), 'text/csv;charset=utf-8');
    notify(`${filtered.length} vente${filtered.length > 1 ? 's' : ''} exportée${filtered.length > 1 ? 's' : ''} en CSV.`);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Caisse</p>
          <h1>Ventes</h1>
          <p className="page-sub">Retrouvez chaque ticket, ouvrez le reçu ou exportez votre historique.</p>
        </div>
        <div className="page-actions">
          <Link to="/caisse" className="btn btn-primary">
            <Icon name="cart" size={18} />
            Nouvelle vente
          </Link>
          {isAdmin ? (
            <button type="button" className="btn btn-secondary" onClick={handleExport}>
              <Icon name="download" size={18} />
              Exporter CSV
            </button>
          ) : null}
        </div>
      </header>

      <div className="stat-strip" aria-label="Résumé des ventes filtrées">
        <div className="stat-pill">
          <span className="stat-pill-value">{summary.count}</span>
          <span className="stat-pill-label">vente{summary.count > 1 ? 's' : ''} affichée{summary.count > 1 ? 's' : ''}</span>
        </div>
        <div className="stat-pill stat-pill-brand">
          <span className="stat-pill-value">{formatAmount(summary.total, currency)}</span>
          <span className="stat-pill-label">chiffre d’affaires</span>
        </div>
        <div className="stat-pill">
          <span className="stat-pill-value">{formatAmount(summary.average, currency)}</span>
          <span className="stat-pill-label">panier moyen</span>
        </div>
        <div className="stat-pill">
          <span className="stat-pill-value">{formatQuantity(summary.items)}</span>
          <span className="stat-pill-label">articles vendus</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="search-field toolbar-grow">
          <span className="search-field-icon" aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <input
            className="input search-field-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un reçu, un client, un produit…"
            aria-label="Rechercher une vente"
          />
        </div>
        <div className="toolbar-filters">
          <select
            className="select toolbar-select"
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
            aria-label="Période"
          >
            {PERIODS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            className="select toolbar-select"
            value={payment}
            onChange={(event) => setPayment(event.target.value)}
            aria-label="Mode de paiement"
          >
            <option value="all">Tous les paiements</option>
            {(Object.keys(PAYMENT_METHOD_LABELS) as (keyof typeof PAYMENT_METHOD_LABELS)[]).map((method) => (
              <option key={method} value={method}>
                {PAYMENT_METHOD_LABELS[method]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="receipt" size={26} />
          </span>
          <p className="empty-state-title">{sales.length === 0 ? 'Aucune vente enregistrée' : 'Aucune vente ne correspond'}</p>
          <p className="empty-state-text">
            {sales.length === 0
              ? 'Ouvrez la caisse pour enregistrer votre première vente.'
              : 'Élargissez la période ou modifiez la recherche pour retrouver une vente.'}
          </p>
          {sales.length === 0 ? (
            <Link to="/caisse" className="btn btn-primary">
              <Icon name="cart" size={18} />
              Ouvrir la caisse
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Reçu</th>
                <th scope="col">Date</th>
                <th scope="col">Client</th>
                <th scope="col" className="col-optional">
                  Vendeur
                </th>
                <th scope="col" className="num col-optional">
                  Articles
                </th>
                <th scope="col">Paiement</th>
                <th scope="col" className="num">
                  Total
                </th>
                <th scope="col" className="cell-action">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((sale) => (
                <tr key={sale.id}>
                  <td>
                    <span className="mono receipt-number">{sale.receiptNumber}</span>
                  </td>
                  <td className="nowrap">{formatDateTime(sale.createdAt)}</td>
                  <td>{sale.customerName ?? 'Client de passage'}</td>
                  <td className="col-optional">{sale.userName}</td>
                  <td className="num col-optional">{formatQuantity(sale.items.reduce((sum, item) => sum + item.quantity, 0))}</td>
                  <td>{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</td>
                  <td className="num">
                    <strong>{formatAmount(sale.total, currency)}</strong>
                  </td>
                  <td className="cell-action">
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setSelected(sale)}
                        aria-label={`Voir le détail de la vente ${sale.receiptNumber}`}
                      >
                        Détail
                      </button>
                      <Link
                        to={`/recu/${sale.id}`}
                        className="btn btn-secondary btn-sm"
                        aria-label={`Voir le reçu ${sale.receiptNumber}`}
                      >
                        <Icon name="receipt" size={16} />
                        Reçu
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected ? (
        <Modal
          title={`Vente ${selected.receiptNumber}`}
          description={formatDateTime(selected.createdAt)}
          onClose={() => setSelected(null)}
          size="md"
          footer={
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setSelected(null)}>
                Fermer
              </button>
              <Link to={`/recu/${selected.id}`} className="btn btn-primary" onClick={() => setSelected(null)}>
                <Icon name="receipt" size={18} />
                Ouvrir le reçu
              </Link>
            </div>
          }
        >
          <div className="sale-detail">
            <dl className="detail-grid">
              <div>
                <dt>Client</dt>
                <dd>{selected.customerName ?? 'Client de passage'}</dd>
              </div>
              <div>
                <dt>Vendeur</dt>
                <dd>{selected.userName}</dd>
              </div>
              <div>
                <dt>Paiement</dt>
                <dd>{PAYMENT_METHOD_LABELS[selected.paymentMethod]}</dd>
              </div>
              <div>
                <dt>Montant reçu</dt>
                <dd>
                  {formatAmount(selected.amountPaid, currency)}
                  {selected.changeGiven > 0 ? ` · monnaie ${formatAmount(selected.changeGiven, currency)}` : ''}
                </dd>
              </div>
            </dl>
            <ul className="sale-detail-lines">
              {selected.items.map((item) => (
                <li key={item.productId}>
                  <div>
                    <span className="sale-detail-name">{productDisplayName(item)}</span>
                    <span className="cell-sub">
                      {formatQuantity(item.quantity)} {item.unit} × {formatAmount(item.unitPrice, currency)}
                      {item.lineDiscountAmount > 0 ? ` · remise −${formatAmount(item.lineDiscountAmount, currency)}` : ''}
                    </span>
                  </div>
                  <strong>{formatAmount(item.lineTotal, currency)}</strong>
                </li>
              ))}
            </ul>
            <dl className="sale-detail-totals">
              <div>
                <dt>Sous-total</dt>
                <dd>{formatAmount(selected.subtotal, currency)}</dd>
              </div>
              {selected.discountAmount > 0 ? (
                <div>
                  <dt>Remise{selected.discountType === 'percent' ? ` (${formatQuantity(selected.discountValue)} %)` : ''}</dt>
                  <dd>−{formatAmount(selected.discountAmount, currency)}</dd>
                </div>
              ) : null}
              <div className="sale-detail-total">
                <dt>Total</dt>
                <dd>{formatAmount(selected.total, currency)}</dd>
              </div>
              {selected.pointsEarned > 0 ? (
                <div>
                  <dt>Points de fidélité gagnés</dt>
                  <dd>+{selected.pointsEarned}</dd>
                </div>
              ) : null}
            </dl>
            {selected.note ? <p className="muted">Note : {selected.note}</p> : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
