import { useLiveQuery } from 'dexie-react-hooks';
import { useState, type FormEvent } from 'react';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { RecoveryKeyReveal } from '../components/RecoveryKeyReveal';
import { formatDateShort } from '../lib/dates';
import { errorMessage } from '../lib/errors';
import { regenerateRecoveryKey } from '../services/auth';
import { createUser, listUsers, resetPassword, updateUser } from '../services/users';
import { useApp } from '../state/AppContext';
import type { Role, SessionUser, UserSummary } from '../types';

const EMPTY_USERS: UserSummary[] = [];
const ROLE_LABELS: Record<Role, string> = { admin: 'Administrateur', cashier: 'Caissier' };

type UserModalState =
  | { kind: 'create' }
  | { kind: 'edit'; target: UserSummary }
  | { kind: 'password'; target: UserSummary }
  | null;

/** Gestion des comptes : création, rôle, activation, réinitialisation de mot de passe. */
export function UsersPage() {
  const { user, settings, notify, confirm, refreshSettings } = useApp();
  const users = useLiveQuery(() => (user ? listUsers(user) : Promise.resolve(EMPTY_USERS)), [user], EMPTY_USERS);
  const [modal, setModal] = useState<UserModalState>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  if (!user) return null;
  const activeAdmins = users.filter((item) => item.role === 'admin' && item.active).length;
  const hasRecoveryKey = Boolean(settings?.recoveryKeyHash);

  const handleToggleActive = async (target: UserSummary) => {
    if (target.active) {
      const accepted = await confirm({
        title: `Désactiver « ${target.name} » ?`,
        message:
          'Le compte ne pourra plus se connecter. Les ventes déjà enregistrées restent inchangées. Vous pourrez réactiver ce compte à tout moment.',
        confirmLabel: 'Désactiver',
        tone: 'danger',
      });
      if (!accepted) return;
    }
    setBusyId(target.id);
    try {
      await updateUser(user, target.id, { active: !target.active });
      notify(target.active ? `Compte désactivé : ${target.name}.` : `Compte réactivé : ${target.name}.`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Administration</p>
          <h1>Utilisateurs</h1>
          <p className="page-sub">Gérez qui peut accéder à l’application et avec quel rôle.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'create' })}>
            <Icon name="plus" size={18} />
            Nouvel utilisateur
          </button>
        </div>
      </header>

      <div className="info-cards">
        <div className="info-card">
          <span className="info-card-icon" aria-hidden="true">
            <Icon name="shield" size={20} />
          </span>
          <div>
            <p className="info-card-title">Administrateur</p>
            <p className="info-card-text">
              Accès complet : caisse, catalogue, stock, clients, ventes, utilisateurs, audit, sauvegarde et paramètres.
            </p>
          </div>
        </div>
        <div className="info-card">
          <span className="info-card-icon info-card-icon-accent" aria-hidden="true">
            <Icon name="cart" size={20} />
          </span>
          <div>
            <p className="info-card-title">Caissier</p>
            <p className="info-card-text">
              Accès limité à la caisse, aux reçus, à l’historique des ventes et à la création rapide d’un client. Le
              catalogue et le stock restent protégés.
            </p>
          </div>
        </div>
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Utilisateur</th>
              <th scope="col">Identifiant</th>
              <th scope="col">Rôle</th>
              <th scope="col">Statut</th>
              <th scope="col" className="col-optional">
                Créé le
              </th>
              <th scope="col" className="cell-action">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {users.map((item) => {
              const isSelf = item.id === user.id;
              const lastAdmin = item.role === 'admin' && item.active && activeAdmins <= 1;
              return (
                <tr key={item.id}>
                  <td>
                    <div className="product-cell">
                      <span className="avatar avatar-soft" aria-hidden="true">
                        {(item.name.trim()[0] ?? '?').toUpperCase()}
                      </span>
                      <span className="product-cell-text">
                        <span className="product-cell-name">
                          {item.name}
                          {isSelf ? <span className="badge badge-brand badge-inline">Vous</span> : null}
                        </span>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="mono">{item.username}</span>
                  </td>
                  <td>
                    <span className={`badge ${item.role === 'admin' ? 'badge-brand' : 'badge-neutral'}`}>
                      {ROLE_LABELS[item.role]}
                    </span>
                  </td>
                  <td>
                    <span className={`badge ${item.active ? 'badge-success' : 'badge-danger'}`}>
                      {item.active ? 'Actif' : 'Désactivé'}
                    </span>
                  </td>
                  <td className="col-optional nowrap">{formatDateShort(item.createdAt)}</td>
                  <td className="cell-action">
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setModal({ kind: 'edit', target: item })}
                        aria-label={`Modifier ${item.name}`}
                      >
                        <Icon name="edit" size={16} />
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setModal({ kind: 'password', target: item })}
                        aria-label={`Changer le mot de passe de ${item.name}`}
                      >
                        <Icon name="lock" size={16} />
                        Mot de passe
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => handleToggleActive(item)}
                        disabled={busyId === item.id || isSelf || lastAdmin}
                        title={
                          isSelf
                            ? 'Vous ne pouvez pas désactiver votre propre compte.'
                            : lastAdmin
                              ? 'Il doit rester au moins un administrateur actif.'
                              : undefined
                        }
                        aria-label={item.active ? `Désactiver ${item.name}` : `Réactiver ${item.name}`}
                      >
                        <Icon name={item.active ? 'archive' : 'rotate'} size={16} />
                        {item.active ? 'Désactiver' : 'Réactiver'}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <section className="card security-card" aria-labelledby="recovery-card-title">
        <div className="card-head">
          <div>
            <h2 id="recovery-card-title" className="card-title">
              Clé de secours administrateur
            </h2>
            <p className="card-sub">
              Permet de réinitialiser le mot de passe d’un administrateur depuis la page « Mot de passe oublié ? » de la
              connexion. Seul son hachage est enregistré sur cet appareil.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={() => setRecoveryOpen(true)}>
            <Icon name={hasRecoveryKey ? 'rotate' : 'plus'} size={18} />
            {hasRecoveryKey ? 'Régénérer la clé' : 'Générer une clé'}
          </button>
        </div>
        <div className="security-status">
          <span className={`badge ${hasRecoveryKey ? 'badge-success' : 'badge-warn'}`}>
            {hasRecoveryKey ? 'Clé de secours définie' : 'Aucune clé de secours définie'}
          </span>
          <span className="security-status-text">
            {hasRecoveryKey
              ? 'Conservez la clé remise à la configuration. La régénérer invalide immédiatement l’ancienne.'
              : 'Générez une clé et conservez-la en lieu sûr pour pouvoir récupérer un mot de passe administrateur oublié.'}
          </span>
        </div>
      </section>

      {recoveryOpen ? (
        <RecoveryKeyModal
          actor={user}
          hasKey={hasRecoveryKey}
          onClose={() => setRecoveryOpen(false)}
          onRegenerated={async () => {
            await refreshSettings();
          }}
        />
      ) : null}

      {modal?.kind === 'create' ? (
        <UserFormModal
          actor={user}
          target={null}
          onClose={() => setModal(null)}
          onSaved={(saved) => {
            notify(`Utilisateur créé : ${saved.name} (${ROLE_LABELS[saved.role]}).`);
            setModal(null);
          }}
        />
      ) : null}
      {modal?.kind === 'edit' ? (
        <UserFormModal
          actor={user}
          target={modal.target}
          onClose={() => setModal(null)}
          onSaved={(saved) => {
            notify(`Utilisateur mis à jour : ${saved.name}.`);
            setModal(null);
          }}
        />
      ) : null}
      {modal?.kind === 'password' ? (
        <PasswordModal
          actor={user}
          target={modal.target}
          onClose={() => setModal(null)}
          onSaved={() => {
            notify(
              modal.target.id === user.id
                ? 'Votre mot de passe a été modifié.'
                : `Mot de passe réinitialisé pour ${modal.target.name}.`,
            );
            setModal(null);
          }}
        />
      ) : null}
    </div>
  );
}

interface UserFormModalProps {
  actor: SessionUser;
  target: UserSummary | null;
  onClose: () => void;
  onSaved: (user: UserSummary) => void;
}

function UserFormModal({ actor, target, onClose, onSaved }: UserFormModalProps) {
  const isSelf = Boolean(target && target.id === actor.id);
  const [name, setName] = useState(target?.name ?? '');
  const [username, setUsername] = useState(target?.username ?? '');
  const [role, setRole] = useState<Role>(target?.role ?? 'cashier');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    if (!target && password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSaving(true);
    try {
      const saved = target
        ? await updateUser(actor, target.id, { name, username, role })
        : await createUser(actor, { name, username, role, password });
      onSaved(saved);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={target ? 'Modifier l’utilisateur' : 'Nouvel utilisateur'}
      description={
        target
          ? 'Modifiez le nom, l’identifiant ou le rôle. Le mot de passe se change séparément.'
          : 'Créez un compte pour un membre de votre équipe.'
      }
      onClose={onClose}
      size="md"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="user-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement…' : target ? 'Enregistrer' : 'Créer le compte'}
          </button>
        </div>
      }
    >
      <form id="user-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="form-grid-2">
          <div className="field">
            <label className="label" htmlFor="user-name">
              Nom complet
            </label>
            <input
              id="user-name"
              className="input"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              placeholder="Ex. Moussa Ndiaye"
              autoComplete="off"
              required
              data-autofocus
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="user-username">
              Identifiant de connexion
            </label>
            <input
              id="user-username"
              className="input"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={30}
              placeholder="Ex. moussa"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-describedby="user-username-hint"
              required
            />
            <p className="hint" id="user-username-hint">
              3 à 30 caractères : minuscules, chiffres, point, tiret ou underscore.
            </p>
          </div>
        </div>

        <fieldset className="fieldset">
          <legend className="label">Rôle</legend>
          <div className="role-picker">
            <label className={`role-option${role === 'cashier' ? ' is-selected' : ''}${isSelf && target?.role === 'admin' ? ' is-disabled' : ''}`}>
              <input
                type="radio"
                name="role"
                value="cashier"
                checked={role === 'cashier'}
                onChange={() => setRole('cashier')}
                disabled={isSelf && target?.role === 'admin'}
              />
              <span>
                <span className="role-option-title">Caissier</span>
                <span className="role-option-desc">Caisse, reçus et historique des ventes uniquement.</span>
              </span>
            </label>
            <label className={`role-option${role === 'admin' ? ' is-selected' : ''}${isSelf ? ' is-disabled' : ''}`}>
              <input
                type="radio"
                name="role"
                value="admin"
                checked={role === 'admin'}
                onChange={() => setRole('admin')}
                disabled={isSelf}
              />
              <span>
                <span className="role-option-title">Administrateur</span>
                <span className="role-option-desc">Accès complet au catalogue, au stock et aux réglages.</span>
              </span>
            </label>
          </div>
          {isSelf ? <p className="hint">Vous ne pouvez pas modifier votre propre rôle.</p> : null}
        </fieldset>

        {!target ? (
          <>
            <div className="form-grid-2">
              <div className="field">
                <label className="label" htmlFor="user-password">
                  Mot de passe
                </label>
                <div className="input-affix">
                  <input
                    id="user-password"
                    className="input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="new-password"
                    aria-describedby="user-password-hint"
                    required
                  />
                  <button
                    type="button"
                    className="affix-btn"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={showPassword}
                  >
                    <Icon name={showPassword ? 'eyeOff' : 'eye'} size={18} />
                  </button>
                </div>
                <p className="hint" id="user-password-hint">
                  6 caractères minimum.
                </p>
              </div>
              <div className="field">
                <label className="label" htmlFor="user-password-confirm">
                  Confirmer le mot de passe
                </label>
                <input
                  id="user-password-confirm"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  autoComplete="new-password"
                  required
                />
              </div>
            </div>
            <div className="alert alert-info">
              <Icon name="info" size={18} />
              <span>Communiquez ces identifiants à l’utilisateur. Il pourra changer son mot de passe auprès d’un administrateur.</span>
            </div>
          </>
        ) : null}
      </form>
    </Modal>
  );
}

interface RecoveryKeyModalProps {
  actor: SessionUser;
  hasKey: boolean;
  onClose: () => void;
  onRegenerated: () => Promise<void>;
}

/** Génération ou régénération de la clé de secours : mot de passe actuel puis affichage unique. */
function RecoveryKeyModal({ actor, hasKey, onClose, onRegenerated }: RecoveryKeyModalProps) {
  const { notify } = useApp();
  // Fige l'état d'origine : la carte se rafraîchit après la génération, pas le titre de la modale.
  const [hadKey] = useState(hasKey);
  const [step, setStep] = useState<'confirm' | 'show'>('confirm');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newKey, setNewKey] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleConfirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      const key = await regenerateRecoveryKey(actor, currentPassword);
      setCurrentPassword('');
      setNewKey(key);
      setAcknowledged(false);
      setStep('show');
      await onRegenerated();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  const handleClose = () => {
    if (step === 'show') {
      notify(
        hadKey
          ? 'Clé de secours régénérée. L’ancienne clé n’est plus valide.'
          : 'Clé de secours générée. Conservez-la en lieu sûr.',
      );
    }
    onClose();
  };

  if (step === 'show' && newKey) {
    return (
      <Modal
        title={hadKey ? 'Nouvelle clé de secours' : 'Votre clé de secours'}
        description="Copiez-la ou téléchargez-la maintenant : elle ne sera plus affichée ensuite."
        onClose={acknowledged ? handleClose : () => undefined}
        size="md"
        footer={
          <div className="modal-actions">
            <button type="button" className="btn btn-primary" disabled={!acknowledged} onClick={handleClose}>
              {hadKey ? 'J’ai enregistré la nouvelle clé' : 'J’ai enregistré la clé'}
            </button>
          </div>
        }
      >
        <RecoveryKeyReveal
          recoveryKey={newKey}
          acknowledged={acknowledged}
          onAcknowledgedChange={setAcknowledged}
          checkboxId="recovery-new-saved"
        />
      </Modal>
    );
  }

  return (
    <Modal
      title={hadKey ? 'Régénérer la clé de secours' : 'Générer une clé de secours'}
      description={
        hadKey
          ? 'L’ancienne clé sera immédiatement invalidée. Confirmez avec votre mot de passe actuel.'
          : 'Confirmez avec votre mot de passe actuel pour créer la clé de secours.'
      }
      onClose={handleClose}
      size="sm"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={handleClose}>
            Annuler
          </button>
          <button type="submit" form="recovery-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Génération…' : hadKey ? 'Régénérer la clé' : 'Générer la clé'}
          </button>
        </div>
      }
    >
      <form id="recovery-form" className="form-stack" onSubmit={handleConfirm} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}
        <div className="field">
          <label className="label" htmlFor="recovery-current-password">
            Votre mot de passe actuel
          </label>
          <input
            id="recovery-current-password"
            className="input"
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
            data-autofocus
          />
          <p className="hint">Requis pour confirmer que vous êtes bien l’administrateur connecté.</p>
        </div>
      </form>
    </Modal>
  );
}

interface PasswordModalProps {
  actor: SessionUser;
  target: UserSummary;
  onClose: () => void;
  onSaved: () => void;
}

function PasswordModal({ actor, target, onClose, onSaved }: PasswordModalProps) {
  const isSelf = target.id === actor.id;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setSaving(true);
    try {
      await resetPassword(actor, target.id, newPassword, isSelf ? currentPassword : undefined);
      onSaved();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={isSelf ? 'Changer mon mot de passe' : `Réinitialiser le mot de passe de ${target.name}`}
      description={
        isSelf
          ? 'Saisissez votre mot de passe actuel puis le nouveau.'
          : 'Le nouveau mot de passe remplace immédiatement l’ancien. Communiquez-le à l’utilisateur.'
      }
      onClose={onClose}
      size="sm"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" form="password-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement…' : 'Changer le mot de passe'}
          </button>
        </div>
      }
    >
      <form id="password-form" className="form-stack" onSubmit={handleSubmit} noValidate>
        {error ? (
          <div className="alert alert-error" role="alert">
            <Icon name="alert" size={18} />
            <span>{error}</span>
          </div>
        ) : null}
        {isSelf ? (
          <div className="field">
            <label className="label" htmlFor="pw-current">
              Mot de passe actuel
            </label>
            <input
              id="pw-current"
              className="input"
              type={show ? 'text' : 'password'}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoComplete="current-password"
              required
              data-autofocus
            />
          </div>
        ) : null}
        <div className="field">
          <label className="label" htmlFor="pw-new">
            Nouveau mot de passe
          </label>
          <div className="input-affix">
            <input
              id="pw-new"
              className="input"
              type={show ? 'text' : 'password'}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              autoComplete="new-password"
              aria-describedby="pw-new-hint"
              required
              data-autofocus={!isSelf ? true : undefined}
            />
            <button
              type="button"
              className="affix-btn"
              onClick={() => setShow((value) => !value)}
              aria-label={show ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
              aria-pressed={show}
            >
              <Icon name={show ? 'eyeOff' : 'eye'} size={18} />
            </button>
          </div>
          <p className="hint" id="pw-new-hint">
            6 caractères minimum.
          </p>
        </div>
        <div className="field">
          <label className="label" htmlFor="pw-confirm">
            Confirmer le nouveau mot de passe
          </label>
          <input
            id="pw-confirm"
            className="input"
            type={show ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
        </div>
      </form>
    </Modal>
  );
}
