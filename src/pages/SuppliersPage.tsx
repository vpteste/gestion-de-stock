import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { productDisplayName } from '../lib/dashboard';
import { dateStamp } from '../lib/dates';
import { downloadTextFile } from '../lib/download';
import { errorMessage } from '../lib/errors';
import { normalizeText } from '../lib/fuzzy';
import { formatQuantity } from '../lib/money';
import { suppliersToCsv } from '../services/exporters';
import {
  createSupplier,
  setSupplierActive,
  updateSupplier,
  type SupplierInput,
} from '../services/suppliers';
import { useApp } from '../state/AppContext';
import type { Product, Supplier } from '../types';

const EMPTY_SUPPLIERS: Supplier[] = [];
const EMPTY_PRODUCTS: Product[] = [];

/** Carnet de fournisseurs : fiches, coordonnées, produits fournis, archivage et export CSV. */
export function SuppliersPage() {
  const { user, settings, notify, confirm, formatAmount } = useApp();
  const suppliers = useLiveQuery(() => db.suppliers.toArray(), [], EMPTY_SUPPLIERS);
  const products = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const activeAll = useMemo(() => suppliers.filter((supplier) => supplier.active), [suppliers]);
  const archivedAll = useMemo(() => suppliers.filter((supplier) => !supplier.active), [suppliers]);

  const productsBySupplier = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const product of products) {
      if (!product.supplierId) continue;
      const list = map.get(product.supplierId);
      if (list) list.push(product);
      else map.set(product.supplierId, [product]);
    }
    return map;
  }, [products]);

  const rows = useMemo(() => {
    const normalized = normalizeText(query);
    const pool = tab === 'active' ? activeAll : archivedAll;
    return pool
      .filter((supplier) => {
        if (!normalized) return true;
        return normalizeText(
          [supplier.name, supplier.contactName, supplier.phone, supplier.email, supplier.address, supplier.notes].join(' '),
        ).includes(normalized);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [tab, activeAll, archivedAll, query]);

  if (!user || !settings) return null;
  const currency = settings.currency;
  const detail = detailId ? suppliers.find((supplier) => supplier.id === detailId) ?? null : null;
  const detailProducts = detail
    ? (productsBySupplier.get(detail.id) ?? []).slice().sort((a, b) => {
        if (a.active !== b.active) return a.active ? -1 : 1;
        return productDisplayName(a).localeCompare(productDisplayName(b), 'fr');
      })
    : [];
  const linkedCount = (supplierId: string) => (productsBySupplier.get(supplierId) ?? []).filter((product) => product.active).length;

  const handleToggleActive = async (supplier: Supplier) => {
    if (supplier.active) {
      const linked = linkedCount(supplier.id);
      const accepted = await confirm({
        title: `Archiver « ${supplier.name} » ?`,
        message:
          linked > 0
            ? `Le fournisseur ne sera plus proposé pour les nouveaux produits. ${linked} produit${linked > 1 ? 's' : ''} lié${linked > 1 ? 's restent' : ' reste'} conservé${linked > 1 ? 's' : ''} avec leur référence, et vous pourrez le réactiver à tout moment.`
            : 'Le fournisseur ne sera plus proposé pour les nouveaux produits. Vous pourrez le réactiver à tout moment.',
        confirmLabel: 'Archiver',
        tone: 'danger',
      });
      if (!accepted) return;
    }
    setBusyId(supplier.id);
    try {
      await setSupplierActive(user, supplier.id, !supplier.active);
      notify(supplier.active ? `Fournisseur archivé : ${supplier.name}.` : `Fournisseur réactivé : ${supplier.name}.`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = () => {
    const sorted = suppliers.slice().sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    downloadTextFile(`fournisseurs-${dateStamp(Date.now())}.csv`, suppliersToCsv(sorted), 'text/csv;charset=utf-8');
    notify('Carnet de fournisseurs exporté en CSV.');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Approvisionnement</p>
          <h1>Fournisseurs</h1>
          <p className="page-sub">
            {activeAll.length} fournisseur{activeAll.length > 1 ? 's' : ''} actif{activeAll.length > 1 ? 's' : ''} ·{' '}
            {products.filter((product) => product.active && product.supplierId).length} produit
            {products.filter((product) => product.active && product.supplierId).length > 1 ? 's' : ''} lié
            {products.filter((product) => product.active && product.supplierId).length > 1 ? 's' : ''}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            <Icon name="download" size={18} />
            Exporter CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={18} />
            Nouveau fournisseur
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Statut des fournisseurs">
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
              placeholder="Rechercher (nom, contact, téléphone…)"
              aria-label="Rechercher un fournisseur"
            />
          </div>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="truck" size={26} />
          </span>
          <p className="empty-state-title">
            {tab === 'active'
              ? suppliers.length === 0
                ? 'Aucun fournisseur pour l’instant'
                : 'Aucun fournisseur ne correspond'
              : 'Aucun fournisseur archivé'}
          </p>
          <p className="empty-state-text">
            {tab === 'active'
              ? suppliers.length === 0
                ? 'Créez une fiche fournisseur pour garder ses coordonnées et retrouver les produits qu’il vous fournit.'
                : 'Modifiez la recherche pour retrouver le fournisseur.'
              : 'Les fournisseurs archivés apparaissent ici. Vous pouvez les réactiver à tout moment.'}
          </p>
          {tab === 'active' && suppliers.length === 0 ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
              <Icon name="plus" size={18} />
              Nouveau fournisseur
            </button>
          ) : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Fournisseur</th>
                <th scope="col" className="col-optional">
                  Contact
                </th>
                <th scope="col" className="col-optional">
                  Téléphone
                </th>
                <th scope="col" className="num">
                  Produits fournis
                </th>
                <th scope="col" className="cell-action">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((supplier) => {
                const count = linkedCount(supplier.id);
                return (
                  <tr key={supplier.id}>
                    <td>
                      <div className="product-cell">
                        <span className="avatar avatar-soft" aria-hidden="true">
                          {(supplier.name.trim()[0] ?? '?').toUpperCase()}
                        </span>
                        <span className="product-cell-text">
                          <span className="product-cell-name">{supplier.name}</span>
                          {supplier.email ? <span className="cell-sub">{supplier.email}</span> : null}
                        </span>
                      </div>
                    </td>
                    <td className="col-optional">{supplier.contactName || '—'}</td>
                    <td className="col-optional">{supplier.phone || '—'}</td>
                    <td className="num">
                      <span className={`badge ${count > 0 ? 'badge-brand' : 'badge-neutral'}`}>
                        {count} produit{count > 1 ? 's' : ''}
                      </span>
                    </td>
                    <td className="cell-action">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setDetailId(supplier.id)}
                          aria-label={`Voir la fiche de ${supplier.name}`}
                        >
                          Fiche
                        </button>
                        {supplier.active ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setEditing(supplier)}
                              aria-label={`Modifier ${supplier.name}`}
                            >
                              <Icon name="edit" size={16} />
                              Modifier
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleToggleActive(supplier)}
                              disabled={busyId === supplier.id}
                              aria-label={`Archiver ${supplier.name}`}
                            >
                              <Icon name="archive" size={16} />
                              Archiver
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleToggleActive(supplier)}
                            disabled={busyId === supplier.id}
                            aria-label={`Réactiver ${supplier.name}`}
                          >
                            <Icon name="rotate" size={16} />
                            Réactiver
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing ? (
        <SupplierFormModal
          supplier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            notify(editing === 'new' ? `Fournisseur créé : ${saved.name}.` : `Fournisseur mis à jour : ${saved.name}.`);
            setEditing(null);
          }}
        />
      ) : null}

      {detail ? (
        <Modal
          title={detail.name}
          description={detail.active ? 'Fournisseur actif' : 'Fournisseur archivé'}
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
                <span className="mini-stat-label">Produits fournis</span>
                <strong>{detailProducts.filter((product) => product.active).length}</strong>
              </div>
              <div className="mini-stat">
                <span className="mini-stat-label">Archivés</span>
                <strong>{detailProducts.filter((product) => !product.active).length}</strong>
              </div>
            </div>

            <dl className="detail-grid">
              <div>
                <dt>Personne de contact</dt>
                <dd>{detail.contactName || '—'}</dd>
              </div>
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
            </dl>
            {detail.notes ? (
              <div className="note-box">
                <span className="label">Notes</span>
                <p>{detail.notes}</p>
              </div>
            ) : null}

            <div>
              <h3 className="section-title">Produits fournis</h3>
              {detailProducts.length === 0 ? (
                <p className="muted">
                  Aucun produit n’est lié à ce fournisseur. Choisissez-le dans la fiche d’un produit pour le retrouver
                  ici.
                </p>
              ) : (
                <ul className="history-list">
                  {detailProducts.map((product) => (
                    <li key={product.id} className="history-row">
                      <div className="history-main">
                        <span className="product-cell-name">{productDisplayName(product)}</span>
                        <span className="cell-sub">
                          {product.sku}
                          {!product.active ? ' · archivé' : ''}
                        </span>
                      </div>
                      <div className="history-side supplier-product-side">
                        <strong>{formatAmount(product.price, currency)}</strong>
                        <span className="cell-sub">
                          Stock : {formatQuantity(product.stock)} {product.unit}
                        </span>
                        {product.active ? (
                          <Link
                            to={`/produits/${product.id}`}
                            className="btn btn-ghost btn-sm"
                            onClick={() => setDetailId(null)}
                          >
                            Ouvrir
                          </Link>
                        ) : null}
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

interface SupplierFormModalProps {
  supplier: Supplier | null;
  onClose: () => void;
  onSaved: (supplier: Supplier) => void;
}

function SupplierFormModal({ supplier, onClose, onSaved }: SupplierFormModalProps) {
  const { user } = useApp();
  const [name, setName] = useState(supplier?.name ?? '');
  const [contactName, setContactName] = useState(supplier?.contactName ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [email, setEmail] = useState(supplier?.email ?? '');
  const [address, setAddress] = useState(supplier?.address ?? '');
  const [notes, setNotes] = useState(supplier?.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || saving) return;
    setError(null);
    setSaving(true);
    try {
      const input: SupplierInput = { name, contactName, phone, email, address, notes };
      const saved = supplier ? await updateSupplier(user, supplier.id, input) : await createSupplier(user, input);
      onSaved(saved);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={supplier ? 'Modifier le fournisseur' : 'Nouveau fournisseur'}
      description={
        supplier
          ? 'Mettez à jour les coordonnées et les notes du fournisseur.'
          : 'Le fournisseur pourra être associé aux produits du catalogue.'
      }
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="supplier-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement…' : supplier ? 'Enregistrer' : 'Créer le fournisseur'}
          </button>
        </div>
      }
    >
      <form id="supplier-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="field">
          <label className="label" htmlFor="supplier-name">
            Nom du fournisseur
          </label>
          <input
            id="supplier-name"
            className="input"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            placeholder="Ex. Papeterie du Plateau"
            autoComplete="off"
            required
            data-autofocus
          />
        </div>
        <div className="form-grid-2">
          <div className="field">
            <label className="label" htmlFor="supplier-contact">
              Personne de contact <span className="label-optional">(facultatif)</span>
            </label>
            <input
              id="supplier-contact"
              className="input"
              type="text"
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              maxLength={100}
              placeholder="Ex. M. Ndiaye"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="supplier-phone">
              Téléphone <span className="label-optional">(facultatif)</span>
            </label>
            <input
              id="supplier-phone"
              className="input"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              maxLength={40}
              placeholder="Ex. +221 33 000 00 00"
              autoComplete="off"
            />
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="supplier-email">
            E-mail <span className="label-optional">(facultatif)</span>
          </label>
          <input
            id="supplier-email"
            className="input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            maxLength={120}
            placeholder="Ex. contact@fournisseur.com"
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="supplier-address">
            Adresse <span className="label-optional">(facultatif)</span>
          </label>
          <input
            id="supplier-address"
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
          <label className="label" htmlFor="supplier-notes">
            Notes <span className="label-optional">(facultatif)</span>
          </label>
          <textarea
            id="supplier-notes"
            className="textarea"
            rows={3}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            maxLength={500}
            placeholder="Délais de livraison, conditions de paiement…"
          />
        </div>
      </form>
    </Modal>
  );
}
