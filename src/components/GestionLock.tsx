import { useRef, useState, type FormEvent } from 'react';
import { errorMessage } from '../lib/errors';
import { useApp } from '../state/AppContext';
import { Icon } from './Icon';

/**
 * Écran de verrouillage de la section Gestion : demande le mot de passe de
 * l'administrateur connecté avant d'afficher Produits, Stock, Ventes, Clients ou Fournisseurs.
 */
export function GestionLockScreen() {
  const { user, unlockGestion, notify } = useApp();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (password === '') {
      setError('Saisissez le mot de passe administrateur.');
      inputRef.current?.focus();
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await unlockGestion(password);
      setPassword('');
      notify('Gestion déverrouillée.');
    } catch (caught) {
      setError(errorMessage(caught));
      setPassword('');
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page gestion-lock-page">
      <section className="card gestion-lock-card" aria-labelledby="gestion-lock-title">
        <span className="gestion-lock-icon" aria-hidden="true">
          <Icon name="lock" size={28} />
        </span>
        <p className="page-kicker">Accès protégé</p>
        <h1 id="gestion-lock-title">Gestion verrouillée</h1>
        <p className="page-sub">
          Saisissez le mot de passe administrateur pour accéder aux produits, au stock, aux ventes, aux clients et aux
          fournisseurs.
        </p>

        <form className="form-stack gestion-lock-form" onSubmit={handleSubmit} noValidate>
          {error ? (
            <div className="alert alert-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          ) : null}
          <div className="field">
            <label className="label" htmlFor="gestion-password">
              Mot de passe administrateur
            </label>
            <input
              ref={inputRef}
              id="gestion-password"
              className="input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="Votre mot de passe"
              required
              autoFocus
            />
          </div>
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy}>
            <Icon name="lock" size={18} />
            {busy ? 'Vérification…' : 'Déverrouiller'}
          </button>
        </form>

        {user ? <p className="hint gestion-lock-note">Session de {user.name} · Administrateur</p> : null}
      </section>
    </div>
  );
}
