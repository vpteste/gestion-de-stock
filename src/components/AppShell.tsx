import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { EDITION_LABEL, IS_TRIAL } from '../config/edition';
import { needsBackupReminder } from '../lib/dates';
import { useApp } from '../state/AppContext';
import { Icon, type IconName } from './Icon';
import { Modal } from './Modal';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: IconName;
  end?: boolean;
  adminOnly?: boolean;
}

const MAIN_NAV: NavItem[] = [
  { to: '/', label: 'Tableau de bord', shortLabel: 'Accueil', icon: 'dashboard', end: true, adminOnly: true },
  { to: '/caisse', label: 'Caisse', icon: 'cart' },
];

const MANAGEMENT_NAV: NavItem[] = [
  { to: '/produits', label: 'Produits', icon: 'box', adminOnly: true },
  { to: '/stock', label: 'Stock', icon: 'layers', adminOnly: true },
  { to: '/ventes', label: 'Ventes', icon: 'receipt' },
  { to: '/clients', label: 'Clients', icon: 'users', adminOnly: true },
  { to: '/fournisseurs', label: 'Fournisseurs', icon: 'truck', adminOnly: true },
];

const ADMIN_NAV: NavItem[] = [
  { to: '/utilisateurs', label: 'Utilisateurs', icon: 'user', adminOnly: true },
  { to: '/audit', label: 'Journal d’audit', icon: 'shield', adminOnly: true },
  { to: '/donnees', label: 'Données & sauvegarde', shortLabel: 'Données', icon: 'database', adminOnly: true },
  { to: '/parametres', label: 'Paramètres', icon: 'settings', adminOnly: true },
  { to: '/premium', label: 'Premium', icon: 'tag', adminOnly: true },
];

const ROLE_LABELS = { admin: 'Administrateur', cashier: 'Caissier' } as const;

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);
  return online;
}

function BrandMark({ logo, name, size = 'md' }: { logo?: string; name: string; size?: 'sm' | 'md' }) {
  if (logo) {
    return <img className={`brand-mark brand-mark-${size} brand-mark-logo`} src={logo} alt="" />;
  }
  return (
    <span className={`brand-mark brand-mark-${size}`} aria-hidden="true">
      {(name.trim()[0] ?? 'S').toUpperCase()}
    </span>
  );
}

/** Coquille de l'application : navigation latérale sur bureau, barre inférieure sur mobile. */
export function AppShell() {
  const { user, settings, signOut, amountsHidden, toggleAmountsHidden, gestionLocked, lockGestion, notify } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnlineStatus();
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  if (!user || !settings) return null;

  const isAdmin = user.role === 'admin';
  const visible = (items: NavItem[]) => items.filter((item) => !item.adminOnly || isAdmin);
  const mainItems = visible(MAIN_NAV);
  const managementItems = visible(MANAGEMENT_NAV);
  const adminItems = visible(ADMIN_NAV);

  // Barre inférieure mobile : 4 raccourcis + « Plus » (ou tous les liens s'il y en a <= 4).
  const allItems = [...mainItems, ...managementItems, ...adminItems];
  const mobilePrimary = allItems.slice(0, 4);
  const mobileOverflow = allItems.slice(4);

  const backupDue = isAdmin && needsBackupReminder(settings.lastBackupAt, Date.now());

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleLockGestion = () => {
    lockGestion();
    setMoreOpen(false);
    notify('Gestion verrouillée. Le mot de passe administrateur sera demandé.');
  };

  const renderNavLink = (item: NavItem, onNavigate?: () => void) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}
    >
      <Icon name={item.icon} size={20} />
      <span className="nav-link-label">{item.label}</span>
      {item.to === '/donnees' && backupDue ? (
        <>
          <span className="nav-dot" aria-hidden="true" />
          <span className="sr-only">(sauvegarde à effectuer)</span>
        </>
      ) : null}
    </NavLink>
  );

  return (
    <div className="app-shell">
      <a className="skip-link" href="#contenu">
        Aller au contenu principal
      </a>

      <aside className="sidebar no-print" aria-label="Barre latérale">
        <div className="sidebar-brand">
          <BrandMark logo={settings.logo} name={settings.businessName} />
          <div className="sidebar-brand-text">
            <span className="sidebar-business" title={settings.businessName}>
              {settings.businessName}
            </span>
            <span className="sidebar-app">StockFacile</span>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Navigation principale">
          <div className="nav-section">
            <p className="nav-section-title">Principal</p>
            {mainItems.map((item) => renderNavLink(item))}
          </div>
          {managementItems.length > 0 ? (
            <div className="nav-section">
              <p className="nav-section-title nav-section-title-row">
                <span>Gestion</span>
                {isAdmin && gestionLocked ? (
                  <span className="nav-lock-indicator" title="Gestion verrouillée">
                    <Icon name="lock" size={12} />
                    <span className="sr-only"> (verrouillée)</span>
                  </span>
                ) : null}
              </p>
              {managementItems.map((item) => renderNavLink(item))}
            </div>
          ) : null}
          {adminItems.length > 0 ? (
            <div className="nav-section">
              <p className="nav-section-title">Administration</p>
              {adminItems.map((item) => renderNavLink(item))}
            </div>
          ) : null}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <span className="avatar" aria-hidden="true">
              {initialsOf(user.name)}
            </span>
            <span className="user-chip-text">
              <span className="user-chip-name">{user.name}</span>
              <span className="user-chip-role">{ROLE_LABELS[user.role]}</span>
            </span>
            <button type="button" className="icon-btn" onClick={handleSignOut} aria-label="Se déconnecter" title="Se déconnecter">
              <Icon name="logout" size={18} />
            </button>
          </div>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar no-print">
          <div className="topbar-brand">
            <BrandMark logo={settings.logo} name={settings.businessName} size="sm" />
            <span className="topbar-business">{settings.businessName}</span>
          </div>
          <div className="topbar-actions">
            {IS_TRIAL ? (
              <span className="edition-badge" title="Version d’essai de StockFacile" aria-label={EDITION_LABEL}>
                <span className="edition-badge-full" aria-hidden="true">
                  {EDITION_LABEL}
                </span>
                <span className="edition-badge-short" aria-hidden="true">
                  Essai
                </span>
              </span>
            ) : null}
            <span
              className={`local-pill${online ? '' : ' is-offline'}`}
              title={online ? 'Données locales' : 'Hors ligne · ça fonctionne'}
            >
              <Icon name={online ? 'database' : 'wifiOff'} size={15} />
              {online ? (
                <span>Données locales</span>
              ) : (
                <>
                  <span className="pill-label-full">Hors ligne · ça fonctionne</span>
                  <span className="pill-label-short">Hors ligne</span>
                </>
              )}
            </span>
            {isAdmin && !gestionLocked ? (
              <button
                type="button"
                className="icon-btn topbar-lock"
                onClick={handleLockGestion}
                aria-label="Verrouiller la Gestion"
                title="Verrouiller la Gestion"
              >
                <Icon name="lock" size={18} />
              </button>
            ) : null}
            <button
              type="button"
              className={`icon-btn topbar-amounts${amountsHidden ? ' is-active' : ''}`}
              onClick={toggleAmountsHidden}
              aria-label="Masquer les montants"
              aria-pressed={amountsHidden}
              title={amountsHidden ? 'Afficher les montants' : 'Masquer les montants'}
            >
              <Icon name={amountsHidden ? 'eyeOff' : 'eye'} size={18} />
            </button>
            <button
              type="button"
              className="icon-btn topbar-logout"
              onClick={handleSignOut}
              aria-label="Se déconnecter"
              title="Se déconnecter"
            >
              <Icon name="logout" size={18} />
            </button>
          </div>
        </header>

        <main id="contenu" className="main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav no-print" aria-label="Navigation mobile">
        {mobilePrimary.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `bottom-link${isActive ? ' is-active' : ''}`}
          >
            <Icon name={item.icon} size={22} />
            <span>{item.shortLabel ?? item.label}</span>
          </NavLink>
        ))}
        {mobileOverflow.length > 0 ? (
          <button
            type="button"
            className={`bottom-link bottom-more${mobileOverflow.some((item) => location.pathname.startsWith(item.to)) ? ' is-active' : ''}`}
            onClick={() => setMoreOpen(true)}
            aria-haspopup="dialog"
          >
            <Icon name="menu" size={22} />
            <span>Plus</span>
          </button>
        ) : null}
      </nav>

      {moreOpen ? (
        <Modal title="Plus" sheet onClose={() => setMoreOpen(false)}>
          <nav className="more-nav" aria-label="Autres pages">
            {mobileOverflow.map((item) => renderNavLink(item, () => setMoreOpen(false)))}
          </nav>
          <div className="more-account">
            <div className="user-chip">
              <span className="avatar" aria-hidden="true">
                {initialsOf(user.name)}
              </span>
              <span className="user-chip-text">
                <span className="user-chip-name">{user.name}</span>
                <span className="user-chip-role">{ROLE_LABELS[user.role]}</span>
              </span>
            </div>
            <button type="button" className="btn btn-secondary btn-block" onClick={handleSignOut}>
              <Icon name="logout" size={18} />
              Se déconnecter
            </button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
