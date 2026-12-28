import { useLiveQuery } from 'dexie-react-hooks';
import { useMemo, useState } from 'react';
import { Icon } from '../components/Icon';
import { toCsv } from '../lib/csv';
import { DAY_MS, dateStamp, formatDateTime, startOfDay } from '../lib/dates';
import { downloadTextFile } from '../lib/download';
import {
  AUDIT_ACTION_LABELS,
  AUDIT_CATEGORIES,
  AUDIT_CATEGORY_LABELS,
  auditActionLabel,
  listAuditLogs,
} from '../services/audit';
import { useApp } from '../state/AppContext';
import type { AuditCategory, AuditLog } from '../types';

const EMPTY_LOGS: AuditLog[] = [];

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrateur',
  cashier: 'Caissier',
  system: 'Système',
};

const CATEGORY_BADGE: Record<AuditCategory, string> = {
  auth: 'badge-neutral',
  sales: 'badge-success',
  catalog: 'badge-brand',
  stock: 'badge-info',
  customers: 'badge-warn',
  users: 'badge-brand',
  settings: 'badge-neutral',
  data: 'badge-info',
};

type Period = 'all' | 'today' | '7d' | '30d';

/** Journal d'audit : toutes les actions sensibles, filtrables par catégorie, période et recherche. */
export function AuditPage() {
  const { user, notify } = useApp();
  const [category, setCategory] = useState<AuditCategory | 'all'>('all');
  const [period, setPeriod] = useState<Period>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const from = useMemo(() => {
    if (period === 'all') return undefined;
    const now = Date.now();
    if (period === 'today') return startOfDay(now);
    if (period === '7d') return startOfDay(now - 6 * DAY_MS);
    return startOfDay(now - 29 * DAY_MS);
  }, [period]);

  const logs = useLiveQuery(
    () =>
      user
        ? listAuditLogs(user, { category, search: query, from, limit: 1000 })
        : Promise.resolve(EMPTY_LOGS),
    [user, category, query, from],
    EMPTY_LOGS,
  );

  if (!user) return null;

  const handleExport = () => {
    const header = ['date', 'categorie', 'action', 'resume', 'utilisateur', 'role'];
    const rows = logs.map((log) => [
      formatDateTime(log.createdAt),
      AUDIT_CATEGORY_LABELS[log.category],
      auditActionLabel(log.action),
      log.summary,
      log.userName,
      ROLE_LABELS[log.userRole] ?? log.userRole,
    ]);
    downloadTextFile(`journal-audit-${dateStamp(Date.now())}.csv`, toCsv([header, ...rows], ';'), 'text/csv;charset=utf-8');
    notify(`${logs.length} entrée${logs.length > 1 ? 's' : ''} exportée${logs.length > 1 ? 's' : ''} en CSV.`);
  };

  const hasFilters = category !== 'all' || period !== 'all' || query.trim() !== '';

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Administration</p>
          <h1>Journal d’audit</h1>
          <p className="page-sub">
            Chaque vente, mouvement de stock, modification de produit ou changement de paramètre est tracé ici.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={handleExport} disabled={logs.length === 0}>
            <Icon name="download" size={18} />
            Exporter CSV
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-field toolbar-grow">
          <span className="search-field-icon" aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <input
            className="input search-field-input"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Rechercher un résumé, un utilisateur, une action…"
            aria-label="Rechercher dans le journal"
          />
        </div>
        <div className="toolbar-filters">
          <select
            className="select toolbar-select"
            value={category}
            onChange={(event) => setCategory(event.target.value as AuditCategory | 'all')}
            aria-label="Filtrer par catégorie"
          >
            <option value="all">Toutes les catégories</option>
            {AUDIT_CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            className="select toolbar-select"
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
            aria-label="Filtrer par période"
          >
            <option value="all">Toute la période</option>
            <option value="today">Aujourd’hui</option>
            <option value="7d">7 derniers jours</option>
            <option value="30d">30 derniers jours</option>
          </select>
        </div>
      </div>

      <div className="result-bar">
        <span>
          {logs.length} entrée{logs.length > 1 ? 's' : ''} {hasFilters ? 'correspondante' + (logs.length > 1 ? 's' : '') : 'dans le journal'}
        </span>
        {hasFilters ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setCategory('all');
              setPeriod('all');
              setQuery('');
            }}
          >
            Réinitialiser les filtres
          </button>
        ) : null}
      </div>

      {logs.length === 0 ? (
        <div className="empty-state card">
          <span className="empty-state-icon" aria-hidden="true">
            <Icon name="shield" size={26} />
          </span>
          <p className="empty-state-title">Aucune entrée</p>
          <p className="empty-state-text">
            {hasFilters
              ? 'Aucune action ne correspond à ces filtres. Élargissez la période ou la recherche.'
              : 'Les actions réalisées dans l’application apparaîtront ici.'}
          </p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table audit-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Catégorie</th>
                <th scope="col">Action</th>
                <th scope="col">Résumé</th>
                <th scope="col" className="col-optional">
                  Utilisateur
                </th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const expanded = expandedId === log.id;
                return (
                  <tr key={log.id} className={expanded ? 'is-expanded' : undefined}>
                    <td className="nowrap">{formatDateTime(log.createdAt)}</td>
                    <td>
                      <span className={`badge ${CATEGORY_BADGE[log.category]}`}>{AUDIT_CATEGORY_LABELS[log.category]}</span>
                    </td>
                    <td>
                      <span className="audit-action">{auditActionLabel(log.action)}</span>
                      {log.metadata && Object.keys(log.metadata).length > 0 ? (
                        <button
                          type="button"
                          className="audit-toggle"
                          aria-expanded={expanded}
                          onClick={() => setExpandedId(expanded ? null : log.id)}
                        >
                          {expanded ? 'Masquer les détails' : 'Détails'}
                        </button>
                      ) : null}
                    </td>
                    <td>
                      <span className="audit-summary">{log.summary}</span>
                      {expanded && log.metadata ? (
                        <pre className="audit-meta">{JSON.stringify(log.metadata, null, 2)}</pre>
                      ) : null}
                    </td>
                    <td className="col-optional">
                      <span className="product-cell-name">{log.userName}</span>
                      <span className="cell-sub">{ROLE_LABELS[log.userRole] ?? log.userRole}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint audit-note">
        <Icon name="info" size={15} />
        Les {Object.keys(AUDIT_ACTION_LABELS).length} types d’actions courantes sont affichés en français. Les 1 000
        entrées les plus récentes correspondant aux filtres sont listées ; l’export CSV reprend exactement cette liste.
      </p>
    </div>
  );
}
