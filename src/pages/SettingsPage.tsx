import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { contrastRatio, readableTextColor } from '../lib/color';
import { COLOR_PRESETS, SUPPORTED_CURRENCIES } from '../lib/constants';
import { errorMessage } from '../lib/errors';
import { compressImageFile } from '../lib/image';
import { parseNumberInput } from '../lib/money';
import { resetPassword } from '../services/users';
import { updateSettings, type SettingsUpdate } from '../services/settings';
import { useApp } from '../state/AppContext';

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

function contrastWarning(background: string, label: string): string | null {
  if (!HEX_PATTERN.test(background)) return null;
  const best = Math.max(contrastRatio(background, '#FFFFFF'), contrastRatio(background, '#1C1917'));
  if (best >= 4.5) return null;
  return `La couleur ${label.toLowerCase()} (${background}) offre un contraste de ${best.toFixed(1)}:1 avec le texte, inférieur au minimum recommandé de 4,5:1. Choisissez une teinte plus foncée ou plus claire.`;
}

/** Paramètres : identité, logo, devise, reçu, couleurs, fidélité et mot de passe. */
export function SettingsPage() {
  const { user, settings, notify, refreshSettings, loginNotice: _notice } = useApp();
  const logoInputRef = useRef<HTMLInputElement>(null);

  const [businessName, setBusinessName] = useState(settings?.businessName ?? '');
  const [address, setAddress] = useState(settings?.address ?? '');
  const [phone, setPhone] = useState(settings?.phone ?? '');
  const [email, setEmail] = useState(settings?.email ?? '');
  const [logo, setLogo] = useState<string | null>(settings?.logo ?? null);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [currency, setCurrency] = useState(settings?.currency ?? 'XOF');
  const [receiptPrefix, setReceiptPrefix] = useState(settings?.receiptPrefix ?? 'V');
  const [receiptFooter, setReceiptFooter] = useState(settings?.receiptFooter ?? '');
  const [primaryColor, setPrimaryColor] = useState(settings?.primaryColor ?? '#0B5D4B');
  const [accentColor, setAccentColor] = useState(settings?.accentColor ?? '#C2410C');
  const [loyaltyEnabled, setLoyaltyEnabled] = useState(settings?.loyaltyEnabled ?? true);
  const [loyaltyThreshold, setLoyaltyThreshold] = useState(String(settings?.loyaltyThreshold ?? 1000));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  if (!user || !settings) return null;

  const primaryWarning = contrastWarning(primaryColor, 'principale');
  const accentWarning = contrastWarning(accentColor, 'd’accent');
  const primaryText = HEX_PATTERN.test(primaryColor) ? readableTextColor(primaryColor) : '#FFFFFF';
  const accentText = HEX_PATTERN.test(accentColor) ? readableTextColor(accentColor) : '#FFFFFF';

  const handleLogoChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLogoError(null);
    setLogoBusy(true);
    try {
      const dataUrl = await compressImageFile(file, { maxSize: 256, quality: 0.9, mime: 'image/png' });
      setLogo(dataUrl);
    } catch (caught) {
      setLogoError(errorMessage(caught));
    } finally {
      setLogoBusy(false);
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    const patch: SettingsUpdate = {
      businessName,
      address,
      phone,
      email,
      logo: logo ?? '',
      currency,
      receiptPrefix: receiptPrefix.trim().toUpperCase(),
      receiptFooter,
      primaryColor,
      accentColor,
      loyaltyEnabled,
      loyaltyThreshold: parseNumberInput(loyaltyThreshold),
    };
    setSaving(true);
    try {
      await updateSettings(user, patch);
      const next = await refreshSettings();
      setBusinessName(next.businessName);
      setReceiptPrefix(next.receiptPrefix);
      setLoyaltyThreshold(String(next.loyaltyThreshold));
      notify('Paramètres enregistrés.');
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 2000);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const handlePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passwordSaving) return;
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setPasswordSaving(true);
    try {
      await resetPassword(user, user.id, newPassword, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      notify('Votre mot de passe a été modifié.');
    } catch (caught) {
      setPasswordError(errorMessage(caught));
    } finally {
      setPasswordSaving(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Administration</p>
          <h1>Paramètres</h1>
          <p className="page-sub">Personnalisez l’identité de votre entreprise, votre reçu et le fonctionnement de la caisse.</p>
        </div>
      </header>

      <form className="settings-layout" onSubmit={handleSave} noValidate>
        <div className="settings-main">
          {error ? (
            <div className="alert alert-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          ) : null}

          <section className="card form-card" aria-labelledby="set-identity">
            <div className="card-head">
              <div>
                <h2 id="set-identity" className="card-title">
                  Identité de l’entreprise
                </h2>
                <p className="card-sub">Ces informations apparaissent sur les reçus et dans la navigation.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="field">
                <label className="label" htmlFor="set-business">
                  Nom de l’entreprise
                </label>
                <input
                  id="set-business"
                  className="input"
                  type="text"
                  value={businessName}
                  onChange={(event) => setBusinessName(event.target.value)}
                  maxLength={100}
                  required
                />
              </div>
              <div className="form-grid-2">
                <div className="field">
                  <label className="label" htmlFor="set-phone">
                    Téléphone <span className="label-optional">(facultatif)</span>
                  </label>
                  <input
                    id="set-phone"
                    className="input"
                    type="tel"
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    maxLength={40}
                    placeholder="Ex. +221 33 000 00 00"
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="set-email">
                    E-mail <span className="label-optional">(facultatif)</span>
                  </label>
                  <input
                    id="set-email"
                    className="input"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    maxLength={120}
                    placeholder="Ex. contact@moncommerce.sn"
                  />
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="set-address">
                  Adresse <span className="label-optional">(facultatif)</span>
                </label>
                <input
                  id="set-address"
                  className="input"
                  type="text"
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  maxLength={200}
                  placeholder="Rue, quartier, ville"
                />
              </div>

              <div className="logo-field">
                <div className="logo-preview" aria-hidden="true">
                  {logo ? <img src={logo} alt="" /> : <span>{(businessName.trim()[0] ?? 'S').toUpperCase()}</span>}
                </div>
                <div className="logo-controls">
                  <span className="label">Logo (facultatif)</span>
                  <p className="hint">PNG ou JPG, redimensionné à 256 px et enregistré localement. Affiché sur les reçus.</p>
                  <input
                    ref={logoInputRef}
                    id="set-logo"
                    className="sr-only"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/*"
                    onChange={handleLogoChange}
                  />
                  <div className="logo-buttons">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => logoInputRef.current?.click()}
                      disabled={logoBusy}
                    >
                      <Icon name="upload" size={16} />
                      {logo ? 'Changer le logo' : 'Choisir un logo'}
                    </button>
                    {logo ? (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLogo(null)} disabled={logoBusy}>
                        <Icon name="trash" size={16} />
                        Retirer
                      </button>
                    ) : null}
                  </div>
                  {logoError ? (
                    <p className="field-error" role="alert">
                      {logoError}
                    </p>
                  ) : null}
                </div>
              </div>
            </div>
          </section>

          <section className="card form-card" aria-labelledby="set-receipt">
            <div className="card-head">
              <div>
                <h2 id="set-receipt" className="card-title">
                  Caisse, devise et reçu
                </h2>
                <p className="card-sub">La devise s’applique à tous les prix et totaux. Les montants existants ne sont pas convertis.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="form-grid-2">
                <div className="field">
                  <label className="label" htmlFor="set-currency">
                    Devise
                  </label>
                  <select
                    id="set-currency"
                    className="select"
                    value={currency}
                    onChange={(event) => setCurrency(event.target.value)}
                  >
                    {SUPPORTED_CURRENCIES.map((item) => (
                      <option key={item.code} value={item.code}>
                        {item.label} ({item.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="set-prefix">
                    Préfixe des numéros de reçu
                  </label>
                  <input
                    id="set-prefix"
                    className="input mono"
                    type="text"
                    value={receiptPrefix}
                    onChange={(event) => setReceiptPrefix(event.target.value.toUpperCase())}
                    maxLength={8}
                    placeholder="V"
                    aria-describedby="set-prefix-hint"
                    required
                  />
                  <p className="hint" id="set-prefix-hint">
                    1 à 8 lettres ou chiffres. Ex. « V » donne V-20261227-0001.
                  </p>
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="set-footer">
                  Message de bas de reçu <span className="label-optional">(facultatif)</span>
                </label>
                <input
                  id="set-footer"
                  className="input"
                  type="text"
                  value={receiptFooter}
                  onChange={(event) => setReceiptFooter(event.target.value)}
                  maxLength={200}
                  placeholder="Ex. Merci de votre visite !"
                />
              </div>
            </div>
          </section>

          <section className="card form-card" aria-labelledby="set-brand">
            <div className="card-head">
              <div>
                <h2 id="set-brand" className="card-title">
                  Couleurs de l’interface
                </h2>
                <p className="card-sub">Choisissez un préréglage ou des couleurs personnalisées. Le texte s’adapte automatiquement.</p>
              </div>
            </div>
            <div className="form-stack">
              <div className="preset-grid" role="group" aria-label="Préréglages de couleurs">
                {COLOR_PRESETS.map((preset) => {
                  const active = preset.primary.toLowerCase() === primaryColor.toLowerCase() && preset.accent.toLowerCase() === accentColor.toLowerCase();
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      className={`preset-card${active ? ' is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => {
                        setPrimaryColor(preset.primary);
                        setAccentColor(preset.accent);
                      }}
                    >
                      <span className="preset-swatches" aria-hidden="true">
                        <span style={{ background: preset.primary }} />
                        <span style={{ background: preset.accent }} />
                      </span>
                      <span className="preset-name">{preset.name}</span>
                      {active ? <Icon name="check" size={16} /> : null}
                    </button>
                  );
                })}
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label className="label" htmlFor="set-primary">
                    Couleur principale
                  </label>
                  <div className="color-input-row">
                    <input
                      id="set-primary"
                      className="color-swatch-input"
                      type="color"
                      value={HEX_PATTERN.test(primaryColor) ? primaryColor : '#0B5D4B'}
                      onChange={(event) => setPrimaryColor(event.target.value.toUpperCase())}
                      aria-label="Sélecteur de couleur principale"
                    />
                    <input
                      className="input mono"
                      type="text"
                      value={primaryColor}
                      onChange={(event) => setPrimaryColor(event.target.value.toUpperCase())}
                      maxLength={7}
                      aria-label="Code hexadécimal de la couleur principale"
                      spellCheck={false}
                    />
                  </div>
                  <div className="color-sample" style={{ background: HEX_PATTERN.test(primaryColor) ? primaryColor : '#0B5D4B', color: primaryText }}>
                    Navigation, boutons principaux
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="set-accent">
                    Couleur d’accent (actions de vente)
                  </label>
                  <div className="color-input-row">
                    <input
                      id="set-accent"
                      className="color-swatch-input"
                      type="color"
                      value={HEX_PATTERN.test(accentColor) ? accentColor : '#C2410C'}
                      onChange={(event) => setAccentColor(event.target.value.toUpperCase())}
                      aria-label="Sélecteur de couleur d’accent"
                    />
                    <input
                      className="input mono"
                      type="text"
                      value={accentColor}
                      onChange={(event) => setAccentColor(event.target.value.toUpperCase())}
                      maxLength={7}
                      aria-label="Code hexadécimal de la couleur d’accent"
                      spellCheck={false}
                    />
                  </div>
                  <div className="color-sample" style={{ background: HEX_PATTERN.test(accentColor) ? accentColor : '#C2410C', color: accentText }}>
                    Bouton « Encaisser »
                  </div>
                </div>
              </div>

              {primaryWarning ? (
                <div className="alert alert-warn" role="alert">
                  <Icon name="alert" size={18} />
                  <span>{primaryWarning}</span>
                </div>
              ) : null}
              {accentWarning ? (
                <div className="alert alert-warn" role="alert">
                  <Icon name="alert" size={18} />
                  <span>{accentWarning}</span>
                </div>
              ) : null}
            </div>
          </section>

          <section className="card form-card" aria-labelledby="set-loyalty">
            <div className="card-head">
              <div>
                <h2 id="set-loyalty" className="card-title">
                  Fidélité client
                </h2>
                <p className="card-sub">Les points sont attribués lors des ventes rattachées à un client.</p>
              </div>
            </div>
            <div className="form-stack">
              <label className="check-card" htmlFor="set-loyalty-enabled">
                <input
                  id="set-loyalty-enabled"
                  type="checkbox"
                  checked={loyaltyEnabled}
                  onChange={(event) => setLoyaltyEnabled(event.target.checked)}
                />
                <span>
                  <span className="check-card-title">Activer les points de fidélité</span>
                  <span className="check-card-desc">
                    Un point est gagné par tranche de montant définie ci-dessous, selon le total payé.
                  </span>
                </span>
              </label>
              <div className="field">
                <label className="label" htmlFor="set-loyalty-threshold">
                  1 point gagné tous les… ({currency} dépensés)
                </label>
                <input
                  id="set-loyalty-threshold"
                  className="input"
                  type="text"
                  inputMode="decimal"
                  value={loyaltyThreshold}
                  onChange={(event) => setLoyaltyThreshold(event.target.value)}
                  disabled={!loyaltyEnabled}
                  aria-describedby="set-loyalty-hint"
                />
                <p className="hint" id="set-loyalty-hint">
                  Ex. avec 1 000, une vente de 3 500 {currency} rapporte 3 points. Les points sont conservés si vous
                  désactivez l’option.
                </p>
              </div>
            </div>
          </section>

          <div className="settings-save-bar">
            <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
              <Icon name="check" size={18} />
              {saving ? 'Enregistrement…' : 'Enregistrer les paramètres'}
            </button>
            {savedFlash ? (
              <span className="save-flash" role="status">
                <Icon name="check" size={16} />
                Modifications enregistrées
              </span>
            ) : null}
          </div>
        </div>

        <aside className="settings-side">
          <section className="card form-card" aria-labelledby="set-preview">
            <h2 id="set-preview" className="card-title">
              Aperçu de l’identité
            </h2>
            <div className="brand-preview" style={{ background: HEX_PATTERN.test(primaryColor) ? primaryColor : '#0B5D4B', color: primaryText }}>
              <span className="brand-preview-mark">
                {logo ? <img src={logo} alt="" /> : (businessName.trim()[0] ?? 'S').toUpperCase()}
              </span>
              <span className="brand-preview-text">
                <strong>{businessName.trim() || 'Mon commerce'}</strong>
                <span>StockFacile</span>
              </span>
            </div>
            <button
              type="button"
              className="btn btn-accent btn-block"
              style={{ background: HEX_PATTERN.test(accentColor) ? accentColor : '#C2410C', color: accentText }}
              tabIndex={-1}
              aria-hidden="true"
            >
              Encaisser 3 500 {currency}
            </button>
            <p className="hint">Les couleurs finales sont appliquées après l’enregistrement.</p>
          </section>

          <section className="card form-card" aria-labelledby="set-password">
            <h2 id="set-password" className="card-title">
              Changer mon mot de passe
            </h2>
            <form className="form-stack" onSubmit={handlePassword} noValidate>
              {passwordError ? (
                <div className="alert alert-error" role="alert">
                  <Icon name="alert" size={18} />
                  <span>{passwordError}</span>
                </div>
              ) : null}
              <input type="text" value={user.username} readOnly hidden autoComplete="username" aria-hidden="true" tabIndex={-1} />
              <div className="field">
                <label className="label" htmlFor="set-current-password">
                  Mot de passe actuel
                </label>
                <input
                  id="set-current-password"
                  className="input"
                  type="password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                />
              </div>
              <div className="field">
                <label className="label" htmlFor="set-new-password">
                  Nouveau mot de passe
                </label>
                <input
                  id="set-new-password"
                  className="input"
                  type="password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  autoComplete="new-password"
                  aria-describedby="set-new-password-hint"
                  required
                />
                <p className="hint" id="set-new-password-hint">
                  6 caractères minimum.
                </p>
              </div>
              <div className="field">
                <label className="label" htmlFor="set-confirm-password">
                  Confirmer le nouveau mot de passe
                </label>
                <input
                  id="set-confirm-password"
                  className="input"
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
              <button type="submit" className="btn btn-secondary btn-block" disabled={passwordSaving}>
                <Icon name="lock" size={18} />
                {passwordSaving ? 'Modification…' : 'Changer mon mot de passe'}
              </button>
            </form>
          </section>
        </aside>
      </form>
    </div>
  );
}
