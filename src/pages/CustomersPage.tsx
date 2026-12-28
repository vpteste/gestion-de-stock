import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { productDisplayName } from '../lib/dashboard';
import { dateStamp, formatDateTime } from '../lib/dates';
import { downloadTextFile } from '../lib/download';
import { errorMessage } from '../lib/errors';
import { normalizeText } from '../lib/fuzzy';
import { formatQuantity } from '../lib/money';
import { createCustomer, setCustomerActive, updateCustomer, type CustomerInput } from '../services/customers';
import { customersToCsv, PAYMENT_METHOD_LABELS } from '../services/exporters';
import { useApp } from '../state/AppContext';
import type { Customer, Sale } from '../types';

const EMPTY_CUSTOMERS: Customer[] = [];
const EMPTY_SALES: Sale[] = [];

/** Clients : fiches, historique d’achats, fidélité, archivage et réactivation. */
export function CustomersPage() {
  const { user, settings, notify, confirm, formatAmount } = useApp();
  const customers = useLiveQuery(() => db.customers.toArray(), [], EMPTY_CUSTOMERS);
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], EMPTY_SALES);
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Customer | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeAll = useMemo(() => customers.filter((customer) => customer.active), [customers]);
  const archivedAll = useMemo(() => customers.filter((customer) => !customer.active), [customers]);

  const rows = useMemo(() => {
    const normalized = normalizeText(query);
    const pool = tab === 'active' ? activeAll : archivedAll;
    return pool
      .filter((customer) => {
        if (!normalized) return true;
        return normalizeText([customer.name, customer.phone, customer.email, customer.address].join(' ')).includes(normalized);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [tab, activeAll, archivedAll, query]);

  const salesByCustomer = useMemo(() => {
    const map = new Map<string, Sale[]>();
    for (const sale of sales) {
      if (!sale.customerId) continue;
      const list = map.get(sale.customerId);
      if (list) list.push(sale);
      else map.set(sale.customerId, [sale]);
    }
    return map;
  }, [sales]);

  if (!user || !settings) return null;
  const currency = settings.currency;
  const detail = detailId ? customers.find((customer) => customer.id === detailId) ?? null : null;
  const detailSales = detail ? salesByCustomer.get(detail.id) ?? [] : [];
  const totalPoints = activeAll.reduce((sum, customer) => sum + customer.loyaltyPoints, 0);

  const handleToggleActive = async (customer: Customer) => {
    if (customer.active) {
      const accepted = await confirm({
        title: `Archiver « ${customer.name} » ?`,
        message:
          'Le client ne sera plus proposé à la caisse. Son historique de ventes et ses points restent conservés, et vous pourrez le réactiver à tout moment.',
        confirmLabel: 'Archiver',
        tone: 'danger',
      });
      if (!accepted) return;
    }
    setBusyId(customer.id);
    try {
      await setCustomerActive(user, customer.id, !customer.active);
      notify(customer.active ? `Client archivé : ${customer.name}.` : `Client réactivé : ${customer.name}.`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = () => {
    const sorted = customers.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    downloadTextFile(`clients-${dateStamp(Date.now())}.csv`, customersToCsv(sorted), 'text/csv;charset=utf-8');
    notify('Liste des clients exportée en CSV.');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Relation client</p>
          <h1>Clients</h1>
          <p className="page-sub">
            {activeAll.length} client{activeAll.length > 1 ? 's' : ''} actif{activeAll.length > 1 ? 's' : ''} ·{' '}
            {formatQuantity(totalPoints)} point{totalPoints > 1 ? 's' : ''} de fidélité en circulation
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            <Icon name="download" size={18} />
            Exporter CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={18} />
            Nouveau client
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Statut des clients">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'active'}
            className={`tab${tab === 'active' ? ' is-active' : ''}`}
            onClick={() => setTab('active')}
          >
            Actifs
            <span className="tab-count">{activeAll.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'archived'}
            className={`tab${tab === 'archived' ? ' is-active' : ''}`}
            onClick={() => setTab('archived')}
          >
            Archivés
            <span className="tab-count">{archivedAll.length}</span>
          </button>
        </div>
        <div className="toolbar-filters">
          <div className="search-field">
            <span className="search-field-icon" aria-hidden="true">
              <Icon name="search" size={18} />
            </span>
            <input
              className="input search-field-input"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Rechercher (nom, téléphone, e-mail…)"
              aria-label="Rechercher un client"
            />
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="users" size={26} />
          </span>
          <p className="empty-state-title">
            {tab === 'active'
              ? customers.length === 0
                ? 'Aucun client pour l’instant'
                : 'Aucun client ne correspond'
              : 'Aucun client archivé'}
          </p>
          <p className="empty-state-text">
            {tab === 'active'
              ? customers.length === 0
                ? 'Créez une fiche client pour suivre ses achats et ses points de fidélité. Vous pouvez aussi le faire en caisse.'
                : 'Modifiez la recherche pour retrouver le client.'
              : 'Les clients archivés apparaissent ici. Vous pouvez les réactiver à tout moment.'}
          </p>
          {tab === 'active' && customers.length === 0 ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              <Icon name="plus" size={18} />
              Nouveau client
            </button>
          ) : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col" className="col-optional">
                  Téléphone
                </th>
                <th scope="col" className="num">
                  Points
                </th>
                <th scope="col" className="num col-optional">
                  Total dépensé
                </th>
                <th scope="col" className="num col-optional">
                  Visites
                </th>
                <th scope="col" className="col-optional">
                  Dernière visite
                </th>
                <th scope="col" className="cell-action">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((customer) => (
                <tr key={customer.id}>
                  <td>
                    <div className="product-cell">
                      <span className="avatar avatar-soft" aria-hidden="true">
                        {(customer.name.trim()[0] ?? '?').toUpperCase()}
                      </span>
                      <span className="product-cell-text">
                        <span className="product-cell-name">{customer.name}</span>
                        {customer.email ? <span className="cell-sub">{customer.email}</span> : null}
                      </span>
                    </div>
                  </td>
                  <td className="col-optional">{customer.phone || '—'}</td>
                  <td className="num">
                    <span className="badge badge-brand">{formatQuantity(customer.loyaltyPoints)} pts</span>
                  </td>
                  <td className="num col-optional">{formatAmount(customer.totalSpent, currency)}</td>
                  <td className="num col-optional">{customer.visitCount}</td>
                  <td className="col-optional nowrap">{customer.lastVisitAt ? formatDateTime(customer.lastVisitAt) : '—'}</td>
                  <td className="cell-action">
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setDetailId(customer.id)}
                        aria-label={`Voir la fiche de ${customer.name}`}
                      >
                        Fiche
                      </button>
                      {customer.active ? (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setEditing(customer)}
                            aria-label={`Modifier ${customer.name}`}
                          >
                            <Icon name="edit" size={16} />
                            Modifier
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleToggleActive(customer)}
                            disabled={busyId === customer.id}
                            aria-label={`Archiver ${customer.name}`}
                          >
                            <Icon name="archive" size={16} />
                            Archiver
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleToggleActive(customer)}
                          disabled={busyId === customer.id}
                          aria-label={`Réactiver ${customer.name}`}
                        >
                          <Icon name="rotate" size={16} />
                          Réactiver
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <CustomerFormModal
          customer={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            notify(editing === 'new' ? `Client créé : ${saved.name}.` : `Client mis à jour : ${saved.name}.`);
            setEditing(null);
          }}
        />
      ) : null}

      {detail ? (
        <Modal
          title={detail.name}
          description={detail.active ? 'Client actif' : 'Client archivé'}
          onClose={() => setDetailId(null)}
          size="lg"
          footer={
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setDetailId(null)}>
                Fermer
              </button>
              {detail.active ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setDetailId(null);
                    setEditing(detail);
                  }}
                >
                  <Icon name="edit" size={18} />
                  Modifier la fiche
                </button>
              ) : null}
            </div>
          }
        >
          <div className="customer-detail">
            <div className="customer-stats">
              <div className="mini-stat">
                <span className="mini-stat-label">Points de fidélité</span>
                <strong>{formatQuantity(detail.loyaltyPoints)}</strong>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Total dépensé</span>
                <strong>{formatAmount(detail.totalSpent, currency)}</strong>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Visites</span>
                <strong>{detail.visitCount}</strong>
              </div>
            </div>

            <dl className="detail-grid">
              <div>
                <dt>Téléphone</dt>
                <dd>{detail.phone || '—'}</dd>
              </div>
              <div>
                <dt>E-mail</dt>
                <dd>{detail.email || '—'}</dd>
              </div>
              <div>
                <dt>Adresse</dt>
                <dd>{detail.address || '—'}</dd>
              </div>
              <div>
                <dt>Dernière visite</dt>
                <dd>{detail.lastVisitAt ? formatDateTime(detail.lastVisitAt) : '—'}</dd>
              </div>
            </dl>
            {detail.notes ? (
              <div className="note-box">
                <span className="label">Notes</span>
                <p>{detail.notes}</p>
              </div>
            ) : null}

            <div>
              <h3 className="section-title">Historique des achats</h3>
              {detailSales.length === 0 ? (
                <p className="muted">Aucune vente enregistrée pour ce client.</p>
              ) : (
                <ul className="history-list">
                  {detailSales.map((sale) => (
                    <li key={sale.id} className="history-row">
                      <div className="history-main">
                        <span className="mono receipt-number">{sale.receiptNumber}</span>
                        <span className="cell-sub">
                          {formatDateTime(sale.createdAt)} · {PAYMENT_METHOD_LABELS[sale.paymentMethod]}
                          {sale.pointsEarned > 0 ? ` · +${sale.pointsEarned} pt(s)` : ''}
                        </span>
                        <span className="history-items">
                          {sale.items.map((item) => `${formatQuantity(item.quantity)} × ${productDisplayName(item)}`).join(', ')}
                        </span>
                      </div>
                      <div className="history-side">
                        <strong>{formatAmount(sale.total, currency)}</strong>
                        <Link to={`/recu/${sale.id}`} className="btn btn-ghost btn-sm" onClick={() => setDetailId(null)}>
                          Reçu
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

interface CustomerFormModalProps {
  customer: Customer | null;
  onClose: () => void;
  onSaved: (customer: Customer) => void;
}

function CustomerFormModal({ customer, onClose, onSaved }: CustomerFormModalProps) {
  const { user } = useApp();
  const [name, setName] = useState(customer?.name ?? '');
  const [phone, setPhone] = useState(customer?.phone ?? '');
  const [email, setEmail] = useState(customer?.email ?? '');
  const [address, setAddress] = useState(customer?.address ?? '');
  const [notes, setNotes] = useState(customer?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || saving) return;
    setError(null);
    setSaving(true);
    try {
      const input: CustomerInput = { name, phone, email, address, notes };
      const saved = customer ? await updateCustomer(user, customer.id, input) : await createCustomer(user, input);
      onSaved(saved);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={customer ? 'Modifier le client' : 'Nouveau client'}
      description={customer ? 'Mettez à jour les coordonnées et les notes.' : 'Le client pourra être sélectionné à la caisse et cumuler des points.'}
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="customer-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement…' : customer ? 'Enregistrer' : 'Créer le client'}
          </button>
        </div>
      }
    >
      <form id="customer-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="field">
          <label className="label" htmlFor="customer-name">
            Nom complet
          </label>
          <input
            id="customer-name"
            className="input"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder="Ex. Awa Diallo"
            autoComplete="off"
            required
            data-autofocus
          />
        </div>
        <div className="form-grid-2">
          <div className="field">
            <label className="label" htmlFor="customer-phone">
              Téléphone <span className="label-optional">(facultatif)</span>
            </label>
            <input
              id="customer-phone"
              className="input"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              maxLength={40}
              placeholder="Ex. +221 77 000 00 00"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="customer-email">
              E-mail <span className="label-optional">(facultatif)</span>
            </label>
            <input
              id="customer-email"
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              maxLength={120}
              placeholder="Ex. awa@example.com"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="customer-address">
            Adresse <span className="label-optional">(facultatif)</span>
          </label>
          <input
            id="customer-address"
            className="input"
            type="text"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            maxLength={300}
            placeholder="Quartier, ville…"
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="customer-notes">
            Notes <span className="label-optional">(facultatif)</span>
          </label>
          <textarea
            id="customer-notes"
            className="textarea"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            placeholder="Préférences, informations utiles…"
          />
        </div>
      </form>
    </Modal>
  );
}
