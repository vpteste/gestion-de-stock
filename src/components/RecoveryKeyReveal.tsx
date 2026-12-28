import { useState } from 'react';
import { downloadTextFile } from '../lib/download';
import { useApp } from '../state/AppContext';
import { Icon } from './Icon';

export interface RecoveryKeyRevealProps {
  recoveryKey: string;
  acknowledged: boolean;
  onAcknowledgedChange: (value: boolean) => void;
  /** Identifiant du champ case à cocher (unique par écran). */
  checkboxId?: string;
}

/**
 * Affichage unique d'une clé de secours : lecture, copie, téléchargement, avertissement
 * et case d'acquittement obligatoire avant de continuer.
 */
export function RecoveryKeyReveal({
  recoveryKey,
  acknowledged,
  onAcknowledgedChange,
  checkboxId = 'recovery-saved',
}: RecoveryKeyRevealProps) {
  const { notify } = useApp();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      notify('Clé de secours copiée.');
    } catch {
      notify('Copie impossible. Sélectionnez la clé et copiez-la manuellement.', 'error');
    }
  };

  const handleDownload = () => {
    downloadTextFile(
      'stockfacile-cle-secours.txt',
      [
        'StockFacile — clé de secours administrateur',
        '',
        `Clé : ${recoveryKey}`,
        '',
        'Conservez ce fichier en lieu sûr, hors de l’appareil.',
        'Cette clé permet de réinitialiser le mot de passe d’un administrateur depuis la page « Mot de passe oublié ? ».',
        'Ne la partagez pas. Si vous la perdez, générez-en une nouvelle depuis Utilisateurs (mot de passe actuel requis).',
        '',
      ].join('\n'),
    );
  };

  return (
    <div className="recovery-reveal">
      <div className="recovery-key-box">
        <span className="recovery-key-label">Votre clé de secours</span>
        <code className="recovery-key-value" data-testid="recovery-key">
          {recoveryKey}
        </code>
      </div>
      <div className="recovery-key-actions">
        <button type="button" className="btn btn-secondary" onClick={handleCopy}>
          <Icon name={copied ? 'check' : 'copy'} size={18} />
          {copied ? 'Clé copiée' : 'Copier la clé'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={handleDownload}>
          <Icon name="download" size={18} />
          Télécharger (.txt)
        </button>
      </div>
      <div className="alert alert-warn">
        <Icon name="alert" size={18} />
        <span>
          Sans cette clé et sans autre administrateur, un mot de passe oublié oblige à effacer les données de cet appareil.
          Ne la partagez pas et conservez-la hors de l’appareil.
        </span>
      </div>
      <label className="check-card" htmlFor={checkboxId}>
        <input
          id={checkboxId}
          type="checkbox"
          checked={acknowledged}
          onChange={(event) => onAcknowledgedChange(event.target.checked)}
        />
        <span>
          <span className="check-card-title">J’ai enregistré ma clé de secours en lieu sûr</span>
          <span className="check-card-desc">
            Elle ne sera plus affichée ensuite. Vous pourrez en générer une nouvelle depuis Utilisateurs.
          </span>
        </span>
      </label>
    </div>
  );
}
