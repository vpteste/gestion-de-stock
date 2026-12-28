# StockFacile Premium — backlog de l'édition Premium

- **Date** : 28 décembre 2026.
- **Goal** : préparer une édition Premium plus riche sans alourdir ni brider la version d'essai
  publique. Tout le travail Premium se fait sur la branche locale `premium`, jamais poussée sur le
  dépôt public `vpteste/gestion-de-stock` sans décision explicite.
- **Principe** : un seul code source ; `VITE_EDITION=premium` sélectionne l'édition au build. La version
  d'essai reste le MVP complet, sans fonction bridée.

## Lot 0 — Socle des éditions (fait)

- [x] `src/config/edition.ts` : `EDITION`, `IS_TRIAL`, `IS_PREMIUM`, `EDITION_LABEL`,
      `PREMIUM_FEATURES` ; valeur par défaut `trial`.
- [x] `package.json` : script `build:premium` (`tsc --noEmit && VITE_EDITION=premium vite build`).
- [x] Badge « Version d'essai » dans la barre supérieure (libellé court « Essai » sous 600 px, nom
      accessible complet) ; masqué en édition Premium.
- [x] Page `/#/premium` réservée à l'administrateur, entrée « Premium » dans Administration, quatre
      fonctions prévues, mention « Vos données restent stockées localement sur cet appareil. ».
- [x] E2E `13-editions.spec.ts` (TDD rouge puis vert), contrôle des rôles et du sous-chemin
      `/gestion-de-stock/` ; captures bureau, mobile 375 px et thème sombre.
- [x] Branche locale `premium` créée depuis `main` (non poussée) ; spécification
      `docs/specs/2026-12-28-stockfacile-editions.md`.
- [x] Preuves : `npm run typecheck`, `npm test` (17 fichiers, 159 tests), `npm run build`,
      `npm run build:premium`, `npm run test:e2e` (24 parcours), `npm audit` (0 vulnérabilité),
      `actionlint` (aucune erreur).

## Lot 1 — Synchronisation multi-appareils (à faire sur `premium`)

**Objectif** : retrouver produits, ventes, clients et stock à jour sur plusieurs appareils.

- Définir le modèle de synchronisation (serveur ou stockage pair-à-pair), l'authentification et la
  gestion des conflits avant d'écrire du code ; mettre à jour la spécification et les ADR.
- Préserver le fonctionnement hors ligne : IndexedDB reste la source locale, les écritures sont mises en
  file puis réconciliées ; un appareil seul doit continuer à fonctionner.
- Ajouter un état de synchronisation visible et une journalisation d'audit ; aucune donnée ne part sans
  consentement explicite.
- **Critères d'acceptation** : deux appareils voient la même vente et le même stock après reconnexion ;
  conflits documentés et testés ; parcours hors ligne existants inchangés ; sauvegarde JSON toujours
  valide.
- **Tests** : unitaires sur la file et les conflits ; E2E à deux contextes navigateur ; non-régression
  des 24 parcours Essai.

## Lot 2 — Rapports avancés (à faire sur `premium`)

**Objectif** : analyser les ventes par période, produit, catégorie ou vendeur.

- Filtres de période, comparaisons, marges (à partir du prix d'achat), classement par vendeur et par
  produit, exports CSV/PDF.
- Calculs purs dans `src/lib/` et services en lecture seule ; aucun impact sur les invariants de vente.
- **Critères d'acceptation** : rapports cohérents avec l'historique des ventes et les totaux du tableau
  de bord ; exports relus par test ; écran lisible en mobile et en thème sombre.
- **Tests** : unitaires sur les agrégations ; E2E de génération et d'export.

## Lot 3 — Sauvegarde cloud (à faire sur `premium`)

**Objectif** : sauvegarder automatiquement les données en ligne et les restaurer facilement.

- Choisir le fournisseur de stockage et le modèle de chiffrement ; documenter la confidentialité et la
  conservation.
- Sauvegarde planifiée et manuelle, historique des versions, restauration avec confirmation et
  validation du format existant (`schemaVersion`).
- **Critères d'acceptation** : une sauvegarde cloud se restaure sur un autre appareil ; l'application
  reste utilisable hors ligne ; aucune donnée n'est envoyée en édition Essai.
- **Tests** : services avec stockage simulé ; E2E de sauvegarde/restauration ; vérification que le build
  `trial` n'embarque aucun appel réseau de sauvegarde.

## Lot 4 — Multi-boutiques (à faire sur `premium`)

**Objectif** : gérer plusieurs points de vente, leurs stocks et leurs équipes.

- Modèle de données : boutiques, appartenance des utilisateurs, stock par boutique, transferts,
  ventes rattachées à une boutique ; migration Dexie versionnée et sauvegarde compatible.
- Interface : sélecteur de boutique, tableau de bord filtré, transferts de stock, rôles par boutique.
- **Critères d'acceptation** : une vente décrémente le stock de la bonne boutique ; les transferts sont
  tracés et atomiques ; les données mono-boutique existantes migrent sans perte.
- **Tests** : unitaires sur les migrations, droits et transferts ; E2E multi-boutiques ; rétrocompatibilité
  des sauvegardes de l'édition Essai.

## Lot 5 — Conditionnement de l'édition Premium (à faire sur `premium`)

- Décider du mode de distribution (build privé, licence ou service) et de l'activation ; ne rien
  implémenter dans `main` avant décision.
- Vérifier que le badge « Version d'essai » reste masqué, que la page `/#/premium` reflète l'état réel
  des fonctions livrées et que le manifeste PWA peut être distingué si nécessaire.
- **Critères d'acceptation** : build `premium` vérifié par un parcours E2E dédié ; aucune fuite de code
  Premium dans le dépôt public.

## Définition de « terminé »

- Chaque lot : test rouge avant code, typecheck, tests unitaires, build Essai et Premium, E2E,
  `npm audit`, `actionlint` si le workflow change, documentation et rapport mis à jour.
- La branche `premium` n'est poussée sur aucun dépôt public sans validation explicite de l'exploitant.
