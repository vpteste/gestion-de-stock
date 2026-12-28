import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}

export interface ConfirmDialogProps {
  options: ConfirmOptions;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirmation modale : le focus démarre sur « Annuler » pour éviter les validations accidentelles. */
export function ConfirmDialog({ options, onConfirm, onCancel }: ConfirmDialogProps) {
  const danger = options.tone === 'danger';
  return (
    <Modal
      title={options.title}
      onClose={onCancel}
      size="sm"
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel} data-autofocus>
            {options.cancelLabel ?? 'Annuler'}
          </button>
          <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm}>
            {options.confirmLabel ?? 'Confirmer'}
          </button>
        </div>
      }
    >
      <p className="confirm-message">{options.message}</p>
    </Modal>
  );
}
