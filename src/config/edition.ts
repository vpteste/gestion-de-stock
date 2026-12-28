/**
 * Édition de StockFacile, fixée au build par VITE_EDITION.
 * Par défaut : « trial » (version d'essai publique). « premium » prépare la version locale.
 */
export type Edition = 'trial' | 'premium';

export const EDITION: Edition = import.meta.env.VITE_EDITION === 'premium' ? 'premium' : 'trial';

export const IS_TRIAL = EDITION === 'trial';
export const IS_PREMIUM = EDITION === 'premium';

export const EDITION_LABEL = IS_TRIAL ? "Version d'essai" : 'Version Premium';

export interface PremiumFeature {
  id: 'sync' | 'reports' | 'backup' | 'stores';
  title: string;
  description: string;
  icon: 'rotate' | 'chart' | 'database' | 'layers';
}

export const PREMIUM_FEATURES: readonly PremiumFeature[] = [
  {
    id: 'sync',
    title: 'Synchronisation multi-appareils',
    description:
      'Retrouvez vos produits, ventes et clients à jour sur plusieurs appareils, sans ressaisie.',
    icon: 'rotate',
  },
  {
    id: 'reports',
    title: 'Rapports avancés',
    description:
      'Analysez les ventes par période, par produit ou par vendeur et exportez des rapports détaillés.',
    icon: 'chart',
  },
  {
    id: 'backup',
    title: 'Sauvegarde cloud',
    description:
      'Sauvegardez automatiquement vos données en ligne et restaurez-les en quelques clics.',
    icon: 'database',
  },
  {
    id: 'stores',
    title: 'Multi-boutiques',
    description:
      'Gérez plusieurs points de vente, leurs stocks et leurs équipes depuis un seul espace.',
    icon: 'layers',
  },
];
