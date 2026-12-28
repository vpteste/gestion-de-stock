import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ReceiptView } from '../components/ReceiptView';
import { db } from '../db/db';
import { errorMessage } from '../lib/errors';
import { downloadReceiptPdf } from '../services/receiptPdf';
import { useApp } from '../state/AppContext';
import type { Sale } from '../types';

/** Page reçu : aperçu 80 mm, impression navigateur et téléchargement PDF (jsPDF à la demande). */
export function ReceiptPage() {
  const { saleId } = useParams<{ saleId: string }>();
  const { user, settings, notify } = useApp();
  const navigate = useNavigate();
  const sale = useLiveQuery<Sale | undefined>(
    async () => (saleId ? db.sales.get(saleId) : undefined),
    [saleId],
  );
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!user || !settings) return null;

  const handleBack = () => {
    const index = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (index > 0) navigate(-1);
    else navigate('/ventes');
  };

  const handlePdf = async () => {
    if (!sale || pdfBusy) return;
    setError(null);
    setPdfBusy(true);
    try {
      await downloadReceiptPdf(sale, settings);
      notify(`Reçu ${sale.receiptNumber} téléchargé en PDF.`);
    } catch (caught) {
      setError(errorMessage(caught));
      notify('Impossible de générer le PDF. Réessayez.', 'error');
    } finally {
      setPdfBusy(false);
    }
  };

  if (!sale) {
    return (
      <div className="page receipt-page">
        <div className="empty-state">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="receipt" size={26} />
          </span>
          <p className="empty-state-title">Reçu introuvable</p>
          <p className="empty-state-text">Cette vente n’existe pas ou a été remplacée lors d’une restauration.</p>
          <Link to="/ventes" className="btn btn-primary">
            Voir l’historique des ventes
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page receipt-page">
      <h1 className="sr-only">Reçu {sale.receiptNumber}</h1>

      <div className="receipt-toolbar no-print">
        <button type="button" className="btn btn-secondary" onClick={handleBack}>
          <Icon name="chevronLeft" size={18} />
          Retour
        </button>
        <div className="receipt-toolbar-actions">
          <Link to="/caisse" className="btn btn-ghost">
            <Icon name="cart" size={18} />
            Nouvelle vente
          </Link>
          <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
            <Icon name="print" size={18} />
            Imprimer
          </button>
          <button type="button" className="btn btn-primary" onClick={handlePdf} disabled={pdfBusy}>
            <Icon name="download" size={18} />
            {pdfBusy ? 'Génération du PDF…' : 'Télécharger le PDF'}
          </button>
        </div>
      </div>

      {error ? (
        <div className="alert alert-error no-print receipt-error" role="alert">
          <Icon name="alert" size={18} />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="receipt-stage">
        <ReceiptView sale={sale} settings={settings} />
      </div>
    </div>
  );
}
