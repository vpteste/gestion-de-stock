# Préparation du déploiement GitHub Pages — StockFacile

- **Date** : 28 décembre 2026.
- **Objectif** : rendre le dépôt publiable sur GitHub avec un déploiement automatique sur GitHub Pages,
  sans serveur ni secret, en conservant le fonctionnement hors ligne et la compatibilité sous un
  sous-chemin.
- **État** : préparation locale terminée et vérifiée. Dépôt Git initialisé sur `main` avec un commit
  initial. **Aucun dépôt distant n'a été créé ni aucun push effectué** (pas de session `gh` active dans
  l'environnement ; action externe à faire valider par l'exploitant).

## 1. Fichiers ajoutés ou modifiés

| Fichier | Rôle |
| --- | --- |
| `.github/workflows/ci-cd.yml` | Workflow CI/CD en 3 tâches : `quality` (typecheck, 159 tests unitaires, build + artefact `dist`), `e2e` (Chrome + 23 parcours Playwright), `deploy` (GitHub Pages sur `main` uniquement, après succès des deux premières). |
| `.github/dependabot.yml` | Mises à jour hebdomadaires npm et GitHub Actions. |
| `tests/e2e/12-pages-sous-chemin.spec.ts` | Simule GitHub Pages de projet : sert `dist/` uniquement sous `/stockfacile/`, vérifie HTML relatif, CSP, configuration, manifeste, service worker, précache et hors ligne. |
| `tests/e2e/helpers.ts` | `completeSetup` accepte une option `url` (par défaut `/`) pour démarrer sous un sous-chemin. |
| `vite.config.ts` | Plugin `productionCsp()` : injecte la Content-Security-Policy dans le HTML au build uniquement. |
| `index.html` | Ajout de `meta name="referrer" content="strict-origin-when-cross-origin"`. |
| `.nvmrc` | Node.js 24 pour la CI (et le développement local). |
| `package.json` + `package-lock.json` | `engines.node >= 20`. |
| `.gitignore` | Ajout de `coverage/`, `blob-report/`, `*.log`, `*.tsbuildinfo`, `.env*` (sauf `.env.example`), `Thumbs.db`. |
| `.gitattributes` | Fins de ligne LF normalisées, images et polices marquées binaires. |
| `README.md` | Section « Déploiement sur GitHub Pages », prérequis, compteurs de tests (23 E2E), documentation. |
| `docs/reports/2026-12-27-verification-mvp.md` | Compteurs et preuves mis à jour (23 E2E, build 1 492,58 Kio), renvoi vers ce rapport. |

## 2. Workflow CI/CD

Déclencheurs : `push` sur `main`, `pull_request` vers `main`, `workflow_dispatch`.

| Tâche | Étapes | Conditions |
| --- | --- | --- |
| `quality` | `actions/checkout@v7`, `actions/setup-node@v7` (`.nvmrc`, cache npm), `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `actions/upload-artifact@v7` (`dist`, 1 jour). | Toujours. |
| `e2e` | Checkout, setup-node, `npm ci`, `actions/download-artifact@v8` (`dist`), `npx playwright install --with-deps chrome`, `npx playwright test`, artefact `playwright-test-results` en cas d'échec. | Après `quality`. |
| `deploy` | `actions/configure-pages@v6`, `actions/download-artifact@v8`, `actions/upload-pages-artifact@v5` (`dist`), `actions/deploy-pages@v5`. | `github.event_name != 'pull_request'` et `github.ref == 'refs/heads/main'`, après `quality` et `e2e`. |

Points de configuration :

- Permissions minimales : `contents: read` par défaut ; la tâche `deploy` ajoute `pages: write` et
  `id-token: write`.
- Concurrence par workflow et par branche ; les pull requests annulent les exécutions obsolètes, les
  déploiements ne s'annulent pas.
- Environnement `github-pages` avec URL `steps.deployment.outputs.page_url`.
- Aucun secret, aucune clé d'API, aucune donnée utilisateur.
- Versions des actions vérifiées contre les `action.yml` officiels et les dernières releases publiques le
  28 décembre 2026 : checkout v7.0.1, setup-node v7.2.0, upload-artifact v7.0.2, download-artifact v8.0.2,
  configure-pages v6.0.0, upload-pages-artifact v5.0.1, deploy-pages v5.0.1.

### Vérification du workflow

| Contrôle | Résultat |
| --- | --- |
| `actionlint` 1.7.12 (binaire officiel, SHA-256 vérifié) sur `.github/workflows/ci-cd.yml` | Aucune erreur |
| Analyse YAML (Ruby `YAML.load_file`) du workflow et de `.github/dependabot.yml` | OK |
| `npm ci --dry-run` (cohérence `package.json` / `package-lock.json`) | OK |

Le workflow n'a pas pu être exécuté sur GitHub Actions depuis cette machine (aucune authentification
`gh`, dépôt distant inexistant). Le premier passage réel se fera au premier push.

## 3. Content-Security-Policy de production

GitHub Pages ne permet pas de définir des en-têtes HTTP. La politique est donc injectée dans le `<head>`
du HTML de production par `productionCsp()` (`vite.config.ts`, `apply: 'build'`) :

```
default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:;
font-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'
```

- `script-src 'self'` sans `'unsafe-inline'` ni `'unsafe-eval'` ; `img-src` autorise les photos
  compressées en `data:` et les blobs ; `style-src` autorise les styles en ligne de React ; `worker-src`
  et `manifest-src` limitent le service worker et le manifeste à l'origine.
- `apply: 'build'` : le serveur de développement Vite (scripts inline de rafraîchissement à chaud) n'est
  pas concerné.
- Le test `12-pages-sous-chemin.spec.ts` vérifie la présence de la balise, son contenu, l'absence de
  violation CSP dans la console et l'absence d'erreur JavaScript sur tout le parcours.
- Les 23 parcours E2E (PDF, photos, impression, hors ligne, PWA) passent avec cette politique.

## 4. Compatibilité GitHub Pages de projet (sous-chemin)

Le test `tests/e2e/12-pages-sous-chemin.spec.ts` démarre un serveur HTTP local qui ne répond que sous
`/stockfacile/` et renvoie 404 à la racine du domaine, comme `https://<utilisateur>.github.io/<dépôt>/`.
Il vérifie :

- HTML de production avec `src="./assets/index-*.js"`, aucune URL `/assets/` absolue et CSP présente ;
- configuration complète de l'application sous `http://127.0.0.1:<port>/stockfacile/` ;
- manifeste résolu en `/stockfacile/manifest.webmanifest`, `start_url: './'`, `scope: './'` ;
- service worker enregistré sur `/stockfacile/sw.js`, `scope` et `controller` limités à `/stockfacile/` ;
- précache contenant `/stockfacile/index.html`, le bundle principal et le module `pdf-*.js` sous
  `/stockfacile/assets/` ;
- rechargement hors ligne sous le sous-chemin (pastille « Hors ligne », tableau de bord visible) puis
  navigation hors ligne vers `#/caisse` ;
- aucune violation CSP ni erreur JavaScript.

Justification côté production : `base: './'` dans `vite.config.ts`, `HashRouter` (aucune réécriture
d'URL nécessaire), `start_url`/`scope` relatifs dans le manifeste, `registerSW` qui enregistre `./sw.js`
avec la portée `./`, et `navigateFallback: 'index.html'`.

## 5. Preuves de la passe finale (28 décembre 2026)

| Commande | Résultat |
| --- | --- |
| `npm run typecheck` | 0 erreur |
| `npm test` | **17 fichiers, 159 tests passés** (9,94 s) |
| `npm run build` | Réussi ; **23 entrées précachées, 1 492,58 Kio** (3,14 s seul ; 7,78 s en parallèle des tests unitaires) |
| `npm run test:e2e` | **23 parcours passés** sur Chrome, 0 échec (2,2 min), dont `12-pages-sous-chemin.spec.ts` |
| `npm audit` | 0 vulnérabilité |
| `actionlint` 1.7.12 | Aucune erreur |
| `npm ci --dry-run` | OK |

## 6. Mise en ligne (à faire par l'exploitant)

1. Créer un dépôt vide sur GitHub (sans README ni `.gitignore`). Sur l'offre gratuite, GitHub Pages
   exige un dépôt public ; un dépôt privé nécessite une offre payante pour Pages.
2. Dans le dépôt : **Settings → Pages → Build and deployment → Source : GitHub Actions**. Si le premier
   déploiement échoue parce que Pages n'était pas encore activé, relancer le workflow.
3. Pousser la branche `main` :
   ```bash
   git remote add origin git@github.com:<utilisateur>/<dépôt>.git
   git push -u origin main
   ```
4. Suivre l'exécution dans l'onglet **Actions** ; l'URL publiée est
   `https://<utilisateur>.github.io/<dépôt>/`.
5. Recommandé : protéger `main` (Settings → Branches) en exigeant les contrôles « Qualité et build » et
   « Parcours E2E (Chrome) » avant fusion.

## 7. Limites et points d'attention

- **Premier passage GitHub Actions non observé** : le workflow est linté et ses étapes sont reproduites
  localement, mais l'exécution réelle sur `ubuntu-latest` (installation de Chrome, cache npm, déploiement
  Pages) reste à confirmer au premier push. Durée estimée : environ 5 minutes.
- **Pages à activer manuellement** : le workflow ne peut pas activer Pages avec le seul `GITHUB_TOKEN`
  (`enablement: true` exige un jeton personnel) ; la source « GitHub Actions » doit être choisie une fois
  dans les réglages du dépôt.
- **Dépôt privé** : GitHub Pages n'est pas disponible sur l'offre gratuite pour un dépôt privé ; le build
  statique `dist/` reste déployable sur tout autre hébergeur (Cloudflare Pages, Netlify, etc.).
- **Licence** : aucun fichier `LICENSE` n'a été ajouté ; sans licence, le code reste « tous droits
  réservés ». Choisir une licence avant d'ouvrir le dépôt si nécessaire.
- **Nom de domaine personnalisé** : non configuré (aucun fichier `CNAME`). Il pourra être ajouté dans
  Settings → Pages sans modification du code (chemins relatifs).
- **CSP par balise `meta`** : GitHub Pages n'offre pas d'en-têtes personnalisés. La politique couvre les
  directives applicables en `meta` ; `frame-ancestors` (anti-encadrement) ne peut pas être appliqué sans
  en-tête HTTP.
- **Taille du dépôt** : les captures de documentation représentent environ 6,6 Mo ; elles sont utiles aux
  rapports mais peuvent être retirées du suivi si le dépôt doit rester léger.
- **Données** : aucune donnée réelle n'est présente dans le dépôt ; ne jamais committer de sauvegarde JSON
  ni de fichier de données clients.
