import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { productDisplayName } from '../lib/dashboard';
import { dateStamp, formatDateTime } from '../lib/dates';
import { downloadTextFile } from '../lib/download';
import { errorMessage } from '../lib/errors';
import { normalizeText } from '../lib/fuzzy';
import { formatQuantity, parseNumberInput, roundQty } from '../lib/money';
import { MOVEMENT_TYPE_LABELS, movementsToCsv } from '../services/exporters';
import { applyStockMovement, type ManualMovementType } from '../services/stock';
import { useApp } from '../state/AppContext';
import type { Product, StockMovement } from '../types';

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_MOVEMENTS: StockMovement[] = [];

const MOVEMENT_OPTIONS: { value: ManualMovementType; label: string; help: string }[] = [
  { value: 'reception', label: 'Réception', help: 'Entrée de marchandise fournisseur. Le stock augmente.' },
  { value: 'return', label: 'Retour client', help: 'Marchandise remise en stock après un retour. Le stock augmente.' },
  { value: 'damage', label: 'Casse / perte', help: 'Article cassé, perdu ou périmé. Le stock diminue.' },
  { value: 'adjustment', label: 'Ajustement', help: 'Inventaire physique : saisissez le stock réellement compté.' },
];

const MOVEMENT_BADGE: Record<string, string> = {
  reception: 'badge-success',
  return: 'badge-info',
  sale: 'badge-neutral',
  damage: 'badge-danger',
  adjustment: 'badge-warn',
};

type StockFilter = 'all' | 'low' | 'out';

function stockStatus(product: Product): 'out' | 'low' | 'ok' {
  if (product.stock <= 0) return 'out';
  if (product.stock <= product.minStock + 1e-9) return 'low';
  return 'ok';
}

/** État du stock, mouvements manuels (réception, retour, casse, ajustement) et historique. */
export function StockPage() {
  const { user, settings, notify } = useApp();
  const products = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const movements = useLiveQuery(() => db.stockMovements.orderBy('createdAt').reverse().toArray(), [], EMPTY_MOVEMENTS);
  const [searchParams, setSearchParams] = useSearchParams();

  const [tab, setTab] = useState<'state' | 'history'>('state');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [query, setQuery] = useState('');
  const [historyType, setHistoryType] = useState<string>('all');
  const [modal, setModal] = useState<{ productId: string; type: ManualMovementType } | null>(null);

  // Lien profond depuis le tableau de bord : /stock?produit=ID&action=reception
  useEffect(() => {
    const productId = searchParams.get('produit');
    if (!productId || products.length === 0) return;
    const action = searchParams.get('action');
    const type: ManualMovementType =
      action === 'return' || action === 'damage' || action === 'adjustment' || action === 'reception' ? action : 'reception';
    const target = products.find((product) => product.id === productId);
    const next = new URLSearchParams(searchParams);
    next.delete('produit');
    next.delete('action');
    setSearchParams(next, { replace: true });
    if (target?.active) {
      setTab('state');
      setModal({ productId, type });
    }
  }, [products, searchParams, setSearchParams]);

  const activeProducts = useMemo(() => {
    const normalized = normalizeText(query);
    return products
      .filter((product) => product.active)
      .filter((product) => {
        if (filter === 'low') return stockStatus(product) !== 'ok';
        if (filter === 'out') return stockStatus(product) === 'out';
        return true;
      })
      .filter((product) => {
        if (!normalized) return true;
        return normalizeText([product.name, product.variantLabel ?? '', product.sku, product.barcode ?? '', product.category ?? ''].join(' ')).includes(
          normalized,
        );
      })
      .sort((a, b) => {
        const statusOrder = { out: 0, low: 1, ok: 2 } as const;
        return (
          statusOrder[stockStatus(a)] - statusOrder[stockStatus(b)] ||
          a.name.localeCompare(b.name, 'fr') ||
          (a.variantLabel ?? '').localeCompare(b.variantLabel ?? '', 'fr')
        );
      });
  }, [products, filter, query]);

  const counts = useMemo(() => {
    const active = products.filter((product) => product.active);
    const out = active.filter((product) => stockStatus(product) === 'out').length;
    const low = active.filter((product) => stockStatus(product) === 'low').length;
    return { all: active.length, low: out + low, out };
  }, [products]);

  const filteredMovements = useMemo(() => {
    const normalized = normalizeText(query);
    return movements.filter((movement) => {
      if (historyType !== 'all' && movement.type !== historyType) return false;
      if (!normalized) return true;
      return normalizeText(
        [movement.productName, movement.sku, movement.reason, movement.userName, MOVEMENT_TYPE_LABELS[movement.type] ?? ''].join(' '),
      ).includes(normalized);
    });
  }, [movements, historyType, query]);

  if (!user || !settings) return null;
  const modalProduct = modal ? products.find((product) => product.id === modal.productId) ?? null : null;

  const openMovement = (productId: string, type: ManualMovementType = 'reception') => {
    setModal({ productId, type });
  };

  const handleExport = () => {
    downloadTextFile(`mouvements-stock-${dateStamp(Date.now())}.csv`, movementsToCsv(filteredMovements), 'text/csv;charset=utf-8');
    notify(`${filteredMovements.length} mouvement${filteredMovements.length > 1 ? 's' : ''} exporté${filteredMovements.length > 1 ? 's' : ''} en CSV.`);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Inventaire</p>
          <h1>Stock</h1>
          <p className="page-sub">Suivez les quantités disponibles et enregistrez chaque entrée ou sortie manuelle.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport}>
            <Icon name="download" size={18} />
            Exporter CSV
          </button>
        </div>
      </header>

      <div className="stat-strip" aria-label="Résumé du stock">
        <div className="stat-pill">
          <span className="stat-pill-value">{counts.all}</span>
          <span className="stat-pill-label">produits actifs</span>
        </div>
        <div className="stat-pill stat-pill-warn">
          <span className="stat-pill-value">{counts.low}</span>
          <span className="stat-pill-label">au seuil d’alerte ou en rupture</span>
        </div>
        <div className="stat-pill stat-pill-danger">
          <span className="stat-pill-value">{counts.out}</span>
          <span className="stat-pill-label">en rupture</span>
        </div>
      </div>

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Vue du stock">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'state'}
            className={`tab${tab === 'state' ? ' is-active' : ''}`}
            onClick={() => setTab('state')}
          >
            État du stock
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'history'}
            className={`tab${tab === 'history' ? ' is-active' : ''}`}
            onClick={() => setTab('history')}
          >
            Historique
            <span className="tab-count">{movements.length}</span>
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
              placeholder={tab === 'state' ? 'Rechercher un produit…' : 'Rechercher un mouvement…'}
              aria-label="Rechercher"
            />
          </div>
        </div>
      </div>

      {tab === 'state' ? (
        <>
          <div className="chip-row" role="group" aria-label="Filtrer par niveau de stock">
            <button
              type="button"
              className={`chip${filter === 'all' ? ' is-active' : ''}`}
              aria-pressed={filter === 'all'}
              onClick={() => setFilter('all')}
            >
              Tous <span className="chip-count">{counts.all}</span>
            </button>
            <button
              type="button"
              className={`chip${filter === 'low' ? ' is-active' : ''}`}
              aria-pressed={filter === 'low'}
              onClick={() => setFilter('low')}
            >
              Stock bas <span className="chip-count">{counts.low}</span>
            </button>
            <button
              type="button"
              className={`chip${filter === 'out' ? ' is-active' : ''}`}
              aria-pressed={filter === 'out'}
              onClick={() => setFilter('out')}
            >
              Rupture <span className="chip-count">{counts.out}</span>
            </button>
          </div>

          {activeProducts.length === 0 ? (
            <div className="empty-state card">
              <span className="empty-state-icon" aria-hidden="true">
                <Icon name="layers" size={26} />
              </span>
              <p className="empty-state-title">
                {counts.all === 0 ? 'Aucun produit actif' : 'Aucun produit ne correspond'}
              </p>
              <p className="empty-state-text">
                {counts.all === 0
                  ? 'Ajoutez des produits au catalogue pour suivre leur stock ici.'
                  : 'Modifiez le filtre ou la recherche pour afficher d’autres produits.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Produit</th>
                    <th scope="col">Catégorie</th>
                    <th scope="col" className="num">
                      Stock actuel
                    </th>
                    <th scope="col" className="num col-optional">
                      Seuil d’alerte
                    </th>
                    <th scope="col">Statut</th>
                    <th scope="col" className="cell-action">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeProducts.map((product) => {
                    const status = stockStatus(product);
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
                              <span className="product-cell-name">{productDisplayName(product)}</span>
                              <span className="cell-sub mono">{product.sku}</span>
                            </span>
                          </div>
                        </td>
                        <td>{product.category ?? '—'}</td>
                        <td className="num">
                          <strong className={status === 'out' ? 'text-danger' : undefined}>
                            {formatQuantity(product.stock)} {product.unit}
                          </strong>
                        </td>
                        <td className="num col-optional">
                          {formatQuantity(product.minStock)} {product.unit}
                        </td>
                        <td>
                          <span className={`badge ${status === 'out' ? 'badge-danger' : status === 'low' ? 'badge-warn' : 'badge-success'}`}>
                            {status === 'out' ? 'Rupture' : status === 'low' ? 'Stock bas' : 'Disponible'}
                          </span>
                        </td>
                        <td className="cell-action">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openMovement(product.id, status === 'out' ? 'reception' : 'reception')}
                            aria-label={`Enregistrer un mouvement pour ${productDisplayName(product)}`}
                          >
                            <Icon name="plus" size={16} />
                            Mouvement
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="chip-row" role="group" aria-label="Filtrer par type de mouvement">
            {[
              { value: 'all', label: 'Tous' },
              { value: 'reception', label: 'Réceptions' },
              { value: 'sale', label: 'Ventes' },
              { value: 'return', label: 'Retours' },
              { value: 'damage', label: 'Casses / pertes' },
              { value: 'adjustment', label: 'Ajustements' },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                className={`chip${historyType === option.value ? ' is-active' : ''}`}
                aria-pressed={historyType === option.value}
                onClick={() => setHistoryType(option.value)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {filteredMovements.length === 0 ? (
            <div className="empty-state card">
              <span className="empty-state-icon" aria-hidden="true">
                <Icon name="list" size={26} />
              </span>
              <p className="empty-state-title">Aucun mouvement</p>
              <p className="empty-state-text">
                {movements.length === 0
                  ? 'Les entrées, ventes, retours, casses et ajustements apparaîtront ici.'
                  : 'Aucun mouvement ne correspond à ce filtre.'}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Produit</th>
                    <th scope="col">Type</th>
                    <th scope="col" className="num">
                      Variation
                    </th>
                    <th scope="col" className="num col-optional">
                      Avant → après
                    </th>
                    <th scope="col">Motif</th>
                    <th scope="col" className="col-optional">
                      Par
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMovements.map((movement) => (
                    <tr key={movement.id}>
                      <td className="nowrap">{formatDateTime(movement.createdAt)}</td>
                      <td>
                        <span className="product-cell-name">{movement.productName}</span>
                        <span className="cell-sub mono">{movement.sku}</span>
                      </td>
                      <td>
                        <span className={`badge ${MOVEMENT_BADGE[movement.type] ?? 'badge-neutral'}`}>
                          {MOVEMENT_TYPE_LABELS[movement.type] ?? movement.type}
                        </span>
                      </td>
                      <td className={`num ${movement.quantity > 0 ? 'text-success' : 'text-danger'}`}>
                        <strong>
                          {movement.quantity > 0 ? '+' : ''}
                          {formatQuantity(movement.quantity)}
                        </strong>
                      </td>
                      <td className="num col-optional">
                        {formatQuantity(movement.stockBefore)} → {formatQuantity(movement.stockAfter)}
                      </td>
                      <td>{movement.reason}</td>
                      <td className="col-optional">{movement.userName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {modal && modalProduct ? (
        <MovementModal
          product={modalProduct}
          initialType={modal.type}
          onClose={() => setModal(null)}
          onDone={(movement, product) => {
            const sign = movement.quantity > 0 ? '+' : '';
            notify(
              `${MOVEMENT_TYPE_LABELS[movement.type]} enregistrée pour ${productDisplayName(product)} : ${sign}${formatQuantity(movement.quantity)} ${product.unit} (stock ${formatQuantity(product.stock)}).`,
            );
            setModal(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface MovementModalProps {
  product: Product;
  initialType: ManualMovementType;
  onClose: () => void;
  onDone: (movement: StockMovement, product: Product) => void;
}

function MovementModal({ product, initialType, onClose, onDone }: MovementModalProps) {
  const { user } = useApp();
  const [type, setType] = useState<ManualMovementType>(initialType);
  const [quantityDraft, setQuantityDraft] = useState('');
  const [targetDraft, setTargetDraft] = useState(String(product.stock));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const option = MOVEMENT_OPTIONS.find((item) => item.value === type) ?? MOVEMENT_OPTIONS[0];
  const parsedQuantity = parseNumberInput(quantityDraft);
  const parsedTarget = parseNumberInput(targetDraft);
  const previewAfter = (() => {
    if (type === 'adjustment') {
      if (!Number.isFinite(parsedTarget) || parsedTarget < 0) return null;
      return roundQty(parsedTarget);
    }
    if (!Number.isFinite(parsedQuantity) || parsedQuantity <= 0) return null;
    const rounded = roundQty(parsedQuantity);
    const after = type === 'damage' ? product.stock - rounded : product.stock + rounded;
    return after < 0 ? null : roundQty(after);
  })();
  const delta = previewAfter === null ? null : roundQty(previewAfter - product.stock);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user || saving) return;
    setError(null);
    setSaving(true);
    try {
      const input =
        type === 'adjustment'
          ? { productId: product.id, type, targetStock: parsedTarget, reason }
          : { productId: product.id, type, quantity: parsedQuantity, reason };
      const result = await applyStockMovement(user, input);
      onDone(result.movement, result.product);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={`Mouvement de stock — ${productDisplayName(product)}`}
      description={`Stock actuel : ${formatQuantity(product.stock)} ${product.unit} · seuil d’alerte : ${formatQuantity(product.minStock)} ${product.unit}`}
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="movement-form" className="btn btn-primary" disabled={saving}>
            <Icon name="check" size={18} />
            {saving ? 'Enregistrement…' : 'Valider le mouvement'}
          </button>
        </div>
      }
    >
      <form id="movement-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        <div className="field">
          <span className="label" id="movement-type-label">
            Type de mouvement
          </span>
          <div className="type-picker" role="group" aria-labelledby="movement-type-label">
            {MOVEMENT_OPTIONS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`type-option${type === item.value ? ' is-active' : ''}${
                  item.value === 'damage' ? ' type-option-danger' : item.value === 'adjustment' ? ' type-option-warn' : ''
                }`}
                aria-pressed={type === item.value}
                onClick={() => {
                  setType(item.value);
                  setError(null);
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <p className="hint">{option.help}</p>
        </div>

        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}

        {type === 'adjustment' ? (
          <div className="field">
            <label className="label" htmlFor="movement-target">
              Stock réellement compté ({product.unit})
            </label>
            <input
              id="movement-target"
              className="input"
              type="text"
              inputMode="decimal"
              value={targetDraft}
              onChange={(event) => setTargetDraft(event.target.value)}
              data-autofocus
              required
            />
            <p className="hint">Le stock sera fixé à cette valeur. L’écart avec le stock actuel est enregistré.</p>
          </div>
        ) : (
          <div className="field">
            <label className="label" htmlFor="movement-quantity">
              Quantité ({product.unit})
            </label>
            <input
              id="movement-quantity"
              className="input"
              type="text"
              inputMode="decimal"
              value={quantityDraft}
              onChange={(event) => setQuantityDraft(event.target.value)}
              placeholder="0"
              data-autofocus
              required
            />
          </div>
        )}

        <div className={`stock-preview${previewAfter === null && (quantityDraft !== '' || type === 'adjustment') ? ' is-invalid' : ''}`} aria-live="polite">
          <div>
            <span className="stock-preview-label">Stock actuel</span>
            <strong>
              {formatQuantity(product.stock)} {product.unit}
            </strong>
          </div>
          <span className="stock-preview-arrow" aria-hidden="true">
            <Icon name="chevronRight" size={20} />
          </span>
          <div>
            <span className="stock-preview-label">Après mouvement</span>
            <strong>
              {previewAfter === null ? '—' : `${formatQuantity(previewAfter)} ${product.unit}`}
            </strong>
          </div>
          {delta !== null && Math.abs(delta) > 1e-9 ? (
            <span className={`badge ${delta > 0 ? 'badge-success' : 'badge-danger'}`}>
              {delta > 0 ? '+' : ''}
              {formatQuantity(delta)} {product.unit}
            </span>
          ) : null}
        </div>
        {type === 'adjustment' && previewAfter === null ? (
          <p className="field-error">Saisissez un stock compté valide (0 ou plus).</p>
        ) : null}

        <div className="field">
          <label className="label" htmlFor="movement-reason">
            Motif <span className="label-optional">(facultatif)</span>
          </label>
          <input
            id="movement-reason"
            className="input"
            type="text"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder={
              type === 'reception'
                ? 'Ex. Livraison fournisseur n° 42'
                : type === 'return'
                  ? 'Ex. Retour client, article non conforme'
                  : type === 'damage'
                    ? 'Ex. Carton éventré à la livraison'
                    : 'Ex. Inventaire de fin de mois'
            }
            maxLength={160}
          />
        </div>
      </form>
    </Modal>
  );
}
