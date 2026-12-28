import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/Icon';
import { RecoveryKeyReveal } from '../components/RecoveryKeyReveal';
import { SUPPORTED_CURRENCIES } from '../lib/constants';
import { errorMessage } from '../lib/errors';
import { setupApp } from '../services/auth';
import { useApp } from '../state/AppContext';

/** Assistant de premier lancement : entreprise, devise, administrateur, clé de secours, démonstration. */
export function SetupPage() {
  const { configured, user, completeAuth, notify } = useApp();
  const navigate = useNavigate();
  const [businessName, setBusinessName] = useState('');
  const [currency, setCurrency] = useState('XOF');
  const [adminName, setAdminName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loadDemo, setLoadDemo] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [keySaved, setKeySaved] = useState(false);

  if (recoveryKey) {
    return (
      <AuthLayout
        asideTitle="Une dernière étape : votre clé de secours."
        asideText="Elle permet de réinitialiser le mot de passe d’un administrateur si vous l’oubliez. Sans elle, il faudrait un autre administrateur ou une sauvegarde."
      >
        <div className="auth-head">
          <p className="auth-kicker">Clé de secours</p>
          <h1>Conservez cette clé</h1>
          <p className="auth-sub">Elle est affichée une seule fois. Copiez-la ou téléchargez-la avant de continuer.</p>
        </div>
        <div className="form-stack">
          <RecoveryKeyReveal recoveryKey={recoveryKey} acknowledged={keySaved} onAcknowledgedChange={setKeySaved} />
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={!keySaved}
            onClick={() => {
              if (!keySaved) return;
              setRecoveryKey(null);
              notify('Bienvenue ! Votre espace est prêt.');
              navigate('/', { replace: true });
            }}
          >
            Continuer vers StockFacile
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </AuthLayout>
    );
  }

  if (configured) {
    return <Navigate to={user ? '/' : '/login'} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const result = await setupApp({
        businessName,
        adminName,
        username,
        password,
        confirmPassword,
        currency,
        loadDemo,
      });
      completeAuth(result.user, result.settings);
      setKeySaved(false);
      setRecoveryKey(result.recoveryKey);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      asideTitle="Votre stock et votre caisse, même sans internet."
      asideText="StockFacile est pensé pour les imprimeries, quincailleries et boutiques : simple, rapide, et installable sur votre ordinateur ou votre téléphone."
    >
      <div className="auth-head">
        <p className="auth-kicker">Premier lancement</p>
        <h1>Bienvenue dans StockFacile</h1>
        <p className="auth-sub">
          Créez votre espace en moins d’une minute. Tout reste enregistré sur cet appareil, sans compte en ligne.
        </p>
      </div>

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="field">
          <label className="label" htmlFor="setup-business">
            Nom de l’entreprise
          </label>
          <input
            id="setup-business"
            className="input"
            type="text"
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
            placeholder="Ex. Imprimerie Espoir"
            autoComplete="organization"
            maxLength={100}
            required
            autoFocus
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="setup-currency">
            Devise
          </label>
          <select
            id="setup-currency"
            className="select"
            value={currency}
            onChange={(event) => setCurrency(event.target.value)}
          >
            {SUPPORTED_CURRENCIES.map((option) => (
              <option key={option.code} value={option.code}>
                {option.label} ({option.code})
              </option>
            ))}
          </select>
          <p className="hint">Utilisée pour tous les prix, les totaux et les reçus. Modifiable plus tard.</p>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="label" htmlFor="setup-name">
              Votre nom
            </label>
            <input
              id="setup-name"
              className="input"
              type="text"
              value={adminName}
              onChange={(event) => setAdminName(event.target.value)}
              placeholder="Ex. Awa Diallo"
              autoComplete="name"
              maxLength={100}
              required
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="setup-username">
              Identifiant
            </label>
            <input
              id="setup-username"
              className="input"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="Ex. awa"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={30}
              aria-describedby="setup-username-hint"
              required
            />
            <p className="hint" id="setup-username-hint">
              3 à 30 caractères : lettres minuscules, chiffres, point, tiret ou underscore.
            </p>
          </div>
        </div>

        <div className="form-grid-2">
          <div className="field">
            <label className="label" htmlFor="setup-password">
              Mot de passe
            </label>
            <div className="input-affix">
              <input
                id="setup-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                maxLength={200}
                aria-describedby="setup-password-hint"
                required
              />
              <button
                type="button"
                className="affix-btn"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                aria-pressed={showPassword}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={18} />
              </button>
            </div>
            <p className="hint" id="setup-password-hint">
              6 caractères minimum. Il est stocké sous forme hachée sur cet appareil.
            </p>
          </div>
          <div className="field">
            <label className="label" htmlFor="setup-confirm">
              Confirmer le mot de passe
            </label>
            <input
              id="setup-confirm"
              className="input"
              type={showPassword ? 'text' : 'password'}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
              maxLength={200}
              required
            />
          </div>
        </div>

        <label className="check-card" htmlFor="setup-demo">
          <input
            id="setup-demo"
            type="checkbox"
            checked={loadDemo}
            onChange={(event) => setLoadDemo(event.target.checked)}
          />
          <span>
            <span className="check-card-title">Ajouter un catalogue de démonstration</span>
            <span className="check-card-desc">
              10 produits (papier, affiches, outillage…), 3 clients et 5 ventes pour découvrir l’application. Vous
              pourrez restaurer une base vide plus tard.
            </span>
          </span>
        </label>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
          {submitting ? 'Création de votre espace…' : 'Créer mon espace'}
          {!submitting ? <Icon name="chevronRight" size={18} /> : null}
        </button>
      </form>
    </AuthLayout>
  );
}
