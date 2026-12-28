import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/Icon';
import { errorMessage } from '../lib/errors';
import { useApp } from '../state/AppContext';

/** Écran de connexion : identifiant + mot de passe, session mémorisée sur l'appareil. */
export function LoginPage() {
  const { configured, user, settings, login, loginNotice } = useApp();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!configured) {
    return <Navigate to="/setup" replace />;
  }
  if (user) {
    return <Navigate to={user.role === 'admin' ? '/' : '/caisse'} replace />;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const session = await login(username, password);
      navigate(session.role === 'admin' ? '/' : '/caisse', { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const businessName = settings?.businessName ?? 'StockFacile';

  return (
    <AuthLayout
      asideTitle={businessName}
      asideText="Espace de gestion de stock et de caisse. Vos ventes, produits et clients restent enregistrés sur cet appareil."
    >
      <div className="auth-head">
        <p className="auth-kicker">Bon retour</p>
        <h1>Connexion</h1>
        <p className="auth-sub">Connectez-vous pour accéder à votre caisse et à votre stock.</p>
      </div>

      {loginNotice ? (
        <div className="alert alert-info" role="status">
          <Icon name="info" size={18} />
          <span>{loginNotice}</span>
        </div>
      ) : null}

      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="field">
          <label className="label" htmlFor="login-username">
            Identifiant
          </label>
          <input
            id="login-username"
            className="input"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Votre identifiant"
            required
            autoFocus
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="login-password">
            Mot de passe
          </label>
          <div className="input-affix">
            <input
              id="login-password"
              className="input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="Votre mot de passe"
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
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
          {submitting ? 'Connexion…' : 'Se connecter'}
        </button>

        <div className="auth-alt">
          <Link to="/recuperation" className="auth-alt-link">
            Mot de passe oublié ?
          </Link>
        </div>
      </form>

      <p className="auth-footnote">
        <Icon name="lock" size={14} />
        Aucune connexion internet n’est nécessaire. Mot de passe protégé par hachage PBKDF2.
      </p>
    </AuthLayout>
  );
}
