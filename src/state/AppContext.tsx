import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ConfirmDialog, type ConfirmOptions } from '../components/ConfirmDialog';
import { ToastViewport, type ToastItem, type ToastTone } from '../components/Toasts';
import { mixHex, readableTextColor } from '../lib/color';
import { formatMaskedMoney, formatMoney } from '../lib/money';
import { requestPersistentStorage } from '../lib/storage';
import {
  getSessionUser,
  isConfigured,
  login as loginService,
  logout as logoutService,
  verifyAdminPassword,
} from '../services/auth';
import { getSettings } from '../services/settings';
import type { SessionUser, Settings } from '../types';

const SESSION_KEY = 'stockfacile.session';
const AMOUNTS_HIDDEN_KEY = 'stockfacile.amountsHidden';

interface ConfirmState {
  options: ConfirmOptions;
  resolve: (accepted: boolean) => void;
}

interface AppContextValue {
  /** Faux tant que la base locale n'a pas été lue au démarrage. */
  ready: boolean;
  configured: boolean;
  user: SessionUser | null;
  settings: Settings | null;
  /** Message affiché une fois sur l'écran de connexion (ex. après restauration). */
  loginNotice: string | null;
  login: (username: string, password: string) => Promise<SessionUser>;
  signOut: () => Promise<void>;
  /** Ferme la session localement, sans journaliser (utilisé après restauration). */
  endSession: (notice?: string) => void;
  /** À appeler après setupApp : mémorise la session et les paramètres. */
  completeAuth: (user: SessionUser, settings?: Settings) => void;
  refreshSettings: () => Promise<Settings>;
  /** Masque les montants à l'écran (confidentialité en caisse) ; préférence propre à l'appareil. */
  amountsHidden: boolean;
  toggleAmountsHidden: () => void;
  /** Formate un montant selon la préférence d'affichage (masqué ou réel). */
  formatAmount: (value: number, currency?: string) => string;
  /** Section Gestion (Produits, Stock, Ventes, Clients, Fournisseurs) verrouillée par mot de passe admin. */
  gestionLocked: boolean;
  lockGestion: () => void;
  /** Vérifie le mot de passe de l'administrateur connecté puis déverrouille la Gestion. */
  unlockGestion: (password: string) => Promise<void>;
  notify: (message: string, tone?: ToastTone) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp doit être utilisé dans <AppProvider>.');
  return value;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [amountsHidden, setAmountsHidden] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AMOUNTS_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  // La Gestion est toujours verrouillée à l'ouverture d'une session ou d'une page.
  // Le déverrouillage reste en mémoire jusqu'à « Verrouiller », la déconnexion ou un rechargement.
  const [gestionLocked, setGestionLocked] = useState<boolean>(true);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const toastId = useRef(0);
  const confirmRef = useRef<ConfirmState | null>(null);
  confirmRef.current = confirmState;

  useEffect(() => {
    try {
      localStorage.setItem(AMOUNTS_HIDDEN_KEY, amountsHidden ? '1' : '0');
    } catch {
      // La préférence reste active en mémoire même si localStorage est indisponible.
    }
  }, [amountsHidden]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [hasUsers, loadedSettings] = await Promise.all([isConfigured(), getSettings()]);
        let restored: SessionUser | null = null;
        try {
          const storedId = localStorage.getItem(SESSION_KEY);
          if (storedId) {
            restored = await getSessionUser(storedId);
            if (!restored) localStorage.removeItem(SESSION_KEY);
          }
        } catch {
          // Stockage local inaccessible (navigation privée stricte) : session non restaurée.
        }
        if (cancelled) return;
        setConfigured(hasUsers);
        setSettings(loadedSettings);
        if (hasUsers && restored) setUser(restored);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Thème dynamique : couleurs de l'entreprise appliquées à toute l'interface.
  useEffect(() => {
    if (!settings) return;
    const root = document.documentElement.style;
    root.setProperty('--brand', settings.primaryColor);
    root.setProperty('--brand-strong', mixHex(settings.primaryColor, '#000000', 0.24));
    root.setProperty('--brand-contrast', readableTextColor(settings.primaryColor));
    root.setProperty('--accent', settings.accentColor);
    root.setProperty('--accent-strong', mixHex(settings.accentColor, '#000000', 0.2));
    root.setProperty('--accent-contrast', readableTextColor(settings.accentColor));
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.primaryColor);
  }, [settings]);

  const rememberSession = useCallback((session: SessionUser) => {
    try {
      localStorage.setItem(SESSION_KEY, session.id);
    } catch {
      // La session reste active en mémoire même si localStorage est indisponible.
    }
  }, []);

  const completeAuth = useCallback(
    (session: SessionUser, nextSettings?: Settings) => {
      rememberSession(session);
      setUser(session);
      setConfigured(true);
      setLoginNotice(null);
      setGestionLocked(true);
      if (nextSettings) setSettings(nextSettings);
    },
    [rememberSession],
  );

  const login = useCallback(
    async (username: string, password: string) => {
      const session = await loginService(username, password);
      // Recharge les paramètres : une restauration de sauvegarde a pu les remplacer.
      const nextSettings = await getSettings();
      completeAuth(session, nextSettings);
      return session;
    },
    [completeAuth],
  );

  const endSession = useCallback((notice?: string) => {
    try {
      localStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignoré.
    }
    setUser(null);
    setGestionLocked(true);
    setLoginNotice(notice ?? null);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutService(user);
    } catch {
      // Une erreur de journalisation ne doit pas empêcher la déconnexion.
    }
    endSession();
  }, [user, endSession]);

  const refreshSettings = useCallback(async () => {
    const next = await getSettings();
    setSettings(next);
    return next;
  }, []);

  const toggleAmountsHidden = useCallback(() => {
    setAmountsHidden((current) => !current);
  }, []);

  const formatAmount = useCallback(
    (value: number, currency?: string) => {
      const code = currency ?? settings?.currency ?? 'XOF';
      return amountsHidden ? formatMaskedMoney(code) : formatMoney(value, code);
    },
    [amountsHidden, settings?.currency],
  );

  const lockGestion = useCallback(() => {
    setGestionLocked(true);
  }, []);

  const unlockGestion = useCallback(
    async (password: string) => {
      if (!user) throw new Error('Votre session a expiré. Reconnectez-vous.');
      await verifyAdminPassword(user, password);
      setGestionLocked(false);
    },
    [user],
  );

  const dismissToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'success') => {
      toastId.current += 1;
      const id = toastId.current;
      setToasts((current) => [...current.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((current) => current.filter((toast) => toast.id !== id));
      }, 5000);
    },
    [],
  );

  const confirm = useCallback((options: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      confirmRef.current?.resolve(false);
      setConfirmState({ options, resolve });
    });
  }, []);

  const settleConfirm = useCallback((accepted: boolean) => {
    const current = confirmRef.current;
    confirmRef.current = null;
    setConfirmState(null);
    current?.resolve(accepted);
  }, []);

  // Demande la persistance du stockage dès qu'une session existe (une seule fois par chargement).
  const persistRequested = useRef(false);
  useEffect(() => {
    if (!user || persistRequested.current) return;
    persistRequested.current = true;
    void requestPersistentStorage();
  }, [user]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      configured,
      user,
      settings,
      loginNotice,
      login,
      signOut,
      endSession,
      completeAuth,
      refreshSettings,
      amountsHidden,
      toggleAmountsHidden,
      formatAmount,
      gestionLocked,
      lockGestion,
      unlockGestion,
      notify,
      confirm,
    }),
    [
      ready,
      configured,
      user,
      settings,
      loginNotice,
      login,
      signOut,
      endSession,
      completeAuth,
      refreshSettings,
      amountsHidden,
      toggleAmountsHidden,
      formatAmount,
      gestionLocked,
      lockGestion,
      unlockGestion,
      notify,
      confirm,
    ],
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      {confirmState ? (
        <ConfirmDialog
          options={confirmState.options}
          onCancel={() => settleConfirm(false)}
          onConfirm={() => settleConfirm(true)}
        />
      ) : null}
    </AppContext.Provider>
  );
}
