import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Modal } from '../components/Modal';
import { db } from '../db/db';
import { fileStamp, formatBackupAge, formatDateTime, dateStamp } from '../lib/dates';
import { downloadJsonFile, downloadTextFile, readFileAsText } from '../lib/download';
import { errorMessage } from '../lib/errors';
import {
  createBackup,
  restoreBackup,
  validateBackup,
  type BackupFile,
} from '../services/backup';
import {
  customersToCsv,
  movementsToCsv,
  productsToCsv,
  salesToCsv,
} from '../services/exporters';
import { formatBytes, getStorageEstimate, isStoragePersisted, requestPersistentStorage, type StorageEstimateInfo } from '../lib/storage';
import { useApp } from '../state/AppContext';

interface Counts {
  products: number;
  sales: number;
  customers: number;
  movements: number;
}

/** Données & sauvegarde : export JSON complet, restauration, exports CSV, persistance du stockage. */
export function DataPage() {
  const { user, settings, notify, confirm, refreshSettings, endSession } = useApp();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<{ backup: BackupFile; fileName: string } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [estimate, setEstimate] = useState<StorageEstimateInfo | null>(null);
  const [persistBusy, setPersistBusy] = useState(false);

  const loadStorageInfo = async () => {
    const [isPersisted, storageEstimate] = await Promise.all([isStoragePersisted(), getStorageEstimate()]);
    setPersisted(isPersisted);
    setEstimate(storageEstimate);
  };

  useEffect(() => {
    void loadStorageInfo();
    (async () => {
      const [products, sales, customers, movements] = await Promise.all([
        db.products.count(),
        db.sales.count(),
        db.customers.count(),
        db.stockMovements.count(),
      ]);
      setCounts({ products, sales, customers, movements });
    })();
  }, []);

  if (!user || !settings) return null;
  const now = Date.now();

  const handleBackup = async () => {
    if (backupBusy) return;
    setBackupBusy(true);
    try {
      const backup = await createBackup(user);
      const fileName = `stockfacile-sauvegarde-${fileStamp(backup.exportedAt)}.json`;
      downloadJsonFile(fileName, backup);
      await refreshSettings();
      notify(`Sauvegarde téléchargée : ${fileName}`);
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setRestoreError(null);
    try {
      const text = await readFileAsText(file);
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Le fichier sélectionné n’est pas un JSON valide. Choisissez une sauvegarde StockFacile (.json).');
      }
      const backup = validateBackup(parsed);
      setRestoreCandidate({ backup, fileName: file.name });
    } catch (caught) {
      setRestoreError(errorMessage(caught));
      notify('Sauvegarde invalide : aucun changement effectué.', 'error');
    }
  };

  const confirmRestore = async () => {
    if (!restoreCandidate || restoreBusy) return;
    const accepted = await confirm({
      title: 'Remplacer toutes les données ?',
      message:
        'Toutes les données actuelles de cet appareil (produits, ventes, clients, utilisateurs, réglages) seront remplacées par celles de la sauvegarde. Cette action est irréversible.',
      confirmLabel: 'Remplacer et restaurer',
      cancelLabel: 'Annuler',
      tone: 'danger',
    });
    if (!accepted) return;
    setRestoreBusy(true);
    try {
      const restored = await restoreBackup(user, restoreCandidate.backup);
      setRestoreCandidate(null);
      endSession(
        `Sauvegarde du ${formatDateTime(restored.exportedAt)} restaurée. Reconnectez-vous avec un compte contenu dans la sauvegarde.`,
      );
      navigate('/login', { replace: true });
    } catch (caught) {
      notify(errorMessage(caught), 'error');
      setRestoreBusy(false);
    }
  };

  const handleExportCsv = async (kind: 'products' | 'sales' | 'customers' | 'movements') => {
    try {
      const stamp = dateStamp(Date.now());
      if (kind === 'products') {
        const rows = await db.products.toArray();
        rows.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        downloadTextFile(`produits-${stamp}.csv`, productsToCsv(rows), 'text/csv;charset=utf-8');
        notify(`Catalogue exporté (${rows.length} produit${rows.length > 1 ? 's' : ''}).`);
      } else if (kind === 'sales') {
        const rows = await db.sales.orderBy('createdAt').reverse().toArray();
        downloadTextFile(`ventes-${stamp}.csv`, salesToCsv(rows), 'text/csv;charset=utf-8');
        notify(`Ventes exportées (${rows.length} vente${rows.length > 1 ? 's' : ''}).`);
      } else if (kind === 'customers') {
        const rows = await db.customers.toArray();
        rows.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        downloadTextFile(`clients-${stamp}.csv`, customersToCsv(rows), 'text/csv;charset=utf-8');
        notify(`Clients exportés (${rows.length} client${rows.length > 1 ? 's' : ''}).`);
      } else {
        const rows = await db.stockMovements.orderBy('createdAt').reverse().toArray();
        downloadTextFile(`mouvements-stock-${stamp}.csv`, movementsToCsv(rows), 'text/csv;charset=utf-8');
        notify(`Mouvements exportés (${rows.length} mouvement${rows.length > 1 ? 's' : ''}).`);
      }
    } catch (caught) {
      notify(errorMessage(caught), 'error');
    }
  };

  const handlePersist = async () => {
    setPersistBusy(true);
    try {
      const granted = await requestPersistentStorage();
      await loadStorageInfo();
      if (granted) notify('Stockage persistant accordé : le navigateur ne devrait pas purger vos données.');
      else notify('Le navigateur n’a pas accordé la persistance. Pensez à sauvegarder régulièrement.', 'info');
    } finally {
      setPersistBusy(false);
    }
  };

  const usagePercent =
    estimate?.usage !== undefined && estimate?.quota ? Math.min(100, Math.max(0.5, (estimate.usage / estimate.quota) * 100)) : null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Administration</p>
          <h1>Données &amp; sauvegarde</h1>
          <p className="page-sub">Vos données vivent dans ce navigateur. Sauvegardez-les régulièrement pour les protéger.</p>
        </div>
      </header>

      <div className="data-grid">
        <section className="card data-card data-card-primary" aria-labelledby="backup-title">
          <div className="data-card-head">
            <span className="data-card-icon" aria-hidden="true">
              <Icon name="database" size={24} />
            </span>
            <div>
              <h2 id="backup-title" className="card-title">
                Sauvegarde complète (JSON)
              </h2>
              <p className="card-sub">
                Dernière sauvegarde : <strong>{formatBackupAge(settings.lastBackupAt, now)}</strong>
                {settings.lastBackupAt ? ` · ${formatDateTime(settings.lastBackupAt)}` : ''}
              </p>
            </div>
          </div>
          <p className="data-card-text">
            Un seul fichier contient tout : produits, mouvements de stock, ventes, clients, utilisateurs (mots de passe
            hachés), paramètres, compteurs et journal d’audit. Conservez-le en lieu sûr, par exemple sur une clé USB ou
            dans un espace de stockage en ligne.
          </p>
          {counts ? (
            <ul className="data-counts" aria-label="Contenu actuel de la base">
              <li>
                <strong>{counts.products}</strong> produits
              </li>
              <li>
                <strong>{counts.sales}</strong> ventes
              </li>
              <li>
                <strong>{counts.customers}</strong> clients
              </li>
              <li>
                <strong>{counts.movements}</strong> mouvements
              </li>
            </ul>
          ) : null}
          <div className="data-card-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={handleBackup} disabled={backupBusy}>
              <Icon name="download" size={18} />
              {backupBusy ? 'Préparation de la sauvegarde…' : 'Télécharger la sauvegarde'}
            </button>
          </div>
          {settings.lastBackupAt ? (
            <p className="hint">
              <Icon name="info" size={15} />
              Si plus de 7 jours se sont écoulés depuis la dernière sauvegarde, un rappel s’affiche sur le tableau de bord.
            </p>
          ) : null}
        </section>

        <section className="card data-card" aria-labelledby="restore-title">
          <div className="data-card-head">
            <span className="data-card-icon data-card-icon-accent" aria-hidden="true">
              <Icon name="upload" size={24} />
            </span>
            <div>
              <h2 id="restore-title" className="card-title">
                Restaurer une sauvegarde
              </h2>
              <p className="card-sub">Remplace toutes les données de cet appareil.</p>
            </div>
          </div>
          <p className="data-card-text">
            Sélectionnez un fichier <code>.json</code> exporté par StockFacile. Le contenu est vérifié avant toute
            modification. Après la restauration, votre session se ferme : reconnectez-vous avec un compte présent dans
            la sauvegarde.
          </p>
          <input
            ref={fileInputRef}
            id="restore-file"
            className="sr-only"
            type="file"
            accept=".json,application/json"
            onChange={handleRestoreFile}
          />
          <div className="data-card-actions">
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => fileInputRef.current?.click()}>
              <Icon name="upload" size={18} />
              Choisir un fichier de sauvegarde
            </button>
          </div>
          {restoreError ? (
            <div className="alert alert-error" role="alert">
              <Icon name="alert" size={18} />
              <span>{restoreError}</span>
            </div>
          ) : null}
        </section>

        <section className="card data-card" aria-labelledby="storage-title">
          <div className="data-card-head">
            <span className="data-card-icon" aria-hidden="true">
              <Icon name="shield" size={24} />
            </span>
            <div>
              <h2 id="storage-title" className="card-title">
                Stockage de l’appareil
              </h2>
              <p className="card-sub">
                {persisted === true
                  ? 'Stockage persistant accordé par le navigateur.'
                  : persisted === false
                    ? 'Stockage non persistant : le navigateur peut libérer de l’espace si l’appareil manque de place.'
                    : 'Persistance du stockage non disponible sur ce navigateur.'}
              </p>
            </div>
          </div>
          {estimate ? (
            <div className="storage-meter">
              <div className="storage-meter-labels">
                <span>
                  Utilisé : <strong>{formatBytes(estimate.usage)}</strong>
                </span>
                <span>Quota disponible : {formatBytes(estimate.quota)}</span>
              </div>
              <div
                className="storage-bar"
                role="progressbar"
                aria-label="Espace de stockage utilisé"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={usagePercent !== null ? Math.round(usagePercent) : undefined}
              >
                <div className="storage-bar-fill" style={{ width: `${usagePercent ?? 0}%` }} />
              </div>
            </div>
          ) : (
            <p className="muted">Estimation du stockage indisponible sur ce navigateur.</p>
          )}
          <p className="data-card-text">
            La demande de persistance évite que le navigateur efface automatiquement les données (IndexedDB) quand
            l’espace disque est faible. Elle ne remplace pas une sauvegarde : gardez toujours une copie JSON récente.
          </p>
          <div className="data-card-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePersist}
              disabled={persistBusy || persisted === true}
            >
              <Icon name="shield" size={18} />
              {persisted === true ? 'Persistance active' : persistBusy ? 'Demande en cours…' : 'Demander la persistance'}
            </button>
          </div>
        </section>
      </div>

      <section className="card data-card" aria-labelledby="exports-title">
        <div className="data-card-head">
          <span className="data-card-icon" aria-hidden="true">
            <Icon name="list" size={24} />
          </span>
          <div>
            <h2 id="exports-title" className="card-title">
              Exports CSV (tableur)
            </h2>
            <p className="card-sub">Fichiers compatibles Excel et LibreOffice, encodés en UTF-8 avec séparateur point-virgule.</p>
          </div>
        </div>
        <div className="export-grid">
          <button type="button" className="export-item" onClick={() => handleExportCsv('products')}>
            <span className="export-item-icon" aria-hidden="true">
              <Icon name="box" size={20} />
            </span>
            <span>
              <span className="export-item-title">Catalogue produits</span>
              <span className="export-item-desc">SKU, prix, stock, seuil, catégorie…</span>
            </span>
            <Icon name="download" size={18} />
          </button>
          <button type="button" className="export-item" onClick={() => handleExportCsv('sales')}>
            <span className="export-item-icon" aria-hidden="true">
              <Icon name="receipt" size={20} />
            </span>
            <span>
              <span className="export-item-title">Ventes</span>
              <span className="export-item-desc">Reçus, articles, totaux, paiements…</span>
            </span>
            <Icon name="download" size={18} />
          </button>
          <button type="button" className="export-item" onClick={() => handleExportCsv('customers')}>
            <span className="export-item-icon" aria-hidden="true">
              <Icon name="users" size={20} />
            </span>
            <span>
              <span className="export-item-title">Clients</span>
              <span className="export-item-desc">Coordonnées, points, total dépensé…</span>
            </span>
            <Icon name="download" size={18} />
          </button>
          <button type="button" className="export-item" onClick={() => handleExportCsv('movements')}>
            <span className="export-item-icon" aria-hidden="true">
              <Icon name="layers" size={20} />
            </span>
            <span>
              <span className="export-item-title">Mouvements de stock</span>
              <span className="export-item-desc">Entrées, sorties, motifs, soldes…</span>
            </span>
            <Icon name="download" size={18} />
          </button>
        </div>
      </section>

      {restoreCandidate ? (
        <Modal
          title="Restaurer cette sauvegarde ?"
          description={`Fichier : ${restoreCandidate.fileName}`}
          onClose={() => {
            if (!restoreBusy) setRestoreCandidate(null);
          }}
          size="md"
          footer={
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRestoreCandidate(null)}
                disabled={restoreBusy}
                data-autofocus
              >
                Annuler
              </button>
              <button type="button" className="btn btn-danger" onClick={confirmRestore} disabled={restoreBusy}>
                <Icon name="upload" size={18} />
                {restoreBusy ? 'Restauration…' : 'Remplacer et restaurer'}
              </button>
            </div>
          }
        >
          <div className="restore-preview">
            <div className="alert alert-warn" role="status">
              <Icon name="alert" size={18} />
              <span>
                Toutes les données actuelles de cet appareil seront remplacées, y compris les ventes et produits créés
                depuis cette sauvegarde.
              </span>
            </div>
            <dl className="detail-grid">
              <div>
                <dt>Sauvegarde du</dt>
                <dd>{formatDateTime(restoreCandidate.backup.exportedAt)}</dd>
              </div>
              <div>
                <dt>Application</dt>
                <dd>StockFacile {restoreCandidate.backup.appVersion}</dd>
              </div>
              <div>
                <dt>Format</dt>
                <dd>
                  format {restoreCandidate.backup.formatVersion} · schéma {restoreCandidate.backup.schemaVersion}
                </dd>
              </div>
              <div>
                <dt>Session après restauration</dt>
                <dd>Fermée — reconnexion requise</dd>
              </div>
            </dl>
            <ul className="restore-counts">
              <li>
                <strong>{restoreCandidate.backup.data.products.length}</strong>
                <span>produits</span>
              </li>
              <li>
                <strong>{restoreCandidate.backup.data.sales.length}</strong>
                <span>ventes</span>
              </li>
              <li>
                <strong>{restoreCandidate.backup.data.customers.length}</strong>
                <span>clients</span>
              </li>
              <li>
                <strong>{restoreCandidate.backup.data.users.length}</strong>
                <span>utilisateurs</span>
              </li>
              <li>
                <strong>{restoreCandidate.backup.data.stockMovements.length}</strong>
                <span>mouvements</span>
              </li>
              <li>
                <strong>{restoreCandidate.backup.data.auditLogs.length}</strong>
                <span>entrées d’audit</span>
              </li>
            </ul>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
