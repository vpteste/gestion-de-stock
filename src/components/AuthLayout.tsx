import type { ReactNode } from 'react';
import { Icon } from './Icon';

export interface AuthLayoutProps {
  asideTitle: string;
  asideText: string;
  children: ReactNode;
}

const HIGHLIGHTS = [
  'Encaissement en quelques secondes, même sans réseau',
  'Stock mis à jour automatiquement à chaque vente',
  'Sauvegarde et restauration en un clic',
];

/** Mise en page des écrans hors session (configuration initiale, connexion). */
export function AuthLayout({ asideTitle, asideText, children }: AuthLayoutProps) {
  return (
    <div className="auth-screen">
      <aside className="auth-aside">
        <div className="auth-aside-brand">
          <span className="brand-mark brand-mark-md auth-mark" aria-hidden="true">
            S
          </span>
          <span className="auth-aside-name">StockFacile</span>
        </div>
        <div className="auth-aside-body">
          <p className="auth-aside-kicker">Gestion de stock &amp; caisse</p>
          <p className="auth-aside-title">{asideTitle}</p>
          <p className="auth-aside-text">{asideText}</p>
          <ul className="auth-highlights">
            {HIGHLIGHTS.map((item) => (
              <li key={item}>
                <span className="auth-highlight-icon" aria-hidden="true">
                  <Icon name="check" size={16} strokeWidth={2.4} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-aside-foot">Fonctionne hors ligne · Données stockées sur cet appareil</p>
      </aside>
      <main className="auth-main" id="contenu">
        <div className="auth-main-brand">
          <span className="brand-mark brand-mark-sm" aria-hidden="true">
            S
          </span>
          <span>StockFacile</span>
        </div>
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
