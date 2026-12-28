import type { ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { GestionLockScreen } from './components/GestionLock';
import { Icon } from './components/Icon';
import { AuditPage } from './pages/AuditPage';
import { CustomersPage } from './pages/CustomersPage';
import { DashboardPage } from './pages/DashboardPage';
import { DataPage } from './pages/DataPage';
import { LoginPage } from './pages/LoginPage';
import { PosPage } from './pages/PosPage';
import { PremiumPage } from './pages/PremiumPage';
import { ProductFormPage } from './pages/ProductFormPage';
import { ProductsPage } from './pages/ProductsPage';
import { ReceiptPage } from './pages/ReceiptPage';
import { RecoveryPage } from './pages/RecoveryPage';
import { SalesPage } from './pages/SalesPage';
import { SettingsPage } from './pages/SettingsPage';
import { SetupPage } from './pages/SetupPage';
import { StockPage } from './pages/StockPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { UsersPage } from './pages/UsersPage';
import { useApp } from './state/AppContext';

function Splash() {
  return (
    <div className="splash" role="status" aria-live="polite">
      <span className="brand-mark brand-mark-lg" aria-hidden="true">
        S
      </span>
      <p className="splash-title">StockFacile</p>
      <p className="splash-text">Ouverture de votre espace local…</p>
    </div>
  );
}

/** Garde de session : redirige vers la configuration ou la connexion si nécessaire. */
function RequireAuth({ children }: { children: ReactNode }) {
  const { configured, user } = useApp();
  const location = useLocation();
  if (!configured) return <Navigate to="/setup" replace />;
  if (!user) {
    const notice = (location.state as { notice?: string } | null)?.notice;
    return <Navigate to="/login" replace state={notice ? { notice } : undefined} />;
  }
  return <>{children}</>;
}

/** Garde de rôle : les pages d'administration renvoient le caissier vers la caisse. */
function AdminOnly({ children }: { children: ReactNode }) {
  const { user } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') return <Navigate to="/caisse" replace />;
  return <>{children}</>;
}

/**
 * Garde de la section Gestion : réservée à l'administrateur et protégée par son mot de passe.
 * Tant que la Gestion est verrouillée, l'écran de déverrouillage remplace la page demandée.
 */
function GestionOnly({ children }: { children: ReactNode }) {
  const { user, gestionLocked } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'admin') return <Navigate to="/caisse" replace />;
  if (gestionLocked) return <GestionLockScreen />;
  return <>{children}</>;
}

/** Ventes : verrouillées pour l'admin, mais accessibles au caissier (son historique et ses reçus). */
function SalesAccess({ children }: { children: ReactNode }) {
  const { user, gestionLocked } = useApp();
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'admin' && gestionLocked) return <GestionLockScreen />;
  return <>{children}</>;
}

function Fallback() {
  const { user } = useApp();
  if (user && user.role !== 'admin') return <Navigate to="/caisse" replace />;
  return (
    <div className="page">
      <div className="empty-state card">
        <span className="empty-state-icon" aria-hidden="true">
          <Icon name="search" size={26} />
        </span>
        <p className="empty-state-title">Page introuvable</p>
        <p className="empty-state-text">Cette adresse n’existe pas dans StockFacile.</p>
        <a href="#/" className="btn btn-primary">
          Retour au tableau de bord
        </a>
      </div>
    </div>
  );
}

export default function App() {
  const { ready } = useApp();

  if (!ready) return <Splash />;

  return (
    <Routes>
      <Route path="/setup" element={<SetupPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/recuperation" element={<RecoveryPage />} />

      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route
          index
          element={
            <AdminOnly>
              <DashboardPage />
            </AdminOnly>
          }
        />
        <Route path="caisse" element={<PosPage />} />
        <Route
          path="ventes"
          element={
            <SalesAccess>
              <SalesPage />
            </SalesAccess>
          }
        />
        <Route path="recu/:saleId" element={<ReceiptPage />} />
        <Route
          path="produits"
          element={
            <GestionOnly>
              <ProductsPage />
            </GestionOnly>
          }
        />
        <Route
          path="produits/nouveau"
          element={
            <GestionOnly>
              <ProductFormPage />
            </GestionOnly>
          }
        />
        <Route
          path="produits/:productId"
          element={
            <GestionOnly>
              <ProductFormPage />
            </GestionOnly>
          }
        />
        <Route
          path="stock"
          element={
            <GestionOnly>
              <StockPage />
            </GestionOnly>
          }
        />
        <Route
          path="clients"
          element={
            <GestionOnly>
              <CustomersPage />
            </GestionOnly>
          }
        />
        <Route
          path="fournisseurs"
          element={
            <GestionOnly>
              <SuppliersPage />
            </GestionOnly>
          }
        />
        <Route
          path="utilisateurs"
          element={
            <AdminOnly>
              <UsersPage />
            </AdminOnly>
          }
        />
        <Route
          path="audit"
          element={
            <AdminOnly>
              <AuditPage />
            </AdminOnly>
          }
        />
        <Route
          path="donnees"
          element={
            <AdminOnly>
              <DataPage />
            </AdminOnly>
          }
        />
        <Route
          path="parametres"
          element={
            <AdminOnly>
              <SettingsPage />
            </AdminOnly>
          }
        />
        <Route
          path="premium"
          element={
            <AdminOnly>
              <PremiumPage />
            </AdminOnly>
          }
        />
        <Route path="*" element={<Fallback />} />
      </Route>
    </Routes>
  );
}
