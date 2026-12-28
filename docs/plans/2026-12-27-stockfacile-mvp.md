# StockFacile MVP — plan de mise en œuvre

> Exécution : session principale, en TDD par lots (tests rouges → implémentation → vert → refactor).
> Chaque lot laisse une preuve exécutable (test, build ou parcours E2E).

**Goal:** livrer une PWA de caisse et de stock, utilisable hors ligne, couvrant le brief MVP.

**Architecture:** React + Vite + Dexie (IndexedDB). Logique métier dans des services transactionnels testés
sous Vitest ; interface responsive en CSS natif ; service worker Workbox pour l'app shell.

**Tech Stack:** React 19, TypeScript 5.9, Vite 7, Dexie 4, vite-plugin-pwa, jsPDF (chargé à la demande),
Vitest 4, fake-indexeddb, Playwright.

---

## Lot 0 — Socle

- [x] `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`
- [x] Spécification `docs/specs/2026-12-27-stockfacile-design.md`

## Lot 1 — Utilitaires purs (tests d'abord)

- [x] Tests `money`, `fuzzy`, `csv`, `password`, `dates`, `dashboard`.
- [x] Implémentations correspondantes dans `src/lib/`.
- [x] Preuve : `npm test` vert.

## Lot 2 — Base et services métier (tests d'abord)

- [x] Tests `auth`, `products`, `stock`, `sales`, `customers`, `users`, `settings`, `backup`.
- [x] Schéma Dexie version 1 + réinitialisation de test.
- [x] Services transactionnels avec contrôle de rôle en base.
- [x] Seed de démonstration (produits, déclinaisons, clients, ventes sur 2 jours).
- [x] Preuve : `npm test` vert, y compris atomicité et permissions.

## Lot 3 — Interface

- [x] Etat applicatif : session, paramètres, toasts, confirmation, thème dynamique.
- [x] Coquille responsive : barre latérale, barre supérieure, navigation basse mobile.
- [x] Configuration initiale, connexion.
- [x] Tableau de bord : KPI, graphique 7 jours, stock bas, ventes récentes, rappel sauvegarde.
- [x] Caisse : recherche fuzzy, code-barres, grille, panier, quantités, remises ligne/globale, client,
      paiement, monnaie, alerte stock bas, modale de succès.
- [x] Reçu : page imprimable 80 mm + export PDF.
- [x] Produits : liste, filtres, formulaire avec déclinaisons et photo, import/export CSV.
- [x] Stock : réception, retour, casse, ajustement d'inventaire, historique filtrable.
- [x] Ventes : filtres, détail, reçu, export CSV.
- [x] Clients : CRUD, historique, points de fidélité, création rapide depuis la caisse.
- [x] Utilisateurs, journal d'audit, données & sauvegarde (JSON/CSV, persistance).
- [x] Paramètres : identité, logo, couleurs, devise, fidélité, mot de passe.

## Lot 4 — PWA et actifs

- [x] Icônes 192/512/maskable/apple-touch/favicon.
- [x] Manifeste + service worker précachant l'app shell et le module PDF.
- [x] `public/robots.txt`, `index.html` en français.

## Lot 5 — Vérification

- [x] `npm run typecheck`, `npm test`, `npm run build`.
- [x] E2E Playwright : configuration, vente hors ligne + reçu/PDF, rôles caissier, sauvegarde/restauration.
- [x] Contrôle installabilité PWA (manifeste, service worker, `Page.getInstallabilityErrors`).
- [x] Captures 1440/390 px inspectées, corrections visuelles.
- [x] Rapport `docs/reports/2026-12-27-verification-mvp.md` + README.

## Lot 6 — Retours utilisateur (masquage, fournisseurs, verrou, assistant produit)

- [x] Bouton masquer/révéler les montants (persistant, reçus lisibles, caisse protégée) + E2E `08-montants`.
- [x] `src/lib/codes.ts` : SKU `REF-XXXXXX` et EAN-13 interne aléatoires, unicité, `generateProductCodes`.
- [x] Dexie version 2 : table `suppliers`, index `products.supplierId` ; service `suppliers.ts` + audit.
- [x] Sauvegarde JSON schéma 2 (fournisseurs inclus, rétrocompatibilité schéma 1) + tests.
- [x] `verifyAdminPassword` (audit succès/échec) + tests.
- [x] AppContext : verrou Gestion en mémoire, verrouillé par défaut, réinitialisé à la connexion/déconnexion.
- [x] Garde `GestionOnly` / `SalesAccess`, écran « Gestion verrouillée », bouton « Verrouiller la Gestion ».
- [x] Page Fournisseurs (fiches, produits fournis, archivage, export CSV) + entrée de navigation.
- [x] Assistant produit 3 étapes, codes aléatoires et régénérables, sélecteur fournisseur, aperçu.
- [x] E2E `09-gestion` et `10-produit-assistant`, adaptation des parcours existants (déverrouillage).
- [x] Preuves : `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, captures.

## Lot 7 — Clé de secours administrateur

- [x] `src/lib/recovery.ts` : génération `SF-XXXX-XXXX-XXXX-XXXX-XXXX` (100 bits, alphabet sans I/O/0/1),
      normalisation tolérante (casse, espaces, tirets, préfixe facultatif), tests unitaires.
- [x] `Settings.recoveryKeyHash?` (hachage PBKDF2) ; `setupApp` renvoie la clé en clair une fois et
      journalise `recovery_key_created` ; validation de sauvegarde (champ optionnel, anciens fichiers
      acceptés).
- [x] `recoverAdminPassword` (admin actif uniquement, message générique, audit succès/échec,
      `RECOVERY_NOT_CONFIGURED` sans clé) + `regenerateRecoveryKey` (mot de passe actuel exigé, ancienne
      clé invalidée, audit).
- [x] Écran « Votre clé de secours » à la configuration (copie, téléchargement, acquittement) et page
      `/#/recuperation` reliée depuis la connexion.
- [x] Carte « Clé de secours administrateur » dans Utilisateurs (statut, génération/régénération, modale
      mot de passe, affichage unique).
- [x] E2E `11-recuperation` (récupération, régénération, mobile 375 px) et adaptation de
      `completeSetup`.
- [x] Docs (README, spec §8.5, rapport) et captures ; preuves : `npm run typecheck`, `npm test`,
      `npm run build`, `npm run test:e2e`.
