import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { db } from '../db/db';
import { buildDailySeries, lowStockProducts, productDisplayName, sumSales, topProducts } from '../lib/dashboard';
import { DAY_MS, formatBackupAge, formatDateLong, formatDateTime, needsBackupReminder, startOfDay, startOfMonth } from '../lib/dates';
import { formatQuantity } from '../lib/money';
import { PAYMENT_METHOD_LABELS } from '../services/exporters';
import type { Product, Sale } from '../types';
import { useApp } from '../state/AppContext';

const EMPTY_SALES: Sale[] = [];
const EMPTY_PRODUCTS: Product[] = [];

function compactMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: currency.toUpperCase(),
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return formatQuantity(value);
  }
}

interface KpiProps {
  icon: IconName;
  label: string;
  value: string;
  hint: string;
  tone?: 'brand' | 'accent';
}

function Kpi({ icon, label, value, hint, tone = 'brand' }: KpiProps) {
  return (
    <div className="kpi">
      <div className={`kpi-icon kpi-icon-${tone}`} aria-hidden="true">
        <Icon name={icon} size={20} />
      </div>
      <div className="kpi-body">
        <p className="kpi-label">{label}</p>
        <p className="kpi-value">{value}</p>
        <p className="kpi-hint">{hint}</p>
      </div>
    </div>
  );
}

/** Tableau de bord administrateur : indicateurs du jour, tendance 7 jours, alertes de stock. */
export function DashboardPage() {
  const { settings, amountsHidden, formatAmount } = useApp();
  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [], EMPTY_SALES);
  const products = useLiveQuery(() => db.products.toArray(), [], EMPTY_PRODUCTS);
  const currency = settings?.currency ?? 'XOF';
  const now = Date.now();

  const todayStart = startOfDay(now);
  const todaySales = sales.filter((sale) => sale.createdAt >= todayStart);
  const today = sumSales(todaySales);
  const monthSales = sales.filter((sale) => sale.createdAt >= startOfMonth(now));
  const month = sumSales(monthSales);

  const series = buildDailySeries(sales, 7, now);
  const maxDay = Math.max(...series.map((point) => point.total), 1);
  const weekTotal = series.reduce((sum, point) => sum + point.total, 0);

  const lowStock = lowStockProducts(products);
  const activeProducts = products.filter((product) => product.active);
  const last30 = sales.filter((sale) => sale.createdAt >= now - 30 * DAY_MS);
  const bestSellers = topProducts(last30, 5);
  const recentSales = sales.slice(0, 6);
  const backupDue = needsBackupReminder(settings?.lastBackupAt, now);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-kicker">{formatDateLong(now)}</p>
          <h1>Tableau de bord</h1>
          <p className="page-sub">Vue d’ensemble de votre activité, enregistrée sur cet appareil.</p>
        </div>
        <div className="page-actions">
          <Link to="/caisse" className="btn btn-primary">
            <Icon name="cart" size={18} />
            Nouvelle vente
          </Link>
        </div>
      </header>

      {backupDue ? (
        <div className="banner banner-warn" role="status">
          <span className="banner-icon" aria-hidden="true">
            <Icon name="database" size={20} />
          </span>
          <div className="banner-body">
            <p className="banner-title">
              {settings?.lastBackupAt
                ? `Dernière sauvegarde : ${formatBackupAge(settings.lastBackupAt, now).toLowerCase()}`
                : 'Aucune sauvegarde pour l’instant'}
            </p>
            <p className="banner-text">
              Vos données vivent dans ce navigateur. Exportez régulièrement une sauvegarde pour ne rien perdre si le
              stockage est nettoyé.
            </p>
          </div>
          <Link to="/donnees" className="btn btn-secondary">
            <Icon name="download" size={18} />
            Sauvegarder
          </Link>
        </div>
      ) : null}

      <section className="kpi-grid" aria-label="Indicateurs clés">
        <Kpi
          icon="receipt"
          label="Ventes du jour"
          value={formatAmount(today.total, currency)}
          hint={`${today.count} vente${today.count > 1 ? 's' : ''} aujourd’hui`}
        />
        <Kpi
          icon="chart"
          label="Panier moyen du jour"
          value={formatAmount(today.average, currency)}
          hint={today.count > 0 ? 'Moyenne des ventes du jour' : 'Aucune vente aujourd’hui'}
          tone="accent"
        />
        <Kpi
          icon="cart"
          label="Articles vendus aujourd’hui"
          value={formatQuantity(today.items)}
          hint="Toutes quantités confondues"
        />
        <Kpi
          icon="clock"
          label="Chiffre d’affaires du mois"
          value={formatAmount(month.total, currency)}
          hint={`${month.count} vente${month.count > 1 ? 's' : ''} depuis le 1er`}
          tone="accent"
        />
      </section>

      <div className="dash-grid">
        <section className="card chart-card" aria-labelledby="chart-title">
          <div className="card-head">
            <div>
              <h2 id="chart-title" className="card-title">
                7 derniers jours
              </h2>
              <p className="card-sub">
                Total sur la période : <strong>{formatAmount(weekTotal, currency)}</strong>
              </p>
            </div>
            <span className="badge badge-neutral">{formatQuantity(series.reduce((sum, point) => sum + point.count, 0))} ventes</span>
          </div>
          <div className="chart" aria-hidden="true">
            {series.map((point) => {
              const height = point.total > 0 ? Math.max(4, (point.total / maxDay) * 100) : 0;
              return (
                <div key={point.dayStart} className={`chart-col${point.isToday ? ' is-today' : ''}`} title={`${point.weekday} ${point.dayLabel} : ${formatAmount(point.total, currency)}`}>
                  <span className="chart-value">{point.total > 0 ? (amountsHidden ? '••••' : compactMoney(point.total, currency)) : ''}</span>
                  <div className="chart-track">
                    {point.total > 0 ? (
                      <div className="chart-bar" style={{ height: `${height}%` }} />
                    ) : (
                      <div className="chart-bar chart-bar-empty" />
                    )}
                  </div>
                  <span className="chart-label">
                    {point.isToday ? 'Auj.' : point.weekday}
                    <span className="chart-sublabel">{point.dayLabel}</span>
                  </span>
                </div>
              );
            })}
          </div>
          <ul className="sr-only">
            {series.map((point) => (
              <li key={`sr-${point.dayStart}`}>
                {point.weekday} {point.dayLabel} : {formatAmount(point.total, currency)}, {point.count} vente(s)
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="alerts-title">
          <div className="card-head">
            <div>
              <h2 id="alerts-title" className="card-title">
                Stock à surveiller
              </h2>
              <p className="card-sub">
                {lowStock.length > 0
                  ? `${lowStock.length} produit${lowStock.length > 1 ? 's' : ''} au seuil d’alerte ou en rupture`
                  : 'Tous les stocks sont au-dessus du seuil.'}
              </p>
            </div>
            <Link to="/stock" className="btn btn-ghost btn-sm">
              Gérer le stock
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
          {lowStock.length === 0 ? (
            <div className="empty-inline">
              <span className="empty-inline-icon" aria-hidden="true">
                <Icon name="check" size={20} />
              </span>
              <p>
                {activeProducts.length === 0
                  ? 'Aucun produit actif. Ajoutez des produits pour suivre votre stock.'
                  : 'Aucune alerte de stock pour le moment.'}
              </p>
            </div>
          ) : (
            <ul className="alert-list">
              {lowStock.slice(0, 6).map((product) => {
                const out = product.stock <= 0;
                return (
                  <li key={product.id} className="alert-row">
                    <div className="alert-info">
                      <p className="alert-name">{productDisplayName(product)}</p>
                      <p className="alert-meta">
                        {product.sku} · seuil {formatQuantity(product.minStock)} {product.unit}
                      </p>
                    </div>
                    <div className="alert-side">
                      <span className={`badge ${out ? 'badge-danger' : 'badge-warn'}`}>
                        {out ? 'Rupture' : 'Stock bas'} · {formatQuantity(product.stock)} {product.unit}
                      </span>
                      <Link
                        to={`/stock?produit=${product.id}&action=reception`}
                        className="btn btn-secondary btn-sm"
                        aria-label={`Réceptionner ${productDisplayName(product)}`}
                      >
                        <Icon name="plus" size={16} />
                        Réceptionner
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="dash-grid">
        <section className="card" aria-labelledby="top-title">
          <div className="card-head">
            <div>
              <h2 id="top-title" className="card-title">
                Meilleures ventes
              </h2>
              <p className="card-sub">Sur les 30 derniers jours</p>
            </div>
          </div>
          {bestSellers.length === 0 ? (
            <p className="muted">Pas encore de ventes sur les 30 derniers jours.</p>
          ) : (
            <ol className="rank-list">
              {bestSellers.map((item, index) => (
                <li key={item.productId} className="rank-row">
                  <span className="rank-index" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div className="rank-info">
                    <p className="rank-name">{productDisplayName(item)}</p>
                    <p className="rank-meta">{formatQuantity(item.quantity)} vendu(s)</p>
                  </div>
                  <span className="rank-value">{formatAmount(item.revenue, currency)}</span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="card" aria-labelledby="recent-title">
          <div className="card-head">
            <div>
              <h2 id="recent-title" className="card-title">
                Dernières ventes
              </h2>
              <p className="card-sub">Les 6 plus récentes</p>
            </div>
            <Link to="/ventes" className="btn btn-ghost btn-sm">
              Toutes les ventes
              <Icon name="chevronRight" size={16} />
            </Link>
          </div>
          {recentSales.length === 0 ? (
            <div className="empty-inline">
              <p>Aucune vente enregistrée. Ouvrez la caisse pour commencer.</p>
            </div>
          ) : (
            <div className="table-wrap table-wrap-plain">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Reçu</th>
                    <th scope="col">Date</th>
                    <th scope="col">Client</th>
                    <th scope="col" className="num">
                      Total
                    </th>
                    <th scope="col">
                      <span className="sr-only">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recentSales.map((sale) => (
                    <tr key={sale.id}>
                      <td>
                        <span className="mono">{sale.receiptNumber}</span>
                      </td>
                      <td>{formatDateTime(sale.createdAt)}</td>
                      <td>{sale.customerName ?? 'Client de passage'}</td>
                      <td className="num">
                        <strong>{formatAmount(sale.total, currency)}</strong>
                        <span className="cell-sub">{PAYMENT_METHOD_LABELS[sale.paymentMethod]}</span>
                      </td>
                      <td className="cell-action">
                        <Link to={`/recu/${sale.id}`} className="btn btn-ghost btn-sm" aria-label={`Voir le reçu ${sale.receiptNumber}`}>
                          Voir
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
