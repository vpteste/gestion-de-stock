# StockFacile

PWA française de **gestion de stock et de caisse**, pensée pour les petites entreprises (imprimeries,
quincailleries, boutiques). Tout fonctionne sur l'appareil : les lectures et écritures vont dans IndexedDB,
et l'application reste pleinement utilisable **hors ligne** après le premier chargement.

## Éditions : Essai et Premium

- **Version d'essai** (branche publique `main`, déployée sur
  [https://vpteste.github.io/gestion-de-stock/](https://vpteste.github.io/gestion-de-stock/)) : le MVP
  complet, **sans aucune fonction bridée**. Un badge discret « Version d'essai » apparaît dans la barre
  supérieure et la page `/#/premium`, accessible depuis l'administration, présente les fonctions prévues
  pour l'édition Premium tout en rappelant que les données restent locales.
- **Version Premium** (branche locale `premium`, non poussée sur le dépôt public) : en préparation. Le
  socle `VITE_EDITION=premium` masque le badge d'essai et affiche « Version Premium » ; les fonctions
  prévues (synchronisation multi-appareils, rapports avancés, sauvegarde cloud, multi-boutiques) sont
  décrites dans `docs/plans/2026-12-28-edition-premium.md` et ne sont pas encore implémentées.

L'édition est fixée au build via `src/config/edition.ts` (`VITE_EDITION` : `trial` par défaut,
`premium` pour la branche locale). Voir `docs/specs/2026-12-28-stockfacile-editions.md`.

## Fonctionnalités

- **Caisse rapide** : recherche tolérante aux fautes et aux accents, ajout par code-barres ou par tuile,
  panier avec quantités, remises par ligne et remise globale, client (ou client de passage), paiement
  espèces / carte / mobile / autre, calcul de la monnaie, alerte de stock bas, blocage de la vente si le
  stock est insuffisant.
- **Reçu** : page imprimable au format 80 mm et export PDF (`jsPDF`, chargé à la demande et précaché).
- **Catalogue** : produits avec description, photo compressée, déclinaisons (une ligne vendable par
  déclinaison), unité, code-barres, SKU, fournisseur, prix de vente, prix d'achat, seuil d'alerte, stock
  initial. Import et export CSV (colonnes obligatoires : `sku`, `nom`, `prix_vente`).
- **Assistant produit en 3 étapes** : « Infos » → « Prix, stock, codes » → « Photo et aperçu », avec
  étapes cliquables, boutons Précédent / Suivant et enregistrement visible à tout moment. Le SKU
  (`REF-` + 6 caractères) et le code-barres (EAN-13 interne valide, plage `200`) sont **générés au hasard**
  à la création et à l'ajout d'une déclinaison, sans doublon avec la base, et régénérables en un clic.
- **Carnet de fournisseurs** : fiches (nom, contact, téléphone, e-mail, adresse, notes), onglets
  Actifs / Archivés, recherche, export CSV, archivage/réactivation. Chaque fiche liste les produits
  fournis avec un lien vers leur fiche produit ; le champ Fournisseur de la fiche produit alimente ce lien.
- **Masquer / révéler les montants** : un bouton de la barre supérieure remplace tous les montants par
  `•••• F CFA` (tableau de bord, caisse, produits, ventes, clients, fournisseurs). L'état est mémorisé
  après déconnexion et rechargement ; les reçus et PDF restent lisibles avec les montants réels. En caisse
  masquée, il faut saisir un montant reçu ou cliquer « Exact » pour encaisser.
- **Verrou de la Gestion** : la section Gestion (Produits, Stock, Ventes, Clients, Fournisseurs) demande le
  mot de passe de l'administrateur connecté à chaque ouverture, rechargement ou reconnexion. Un bouton
  « Verrouiller la Gestion » la reverrouille immédiatement. Le déverrouillage n'est jamais écrit sur le
  disque ; chaque tentative (réussie ou non) est journalisée dans l'audit.
- **Clé de secours administrateur** : à la configuration initiale (et dans Utilisateurs : « Générer » /
  « Régénérer la clé », mot de passe actuel exigé), l'application remet une clé unique
  `SF-XXXX-XXXX-XXXX-XXXX-XXXX` (20 caractères utiles, 100 bits, sans I/O/0/1), affichée **une seule
  fois** avec copie, téléchargement `.txt` et case d'acquittement obligatoire. Seul son hachage PBKDF2 est
  enregistré (`settings.recoveryKeyHash`), jamais la clé en clair. En cas de mot de passe oublié, le lien
  « Mot de passe oublié ? » de la connexion ouvre `/#/recuperation` : identifiant administrateur actif,
  clé de secours (saisie tolérante : casse, espaces, tirets, préfixe `SF` facultatif) et nouveau mot de
  passe. Toute combinaison invalide renvoie le message générique « Identifiant ou clé de secours
  incorrect. » et est journalisée ; la clé reste valide jusqu'à sa régénération, qui invalide
  immédiatement l'ancienne.
- **Stock** : réception, retour, casse, ajustement d'inventaire, historique filtrable. Le stock ne change
  que par une vente ou un mouvement, jamais directement.
- **Tableau de bord** : ventes du jour, panier moyen, articles vendus, chiffre d'affaires du mois,
  graphique des 7 derniers jours, ruptures et stocks bas avec réception rapide, meilleures ventes,
  dernières ventes, rappel de sauvegarde.
- **Clients** : fiche, historique d'achats, fidélité (points par seuil), création rapide depuis la caisse.
- **Back-office** : utilisateurs (`admin` / `caissier`), journal d'audit filtrable, paramètres (identité,
  logo, couleurs, devise, préfixe et pied de reçu, fidélité, mot de passe), données et sauvegarde.
- **Sauvegarde / restauration** : export JSON complet (schéma 2, fournisseurs inclus ; les sauvegardes de
  schéma 1 restent restaurables), restauration transactionnelle avec validation, exports CSV (produits,
  ventes, mouvements, clients, fournisseurs). L'application demande le stockage persistant
  (`navigator.storage.persist()`) et rappelle de sauvegarder après 7 jours.
- **Sécurité locale** : mots de passe hachés en PBKDF2-SHA256 (150 000 itérations, sel aléatoire),
  permissions revérifiées en base dans chaque transaction sensible.
- **PWA installable** : manifeste, icônes 192 / 512 / maskable / apple-touch, service worker Workbox qui
  précache toute l'application (y compris le module PDF).

## Démarrage

Prérequis : Node.js 20 ou plus récent, npm (`.nvmrc` fixe Node.js 24 pour la CI ; `package.json`
déclare `engines.node >= 20`).

```bash
npm install
npm run dev        # développement sur http://localhost:5173 (sans service worker)
npm run build          # typecheck + build de production Essai dans dist/
npm run build:premium  # build de l'édition Premium (VITE_EDITION=premium)
npm run preview        # sert dist/ sur http://localhost:4173 (PWA active)
```

Au premier lancement, un assistant crée l'entreprise, la devise, le compte administrateur et (option
cochée par défaut) un jeu de démonstration : 10 produits, 3 clients, 5 ventes. Il affiche ensuite la clé de
secours administrateur une seule fois : il faut la conserver (copie ou fichier `.txt`) et cocher la case
d'acquittement pour ouvrir le tableau de bord. Aucun identifiant par défaut n'existe.

Pour installer l'application : ouvrir la version servie en `http://localhost:4173` (ou en HTTPS) dans
Chrome ou Edge, puis « Installer l'application » depuis la barre d'adresse. Le service worker n'est actif
qu'en build de production (`npm run preview` ou hébergement statique) ; `npm run dev` sert à développer.

## Déploiement sur GitHub Pages

Le dépôt public est [`vpteste/gestion-de-stock`](https://github.com/vpteste/gestion-de-stock). Il est
prêt pour un déploiement automatique sur **GitHub Pages** via GitHub Actions
(`.github/workflows/ci-cd.yml`). Aucun secret n'est nécessaire.

### Première mise en ligne

1. Le dépôt distant `git@github.com:vpteste/gestion-de-stock.git` est public et sa branche `main` est
   poussée. Sur l'offre gratuite, GitHub Pages exige un dépôt **public** ; pour un dépôt privé, Pages
   demande une offre payante (ou utiliser un autre hébergeur statique avec le même dossier `dist/`).
2. **À faire une fois dans le dépôt** : **Settings → Pages → Build and deployment → Source : GitHub
   Actions** (le workflow ne peut pas activer Pages avec le seul `GITHUB_TOKEN`). Si le premier
   déploiement échoue parce que Pages n'était pas encore activé, relancer le workflow
   (Actions → CI/CD → Re-run all jobs).
3. Pousser ou mettre à jour la branche `main` :
   ```bash
   git push -u origin main
   ```
4. Le workflow **CI/CD** enchaîne :
   - **Qualité et build** : `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, conservation de
     `dist/` ;
   - **Parcours E2E (Chrome)** : installation de Google Chrome puis `npx playwright test` (24 parcours) ;
   - **Déploiement GitHub Pages** (branche `main` uniquement) : publication de `dist/`.
5. L'application est servie à l'adresse
   [https://vpteste.github.io/gestion-de-stock/](https://vpteste.github.io/gestion-de-stock/) (HTTPS,
   requis pour le service worker et l'installation). Le workflow peut aussi être lancé à la main
   (Actions → CI/CD → Run workflow).

Chaque push sur `main` repasse tous les contrôles puis redéploie ; une pull request exécute les contrôles
sans déployer. Les échecs E2E conservent leurs traces dans l'artefact `playwright-test-results`.
Dependabot (`.github/dependabot.yml`) propose chaque semaine les mises à jour npm et GitHub Actions.

### Pourquoi le déploiement fonctionne sous un sous-chemin

- `base: './'` et des URLs relatives dans `index.html`, le manifeste (`start_url: './'`, `scope: './'`) et
  le service worker (`./sw.js`) : l'application est servie sous `/gestion-de-stock/` comme à la racine.
- Routage par ancre (`/#/caisse`…) : aucune réécriture d'URL n'est nécessaire côté GitHub Pages.
- Le HTML de production reçoit une **Content-Security-Policy** (`default-src 'self'`, `script-src 'self'`,
  `img-src 'self' data: blob:`, etc.) injectée au build par `vite.config.ts` ; GitHub Pages ne permettant
  pas d'en-têtes personnalisés, c'est le seul moyen de l'appliquer (le serveur de développement n'est pas
  concerné).
- Le test E2E `12-pages-sous-chemin.spec.ts` sert `dist/` sous `/gestion-de-stock/` et vérifie la
  configuration, le badge d'essai, le manifeste, le service worker, le précache et le fonctionnement hors
  ligne.

### Données et confidentialité

L'application est entièrement statique : aucune donnée n'est envoyée à GitHub ni à un serveur (version
d'essai). Chaque navigateur conserve ses données dans IndexedDB. Ne jamais committer de sauvegarde JSON ni de fichier
contenant des données réelles (produits, clients, ventes) ; les captures de `docs/reports/captures/`
utilisent uniquement le jeu de démonstration. `.gitignore` exclut déjà `node_modules/`, `dist/`, les
rapports de tests et les fichiers `.env*`.

## Rôles

| Action | Admin | Caissier |
| --- | --- | --- |
| Vendre (caisse), consulter les reçus et l'historique des ventes | oui | oui (sans verrou) |
| Créer un client depuis la caisse | oui | oui |
| Produits, stock, clients existants, fournisseurs (section Gestion) | oui, après mot de passe | non |
| Utilisateurs, audit, sauvegarde, paramètres (Administration) | oui | non |
| Export CSV des ventes | oui | non |

Un caissier qui ouvre une route d'administration ou de Gestion par URL est redirigé vers la caisse. Le
dernier administrateur actif ne peut être ni désactivé ni rétrogradé. Pour l'administrateur, la Gestion
est verrouillée par défaut : le mot de passe est demandé une fois par session en mémoire (jusqu'à
« Verrouiller la Gestion », un rechargement ou une déconnexion). En cas d'oubli, un administrateur actif
récupère son mot de passe avec la clé de secours de l'application (`/#/recuperation`) ; un autre
administrateur peut aussi le réinitialiser depuis Utilisateurs, ou une sauvegarde être restaurée.

## Tests et vérification

```bash
npm run typecheck  # TypeScript strict, aucune erreur
npm test           # Vitest + fake-indexeddb : logique métier (17 fichiers, 159 tests)
npm run test:e2e   # build puis Playwright (Chrome système) : 24 parcours E2E
npm run icons      # régénère les icônes PNG depuis scripts/generate-icons.mjs
```

Les tests E2E (`tests/e2e/`) couvrent : configuration initiale → assistant produit → vente → reçu → PDF ;
fonctionnement **hors ligne** (coupure réseau, rechargement, vente et PDF hors réseau, déverrouillage hors
ligne) ; rôles et redirections ; sauvegarde/restauration (y compris fichier invalide) ; import CSV ;
installabilité PWA (`Page.getInstallabilityErrors` sans erreur) ; responsive 375 px, paysage, thème sombre
et mouvement réduit ; masquage des montants ; verrou de la Gestion ; assistant produit, codes aléatoires
et carnet de fournisseurs ; clé de secours administrateur (écran de configuration, copie/téléchargement,
récupération avec bonne et mauvaise clé, régénération, sauvegarde sans clé, mobile 375 px, thème sombre) ;
édition d'essai et page Premium (badge « Version d'essai », accès administrateur, quatre fonctions
prévues, mobile 375 px, thème sombre) ; déploiement sous le sous-chemin GitHub Pages
(`/gestion-de-stock/`) avec CSP, manifeste et service worker relatifs, précache et fonctionnement hors
ligne.
Ils nécessitent Google Chrome installé et le port 4173 libre (le serveur `preview` lancé automatiquement
par Playwright).

Résultats de la dernière passe et captures : `docs/reports/2026-12-27-verification-mvp.md`,
`docs/reports/2026-12-28-deploiement-github.md` et `docs/reports/captures/`.

## Architecture

```
src/
  config/      édition (trial/premium), libellés et fonctions Premium prévues
  db/          schéma Dexie (version 2), seed de démonstration
  lib/         calculs purs : monnaie, panier, fuzzy, CSV, dates, dashboard, PDF, image, codes,
               clé de secours (génération, normalisation)
  services/    règles métier transactionnelles : auth (connexion, récupération, régénération de clé),
               produits, fournisseurs, stock, ventes, clients, utilisateurs, paramètres, audit,
               sauvegarde, export CSV
  state/       session, paramètres, toasts, confirmation, verrou de la Gestion, masquage des montants
  components/  coquille applicative, écran de verrouillage, modales, affichage de clé de secours,
               reçu, icônes SVG
  pages/       configuration (avec écran clé de secours), connexion, récupération (#/recuperation),
               tableau de bord, caisse, produits (liste + assistant), stock, ventes, clients,
               fournisseurs, utilisateurs, audit, données, paramètres, Premium (#/premium), reçu
  styles/      CSS natif par domaine (variables, thème clair/sombre, impression)
public/        icônes PWA, favicon, robots.txt
scripts/       génération des icônes PNG
tests/unit/    tests Vitest (fake-indexeddb)
tests/e2e/     parcours Playwright
docs/          spécification, plan, rapports et captures
```

- **Stack** : React 19, TypeScript 5.9, Vite 7, Dexie 4 (+ `dexie-react-hooks`), React Router 7 en
  `HashRouter`, `vite-plugin-pwa` 1.3 (Workbox `generateSW`), `jspdf` 4.
- **Routage par ancre** (`/#/caisse`, `/#/produits`…) : l'application fonctionne sous n'importe quel
  sous-chemin statique, sans réécriture d'URL côté serveur.
- **Invariants** : une vente est atomique (vente, mouvements, stocks, client, compteur, audit dans une
  seule transaction) ; les prix sont recalculés depuis la base ; le stock n'est jamais négatif.
- **Données** : base IndexedDB `stockfacile` (tables `products`, `stockMovements`, `sales`, `customers`,
  `users`, `settings`, `auditLogs`, `counters`, `suppliers`). Le schéma est versionné dans `src/db/db.ts`
  (version 2 : table `suppliers` et index `products.supplierId`) ; toute évolution ajoute une version
  supérieure. La sauvegarde JSON porte `formatVersion` et `schemaVersion: 2` ; une sauvegarde de schéma 1
  est acceptée et restaurée avec un carnet de fournisseurs vide. Le hachage de la clé de secours
  (`settings.recoveryKeyHash`) est un champ optionnel : la sauvegarde l'exporte et le restaure, la clé en
  clair n'est jamais exportée, et les sauvegardes sans ce champ restent valides.

## Limites connues et hors périmètre

- **Pas de synchronisation multi-appareils** : chaque appareil possède sa propre base locale. La
  sauvegarde/restauration JSON est le moyen prévu pour transférer ou récupérer les données. Les
  identifiants sont des UUID pour préparer une future synchronisation.
- **Pas de comptabilité**, de CRM avancé, de paiement en ligne, d'e-commerce ni d'IA.
- **Rapports avancés** (exports par période, statistiques d'équipe) : non inclus dans ce MVP ; les
  indicateurs de base sont sur le tableau de bord et l'historique des ventes est filtrable et exportable
  en CSV.
- **Fonctions Premium** : synchronisation multi-appareils, rapports avancés, sauvegarde cloud et
  multi-boutiques sont annoncées sur `/#/premium` mais pas encore implémentées ; elles sont planifiées
  dans `docs/plans/2026-12-28-edition-premium.md` pour la branche locale `premium`.
- **Purge du stockage** : un navigateur peut effacer IndexedDB (mode privé, nettoyage manuel, manque
  d'espace). L'application demande un stockage persistant et affiche un rappel de sauvegarde, mais seule
  une sauvegarde exportée protège réellement les données.
- **Hébergement** : le build est statique (`dist/`) ; en production, servir en HTTPS pour que le service
  worker et l'installation soient actifs.
- **Récupération de mot de passe** : elle repose sur la clé de secours, sans e-mail ni serveur. Une
  installation créée avant le lot 7 n'a pas de clé (« Aucune clé de secours définie ») : il faut la
  générer depuis Utilisateurs avec un administrateur connecté. Si l'unique administrateur d'une telle
  installation a déjà oublié son mot de passe et n'a pas de sauvegarde, l'application ne propose pas de
  récupération : les données de l'appareil devraient être effacées. La clé est réutilisable jusqu'à sa
  régénération ; si elle est perdue, un administrateur connecté peut en générer une nouvelle (mot de passe
  actuel requis). Qui détient la clé et l'identifiant d'un administrateur actif peut réinitialiser son mot
  de passe : conservez-la hors de l'appareil.

## Documentation

- `deep-research-report.md` — brief fonctionnel et technique d'origine (inchangé).
- `docs/specs/2026-12-27-stockfacile-design.md` — spécification retenue.
- `docs/specs/2026-12-28-stockfacile-editions.md` — éditions Essai et Premium.
- `docs/plans/2026-12-27-stockfacile-mvp.md` — plan par lots et preuves.
- `docs/plans/2026-12-28-edition-premium.md` — backlog de l'édition Premium.
- `docs/reports/2026-12-27-verification-mvp.md` — rapport de vérification (commandes, résultats,
  captures, checklist UI).
- `docs/reports/2026-12-28-deploiement-github.md` — préparation du déploiement GitHub Pages : workflow
  CI/CD, CSP, test sous-chemin, preuves et limites.
