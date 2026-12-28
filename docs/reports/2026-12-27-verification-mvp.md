# Rapport de vérification — StockFacile (MVP + retours utilisateur)

- **Date de la passe finale** : 28 décembre 2026 (livraison initiale planifiée le 27 décembre 2026).
- **Périmètre** : MVP décrit dans `docs/specs/2026-12-27-stockfacile-design.md` (§1–§7) et
  `docs/plans/2026-12-27-stockfacile-mvp.md` (lots 0–5), puis évolutions du lot 6 (spec §8, plan lot 6) :
  masquage des montants, assistant produit en 3 étapes, SKU et codes-barres aléatoires, carnet de
  fournisseurs, verrou de la Gestion par mot de passe administrateur ; **lot 7** (spec §8.5, plan
  lot 7) : clé de secours administrateur, récupération du mot de passe et régénération de la clé ; et
  **édition d'essai / préparation Premium** (spec `2026-12-28-stockfacile-editions.md`) : badge
  « Version d'essai », page `/#/premium`, script `build:premium` et sous-chemin réel
  `/gestion-de-stock/`.
- **Environnement** : macOS (darwin), Node.js v26.5.0, npm 11.17.0, Google Chrome (canal `chrome`),
  Playwright 1.66.1, Vitest 4.1.12, locale `fr-FR`, fuseau `Africa/Dakar`.

## 1. Synthèse

| Contrôle | Commande | Résultat |
| --- | --- | --- |
| Typage TypeScript strict | `npm run typecheck` (`tsc --noEmit`) | Réussi, 0 erreur (code de sortie 0) |
| Tests unitaires | `npm test` (`vitest run`) | **17 fichiers, 159 tests passés**, 0 échec (7,93 s) |
| Build de production + PWA | `npm run build` (lancé par `npm run test:e2e`) | Réussi en 2,81 s ; 23 entrées précachées (1 496,82 Kio) |
| Build Premium | `npm run build:premium` | Réussi en 2,81 s ; bundle avec « Version Premium », sans « Version d'essai » |
| Tests E2E | `npm run test:e2e` (`playwright test`) | **24 parcours passés** sur Chrome, 0 échec (2,3 min) |
| Audit des dépendances | `npm audit` | **0 vulnérabilité** |
| Installabilité PWA | CDP `Page.getInstallabilityErrors` (contexte persistant) | `installabilityErrors: []`, 0 erreur de manifeste |
| Contraste texte (clair et sombre) | Mesure navigateur sur les jetons réels (passe MVP) | Minimum mesuré **6,77:1** (seuil 4,5:1) |
| Responsive 375 px et paysage | E2E 07, 08, 09, 10, 11, 13 + captures | Aucun débordement horizontal, cibles tactiles ≥ 44 px |
| Thème sombre et mouvement réduit | E2E 07 + captures sombres | Respectés (`--bg #111411`, transitions ≤ 0,001 s) |

## 2. Détail des vérifications

### 2.1 Tests unitaires — 17 fichiers, 159 tests

```
Test Files  17 passed (17)
     Tests  159 passed (159)
  Duration  9.94s
```

Fichiers : `auth`, `backup`, `codes`, `csv`, `customers`, `dates-dashboard`, `fuzzy`, `money`,
`password`, `products`, `recovery`, `sales`, `seed`, `settings`, `stock`, `suppliers`, `users` (dans
`tests/unit/`, avec `fake-indexeddb`).

Ils couvrent notamment : hachage PBKDF2 et vérification du mot de passe administrateur pour le verrou de
la Gestion (audit `gestion_unlocked` / `gestion_unlock_failed`, caissier refusé, admin désactivé refusé) ;
unicité des SKU ; **génération aléatoire des SKU (`REF-` + 6 caractères sans I/O/0/1) et des codes-barres
EAN-13 valides (plage interne `200`, clé de contrôle, unicité insensible à la casse)** ; **carnet de
fournisseurs** (CRUD, validation, droits, archivage/réactivation, CSV, lien produit simple et
déclinaisons, refus d'un fournisseur inconnu ou archivé à la création, conservation du fournisseur
archivé déjà lié) ; stock jamais négatif ; atomicité d'une vente (annulation complète si un article
dépasse le stock) ; remises bornées ; paiement insuffisant refusé ; fidélité ; numérotation des reçus ;
permissions admin/caissier revérifiées en base ; dernier administrateur protégé ; validation et
restauration transactionnelle des sauvegardes (schéma 2 avec `suppliers` et `supplierId`, rétrocompatibilité
d'une sauvegarde de schéma 1 sans table `suppliers`) ; import CSV ; séries journalières ; **clé de secours
administrateur** (`tests/unit/recovery.test.ts`, 21 tests : format `SF-XXXX-XXXX-XXXX-XXXX-XXXX` sans
I/O/0/1 et tirages distincts, normalisation minuscules / espaces / tirets / préfixe facultatif, refus des
mauvaises longueurs et caractères ambigus ; `setupApp` renvoie la clé et n'enregistre que son hachage
PBKDF2 avec audit `recovery_key_created` ; récupération avec bonne clé → ancien mot de passe refusé,
nouveau accepté, audit `password_recovered`, clé toujours valide ensuite ; mauvaise clé, identifiant
inconnu, caissier ou admin désactivé → message générique « Identifiant ou clé de secours incorrect. » +
audit `password_recovery_failed` sans utilisateur ; mot de passe court ou confirmation différente refusés
sans consommer la clé ; absence de clé → `RECOVERY_NOT_CONFIGURED` ; régénération avec mot de passe actuel
exigé (mauvais mot de passe → `INVALID_PASSWORD` + audit `recovery_key_regeneration_failed`, ancienne clé
invalidée, nouvelle valide, audit `recovery_key_regenerated`, caissier refusé, admin désactivé refusé) ;
sauvegarde/restauration : hachage exporté et restauré sans clé en clair, sauvegarde sans champ acceptée,
hachage non textuel refusé, restauration invalidant une clé régénérée depuis).

### 2.2 Tests E2E — 24 parcours Playwright

Commande : `npm run test:e2e` (build puis `playwright test`, serveur `npm run preview` sur le port 4173,
Chrome système, `workers: 1`).

| Fichier | Parcours vérifié |
| --- | --- |
| `01-parcours.spec.ts` | Assistant de configuration (10 produits, 3 clients, 5 ventes de démo) ; KPI et graphique 7 jours ; **création d'un produit via l'assistant en 3 étapes** (SKU et code-barres aléatoires vérifiés par expression régulière, SKU remplacé par `CAR-A5`) ; vente en espèces ; modale « Vente enregistrée » ; reçu ; PDF (`%PDF-`, > 1 Ko) ; stock 8 → 7 et mouvement « Vente » ; historique ; aucune erreur console. |
| `02-hors-ligne.spec.ts` | Service worker actif ; `context.setOffline(true)` + rechargement → pastille « Hors ligne » ; **déverrouillage de la Gestion hors ligne** après rechargement ; vente hors ligne (Ramette 21 → 20) ; reçu et **PDF générés hors ligne** ; rechargement du reçu et de l'historique hors ligne (déverrouillage hors ligne) ; retour en ligne. |
| `03-roles.spec.ts` | Création d'un caissier ; déconnexion ; connexion caissier → redirection vers `/#/caisse` ; aucun lien d'administration (dont **Fournisseurs** et **Premium**) ; redirection vers la caisse depuis `/`, `/produits`, `/produits/nouveau`, `/stock`, `/clients`, **`/fournisseurs`**, `/utilisateurs`, `/audit`, `/donnees`, `/parametres`, **`/premium`**, `/inconnu` ; vente par le caissier ; historique accessible ; « Exporter CSV » masqué. |
| `04-sauvegarde.spec.ts` | Export JSON complet (`app`, `formatVersion: 1`, `schemaVersion: 2`, 10 produits, 5 ventes, 3 clients, 1 utilisateur, table `suppliers`, mot de passe haché) ; ajout d'un produit éphémère via l'assistant ; restauration avec double confirmation ; retour à `/#/login` ; reconnexion ; **déverrouillage de la Gestion** ; produit éphémère disparu ; trace « Sauvegarde restaurée ». Second test : fichier invalide refusé sans toucher aux données. |
| `05-import-csv.spec.ts` | Import CSV (2 créations, 1 ligne en erreur « Ligne 4 ») ; 10 → 12 produits actifs ; stock importé visible en caisse. |
| `06-pwa-installabilite.spec.ts` | Manifeste valide ; icônes PNG servies aux bonnes dimensions ; cache Workbox précachant `index.html`, CSS et chunk `pdf-*.js` ; `installabilityErrors` vide ; `onbeforeinstallprompt` présent. |
| `07-responsive.spec.ts` | **375 × 812** : navigation inférieure (4 liens + « Plus »), vente via la feuille panier, modale de succès, reçu, puis contrôle de **9 routes dont `/#/fournisseurs`** ; **paysage 812 × 375** : cibles `.bottom-link`, `.icon-btn`, `.stepper-btn`, `.segmented-btn` ≥ 44 px ; **sombre + mouvement réduit**. |
| `08-montants.spec.ts` | Bouton « Masquer les montants » (`aria-pressed`) : montants masqués au format `•••• F CFA` sur tableau de bord, produits, ventes, clients, caisse (tuiles, panier, paiement, succès), graphique ; **reçus lisibles avec montants réels** ; état persistant après déconnexion/reconnexion ; en caisse masquée, encaissement bloqué tant que le montant n'est pas saisi ou « Exact » cliqué. Second test mobile 375 px en ligne et hors ligne, sans débordement. |
| `09-gestion.spec.ts` | **Verrou de la Gestion** : verrouillée par défaut à l'ouverture (bouton « Verrouiller la Gestion » absent), les 5 pages (Produits, Stock, Ventes, Clients, Fournisseurs) affichent « Gestion verrouillée » ; mauvais mot de passe → « Mot de passe incorrect. », champ vidé, page toujours verrouillée ; bon mot de passe → page demandée affichée et bouton « Verrouiller la Gestion » visible ; clic sur « Verrouiller la Gestion » → toast + page reverrouillée ; rechargement → reverrouillée ; déconnexion/reconnexion → reverrouillée ; tableau de bord et caisse non verrouillés ; aucune erreur console. Second test mobile 375 px : écran de verrouillage et bouton de 44 px sans débordement. |
| `10-produit-assistant.spec.ts` | **Carnet de fournisseurs + assistant produit** : création d'une fiche fournisseur complète (contact, téléphone, e-mail, adresse, notes) ; assistant à 3 étapes cliquables (`aria-current="step"`), navigation Précédent / Suivant, valeurs conservées ; SKU `REF-XXXXXX` et code-barres `200…` générés au hasard puis **régénérés différemment** ; sélection du fournisseur ; aperçu à la caisse ; création ; le fournisseur affiche « 1 produit » et sa fiche liste le produit fourni avec lien vers la fiche produit (fournisseur présélectionné) ; export CSV `fournisseurs-*.csv` ; archivage avec confirmation puis onglet Archivés. Second test : produit à déclinaisons, codes aléatoires distincts par déclinaison, libellé manquant refusé avec message clair, création de 2 lignes. Troisième test mobile 375 px : assistant (3 étapes) et carnet fournisseurs sans débordement. |
| `11-recuperation.spec.ts` | **Clé de secours administrateur** : écran « Conservez cette clé » après « Créer mon espace » (format `SF-…`, bouton Continuer désactivé sans acquittement, copie presse-papiers vérifiée, fichier `stockfacile-cle-secours.txt` téléchargé et relu, capture) ; carte Utilisateurs « Clé de secours définie » ; lien « Mot de passe oublié ? » → `/#/recuperation` ; mauvaise clé → message générique ; bonne clé saisie en minuscules avec espaces et sans préfixe → retour connexion avec notice, ancien mot de passe refusé, nouveau accepté, audit (créée, échec, récupéré). Second test : récupération depuis une session ouverte (déconnexion), régénération avec mauvais mot de passe refusé puis bon mot de passe, nouvelle clé ≠ ancienne, acquittement obligatoire, ancienne clé refusée et nouvelle clé acceptée, audit. Troisième test : sauvegarde exportée sans `recoveryKeyHash` puis restaurée → récupération affiche « Aucune clé de secours définie » et bouton désactivé, carte « Générer une clé », nouvelle clé fonctionnelle. Quatrième test mobile 375 px : écran de clé, connexion, récupération, carte Utilisateurs, modales de régénération et d'affichage de la nouvelle clé, sans débordement. Cinquième test : thème sombre (écran de clé et récupération). |
| `12-pages-sous-chemin.spec.ts` | **Déploiement GitHub Pages sous `/gestion-de-stock/`** : serveur de test qui ne sert que le sous-chemin ; HTML relatif, CSP présente et sans violation ; configuration complète et badge « Version d'essai » ; manifeste résolu sous `/gestion-de-stock/manifest.webmanifest` ; service worker `scope` et `scriptURL` limités à `/gestion-de-stock/` ; précache de `index.html`, des bundles et du module PDF sous le sous-chemin ; rechargement hors ligne puis navigation `#/caisse` hors ligne ; aucune erreur CSP ni JavaScript. |
| `13-editions.spec.ts` | **Édition d'essai et page Premium** : badge « Version d'essai » visible dans la barre supérieure (nom accessible complet, libellé court « Essai » à 375 px) ; lien « Premium » dans Administration → `/#/premium` ; titre « StockFacile Premium », quatre fonctions prévues (synchronisation multi-appareils, rapports avancés, sauvegarde cloud, multi-boutiques) et mention « Vos données restent stockées localement sur cet appareil. » ; aucun débordement à 375 px ; thème sombre respecté ; aucune erreur console. Captures `desktop-essai-premium.png`, `mobile-375-premium.png`, `sombre-premium.png`. |

### 2.3 Installabilité PWA (sortie réelle, passe MVP)

```
{
  "installabilityErrors": [],
  "manifestUrl": "http://localhost:4173/manifest.webmanifest",
  "manifestErrors": [],
  "parsed": { "scope": "http://localhost:4173/" }
}
```

Le parcours `06-pwa-installabilite.spec.ts` repasse vert après le lot 6 (précache complet, module PDF
toujours précaché).

### 2.4 Build et précache

- `dist/` : build Essai en 2,81 s, CSS `index-*.css` 72,25 Ko, JS principal `index-*.js` 287,23 Ko
  (gzip 74,68 Ko), `pdf-*.js` 387,43 Ko **chargé à la demande** et précaché.
- Précache Workbox : **23 entrées, 1 496,82 Kio** (`dist/sw.js`, `dist/workbox-9c191d2f.js` générés).
- Build Premium (`npm run build:premium`) : 23 entrées, 1 496,46 Kio ; le bundle `index-*.js` contient
  « Version Premium » et plus « Version d'essai » ; `dist/` est ensuite reconstruit en Essai pour les E2E.

## 3. Contrôles visuels et accessibilité

### 3.1 Contraste (mesuré dans Chrome sur les couleurs calculées — passe MVP)

| Élément | Clair | Sombre |
| --- | --- | --- |
| Sur-titre de page (`.page-kicker`) | 8,43:1 | 8,71:1 |
| Sous-titre (`.page-sub`) | 7,84:1 | 10,43:1 |
| Libellé KPI (`.kpi-label`) | 8,62:1 | 9,49:1 |
| Valeur KPI (`.kpi-value`) | 17,49:1 | 14,81:1 |
| En-tête de tableau (`.table th`) | 7,44:1 | 8,55:1 |
| Cellule de tableau (`.table td`) | 17,49:1 | 14,81:1 |
| Nom de tuile produit (`.tile-name`) | 17,49:1 | 14,81:1 |
| Prix de tuile (`.tile-price`) | 9,27:1 | 7,92:1 |
| Pastille de stock (`.local-pill`) | 7,98:1 | 9,76:1 |
| Badge rupture (`.badge-danger`) | 6,89:1 | 8,91:1 |
| Badge stock bas (`.badge-warn`) | 6,77:1 | 9,52:1 |

Tous les textes mesurés dépassent 4,5:1 dans les deux thèmes. Les écrans ajoutés aux lots 6 et 7 (écran de
verrouillage, assistant produit, fournisseurs, écran de clé de secours, récupération, carte Utilisateurs)
n'introduisent aucune couleur en dur : ils réutilisent les jetons existants (`--surface`, `--surface-2`,
`--brand`, `--brand-soft`, `--brand-ink`, `--ink-2`, `--line`, `--line-strong`, `--warn-bg`, `--warn-ink`,
`--shadow-md`), y compris en thème sombre (captures `sombre-desktop-1440-*.png`).

### 3.2 Autres points vérifiés

- **Cibles tactiles** : `min-height: 44px` / `min-width: 44px` sur boutons, champs, liens de navigation,
  pas-à-pas ; vérifié par test E2E (bouton « Verrouiller la Gestion » : largeur et hauteur ≥ 44 px à
  375 px) et sur mobile en paysage.
- **Assistant produit** : étapes `.wizard-step` de 52 px de haut (68 px en mobile ≤ 600 px), boutons de
  régénération de 44 × 44 px, barre d'actions collante au-dessus de la navigation basse (mesurée à 375 px :
  barre y = 592–720 px, navigation basse y = 747–812 px, bouton « Créer le produit » entièrement visible),
  bouton d'enregistrement visible aux 3 étapes.
- **Zones sûres** : `env(safe-area-inset-top)` sur la barre supérieure et `env(safe-area-inset-bottom)`
  sur la navigation basse, la barre de panier, la barre d'actions de l'assistant et les feuilles modales.
- **Barre supérieure mobile** : à 375 px, la pastille « Données locales » devient une icône seule (icône
  `database`, nom accessible conservé), la pastille hors ligne affiche un libellé court « Hors ligne » et
  le badge d'essai affiche « Essai » (nom accessible « Version d'essai ») ; le nom de l'entreprise reste
  lisible au lieu d'être réduit à une initiale.
- **Focus** : anneau `:focus-visible` global ; lien d'évitement ; piège de focus et fermeture par Échap
  dans les modales ; focus automatique dans le champ de déverrouillage et le champ nom du fournisseur.
- **Clavier** : dans l'assistant produit, la touche Entrée passe à l'étape suivante (et enregistre sur la
  dernière étape) ; le bouton « Créer le produit » / « Enregistrer les modifications » enregistre depuis
  n'importe quelle étape et signale un prix manquant en ramenant à l'étape « Prix, stock, codes ».
- **Icônes** : SVG maison, toutes décoratives (`aria-hidden="true"`), le sens porté par le texte ou
  `aria-label` (nouvelle icône `truck` pour Fournisseurs).
- **Annonces** : toasts dans une région `aria-live="polite"` ; erreurs de formulaire reliées aux champs ;
  `aria-current="step"` sur l'étape courante ; `aria-pressed` sur le bouton des montants.
- **Mouvement réduit** : `@media (prefers-reduced-motion: reduce)` neutralise transitions et animations ;
  vérifié par calcul du navigateur (durées ≤ 0,001 s).
- **Débordement horizontal** : 0 débordement sur les routes contrôlées à 375 px (E2E 07, 08, 09, 10, 11,
  12, 13) ; les tableaux défilent dans `.table-wrap`.
- **Clé de secours (lot 7)** : clé affichée en `code` monospace avec `overflow-wrap: anywhere` (mesurée à
  375 px : largeur ≤ 343 px) ; boutons Copier / Télécharger de 44 px minimum, empilés sous 420 px ; case
  d'acquittement de 20 px dans une carte cliquable de 14 px de marge ; lien « Mot de passe oublié ? »
  (cible 44 px) ; carte Utilisateurs avec badge texte + couleur ; erreur reliée par `role="alert"` ;
  notice de succès en `role="status"`.
- **Captures inspectées** : 60 images dans `docs/reports/captures/` (bureau 1440 px clair et sombre,
  mobile 375 px, mobile paysage, reçu, page de configuration, captures des lots 6 et 7 : assistant produit
  étapes 1–3, fournisseurs, fiche fournisseur, verrou de la Gestion, écran de clé de secours, page de
  récupération, carte Utilisateurs, modales de régénération et de nouvelle clé, notice de connexion,
  thème sombre ; captures de l'édition d'essai : page Premium bureau, mobile et sombre). Les captures
  existantes régénérées par les E2E affichent le badge « Version d'essai ».

## 4. Anomalies détectées puis corrigées pendant la vérification

| Anomalie | Cause | Correction | Preuve |
| --- | --- | --- | --- |
| Ventes de démonstration datées dans le futur (KPI « Ventes du jour » et graphique faussés) | `seed.ts` datait les ventes du jour de `now + 1 h` et `now + 2 h` | Pas de temps calculé à partir de `now` et de minuit | `tests/unit/seed.test.ts` : 3 échecs avant, 3 succès après |
| Débordement horizontal à 375 px (largeur document 382 px) | Nom d'entreprise non tronqué | `flex: 1 1 0; min-width: 0; text-overflow: ellipsis` | E2E 07 mobile 375 px |
| Tableaux élargissant le document à 705 px sur mobile | `.sr-only` en position absolue dans `.table-wrap` sans position de référence | `position: relative` sur `.table-wrap` | E2E 07 |
| Bloc d'information du tableau de bord avec fond bleu parasite | Sélecteur `.alert` non porté par ton | Règles `.alert.alert-error/info/warn` | Capture `desktop-tableau-de-bord.png` |
| Numéros de reçu et SKU coupés sur deux lignes | `white-space` non forcé sur `.table .mono` | `white-space: nowrap` | Captures produits |
| Boutons de mode de paiement débordant | `.segmented` sans retour à la ligne | `flex-wrap` + `flex: 1 1 72px` | Captures caisse |
| Panier bureau coupé en bas sur écran 900 px | Panneau non défilant | `.pos-aside` collant + défilement interne | Captures caisse bureau |
| Test d'installabilité en échec (`in-incognito`) | Contextes Playwright incognito | Contexte persistant Chrome pour le CDP | `06-pwa-installabilite.spec.ts` |
| **Lot 6 — nom d'entreprise réduit à « I. » à 375 px** | Le bouton « Verrouiller la Gestion » ajouté à la barre supérieure, à côté de la pastille « Données locales » et des boutons œil / déconnexion | En mobile ≤ 600 px : pastille en ligne en icône seule (icône `database`), libellé court « Hors ligne » hors ligne, espacements réduits ≤ 380 px | Captures `mobile-375-produit-etape2.png`, `mobile-375-fournisseurs.png`, `mobile-375-tableau-de-bord.png` |
| **Lot 6 — deux cadenas côte à côte dans la barre supérieure** | La pastille « Données locales » utilisait l'icône `lock`, comme le bouton « Verrouiller la Gestion » | Pastille en ligne passée sur l'icône `database` | Captures `desktop-*.png` du lot 6 |
| **Lot 6 — fiche fournisseur : prix, stock et bouton sur une seule ligne** | `.history-side` en ligne | `.supplier-product-side` en colonne alignée à droite | Capture `desktop-fournisseur-fiche.png` |
| **Lot 6 — Entrée dans un champ de l'assistant déclenchait l'enregistrement immédiat** | Le bouton d'enregistrement était le bouton `submit` du formulaire | Bouton d'enregistrement `type="button"` ; `onSubmit` fait avancer d'étape (ou enregistre à l'étape 3) ; validation du prix avec retour à l'étape 2 | `10-produit-assistant.spec.ts`, test manuel des captures |
| **Lot 6 — test de déclinaisons en collision avec un produit de démo** | Le produit de démo « Affiche couleur A2/A3/A4 » existe déjà | Le test crée « Affiche promo » | `10-produit-assistant.spec.ts` : 3 tests verts |
| **Lot 6 — parcours existants bloqués par le verrou de la Gestion** | La Gestion est désormais verrouillée par défaut et après rechargement/reconnexion | Helper `unlockGestion` + option `unlock` dans `completeSetup` ; déverrouillage explicite dans les parcours hors ligne, sauvegarde, montants | `npm run test:e2e` : 17 parcours verts |
| **Lot 7 — première génération de clé : la modale changeait de titre en cours de route** | Après « Générer la clé », le rafraîchissement des paramètres passait `hasKey` à vrai et la modale affichait « Nouvelle clé de secours » avec le libellé « J’ai enregistré la nouvelle clé » | État d’origine figé à l’ouverture (`hadKey`) pour le titre, la description, les boutons et le toast ; la carte se met à jour derrière | E2E `11-recuperation` (3e test) : échec avant, succès après |
| **Lot 7 — paramètres périmés après restauration puis reconnexion** | `login` de `AppContext` ne rechargeait pas `settings` : la carte et la page de récupération pouvaient refléter l’ancienne clé après restauration sans rechargement de page | `login` recharge `getSettings()` avant `completeAuth` | E2E `11-recuperation` (3e test : sauvegarde sans clé) |
| **Lot 7 — captures mobile avec lien d’évitement focus et notifications** | `scrollIntoViewIfNeeded` laissait le focus et le défilement en bas de page ; les toasts recouvraient la carte | Attente de disparition des toasts, `blur()` + retour en haut avant capture pleine page ; captures de modales recadrées sur l’acquittement | Captures `mobile-375-utilisateurs-cle-secours.png`, `mobile-375-nouvelle-cle-modale.png` |
| **Lot 7 — tests E2E : course entre déconnexion et navigation** | `signOut` est asynchrone (journalisation puis `endSession`) ; un `goto` immédiat vers `/#/recuperation` pouvait être écrasé par le `navigate('/login')` de la déconnexion | Attendre l’URL `/#/login` puis cliquer sur le lien « Mot de passe oublié ? » | E2E `11-recuperation` : 5 tests verts |

## 5. Limites et points non couverts

- **Navigateurs** : parcours exécutés sur Chrome uniquement ; Safari, Firefox et appareils physiques
  (Android/iOS) non testés. Les API utilisées (IndexedDB, service worker, `navigator.storage.persist`)
  sont standard, mais le rendu et l'installation iOS ne sont pas prouvés ici.
- **Lecteur d'écran** : non testé avec NVDA/VoiceOver ; les rôles, noms accessibles et le piège de focus
  sont vérifiés par les sélecteurs ARIA de Playwright, pas par une session lecteur d'écran.
- **Impression papier** : le bouton « Imprimer » appelle `window.print()` et la feuille d'impression 80 mm
  est définie dans `src/styles/print.css`, mais aucun test n'automatise la boîte de dialogue d'impression.
- **Purge réelle du stockage** : non simulée ; la sauvegarde/restauration et `storage.persist()` sont
  testées, pas un effacement par le navigateur.
- **Performance** : pas de mesure Lighthouse chiffrée ; le bundle est léger et le PDF est différé.
- **Rapports avancés** : exports par période et statistiques d'équipe non inclus dans le MVP.
- **Synchronisation multi-appareils** : hors périmètre (chaque appareil a sa base locale ; transfert par
  sauvegarde JSON).
- **Fonctions Premium** : synchronisation multi-appareils, rapports avancés, sauvegarde cloud et
  multi-boutiques sont présentés sur `/#/premium` comme « Bientôt disponible » et ne sont pas implémentés ;
  le build `VITE_EDITION=premium` ne fait pour l'instant que masquer le badge d'essai et changer le
  libellé. Le travail correspondant est planifié sur la branche locale `premium`.
- **Mode développement** : les parcours E2E tournent sur le build de production (`npm run preview`) ;
  `npm run dev` n'a pas été couvert par les tests automatisés.
- **Verrou de la Gestion** : il protège l'accès à l'interface sur l'appareil, pas le contenu d'IndexedDB
  pour quelqu'un qui aurait un accès développeur au navigateur. La récupération d'un mot de passe
  administrateur oublié passe par la clé de secours (`/#/recuperation`), un autre administrateur ou une
  sauvegarde restaurée.
- **Récupération — limite des installations existantes** : une base créée avant le lot 7 n'a pas de
  `recoveryKeyHash` (« Aucune clé de secours définie ») ; un administrateur connecté doit générer la clé
  depuis Utilisateurs. Si l'unique administrateur d'une telle installation est déjà bloqué et n'a pas de
  sauvegarde, aucun mécanisme de l'application ne permet de récupérer l'accès sans effacer les données de
  l'appareil ; aucun script de réinitialisation hors application n'a été ajouté. La clé est réutilisable
  jusqu'à sa régénération ; qui détient la clé et l'identifiant d'un administrateur actif peut changer son
  mot de passe, d'où la consigne de la conserver hors de l'appareil.
- **Hachage de la clé de secours** : la clé n'est jamais stockée ni exportée en clair (seul
  `settings.recoveryKeyHash`, PBKDF2-SHA256 150 000 itérations, est enregistré et sauvegardé) ; comme pour
  les mots de passe, la force de la clé repose sur 100 bits aléatoires et sur le PBKDF2, pas sur une
  protection matérielle du navigateur.
- **Fournisseurs** : le lien produit → fournisseur est un champ unique par produit (commun aux
  déclinaisons) ; il n'y a ni commande d'achat, ni historique d'achats par fournisseur.
- **Codes aléatoires** : le code-barres généré est un EAN-13 de plage interne `200` (usage interne, pas
  un code GS1 commercial) ; l'utilisateur peut saisir son propre code s'il en possède un.

## 6. Checklist pré-livraison UI (`references/pro-rules.md`)

- [x] Recherches ciblées effectuées pendant la conception (`ui-ux-pro-max`, contrastes, cibles tactiles,
      mode hors ligne).
- [x] `quick-reference.md` §1–§3 relu en passe finale.
- [x] Testé à 375 px et en paysage (812 × 375).
- [x] Comportement vérifié avec mouvement réduit ; zoom texte non testé séparément (mise en page en
      unités relatives `rem`).
- [x] Contraste du thème sombre mesuré indépendamment (minimum 7,92:1 sur les textes mesurés).
- [x] Cibles tactiles ≥ 44 px vérifiées par test ; zones sûres `env(safe-area-inset-*)` en place.
- [x] Aucun emoji utilisé comme icône ; icônes SVG cohérentes.
- [x] Jetons de thème sémantiques (`--bg`, `--surface`, `--ink`, `--brand`, `--accent`…), pas de couleur
      codée en dur par écran.
- [x] États pressés et désactivés visibles sans décalage de mise en page ; `disabled` natif.
- [x] Ordre de focus conforme à l'ordre visuel ; libellés explicites ; modales piégées.
- [x] Textes primaires et secondaires ≥ 4,5:1 dans les deux thèmes.
- [x] Bordures et séparateurs visibles dans les deux thèmes (`--line`, `--line-strong`).
- [x] Voile de modale et lisibilité vérifiés sur les captures (clair et sombre).
- [x] Contenu non masqué par les barres fixes (marge basse sous la navigation mobile et la barre panier ;
      barre d'actions de l'assistant mesurée au-dessus de la navigation basse à 375 px).
- [x] Icônes décoratives masquées aux technologies d'assistance ; contrôles icône seule nommés
      (`aria-label`).
- [x] Champs reliés à un libellé, aide et erreurs affichées ; couleur jamais seule (badges texte +
      couleur).
- [ ] Session lecteur d'écran réelle non réalisée (limite ci-dessus).

## 7. Captures

Dossier `docs/reports/captures/` (60 images) :

- Bureau 1440 px, thème clair (MVP) : `desktop-setup.png`, `desktop-tableau-de-bord.png`,
  `desktop-caisse.png`, `desktop-caisse-panier.png`, `desktop-produits.png`, `desktop-stock.png`,
  `desktop-ventes.png`, `desktop-recu.png`, `desktop-clients.png`, `desktop-utilisateurs.png`,
  `desktop-audit.png`, `desktop-donnees.png`, `desktop-parametres.png`.
- Bureau 1440 px, thème clair (lot 6) : `desktop-gestion-verrouillee.png`, `desktop-produit-etape1.png`,
  `desktop-produit-etape2.png`, `desktop-produit-etape3.png`, `desktop-produit-edition-fournisseur.png`,
  `desktop-fournisseurs-vide.png`, `desktop-fournisseur-modale.png`, `desktop-fournisseurs.png`,
  `desktop-fournisseur-fiche.png`.
- Bureau 1440 px, thème sombre : `sombre-desktop-1440-tableau-de-bord.png`,
  `sombre-desktop-1440-caisse.png`, `sombre-desktop-1440-produits.png`,
  `sombre-desktop-1440-produit-etape2.png`, `sombre-desktop-1440-fournisseurs.png`.
- Mobile 375 × 812 : `mobile-375-tableau-de-bord.png`, `mobile-375-caisse.png`,
  `mobile-375-panier.png`, `mobile-375-panier-paiement.png`, `mobile-375-vente-ok.png`,
  `mobile-375-plus.png`, `mobile-375-recu.png`, `mobile-375-gestion-verrouillee.png`,
  `mobile-375-produits-verrouiller.png`, `mobile-375-produit-etape2.png`,
  `mobile-375-produit-etape2-full.png`, `mobile-375-produit-etape3.png`,
  `mobile-375-fournisseurs.png`.
- Mobile paysage 812 × 375 : `mobile-paysage-caisse.png`.
- Thème sombre 1280 px : `sombre-caisse.png`, `sombre-tableau-de-bord.png`.
- Bureau 1440 px, thème clair (lot 7) : `desktop-cle-secours-setup.png`, `desktop-recuperation.png`,
  `desktop-connexion-mot-de-passe-reinitialise.png`, `desktop-utilisateurs-cle-secours.png`,
  `desktop-regenerer-cle-secours.png`.
- Bureau 1440 px, thème sombre (lot 7) : `sombre-desktop-1440-cle-secours.png`,
  `sombre-desktop-1440-recuperation.png`.
- Mobile 375 × 812 (lot 7) : `mobile-375-cle-secours-setup.png`, `mobile-375-connexion.png`,
  `mobile-375-recuperation.png`, `mobile-375-utilisateurs-cle-secours.png`,
  `mobile-375-regenerer-cle-modale.png`, `mobile-375-nouvelle-cle-modale.png`.
- Édition d'essai et page Premium : `desktop-essai-premium.png`, `mobile-375-premium.png`,
  `sombre-premium.png`.

Les captures `09-gestion`, `10-produit-assistant`, `11-recuperation` et `13-editions` sont produites par
les tests E2E correspondants ; les autres captures mobiles, paysage et sombres par `07-responsive` et
`08-montants`. Les
captures bureau (claires et sombres), `mobile-375-fournisseurs.png` et `mobile-375-produit-etape2-full.png`
proviennent d'une passe Playwright ad hoc sur `http://localhost:4173` (build de production).

## 8. Audit des dépendances (passe du 28 décembre 2026)

`npm install` signalait 4 vulnérabilités modérées, toutes dans la chaîne d'outillage de build
`vite-plugin-pwa` → `workbox-build` → `glob@11.1.0` → `minimatch@10.2.6` (aucun paquet livré au
navigateur). `npm audit fix --force` proposait de rétrograder `vite-plugin-pwa`, ce qui est un changement
cassant.

Correction retenue : override ciblé dans `package.json` (`"workbox-build": { "glob": "^14.0.9" }`), ce
qui résout `glob@14.0.9` et `minimatch@11.0.28` sans toucher aux dépendances directes.

- `npm audit` : **0 vulnérabilité** (avant : 4 modérées ; revérifié après le lot 6 : 0 vulnérabilité).
- Les scripts d'installation tiers sont approuvés et épinglés dans `allowScripts` (`esbuild@0.28.2`,
  `fsevents@2.3.3`, `core-js@3.52.0`) ; `npm install` ne produit plus d'avertissement.
- Non-régression vérifiée après le changement : `npm test` 14 fichiers / 114 tests, build 2,93 s,
  précache 23 entrées (1 444,38 Kio), `npm run test:e2e` 10 parcours passés. `npm run typecheck` propre.

## 9. Lot 6 — synthèse des preuves

| Demande | Livré | Preuves |
| --- | --- | --- |
| Navigation plus facile, surtout la création de produit | Assistant 3 étapes cliquables (Infos → Prix, stock, codes → Photo et aperçu), Précédent / Suivant, enregistrement toujours visible, barre d'actions collante au-dessus de la navigation mobile, Entrée = étape suivante ; menu latéral avec Fournisseurs | `src/pages/ProductFormPage.tsx`, `src/styles/management.css` ; E2E `01-parcours`, `10-produit-assistant` ; captures `desktop-produit-etape1/2/3.png`, `mobile-375-produit-etape2.png` |
| SKU / Référence et code-barres aléatoires | `src/lib/codes.ts` : SKU `REF-` + 6 caractères sans I/O/0/1, EAN-13 interne `200` + clé, `crypto.getRandomValues`, unicité face à la base et aux déclinaisons, boutons « Régénérer » | `tests/unit/codes.test.ts` ; E2E `01-parcours`, `10-produit-assistant` (format, différence après régénération, codes distincts entre déclinaisons) |
| Carnet de fournisseurs | Page `/#/fournisseurs` (Actifs / Archivés, recherche, création/édition, fiche avec produits fournis et lien vers la fiche produit, archivage/réactivation, export CSV), champ Fournisseur dans la fiche produit, audit, sauvegarde JSON schéma 2 | `tests/unit/suppliers.test.ts` (9 tests), `tests/unit/backup.test.ts`, E2E `10-produit-assistant` (parcours complet), captures `desktop-fournisseurs*.png` |
| Protéger la Gestion | Verrou par défaut sur Produits, Stock, Ventes, Clients, Fournisseurs ; mot de passe administrateur vérifié en base et journalisé ; bouton « Verrouiller la Gestion » ; reverrouillage au rechargement, à la déconnexion et à la reconnexion ; caissier toujours limité à la caisse et à ses ventes | `tests/unit/auth.test.ts` (`verifyAdminPassword`), E2E `09-gestion` (2 tests), adaptations `02-hors-ligne`, `03-roles`, `04-sauvegarde`, `08-montants` ; captures `desktop-gestion-verrouillee.png`, `mobile-375-gestion-verrouillee.png`, `mobile-375-produits-verrouiller.png` |

## 10. Lot 7 — synthèse des preuves

| Demande | Livré | Preuves |
| --- | --- | --- |
| Réinitialiser un mot de passe administrateur oublié | Clé de secours unique `SF-XXXX-XXXX-XXXX-XXXX-XXXX` (100 bits, sans I/O/0/1), hachage PBKDF2 dans `settings.recoveryKeyHash` (champ optionnel, pas de nouvelle table, schéma Dexie 2 inchangé), affichage unique à la configuration (copie, `.txt`, acquittement obligatoire), page `/#/recuperation` depuis le lien « Mot de passe oublié ? » (admin actif seul, message générique, audit succès/échec, déconnexion d’une session ouverte, notice de retour) | `src/lib/recovery.ts`, `src/services/auth.ts` (`setupApp`, `recoverAdminPassword`), `src/pages/RecoveryPage.tsx`, `src/components/RecoveryKeyReveal.tsx`, `src/pages/SetupPage.tsx` ; `tests/unit/recovery.test.ts` (21 tests) ; E2E `11-recuperation` (tests 1, 2, 4, 5) ; captures `desktop-cle-secours-setup.png`, `desktop-recuperation.png`, `mobile-375-recuperation.png`, `sombre-desktop-1440-*.png` |
| Gérer la clé côté administrateur | Carte « Clé de secours administrateur » dans Utilisateurs (statut défini / « Aucune clé de secours définie »), boutons « Générer » / « Régénérer la clé » avec mot de passe actuel exigé, affichage unique de la nouvelle clé, ancienne immédiatement invalidée, audit `recovery_key_regenerated` / `recovery_key_regeneration_failed` | `src/pages/UsersPage.tsx` (`RecoveryKeyModal`), `regenerateRecoveryKey` ; tests unitaires (3 tests de régénération) ; E2E `11-recuperation` (tests 2 et 3) ; captures `desktop-utilisateurs-cle-secours.png`, `desktop-regenerer-cle-secours.png`, `mobile-375-utilisateurs-cle-secours.png`, `mobile-375-nouvelle-cle-modale.png` |
| Audit, sauvegarde et rétrocompatibilité | Libellés français `recovery_key_created`, `recovery_key_regenerated`, `recovery_key_regeneration_failed`, `password_recovered`, `password_recovery_failed` ; sauvegarde JSON : hachage exporté/restauré, clé en clair jamais exportée, anciennes sauvegardes sans champ acceptées | `src/services/audit.ts`, `src/services/backup.ts` ; `tests/unit/recovery.test.ts` (5 tests sauvegarde/restauration) ; E2E `11-recuperation` (test 3 : sauvegarde sans clé restaurée) |
| Récupération depuis la connexion | Lien « Mot de passe oublié ? » sur `/#/login`, page `/#/recuperation` accessible sans session (et depuis une session ouverte : déconnexion puis notice), message clair lorsqu’aucune clé n’est définie | `src/pages/LoginPage.tsx`, `src/App.tsx`, `src/styles/shell.css`, `src/styles/pages.css` ; E2E `11-recuperation` (tous les tests) |

**Verdict** : les 159 tests unitaires (17 fichiers) et les 24 parcours E2E passent sur le build de
production final ; le typage TypeScript est propre (`npm run typecheck`, 0 erreur), `npm audit` ne signale
aucune vulnérabilité. Limite principale du lot 7 : une installation antérieure sans clé de secours et sans
administrateur connecté ni sauvegarde n’est pas récupérable depuis l’application.

## 11. Préparation du déploiement GitHub

Le workflow CI/CD, la Content-Security-Policy de production et le test de déploiement sous un sous-chemin
GitHub Pages sont décrits et prouvés dans `docs/reports/2026-12-28-deploiement-github.md`. Dernière
passe : `npm run typecheck` 0 erreur, `npm test` 17 fichiers / 159 tests, `npm run build` 23 entrées
(1 496,82 Kio), `npm run test:e2e` 24 parcours passés, `actionlint` 1.7.12 sans erreur, `npm audit`
0 vulnérabilité.

## 12. Édition d'essai et préparation Premium — synthèse des preuves

| Demande | Livré | Preuves |
| --- | --- | --- |
| Version d'essai complète et discrète | MVP complet sans fonction bridée ; badge « Version d'essai » dans la barre supérieure (libellé court « Essai » sous 600 px, nom accessible complet), masqué en build Premium | `src/config/edition.ts`, `src/components/AppShell.tsx`, `src/styles/shell.css` ; E2E `13-editions` (rouge avant implémentation : badge absent), E2E `12-pages-sous-chemin` ; captures `desktop-essai-premium.png`, `mobile-375-premium.png`, `sombre-premium.png` |
| Page des fonctions Premium | `/#/premium` réservée à l'administrateur via `AdminOnly`, entrée « Premium » dans Administration ; quatre fonctions prévues (synchronisation multi-appareils, rapports avancés, sauvegarde cloud, multi-boutiques) marquées « Bientôt disponible » ; mention « Vos données restent stockées localement sur cet appareil. » ; caissier redirigé et sans lien | `src/pages/PremiumPage.tsx`, `src/App.tsx`, `src/styles/pages.css` ; E2E `13-editions`, E2E `03-roles` (lien masqué et route `/premium` redirigée) |
| Édition centralisée et build Premium | `VITE_EDITION` (`trial` par défaut, `premium`), `IS_TRIAL`, `IS_PREMIUM`, `EDITION_LABEL`, `PREMIUM_FEATURES` ; script `build:premium` ; aucun changement de schéma IndexedDB | `src/config/edition.ts`, `package.json` ; `npm run build:premium` réussi (bundle avec « Version Premium », sans « Version d'essai ») |
| Sous-chemin réel et documentation | Test E2E aligné sur `/gestion-de-stock/` ; README avec le dépôt `vpteste/gestion-de-stock` et l'URL `https://vpteste.github.io/gestion-de-stock/` ; spécification et backlog Premium ; branche locale `premium` non poussée | `tests/e2e/12-pages-sous-chemin.spec.ts`, `README.md`, `docs/specs/2026-12-28-stockfacile-editions.md`, `docs/plans/2026-12-28-edition-premium.md`, `docs/reports/2026-12-28-deploiement-github.md` |

**Verdict éditions** : la version d'essai est complète et publiable ; les fonctions Premium sont
présentées mais pas encore implémentées, conformément au backlog.
