import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { toCsv } from '../lib/csv';
import { productDisplayName } from '../lib/dashboard';
import { dateStamp } from '../lib/dates';
import { downloadTextFile, readFileAsText } from '../lib/download';
import { errorMessage } from '../lib/errors';
import { normalizeText, searchProducts } from '../lib/fuzzy';
import { productsToCsv } from '../services/exporters';
import {
  PRODUCT_CSV_HEADERS,
  archiveProductBundle,
  importProductsCsv,
  restoreProduct,
  type ImportProductsResult,
} from '../services/products';
import { useApp } from '../state/AppContext';
import type { Product, SessionUser } from '../types';
import type { ToastTone } from '../components/Toasts';

const EMPTY_PRODUCTS: Product[] = [];

function stockBadgeClass(product: Product): string {
  if (product.stock <= 0) return 'badge-danger';
  if (product.stock <= product.minStock + 1e-9) return 'badge-warn';
  return 'badge-neutral';
}

/** Catalogue : liste, filtres, archivage, import/export CSV. */
export function ProductsPage() {
  const { user, settings, notify, confirm, formatAmount } = useApp();
  const products = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const [tab, setTab] = useState<'active' | 'archived'>('active');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [importOpen, setImportOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!user || !settings) return null;
  const currency = settings.currency;

  const activeAll = products.filter((product) => product.active);
  const archivedAll = products.filter((product) => !product.active);
  const categories = Array.from(
    new Set(products.map((product) => product.category).filter((value): value is string => Boolean(value))),
  ).sort((a, b) => a.localeCompare(b, 'fr'));

  const activeResults = searchProducts(activeAll, query, 500).filter(
    (product) => category === 'all' || (product.category ?? '') === category,
  );
  const normalizedQuery = normalizeText(query);
  const archivedResults = archivedAll
    .filter((product) => {
      if (category !== 'all' && (product.category ?? '') !== category) return false;
      if (!normalizedQuery) return true;
      return normalizeText(
        [product.name, product.variantLabel ?? '', product.sku, product.barcode ?? '', product.category ?? ''].join(' '),
      ).includes(normalizedQuery);
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr') || (a.variantLabel ?? '').localeCompare(b.variantLabel ?? '', 'fr'));

  const rows = tab === 'active' ? activeResults : archivedResults;

  const handleArchive = async (product: Product) => {
    const name = productDisplayName(product);
    const accepted = await confirm({
      title: `Archiver « ${name} » ?`,
      message: product.groupId
        ? 'Toutes les déclinaisons actives de ce produit ne seront plus proposées à la caisse. L’archivage est refusé tant que le stock n’est pas à zéro.'
        : 'Le produit ne sera plus proposé à la caisse ni dans la recherche. L’archivage est refusé tant que son stock n’est pas à zéro.',
      confirmLabel: 'Archiver',
      tone: 'danger',
    });
    if (!accepted) return;
    setBusyId(product.id);
    try {
      await archiveProductBundle(user, product.id);
      notify(`Produit archivé : ${product.name}.`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestore = async (product: Product) => {
    setBusyId(product.id);
    try {
      await restoreProduct(user, product.id);
      notify(`Produit restauré : ${productDisplayName(product)}.`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleExport = () => {
    const sorted = products
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, 'fr') || (a.variantLabel ?? '').localeCompare(b.variantLabel ?? '', 'fr'));
    downloadTextFile(`produits-${dateStamp(Date.now())}.csv`, productsToCsv(sorted), 'text/csv;charset=utf-8');
    notify('Catalogue exporté en CSV.');
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Catalogue</p>
          <h1>Produits</h1>
          <p className="page-sub">
            {activeAll.length} produit{activeAll.length > 1 ? 's' : ''} actif{activeAll.length > 1 ? 's' : ''}
            {archivedAll.length > 0 ? ` · ${archivedAll.length} archivé${archivedAll.length > 1 ? 's' : ''}` : ''}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            <Icon name="download" size={18} />
            Exporter CSV
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)}>
            <Icon name="upload" size={18} />
            Importer CSV
          </button>
          <Link to="/produits/nouveau" className="btn btn-primary">
            <Icon name="plus" size={18} />
            Nouveau produit
          </Link>
        </div>
      </header>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Statut des produits">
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
              placeholder="Rechercher (nom, SKU, code-barres…)"
              aria-label="Rechercher un produit"
            />
          </div>
          <select
            className="select toolbar-select"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            aria-label="Filtrer par catégorie"
          >
            <option value="all">Toutes les catégories</option>
            {categories.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="box" size={26} />
          </span>
          <p className="empty-state-title">
            {tab === 'active'
              ? products.length === 0
                ? 'Votre catalogue est vide'
                : 'Aucun produit ne correspond'
              : 'Aucun produit archivé'}
          </p>
          <p className="empty-state-text">
            {tab === 'active'
              ? products.length === 0
                ? 'Ajoutez votre premier produit ou importez votre catalogue depuis un fichier CSV.'
                : 'Modifiez la recherche ou la catégorie pour retrouver votre produit.'
              : 'Les produits archivés apparaissent ici. Vous pouvez les restaurer à tout moment.'}
          </p>
          {tab === 'active' && products.length === 0 ? (
            <Link to="/produits/nouveau" className="btn btn-primary">
              <Icon name="plus" size={18} />
              Nouveau produit
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Produit</th>
                <th scope="col">SKU</th>
                <th scope="col" className="col-optional">
                  Catégorie
                </th>
                <th scope="col" className="num">
                  Prix de vente
                </th>
                <th scope="col">Stock</th>
                <th scope="col" className="num col-optional">
                  Seuil
                </th>
                <th scope="col" className="cell-action">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((product) => {
                const name = productDisplayName(product);
                const out = product.stock <= 0;
                const low = !out && product.stock <= product.minStock + 1e-9;
                return (
                  <tr key={product.id}>
                    <td>
                      <div className="product-cell">
                        <span className="thumb" aria-hidden="true">
                          {product.image ? (
                            <img src={product.image} alt="" loading="lazy" />
                          ) : (
                            (product.name.trim()[0] ?? '?').toUpperCase()
                          )}
                        </span>
                        <span className="product-cell-text">
                          <span className="product-cell-name">{product.name}</span>
                          {product.variantLabel ? <span className="cell-sub">Déclinaison : {product.variantLabel}</span> : null}
                          {product.barcode ? <span className="cell-sub mono">Code-barres : {product.barcode}</span> : null}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="mono">{product.sku}</span>
                    </td>
                    <td className="col-optional">{product.category ?? '—'}</td>
                    <td className="num">
                      <strong>{formatAmount(product.price, currency)}</strong>
                    </td>
                    <td>
                      <span className={`badge ${stockBadgeClass(product)}`}>
                        {out
                          ? `Rupture · 0 ${product.unit}`
                          : low
                            ? `Stock bas · ${formatQuantityLabel(product.stock)} ${product.unit}`
                            : `${formatQuantityLabel(product.stock)} ${product.unit}`}
                      </span>
                    </td>
                    <td className="num col-optional">{formatQuantityLabel(product.minStock)}</td>
                    <td className="cell-action">
                      <div className="row-actions">
                        {product.active ? (
                          <>
                            <Link
                              to={`/produits/${product.id}`}
                              className="btn btn-secondary btn-sm"
                              aria-label={`Modifier ${name}`}
                            >
                              <Icon name="edit" size={16} />
                              Modifier
                            </Link>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleArchive(product)}
                              disabled={busyId === product.id}
                              aria-label={`Archiver ${name}`}
                            >
                              <Icon name="archive" size={16} />
                              Archiver
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleRestore(product)}
                            disabled={busyId === product.id}
                            aria-label={`Restaurer ${name}`}
                          >
                            <Icon name="rotate" size={16} />
                            Restaurer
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

      {importOpen ? <ImportProductsModal user={user} onClose={() => setImportOpen(false)} onNotify={notify} /> : null}
    </div>
  );
}

function formatQuantityLabel(value: number): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 }).format(value);
}

interface ImportProductsModalProps {
  user: SessionUser;
  onClose: () => void;
  onNotify: (message: string, tone?: ToastTone) => void;
}

function ImportProductsModal({ user, onClose, onNotify }: ImportProductsModalProps) {
  const [result, setResult] = useState<ImportProductsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const downloadTemplate = () => {
    const csv = toCsv([
      [...PRODUCT_CSV_HEADERS],
      ['PAP-A4-80', 'Ramette papier A4 80g', '', 'Papier blanc 80 g/m², 500 feuilles', 'Papier', 'rame', '3245678909999', 3500, 2800, 24, 6, 'oui'],
      ['IMP-AFF-A2', 'Affiche couleur', 'A2', 'Impression haute définition sur papier 170 g', 'Impression', 'affiche', '', 3000, 1800, 12, 2, 'oui'],
    ]);
    downloadTextFile('modele-produits.csv', csv, 'text/csv;charset=utf-8');
  };

  const handleFile = async (file: File | undefined) => {
    if (!file || busy) return;
    setError(null);
    setResult(null);
    setBusy(true);
    try {
      const text = await readFileAsText(file);
      const imported = await importProductsCsv(user, text);
      setResult(imported);
      onNotify(
        `Import terminé : ${imported.created} créé(s), ${imported.updated} mis à jour${imported.errors.length > 0 ? `, ${imported.errors.length} erreur(s)` : ''}.`,
        imported.errors.length > 0 ? 'info' : 'success',
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Importer des produits (CSV)"
      description="Ajoutez ou mettez à jour plusieurs produits en une seule fois."
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Fermer
          </button>
        </div>
      }
    >
      <div className="form-stack">
        <div className="alert alert-info">
          <Icon name="info" size={18} />
          <span>
            Colonnes obligatoires : <code>sku</code>, <code>nom</code>, <code>prix_vente</code>. Séparateur point-virgule
            ou virgule. Un SKU déjà présent met à jour le produit sans toucher à son stock actuel.
          </span>
        </div>

        <div className="import-actions">
          <button type="button" className="btn btn-secondary" onClick={downloadTemplate}>
            <Icon name="download" size={18} />
            Télécharger le modèle CSV
          </button>
          <input
            ref={inputRef}
            id="products-import-file"
            className="sr-only"
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void handleFile(file);
            }}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            <Icon name="upload" size={18} />
            {busy ? 'Import en cours…' : 'Choisir un fichier CSV'}
          </button>
        </div>

        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <div className="import-result" role="status">
            <p className="import-result-title">
              {result.created} produit{result.created > 1 ? 's' : ''} créé{result.created > 1 ? 's' : ''} · {result.updated}{' '}
              mis à jour · {result.errors.length} erreur{result.errors.length > 1 ? 's' : ''} sur {result.total} ligne
              {result.total > 1 ? 's' : ''}
            </p>
            {result.errors.length > 0 ? (
              <ul className="import-errors">
                {result.errors.map((item, index) => (
                  <li key={`${item.line}-${index}`}>
                    <strong>Ligne {item.line} :</strong> {item.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Toutes les lignes ont été importées sans erreur.</p>
            )}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
