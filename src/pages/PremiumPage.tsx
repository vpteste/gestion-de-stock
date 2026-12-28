import { Icon } from '../components/Icon';
import { EDITION_LABEL, IS_TRIAL, PREMIUM_FEATURES } from '../config/edition';

/** Page d'administration présentant les fonctions prévues pour l'édition Premium. */
export function PremiumPage() {
  return (
    <div className="page premium-page">
      <header className="page-head">
        <div>
          <p className="page-kicker">Administration</p>
          <h1>StockFacile Premium</h1>
          <p className="page-sub">
            Les fonctions prévues pour aller plus loin avec StockFacile, réunies au même endroit.
          </p>
        </div>
        <span className="badge badge-neutral">{EDITION_LABEL}</span>
      </header>

      <section className="card premium-hero" aria-labelledby="premium-intro">
        <span className="premium-icon" aria-hidden="true">
          <Icon name="tag" size={24} />
        </span>
        <div>
          <h2 id="premium-intro" className="card-title">
            {IS_TRIAL ? 'Toutes les fonctions actuelles restent disponibles' : 'Votre édition Premium'}
          </h2>
          <p className="card-sub">
            {IS_TRIAL
              ? 'La version d’essai inclut déjà le MVP complet, sans fonction bridée. Les fonctions ci-dessous sont en préparation et seront proposées dans la version Premium.'
              : 'Les fonctions Premium sont présentées ici pour préparer leur arrivée dans votre espace.'}
          </p>
        </div>
      </section>

      <ul className="premium-grid" aria-label="Fonctions Premium prévues">
        {PREMIUM_FEATURES.map((feature) => (
          <li key={feature.id} className="card premium-feature">
            <span className="premium-icon" aria-hidden="true">
              <Icon name={feature.icon} size={22} />
            </span>
            <div className="premium-feature-text">
              <h2 className="card-title">{feature.title}</h2>
              <p className="card-sub">{feature.description}</p>
            </div>
            <span className="badge badge-warn premium-soon">Bientôt disponible</span>
          </li>
        ))}
      </ul>

      <section className="card premium-local" aria-labelledby="premium-local-title">
        <span className="premium-icon" aria-hidden="true">
          <Icon name="lock" size={22} />
        </span>
        <div>
          <h2 id="premium-local-title" className="card-title">
            Vos données restent locales
          </h2>
          <p className="card-sub">Vos données restent stockées localement sur cet appareil.</p>
          <p className="hint">
            {IS_TRIAL
              ? 'Aucune donnée n’est envoyée à un serveur dans la version d’essai.'
              : 'La synchronisation et la sauvegarde cloud seront activées avec les fonctions Premium.'}
          </p>
        </div>
      </section>
    </div>
  );
}
