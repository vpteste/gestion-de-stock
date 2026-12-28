# StockFacile — spécification de conception (MVP)

Date : 2026-12-27
Statut : retenu pour le MVP (brief utilisateur détaillé, développement lancé à la demande explicite du client).

## 1. Objectif

StockFacile est une application web progressive (PWA) de gestion de stock et de caisse pour les petites
entreprises (imprimeries, quincailleries, boutiques). Elle fonctionne d'abord sur l'appareil : toutes les
lectures et écritures vont dans IndexedDB. Aucune fonctionnalité du MVP ne dépend du réseau après le premier
chargement.

Hors périmètre : comptabilité, CRM avancé, paiement en ligne, e-commerce, intelligence artificielle,
synchronisation multi-appareils. Le format de sauvegarde JSON et les identifiants UUID préparent une future
synchronisation sans l'implémenter.

## 2. Choix techniques

| Sujet | Choix | Raison |
| --- | --- | --- |
| Interface | React 19 + TypeScript + Vite 7 | Écosystème stable, build statique léger, typage strict. |
| Routage | React Router en mode `HashRouter` | Fonctionne hors ligne et sous n'importe quel sous-chemin statique. |
| Stockage | Dexie 4 sur IndexedDB, base `stockfacile` | Transactions ACID, requêtes indexées, migrations versionnées. |
| PWA | `vite-plugin-pwa` (Workbox `generateSW`) | Pré-cache complet de l'app shell, y compris le module PDF. |
| PDF | `jsPDF` chargé à la demande | Reçu 80 mm téléchargeable ; le reste de l'application reste léger. |
| Styles | CSS natif avec variables | Pas de framework CSS, thème personnalisable, bundle réduit. |
| Tests | Vitest + `fake-indexeddb`, Playwright (Chrome) | Logique métier testée sur une vraie IndexedDB simulée ; parcours réels hors ligne. |

Aucune police ni image distante n'est chargée au démarrage. Les photos produits et le logo sont stockés en
data URL dans IndexedDB après compression côté client.

## 3. Modèle de données (Dexie version 2)

- **Product** : `id`, `name`, `variantLabel?`, `groupId?`, `description`, `sku`, `barcode?`, `category?`,
  `supplierId?`, `unit`, `price`, `costPrice?`, `stock`, `minStock`, `image?`, `active`, `createdAt`,
  `updatedAt`. Une déclinaison vendable est une ligne Product. Les déclinaisons d'un même produit partagent
  `groupId`. L'index `supplierId` relie un produit à son fournisseur.
- **Supplier** (ajouté en version 2) : `id`, `name`, `contactName`, `phone`, `email`, `address`, `notes`,
  `active`, `createdAt`, `updatedAt`. Un fournisseur archivé n'est plus proposé pour de nouveaux produits ;
  les produits déjà liés conservent leur référence.
- **StockMovement** : `id`, `productId`, `productName`, `sku`, `type` (`reception`, `sale`, `return`,
  `damage`, `adjustment`), `quantity` signée, `stockBefore`, `stockAfter`, `reason`, `referenceId?`,
  `userId`, `userName`, `createdAt`.
- **Sale** : `id`, `receiptNumber`, `createdAt`, `userId`, `userName`, `customerId?`, `customerName?`,
  `items: SaleItem[]`, `subtotal`, `discountType`, `discountValue`, `discountAmount`, `total`,
  `paymentMethod`, `amountPaid`, `changeGiven`, `note?`, `pointsEarned`.
- **SaleItem** (objet valeur intégré à Sale) : `productId`, `name`, `variantLabel?`, `sku`, `unit`,
  `quantity`, `unitPrice`, `lineDiscountType`, `lineDiscountValue`, `lineDiscountAmount`, `lineTotal`.
- **Customer** : `id`, `name`, `phone?`, `email?`, `address?`, `notes?`, `loyaltyPoints`, `totalSpent`,
  `visitCount`, `lastVisitAt?`, `active`, `createdAt`, `updatedAt`.
- **User** : `id`, `name`, `username`, `role` (`admin` | `cashier`), `passwordHash` (PBKDF2-SHA256,
  150 000 itérations, sel aléatoire), `active`, `createdAt`, `updatedAt`.
- **Settings** (ligne unique `id: 'app'`) : identité de l'entreprise, logo, `primaryColor`, `accentColor`,
  `currency`, `receiptPrefix`, `receiptFooter`, `loyaltyEnabled`, `loyaltyThreshold`, `lastBackupAt?`.
- **AuditLog** : `id`, `action`, `category`, `summary`, `entityType?`, `entityId?`, `userId?`,
  `userName`, `userRole`, `createdAt`, `metadata?`.
- **Counter** : `key`, `value` — numérotation atomique des reçus par préfixe et par jour.

### Migrations

`src/db/db.ts` déclare les versions avec `db.version(n).stores(...).upgrade(...)`. Toute évolution future
ajoute une version supérieure sans modifier les versions publiées. La version de schéma est incluse dans
les sauvegardes JSON.

## 4. Invariants métier

1. **Stock jamais négatif** : toute sortie vérifie `quantité <= stock` dans la transaction d'écriture.
2. **Vente atomique** : la vente, les mouvements, la mise à jour des stocks, du client, du compteur et du
   journal d'audit sont écrits dans une seule transaction Dexie `rw`. Une erreur annule tout.
3. **Prix faisant foi** : `createSale` recalcule les totaux à partir des prix en base. Le panier ne fournit
   que `productId`, `quantity` et les remises.
4. **Remises bornées** : remise en pourcentage entre 0 et 100 ; remise en montant entre 0 et le sous-total.
   Le total ne peut jamais être négatif.
5. **Paiement** : le montant reçu est au moins égal au total. La monnaie rendue vaut `reçu - total`.
6. **Traçabilité du stock** : le stock d'un produit n'est modifié que par `createSale` ou
   `applyStockMovement`. Le stock initial crée un mouvement `adjustment` « Stock initial ».
7. **Produit archivé** : un produit inactif n'est plus vendable. L'archivage est refusé si le stock est
   non nul. Aucune vente ni aucun mouvement n'est supprimé.
8. **Rôles** : le rôle est vérifié dans le service, pas seulement dans l'interface. Un caissier peut vendre,
   consulter les ventes et créer un client depuis la caisse. Il ne peut pas modifier le catalogue, le stock,
   les paramètres, les clients existants, les utilisateurs, ni restaurer une sauvegarde. Le dernier
   administrateur actif ne peut être désactivé ni rétrogradé.
9. **Alerte seuil** : un produit actif est en alerte si `stock <= minStock`. Le résultat d'une vente contient
   la liste des produits passés sous le seuil.
10. **Fidélité** : si un client est rattaché et la fidélité activée, `points = floor(total / seuil)` sont
    ajoutés dans la même transaction que la vente.

## 5. Architecture logicielle

```
src/
  db/          schéma Dexie, seed de démonstration
  lib/         calculs purs : monnaie, panier, fuzzy, CSV, dates, dashboard, PDF, image
  services/    règles métier transactionnelles : auth, produits, stock, ventes, clients,
               utilisateurs, paramètres, audit, sauvegarde
  state/       session, paramètres, toasts, confirmation
  components/  coquille applicative, modales, reçu, composants UI
  pages/       configuration, connexion, tableau de bord, caisse, produits, stock, ventes,
               clients, utilisateurs, audit, données, paramètres, reçu
```

Les fonctions de service reçoivent un `actor` (utilisateur de session) et revérifient son rôle actif en base
à l'intérieur des transactions sensibles. Les composants ne parlent jamais directement à Dexie pour écrire.

## 6. Clés de l'expérience

- **Caisse** : recherche instantanée tolérante aux fautes et aux accents, ajout par code-barres + Entrée,
  grille produits + panier persistant sur bureau, barre de panier et panneau plein écran sur mobile.
  Remises par ligne et globales, paiement espèces avec monnaie calculée, reçu immédiat.
- **Tableau de bord** : ventes du jour, panier moyen, articles vendus, alertes stock, graphique 7 jours,
  ruptures et stocks bas avec réception rapide, dernières ventes, rappel de sauvegarde.
- **Back-office** : catalogue avec déclinaisons, photo compressée, import/export CSV, mouvements de stock
  typés, clients et fidélité, utilisateurs, journal d'audit filtrable, sauvegarde/restauration JSON.
- **Design** : vert forêt + terre cuite sur fond papier chaud, style plat, typographie système, icônes SVG
  maison, cibles tactiles de 44 px minimum, focus visible, aucun spinner sur les opérations locales.

## 7. Sauvegarde et restauration

- La sauvegarde JSON contient toutes les tables, `schemaVersion`, `formatVersion`, la date d'export et la
  version de l'application. Elle est refusée si elle ne contient aucun administrateur actif ou si sa
  structure est invalide.
- La restauration remplace toutes les tables dans une transaction, journalise l'opération, déconnecte la
  session en cours et demande une connexion avec les identifiants de la sauvegarde.
- L'application demande `navigator.storage.persist()` après la configuration et affiche l'état du stockage
  ainsi qu'un rappel de sauvegarde après 7 jours.

## 8. Évolutions livrées après le MVP

### 8.1 Masquage des montants

Un bouton de la barre supérieure (`aria-pressed`) masque tous les montants de l'interface au format
`•••• F CFA` (tableau de bord, caisse, produits, ventes, clients, fournisseurs). L'état est conservé dans
`localStorage` (`stockfacile.amountsHidden`) et survit à la déconnexion. Les reçus et PDF restent lisibles
avec les montants réels. En caisse masquée, l'encaissement attend un montant saisi ou le bouton « Exact ».
Les quantités restent visibles.

### 8.2 Assistant produit en 3 étapes et codes aléatoires

Le formulaire produit est un assistant à étapes cliquables : « Infos » (nom, description, catégorie, unité,
fournisseur, déclinaisons) → « Prix, stock, codes » → « Photo et aperçu ». Les boutons Précédent / Suivant
et le bouton d'enregistrement restent visibles. À la création et à l'ajout d'une déclinaison, le SKU
(`REF-` + 6 caractères sans I/O/0/1) et le code-barres (EAN-13 valide, plage interne `200`) sont tirés au
hasard avec `crypto.getRandomValues`, sans doublon avec la base, et régénérables.

### 8.3 Carnet de fournisseurs

Page Fournisseurs (onglets Actifs / Archivés, recherche, export CSV), fiche détaillée avec les produits
fournis liés vers leur fiche produit, archivage/réactivation. Champ Fournisseur dans la fiche produit
(les déclinaisons partagent le même fournisseur). La sauvegarde JSON passe en `schemaVersion: 2` et reste
compatible avec les sauvegardes de schéma 1 (table `suppliers` alors vide).

### 8.4 Verrou de la Gestion

La section Gestion (Produits, Stock, Ventes, Clients, Fournisseurs) est verrouillée par défaut pour
l'administrateur. Toute ouverture demande son mot de passe (`verifyAdminPassword`, journalisé
`gestion_unlocked` / `gestion_unlock_failed`). Le déverrouillage reste en mémoire ; le bouton « Verrouiller
la Gestion » de la barre supérieure, la déconnexion, la reconnexion ou un rechargement le réactivent. Le
caissier garde l'accès à la caisse et à `/#/ventes` sans verrou ; les autres pages de Gestion lui restent
interdites. Le tableau de bord, la caisse, les reçus et l'administration (utilisateurs, audit, données,
paramètres) ne sont pas verrouillés.

### 8.5 Clé de secours administrateur

La récupération d'un mot de passe administrateur oublié repose sur une clé de secours unique pour
l'application, générée à la configuration initiale et jamais stockée en clair.

- **Format** : `SF-XXXX-XXXX-XXXX-XXXX-XXXX` (20 caractères utiles, alphabet sans I/O/0/1 :
  `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, 100 bits, `crypto.getRandomValues`). La saisie est normalisée
  (majuscules, espaces et tirets ignorés, préfixe `SF` facultatif) ; un corps de clé de 20 caractères
  commençant par `SF` reste valide sans préfixe.
- **Stockage** : hachage PBKDF2-SHA256 (même schéma que les mots de passe) dans
  `settings.recoveryKeyHash`. Le champ est optionnel : les bases et sauvegardes existantes sans clé
  restent valides, et l'interface l'indique (« Aucune clé définie »). `updateSettings` ne touche pas à ce
  champ.
- **Configuration initiale** : `setupApp` renvoie la clé en clair une seule fois ; l'écran de
  configuration affiche la clé (copie, téléchargement `.txt`, case « J'ai enregistré ma clé » obligatoire
  pour continuer) avant d'ouvrir le tableau de bord. L'action `recovery_key_created` est journalisée.
- **Récupération** : lien « Mot de passe oublié ? » sur la connexion → page `/#/recuperation` (accessible
  même si une session est ouverte). Champs : identifiant, clé de secours, nouveau mot de passe et
  confirmation. `recoverAdminPassword` n'accepte qu'un compte **administrateur actif** avec la bonne clé ;
  toute autre combinaison renvoie le message générique « Identifiant ou clé de secours incorrect. » et
  journalise `password_recovery_failed`. Sans clé définie, le service lève `RECOVERY_NOT_CONFIGURED` et
  la page affiche une explication. En cas de succès : hachage remplacé, audit `password_recovered`,
  déconnexion locale de la session éventuelle et retour à la connexion avec un message. La clé reste
  valide jusqu'à sa régénération.
- **Régénération** : carte « Clé de secours administrateur » dans Utilisateurs (statut, bouton Générer /
  Régénérer). `regenerateRecoveryKey(actor, currentPassword)` exige un administrateur actif et son mot de
  passe actuel ; la nouvelle clé est affichée une seule fois (copie, fichier, acquittement) et l'ancienne
  est immédiatement invalidée. Audit `recovery_key_regenerated` /
  `recovery_key_regeneration_failed`.
- **Sauvegarde** : `schemaVersion` reste 2 ; le hachage est exporté et restauré avec les paramètres, la
  clé en clair n'est jamais exportée.

## 9. Stratégie de test

- **Unitaires** : monnaie et panier, fuzzy, mots de passe, CSV, rôles, produits, stock, ventes (atomicité,
  stock, remises, paiement, fidélité, numérotation), sauvegarde/restauration, séries journalières,
  codes aléatoires, fournisseurs, clé de secours administrateur (format, récupération, régénération).
- **E2E** : configuration initiale, vente hors ligne après rechargement, reçu + PDF, restriction caissier,
  sauvegarde/restauration, installation PWA (manifeste + service worker), masquage des montants, verrou
  de la Gestion, assistant produit et fournisseurs, récupération du mot de passe par clé de secours.
- **Preuves** : sorties de commandes consignées dans `docs/reports/2026-12-27-verification-mvp.md`.
