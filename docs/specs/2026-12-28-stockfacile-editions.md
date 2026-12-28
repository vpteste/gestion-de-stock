# StockFacile — éditions Essai et Premium

- **Date** : 28 décembre 2026.
- **Statut** : version d'essai retenue et livrée sur `main` ; édition Premium préparée localement
  (branche `premium`, backlog `docs/plans/2026-12-28-edition-premium.md`).
- **Principe** : un seul code source, deux éditions distinguées au moment du build par la variable
  `VITE_EDITION`. Aucune fonctionnalité du MVP n'est bridée dans la version d'essai.

## 1. Éditions

| Édition | Valeur `VITE_EDITION` | Public | Contenu |
| --- | --- | --- | --- |
| Essai | `trial` (valeur par défaut) | Dépôt public `vpteste/gestion-de-stock`, branche `main`, GitHub Pages | MVP complet, badge discret « Version d'essai », page `/#/premium` présentant les fonctions prévues et rappelant que les données restent locales. |
| Premium | `premium` | Branche locale `premium`, non poussée sur le dépôt public | Base du build Premium : badge d'essai masqué, libellé « Version Premium ». Les fonctions Premium seront développées sur cette branche à partir du backlog. |

La version d'essai **n'affiche aucun verrou, aucune limite de durée et aucune fonction désactivée** :
c'est le MVP complet (caisse, stock, produits, clients, fournisseurs, ventes, audit, sauvegarde,
paramètres, clé de secours, PWA hors ligne).

## 2. Configuration centralisée

`src/config/edition.ts` est l'unique point de vérité :

- `EDITION` : `'premium'` si `VITE_EDITION === 'premium'`, sinon `'trial'` (valeur par défaut et valeur
  de repli pour toute valeur inconnue).
- `IS_TRIAL`, `IS_PREMIUM` : drapeaux dérivés.
- `EDITION_LABEL` : `Version d'essai` ou `Version Premium`.
- `PREMIUM_FEATURES` : liste typée des fonctions prévues (identifiant, titre, description, icône).

Scripts `package.json` :

```bash
npm run build          # édition Essai (VITE_EDITION absent → trial)
npm run build:premium  # tsc --noEmit puis VITE_EDITION=premium vite build
```

L'édition est fixée au build : aucun réglage n'est stocké dans IndexedDB, aucune migration de schéma
n'est nécessaire. Le manifeste PWA reste commun aux deux éditions à ce stade.

## 3. Interface de la version d'essai

### 3.1 Badge

Dans la barre supérieure de l'application (toutes les pages connectées), un badge discret affiche
« Version d'essai » sur bureau et tablette. Sous 600 px, le libellé visible devient « Essai » pour
préserver le nom de l'entreprise ; le nom accessible reste « Version d'essai » (`aria-label`). Le badge
utilise les jetons de thème (`--accent-soft`, `--accent-ink`, `--line`) et reste lisible en thème sombre.
En édition Premium, le badge n'est pas rendu.

### 3.2 Page `/#/premium`

- **Accès** : réservée à l'administrateur (`AdminOnly`), sans verrou de la Gestion. Le caissier est
  redirigé vers `/#/caisse` ; aucun lien n'apparaît pour lui. Entrée « Premium » dans la section
  Administration de la navigation (et dans le menu « Plus » sur mobile).
- **Contenu** : titre « StockFacile Premium », rappel que la version d'essai inclut le MVP complet sans
  fonction bridée, puis quatre fonctions prévues, chacune marquée « Bientôt disponible » :
  1. **Synchronisation multi-appareils** : retrouver produits, ventes et clients à jour sur plusieurs
     appareils.
  2. **Rapports avancés** : analyse des ventes par période, produit ou vendeur et exports détaillés.
  3. **Sauvegarde cloud** : sauvegarde automatique en ligne et restauration en quelques clics.
  4. **Multi-boutiques** : plusieurs points de vente, stocks et équipes dans un seul espace.
- **Mention des données** : la page indique explicitement « Vos données restent stockées localement sur
  cet appareil. » et précise qu'aucune donnée n'est envoyée à un serveur dans la version d'essai.
- **État** : aucune des quatre fonctions n'est implémentée dans la version d'essai ; la page est
  informative et ne comporte aucun paiement ni formulaire.

## 4. UI/UX et accessibilité

- Design system existant : style plat, vert forêt et terre cuite, cartes, titres `h1`/`h2`, badges texte
  et couleur.
- Responsive : grille à deux colonnes sur bureau, une colonne sous 760 px ; aucun débordement horizontal
  à 375 px.
- Thème sombre : variables CSS existantes uniquement.
- Accessibilité : titres hiérarchisés, icônes décoratives masquées (`aria-hidden`), badge avec nom
  accessible complet, lien de navigation « Premium » dans une section nommée. Cibles ≥ 44 px pour les
  liens de navigation ; le badge n'est pas interactif.
- Mouvement : aucune animation ajoutée en dehors des transitions globales déjà neutralisées par
  `prefers-reduced-motion`.

## 5. Branches et publication

- `main` : version d'essai, poussée sur `git@github.com:vpteste/gestion-de-stock.git` (dépôt public),
  déployée sur GitHub Pages après activation de la source « GitHub Actions ».
- `premium` : branche locale créée depuis `main`, jamais poussée sur le dépôt public. Le travail Premium
  (fonctions du backlog) s'y fera séparément.
- Le workflow CI/CD existant reste inchangé : qualité (typecheck, 159 tests unitaires, build Essai),
  parcours E2E (24 parcours, Chrome), déploiement Pages sur `main` uniquement.

## 6. Vérification

- **TDD** : `tests/e2e/13-editions.spec.ts` écrit d'abord (échec constaté : badge absent), puis
  implémentation. Le parcours vérifie le badge, l'accès à `/#/premium` depuis la navigation
  Administration, les quatre fonctions, la mention des données locales, le mobile 375 px et le thème
  sombre, sans erreur console.
- `tests/e2e/03-roles.spec.ts` vérifie que le caissier ne voit pas le lien « Premium » et que
  `/#/premium` le redirige vers `/#/caisse`.
- `tests/e2e/12-pages-sous-chemin.spec.ts` est aligné sur le sous-chemin réel
  `/gestion-de-stock/` et contrôle aussi le badge.
- Le build Premium est vérifié par `npm run build:premium` : le bundle produit contient « Version
  Premium » et plus « Version d'essai ».

## 7. Hors périmètre

- Aucune synchronisation, sauvegarde cloud, analyse avancée ou gestion multi-boutiques n'est livrée dans
  la version d'essai.
- Pas de paiement, de licence, de compte en ligne ni de télémétrie.
- La page Premium ne promet pas de date de disponibilité.
