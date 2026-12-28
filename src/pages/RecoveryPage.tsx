import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';
import { Icon } from '../components/Icon';
import { errorMessage } from '../lib/errors';
import { recoverAdminPassword } from '../services/auth';
import { useApp } from '../state/AppContext';

/** Récupération d'un mot de passe administrateur oublié avec la clé de secours de l'application. */
export function RecoveryPage() {
  const { configured, settings, endSession } = useApp();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!configured) {
    return <Navigate to="/setup" replace />;
  }
  const hasKey = Boolean(settings?.recoveryKeyHash);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !hasKey) return;
    setError(null);
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSubmitting(true);
    try {
      await recoverAdminPassword({ username, recoveryKey, newPassword: password, confirmPassword });
      endSession('Mot de passe réinitialisé. Connectez-vous avec votre nouveau mot de passe.');
      navigate('/login', { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      asideTitle="Mot de passe oublié ?"
      asideText="Utilisez la clé de secours remise lors de la configuration pour définir un nouveau mot de passe administrateur, sans perdre vos données."
    >
      <div className="auth-head">
        <p className="auth-kicker">Récupération</p>
        <h1>Mot de passe oublié</h1>
        <p className="auth-sub">Saisissez votre identifiant, votre clé de secours et un nouveau mot de passe.</p>
      </div>

      {!hasKey ? (
        <div className="alert alert-warn" role="status">
          <Icon name="alert" size={18} />
          <span>
            Aucune clé de secours n’est définie pour cette application. Connectez-vous en administrateur puis générez-en
            une dans Utilisateurs, ou demandez à un autre administrateur de réinitialiser votre mot de passe.
          </span>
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
          <label className="label" htmlFor="recovery-username">
            Identifiant
          </label>
          <input
            id="recovery-username"
            className="input"
            type="text"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Votre identifiant administrateur"
            required
            autoFocus
          />
        </div>

        <div className="field">
          <label className="label" htmlFor="recovery-key">
            Clé de secours
          </label>
          <input
            id="recovery-key"
            className="input mono"
            type="text"
            value={recoveryKey}
            onChange={(event) => setRecoveryKey(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="SF-XXXX-XXXX-XXXX-XXXX-XXXX"
            aria-describedby="recovery-key-hint"
            required
          />
          <p className="hint" id="recovery-key-hint">
            Majuscules, espaces et tirets facultatifs.
          </p>
        </div>

        <div className="field">
          <label className="label" htmlFor="recovery-password">
            Nouveau mot de passe
          </label>
          <div className="input-affix">
            <input
              id="recovery-password"
              className="input"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              aria-describedby="recovery-password-hint"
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
          <p className="hint" id="recovery-password-hint">
            6 caractères minimum.
          </p>
        </div>

        <div className="field">
          <label className="label" htmlFor="recovery-confirm">
            Confirmer le nouveau mot de passe
          </label>
          <input
            id="recovery-confirm"
            className="input"
            type={showPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting || !hasKey}>
          {submitting ? 'Réinitialisation…' : 'Réinitialiser le mot de passe'}
        </button>
      </form>

      <p className="auth-footnote">
        <Icon name="lock" size={14} />
        <span>
          Le mot de passe est remplacé immédiatement. La clé de secours reste valide jusqu’à sa régénération.{' '}
          <Link to="/login" className="auth-inline-link">
            Retour à la connexion
          </Link>
        </span>
      </p>
    </AuthLayout>
  );
}
