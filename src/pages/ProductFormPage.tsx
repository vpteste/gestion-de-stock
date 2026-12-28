import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { db } from '../db/db';
import { generateBarcode, generateProductCodes, generateSku } from '../lib/codes';
import { COMMON_UNITS, DEFAULT_PRODUCT_UNIT } from '../lib/constants';
import { errorMessage } from '../lib/errors';
import { compressImageFile } from '../lib/image';
import { formatQuantity, parseNumberInput } from '../lib/money';
import {
  getProductBundle,
  saveProductBundle,
  type ProductBundle,
  type ProductBundleInput,
} from '../services/products';
import { useApp } from '../state/AppContext';
import type { Product, Supplier } from '../types';

interface VariantDraft {
  key: string;
  id?: string;
  label: string;
  sku: string;
  barcode: string;
  price: string;
  costPrice: string;
  minStock: string;
  initialStock: string;
  stock?: number;
}

interface TakenCodes {
  skus: string[];
  barcodes: string[];
}

const EMPTY_PRODUCTS: Product[] = [];
const EMPTY_SUPPLIERS: Supplier[] = [];

let draftKeySeed = 0;
const nextKey = () => `v-${(draftKeySeed += 1)}`;

/** Codes déjà utilisés en base et dans les autres déclinaisons du brouillon. */
function takenCodes(products: Product[], drafts: VariantDraft[], exceptKey?: string): TakenCodes {
  const skus: string[] = [];
  const barcodes: string[] = [];
  for (const product of products) {
    skus.push(product.sku);
    if (product.barcode) barcodes.push(product.barcode);
  }
  for (const draft of drafts) {
    if (draft.key === exceptKey) continue;
    if (draft.sku.trim() !== '') skus.push(draft.sku.trim());
    if (draft.barcode.trim() !== '') barcodes.push(draft.barcode.trim());
  }
  return { skus, barcodes };
}

/** Nouvelle déclinaison (ou produit simple) avec SKU et code-barres tirés au hasard. */
function newVariant(taken?: TakenCodes): VariantDraft {
  const codes = generateProductCodes(taken?.skus ?? [], taken?.barcodes ?? []);
  return {
    key: nextKey(),
    label: '',
    sku: codes.sku,
    barcode: codes.barcode,
    price: '',
    costPrice: '',
    minStock: '',
    initialStock: '',
  };
}

function draftFromProduct(product: ProductBundle['root']): VariantDraft {
  return {
    key: nextKey(),
    id: product.id,
    label: product.variantLabel ?? '',
    sku: product.sku,
    barcode: product.barcode ?? '',
    price: String(product.price),
    costPrice: product.costPrice !== undefined ? String(product.costPrice) : '',
    minStock: String(product.minStock),
    initialStock: '',
    stock: product.stock,
  };
}

function optionalNumber(draft: string): number | undefined {
  if (draft.trim() === '') return undefined;
  return parseNumberInput(draft);
}

const STEPS = [
  { number: 1, label: 'Infos' },
  { number: 2, label: 'Prix, stock, codes' },
  { number: 3, label: 'Photo et aperçu' },
] as const;

type StepNumber = (typeof STEPS)[number]['number'];

/** Création et modification d'un produit : assistant en 3 étapes, codes aléatoires, fournisseur et photo. */
export function ProductFormPage() {
  const { productId } = useParams<{ productId: string }>();
  const isEdit = Boolean(productId);
  const navigate = useNavigate();
  const { user, settings, notify } = useApp();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const unitsListId = useId();
  const allProducts = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const allSuppliers = useLiveQuery(() => db.suppliers.toArray(), [], EMPTY_SUPPLIERS);

  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [step, setStep] = useState<StepNumber>(1);
  const [hasVariants, setHasVariants] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [unit, setUnit] = useState(DEFAULT_PRODUCT_UNIT);
  const [image, setImage] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [variants, setVariants] = useState<VariantDraft[]>(() => [newVariant()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!productId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const bundle = await getProductBundle(productId);
        if (cancelled) return;
        const grouped = Boolean(bundle.root.groupId);
        setName(bundle.root.name);
        setDescription(bundle.root.description);
        setCategory(bundle.root.category ?? '');
        setSupplierId(bundle.root.supplierId ?? '');
        setUnit(bundle.root.unit);
        setImage(bundle.root.image ?? null);
        setHasVariants(grouped);
        setArchived(!bundle.root.active);
        setVariants(bundle.variants.map(draftFromProduct));
        setStep(1);
      } catch (caught) {
        if (!cancelled) setLoadError(errorMessage(caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [productId]);

  if (!user || !settings) return null;
  const currency = settings.currency;

  const updateVariant = (key: string, field: keyof VariantDraft, value: string) => {
    setVariants((current) => current.map((variant) => (variant.key === key ? { ...variant, [field]: value } : variant)));
  };

  const addVariant = () => {
    setVariants((current) => [...current, newVariant(takenCodes(allProducts, current))]);
  };

  const removeVariant = (key: string) => {
    setVariants((current) => (current.length <= 1 ? current : current.filter((variant) => variant.key !== key)));
  };

  /** Régénère un SKU aléatoire en évitant tous les codes déjà présents. */
  const regenerateSku = (key: string) => {
    const taken = takenCodes(allProducts, variants, key);
    updateVariant(key, 'sku', generateSku(taken.skus));
  };

  /** Régénère un code-barres EAN-13 aléatoire en évitant tous les codes déjà présents. */
  const regenerateBarcode = (key: string) => {
    const taken = takenCodes(allProducts, variants, key);
    updateVariant(key, 'barcode', generateBarcode(taken.barcodes));
  };

  const handleImageChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImageError(null);
    setImageBusy(true);
    try {
      const dataUrl = await compressImageFile(file, { maxSize: 640, quality: 0.8, mime: 'image/jpeg' });
      setImage(dataUrl);
    } catch (caught) {
      setImageError(errorMessage(caught));
    } finally {
      setImageBusy(false);
    }
  };

  const goToStep = (next: StepNumber) => {
    setError(null);
    setStep(next);
  };

  const validateStep = (target: StepNumber): boolean => {
    if (target >= 2) {
      if (name.trim() === '') {
        setError('Le nom du produit est obligatoire. Renseignez-le à l’étape Infos.');
        setStep(1);
        return false;
      }
      if (target >= 3) {
        const missingSku = variants.some((variant) => variant.sku.trim() === '');
        if (missingSku) {
          setError('Chaque déclinaison doit avoir un SKU / Référence. Utilisez le bouton de régénération si besoin.');
          setStep(2);
          return false;
        }
        if (hasVariants && variants.some((variant) => variant.label.trim() === '')) {
          setError('Chaque déclinaison doit avoir un libellé (ex. A4, Bleu…).');
          setStep(2);
          return false;
        }
        const invalidPrice = variants.some((variant) => {
          if (variant.price.trim() === '') return true;
          const price = parseNumberInput(variant.price);
          return !Number.isFinite(price) || price < 0;
        });
        if (invalidPrice) {
          setError('Renseignez un prix de vente valide pour chaque article à l’étape Prix, stock, codes.');
          setStep(2);
          return false;
        }
      }
    }
    setError(null);
    return true;
  };

  const handleNext = () => {
    const target = Math.min(3, step + 1) as StepNumber;
    if (!validateStep(target)) return;
    setError(null);
    setStep(target);
  };

  const handlePrevious = () => {
    setError(null);
    setStep((current) => Math.max(1, current - 1) as StepNumber);
  };

  /** Enregistre le produit depuis n'importe quelle étape (le bouton d'enregistrement reste visible). */
  const handleSave = async () => {
    if (saving || archived) return;
    setError(null);
    if (!validateStep(3)) return;

    const effectiveHasVariants = hasVariants;
    const cleanedVariants = variants.map((variant) => ({
      id: variant.id,
      label: effectiveHasVariants ? variant.label : '',
      sku: variant.sku,
      barcode: variant.barcode.trim() === '' ? undefined : variant.barcode,
      price: parseNumberInput(variant.price),
      costPrice: optionalNumber(variant.costPrice),
      minStock: variant.minStock.trim() === '' ? 0 : parseNumberInput(variant.minStock),
      initialStock: variant.id ? undefined : variant.initialStock.trim() === '' ? 0 : parseNumberInput(variant.initialStock),
    }));

    const payload: ProductBundleInput = {
      id: productId,
      name,
      description,
      category: category.trim() === '' ? undefined : category,
      supplierId,
      unit,
      hasVariants: effectiveHasVariants,
      image: image ?? '',
      variants: cleanedVariants,
    };

    setSaving(true);
    try {
      const result = await saveProductBundle(user, payload);
      const count = result.products.length;
      notify(
        isEdit
          ? `Produit enregistré : ${name}${effectiveHasVariants ? ` (${count} déclinaison${count > 1 ? 's' : ''})` : ''}.`
          : `Produit créé : ${name}${effectiveHasVariants ? ` (${count} déclinaison${count > 1 ? 's' : ''})` : ''}.`,
      );
      navigate('/produits');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  /** La touche Entrée avance d'une étape ; sur la dernière étape, elle enregistre. */
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (step < 3) {
      handleNext();
      return;
    }
    void handleSave();
  };

  if (loading) {
    return (
      <div className="page">
        <div className="card loading-card">Chargement du produit…</div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page">
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="box" size={26} />
          </span>
          <p className="empty-state-title">Produit introuvable</p>
          <p className="empty-state-text">{loadError}</p>
          <Link to="/produits" className="btn btn-primary">
            Retour au catalogue
          </Link>
        </div>
      </div>
    );
  }

  const previewName = name.trim() || 'Nom du produit';
  const singleVariant = variants[0];
  const selectableSuppliers = allSuppliers
    .filter((supplier) => supplier.active || supplier.id === supplierId)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const selectedSupplier = allSuppliers.find((supplier) => supplier.id === supplierId) ?? null;
  const previewPrice =
    singleVariant && singleVariant.price.trim() !== '' && Number.isFinite(parseNumberInput(singleVariant.price))
      ? `${formatQuantity(parseNumberInput(singleVariant.price))} ${currency}`
      : `— ${currency}`;

  return (
    <div className="page product-form-page">
      <header className="page-head">
        <div>
          <Link to="/produits" className="back-link">
            <Icon name="chevronLeft" size={16} />
            Catalogue
          </Link>
          <h1>{isEdit ? 'Modifier le produit' : 'Nouveau produit'}</h1>
          <p className="page-sub">
            {isEdit
              ? 'Les modifications sont visibles immédiatement à la caisse. Le stock se gère depuis la page Stock.'
              : 'Avancez étape par étape : les SKU et codes-barres sont générés au hasard pour vous.'}
          </p>
        </div>
      </header>

      {archived ? (
        <div className="alert alert-info" role="status">
          <Icon name="archive" size={18} />
          <span>Ce produit est archivé. Restaurez-le depuis le catalogue pour pouvoir le modifier.</span>
        </div>
      ) : null}

      <form className="product-form wizard-form" onSubmit={handleSubmit} noValidate>
        <nav className="wizard-steps" aria-label="Étapes du produit">
          <ol>
            {STEPS.map((item) => {
              const state = item.number === step ? 'is-active' : item.number < step ? 'is-done' : '';
              return (
                <li key={item.number}>
                  <button
                    type="button"
                    className={`wizard-step ${state}`}
                    onClick={() => goToStep(item.number as StepNumber)}
                    aria-current={item.number === step ? 'step' : undefined}
                  >
                    <span className="wizard-step-num" aria-hidden="true">
                      {item.number}
                    </span>
                    <span className="wizard-step-label">{item.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}

        {step === 1 ? (
          <section className="card form-card wizard-panel" aria-labelledby="pf-info">
            <div className="card-head">
              <div>
                <p className="page-kicker">Étape 1 sur 3</p>
                <h2 id="pf-info" className="card-title">
                  Informations générales
                </h2>
                <p className="card-sub">Le nom suffit pour commencer. Les autres champs sont facultatifs.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="field">
                <label className="label" htmlFor="pf-name">
                  Nom du produit
                </label>
                <input
                  id="pf-name"
                  className="input"
                  type="text"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ex. Ramette papier A4 80g"
                  maxLength={120}
                  required
                  autoFocus={!isEdit}
                />
              </div>

              <div className="field">
                <label className="label" htmlFor="pf-description">
                  Description <span className="label-optional">(facultatif)</span>
                </label>
                <textarea
                  id="pf-description"
                  className="textarea"
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Détails utiles : format, matière, conditionnement…"
                  maxLength={1000}
                />
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label className="label" htmlFor="pf-category">
                    Catégorie <span className="label-optional">(facultatif)</span>
                  </label>
                  <input
                    id="pf-category"
                    className="input"
                    type="text"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    placeholder="Ex. Papier, Outillage…"
                    maxLength={60}
                    list="pf-category-list"
                  />
                  <datalist id="pf-category-list">
                    {Array.from(new Set(['Papier', 'Impression', 'Outillage', 'Électricité', 'Peinture', 'Emballage'])).map(
                      (item) => (
                        <option key={item} value={item} />
                      ),
                    )}
                  </datalist>
                </div>
                <div className="field">
                  <label className="label" htmlFor="pf-unit">
                    Unité de vente
                  </label>
                  <input
                    id="pf-unit"
                    className="input"
                    type="text"
                    value={unit}
                    onChange={(event) => setUnit(event.target.value)}
                    placeholder="Ex. pièce, rame, kg…"
                    maxLength={30}
                    list={unitsListId}
                    required
                  />
                  <datalist id={unitsListId}>
                    {COMMON_UNITS.map((item) => (
                      <option key={item} value={item} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="field">
                <label className="label" htmlFor="pf-supplier">
                  Fournisseur <span className="label-optional">(facultatif)</span>
                </label>
                <select
                  id="pf-supplier"
                  className="select"
                  value={supplierId}
                  onChange={(event) => setSupplierId(event.target.value)}
                  disabled={selectableSuppliers.length === 0 && supplierId === ''}
                >
                  <option value="">Aucun fournisseur</option>
                  {selectableSuppliers.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>
                      {supplier.name}
                      {!supplier.active ? ' (archivé)' : ''}
                    </option>
                  ))}
                </select>
                {selectableSuppliers.length === 0 ? (
                  <p className="hint">
                    Aucun fournisseur dans le carnet. <Link to="/fournisseurs">Créer un fournisseur</Link>
                  </p>
                ) : (
                  <p className="hint">Le fournisseur apparaît dans son carnet avec les produits qu’il fournit.</p>
                )}
              </div>

              {!isEdit ? (
                <label className="check-card" htmlFor="pf-variants">
                  <input
                    id="pf-variants"
                    type="checkbox"
                    checked={hasVariants}
                    onChange={(event) => {
                      setHasVariants(event.target.checked);
                      setVariants((current) => (current.length === 0 ? [newVariant()] : current));
                    }}
                  />
                  <span>
                    <span className="check-card-title">Ce produit a plusieurs déclinaisons</span>
                    <span className="check-card-desc">
                      Ex. Affiche couleur en formats A2, A3 et A4. Chaque déclinaison a son propre SKU, son prix et son
                      stock. Ce choix ne pourra plus être changé ensuite.
                    </span>
                  </span>
                </label>
              ) : hasVariants ? (
                <p className="hint">
                  <Icon name="layers" size={15} /> Produit à déclinaisons : chaque ligne est vendue séparément.
                </p>
              ) : null}
            </div>
          </section>
        ) : null}

        {step === 2 ? (
          <section className="card form-card wizard-panel" aria-labelledby="pf-variants-title">
            <div className="card-head">
              <div>
                <p className="page-kicker">Étape 2 sur 3</p>
                <h2 id="pf-variants-title" className="card-title">
                  {hasVariants ? 'Déclinaisons, prix et stock' : 'Prix, stock et codes'}
                </h2>
                <p className="card-sub">
                  {isEdit
                    ? 'Le stock actuel se modifie uniquement via les mouvements de stock.'
                    : 'SKU et code-barres sont tirés au hasard. Régénérez-les ou modifiez-les librement.'}
                </p>
              </div>
            </div>

            {!hasVariants && singleVariant ? (
              <div className="variant-simple">
                <div className="form-grid-2">
                  <div className="field">
                    <label className="label" htmlFor="pf-sku">
                      SKU / Référence
                    </label>
                    <div className="code-row">
                      <input
                        id="pf-sku"
                        className="input mono"
                        type="text"
                        value={singleVariant.sku}
                        onChange={(event) => updateVariant(singleVariant.key, 'sku', event.target.value)}
                        placeholder="Ex. REF-ABC234"
                        maxLength={60}
                        autoCapitalize="characters"
                        spellCheck={false}
                        required
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm code-regen"
                        onClick={() => regenerateSku(singleVariant.key)}
                        aria-label="Régénérer le SKU"
                        title="Régénérer le SKU"
                      >
                        <Icon name="rotate" size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="pf-barcode">
                      Code-barres <span className="label-optional">(facultatif)</span>
                    </label>
                    <div className="code-row">
                      <input
                        id="pf-barcode"
                        className="input mono"
                        type="text"
                        value={singleVariant.barcode}
                        onChange={(event) => updateVariant(singleVariant.key, 'barcode', event.target.value)}
                        placeholder="Ex. 2001234567890"
                        maxLength={64}
                        inputMode="numeric"
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm code-regen"
                        onClick={() => regenerateBarcode(singleVariant.key)}
                        aria-label="Régénérer le code-barres"
                        title="Régénérer le code-barres"
                      >
                        <Icon name="rotate" size={16} />
                      </button>
                    </div>
                  </div>
                </div>
                <div className="form-grid-3">
                  <div className="field">
                    <label className="label" htmlFor="pf-price">
                      Prix de vente ({currency})
                    </label>
                    <input
                      id="pf-price"
                      className="input"
                      type="text"
                      inputMode="decimal"
                      value={singleVariant.price}
                      onChange={(event) => updateVariant(singleVariant.key, 'price', event.target.value)}
                      placeholder="0"
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="pf-cost">
                      Prix d’achat <span className="label-optional">(facultatif)</span>
                    </label>
                    <input
                      id="pf-cost"
                      className="input"
                      type="text"
                      inputMode="decimal"
                      value={singleVariant.costPrice}
                      onChange={(event) => updateVariant(singleVariant.key, 'costPrice', event.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="pf-minstock">
                      Seuil d’alerte
                    </label>
                    <input
                      id="pf-minstock"
                      className="input"
                      type="text"
                      inputMode="decimal"
                      value={singleVariant.minStock}
                      onChange={(event) => updateVariant(singleVariant.key, 'minStock', event.target.value)}
                      placeholder="0"
                    />
                    <p className="hint">Alerte quand le stock atteint ce niveau.</p>
                  </div>
                </div>
                {!isEdit ? (
                  <div className="form-grid-3">
                    <div className="field">
                      <label className="label" htmlFor="pf-initial">
                        Stock initial ({unit || 'unité'})
                      </label>
                      <input
                        id="pf-initial"
                        className="input"
                        type="text"
                        inputMode="decimal"
                        value={singleVariant.initialStock}
                        onChange={(event) => updateVariant(singleVariant.key, 'initialStock', event.target.value)}
                        placeholder="0"
                      />
                      <p className="hint">Quantité déjà en votre possession.</p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="variant-list">
                {variants.map((variant, index) => {
                  const isNew = !variant.id;
                  const canRemove = variants.length > 1;
                  return (
                    <fieldset key={variant.key} className="variant-card">
                      <legend className="sr-only">
                        Déclinaison {index + 1}
                        {variant.label ? ` : ${variant.label}` : ''}
                      </legend>
                      <div className="variant-card-head">
                        <span className="variant-index" aria-hidden="true">
                          {index + 1}
                        </span>
                        <span className="variant-title">{variant.label.trim() || `Nouvelle déclinaison ${index + 1}`}</span>
                        {!isNew && variant.stock !== undefined ? (
                          <span className="badge badge-neutral">
                            Stock : {formatQuantity(variant.stock)} {unit}
                          </span>
                        ) : null}
                        {canRemove ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm variant-remove"
                            onClick={() => removeVariant(variant.key)}
                            aria-label={`Retirer la déclinaison ${variant.label || index + 1}`}
                          >
                            <Icon name="trash" size={16} />
                            Retirer
                          </button>
                        ) : null}
                      </div>
                      <div className="form-grid-3">
                        <div className="field">
                          <label className="label" htmlFor={`v-label-${variant.key}`}>
                            Libellé
                          </label>
                          <input
                            id={`v-label-${variant.key}`}
                            className="input"
                            type="text"
                            value={variant.label}
                            onChange={(event) => updateVariant(variant.key, 'label', event.target.value)}
                            placeholder="Ex. A2, M / Bleu…"
                            maxLength={60}
                            required
                          />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`v-sku-${variant.key}`}>
                            SKU / Référence
                          </label>
                          <div className="code-row">
                            <input
                              id={`v-sku-${variant.key}`}
                              className="input mono"
                              type="text"
                              value={variant.sku}
                              onChange={(event) => updateVariant(variant.key, 'sku', event.target.value)}
                              placeholder="Ex. REF-ABC234"
                              maxLength={60}
                              spellCheck={false}
                              required
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm code-regen"
                              onClick={() => regenerateSku(variant.key)}
                              aria-label={`Régénérer le SKU de la déclinaison ${variant.label || index + 1}`}
                              title="Régénérer le SKU"
                            >
                              <Icon name="rotate" size={16} />
                            </button>
                          </div>
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`v-barcode-${variant.key}`}>
                            Code-barres <span className="label-optional">(facultatif)</span>
                          </label>
                          <div className="code-row">
                            <input
                              id={`v-barcode-${variant.key}`}
                              className="input mono"
                              type="text"
                              value={variant.barcode}
                              onChange={(event) => updateVariant(variant.key, 'barcode', event.target.value)}
                              placeholder="—"
                              maxLength={64}
                              spellCheck={false}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm code-regen"
                              onClick={() => regenerateBarcode(variant.key)}
                              aria-label={`Régénérer le code-barres de la déclinaison ${variant.label || index + 1}`}
                              title="Régénérer le code-barres"
                            >
                              <Icon name="rotate" size={16} />
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="form-grid-4">
                        <div className="field">
                          <label className="label" htmlFor={`v-price-${variant.key}`}>
                            Prix de vente ({currency})
                          </label>
                          <input
                            id={`v-price-${variant.key}`}
                            className="input"
                            type="text"
                            inputMode="decimal"
                            value={variant.price}
                            onChange={(event) => updateVariant(variant.key, 'price', event.target.value)}
                            placeholder="0"
                            required
                          />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`v-cost-${variant.key}`}>
                            Prix d’achat
                          </label>
                          <input
                            id={`v-cost-${variant.key}`}
                            className="input"
                            type="text"
                            inputMode="decimal"
                            value={variant.costPrice}
                            onChange={(event) => updateVariant(variant.key, 'costPrice', event.target.value)}
                            placeholder="—"
                          />
                        </div>
                        <div className="field">
                          <label className="label" htmlFor={`v-min-${variant.key}`}>
                            Seuil d’alerte
                          </label>
                          <input
                            id={`v-min-${variant.key}`}
                            className="input"
                            type="text"
                            inputMode="decimal"
                            value={variant.minStock}
                            onChange={(event) => updateVariant(variant.key, 'minStock', event.target.value)}
                            placeholder="0"
                          />
                        </div>
                        {isNew ? (
                          <div className="field">
                            <label className="label" htmlFor={`v-stock-${variant.key}`}>
                              Stock initial
                            </label>
                            <input
                              id={`v-stock-${variant.key}`}
                              className="input"
                              type="text"
                              inputMode="decimal"
                              value={variant.initialStock}
                              onChange={(event) => updateVariant(variant.key, 'initialStock', event.target.value)}
                              placeholder="0"
                            />
                          </div>
                        ) : (
                          <div className="field">
                            <span className="label">Stock actuel</span>
                            <span className="input input-readonly">
                              {formatQuantity(variant.stock ?? 0)} {unit}
                            </span>
                          </div>
                        )}
                      </div>
                    </fieldset>
                  );
                })}
                <button type="button" className="btn btn-secondary" onClick={addVariant}>
                  <Icon name="plus" size={18} />
                  Ajouter une déclinaison
                </button>
                <p className="hint">
                  Retirer une déclinaison existante l’archive : c’est refusé si son stock n’est pas à zéro.
                </p>
              </div>
            )}
          </section>
        ) : null}

        {step === 3 ? (
          <div className="wizard-photo-grid wizard-panel">
            <section className="card form-card" aria-labelledby="pf-photo">
              <div className="card-head">
                <div>
                  <p className="page-kicker">Étape 3 sur 3</p>
                  <h2 id="pf-photo" className="card-title">
                    Photo du produit
                  </h2>
                  <p className="card-sub">Facultatif. Une photo aide à reconnaître le produit en caisse.</p>
                </div>
              </div>
              <div className={`photo-drop${image ? ' has-image' : ''}`}>
                {image ? (
                  <img src={image} alt={`Aperçu de ${previewName}`} />
                ) : (
                  <span className="photo-placeholder" aria-hidden="true">
                    <Icon name="image" size={32} />
                  </span>
                )}
              </div>
              <input
                ref={fileInputRef}
                id="pf-photo-input"
                className="sr-only"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                onChange={handleImageChange}
              />
              <div className="photo-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={imageBusy || archived}
                >
                  <Icon name="upload" size={16} />
                  {image ? 'Changer la photo' : 'Choisir une photo'}
                </button>
                {image ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setImage(null)}
                    disabled={imageBusy || archived}
                  >
                    <Icon name="trash" size={16} />
                    Retirer
                  </button>
                ) : null}
              </div>
              {imageBusy ? <p className="hint">Compression de l’image…</p> : null}
              {imageError ? (
                <p className="field-error" role="alert">
                  {imageError}
                </p>
              ) : null}
              <p className="hint">
                JPG ou PNG. La photo est redimensionnée et compressée sur l’appareil, puis enregistrée localement.
                {variants.some((variant) => variant.id) ? ' La photo s’applique aux déclinaisons sans photo propre.' : ''}
              </p>
            </section>

            <section className="card form-card product-preview" aria-labelledby="pf-preview">
              <h2 id="pf-preview" className="card-title">
                Aperçu à la caisse
              </h2>
              <div className="tile-preview">
                <span className="tile-media">
                  {image ? (
                    <img src={image} alt="" />
                  ) : (
                    <span className="tile-letter" aria-hidden="true">
                      {(previewName[0] ?? '?').toUpperCase()}
                    </span>
                  )}
                </span>
                <span className="tile-body">
                  <span className="tile-name">{previewName}</span>
                  {hasVariants ? (
                    <span className="tile-variant">
                      {variants.length} déclinaison{variants.length > 1 ? 's' : ''}
                    </span>
                  ) : (
                    <span className="tile-variant">{singleVariant?.sku}</span>
                  )}
                  <span className="tile-price">{previewPrice}</span>
                </span>
              </div>
              <dl className="wizard-recap">
                <div>
                  <dt>Catégorie</dt>
                  <dd>{category.trim() || '—'}</dd>
                </div>
                <div>
                  <dt>Unité</dt>
                  <dd>{unit || '—'}</dd>
                </div>
                <div>
                  <dt>Fournisseur</dt>
                  <dd>{selectedSupplier ? `${selectedSupplier.name}${!selectedSupplier.active ? ' (archivé)' : ''}` : '—'}</dd>
                </div>
                {!hasVariants && singleVariant ? (
                  <div>
                    <dt>Code-barres</dt>
                    <dd className="mono">{singleVariant.barcode.trim() || '—'}</dd>
                  </div>
                ) : null}
                {!isEdit && singleVariant ? (
                  <div>
                    <dt>Stock initial</dt>
                    <dd>
                      {singleVariant.initialStock.trim() === ''
                        ? `0 ${unit || 'unité'}`
                        : `${singleVariant.initialStock.trim()} ${unit || 'unité'}`}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </section>
          </div>
        ) : null}

        <div className="wizard-actions">
          <div className="wizard-actions-nav">
            {step > 1 ? (
              <button type="button" className="btn btn-secondary" onClick={handlePrevious}>
                <Icon name="chevronLeft" size={18} />
                Précédent
              </button>
            ) : (
              <Link to="/produits" className="btn btn-ghost">
                Annuler
              </Link>
            )}
            {step < 3 ? (
              <button type="button" className="btn btn-primary" onClick={handleNext}>
                Suivant
                <Icon name="chevronRight" size={18} />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="btn btn-primary btn-lg wizard-submit"
            onClick={() => void handleSave()}
            disabled={saving || archived || imageBusy}
          >
            <Icon name="check" size={18} />
            {saving ? 'Enregistrement…' : isEdit ? 'Enregistrer les modifications' : 'Créer le produit'}
          </button>
        </div>
      </form>
    </div>
  );
}
