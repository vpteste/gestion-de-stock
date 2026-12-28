import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { expect, test } from '@playwright/test';
import { completeSetup, goOfflineAndReload, waitForServiceWorkerControl } from './helpers';

// Simule un déploiement GitHub Pages de projet : l'application est servie sous /gestion-de-stock/
// et rien n'existe à la racine du domaine. Le build doit donc être entièrement relatif.
const DIST = resolve(process.cwd(), 'dist');
const PREFIX = '/gestion-de-stock/';
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

test.describe('Déploiement GitHub Pages (sous-chemin)', () => {
  let server: Server;
  let base: string;

  test.beforeAll(async () => {
    server = createServer(async (request, response) => {
      const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
      if (!pathname.startsWith(PREFIX)) {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      let relative = decodeURIComponent(pathname.slice(PREFIX.length));
      if (relative === '' || relative.endsWith('/')) relative += 'index.html';
      const file = resolve(DIST, relative);
      if (file !== DIST && !file.startsWith(DIST + sep)) {
        response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Forbidden');
        return;
      }
      try {
        const body = await readFile(file);
        response.writeHead(200, {
          'content-type': MIME[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
        });
        response.end(body);
      } catch {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Not found');
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Adresse du serveur de test illisible.');
    base = `http://127.0.0.1:${address.port}${PREFIX}`;
  });

  test.afterAll(async () => {
    await new Promise<void>((done, fail) => server.close((error) => (error ? fail(error) : done())));
  });

  test('le build relatif se configure, s’installe et fonctionne hors ligne sous /gestion-de-stock/', async ({
    page,
    context,
  }) => {
    const cspErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && /content security policy/i.test(message.text())) {
        cspErrors.push(message.text());
      }
    });
    page.on('pageerror', (error) => cspErrors.push(error.message));

    // Le HTML servi sous le sous-chemin : URLs relatives et politique de sécurité de production.
    const htmlResponse = await page.request.get(base);
    expect(htmlResponse.status()).toBe(200);
    const html = await htmlResponse.text();
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toMatch(/src="\.\/assets\/index-[^"]+\.js"/);
    expect(html).not.toMatch(/(?:src|href)="\/assets\//);

    // Configuration complète depuis le sous-chemin (sans déverrouillage de la Gestion).
    await completeSetup(page, { unlock: false, url: base });
    await expect(page.locator('.topbar .edition-badge')).toHaveAccessibleName("Version d'essai");

    // La politique de sécurité est bien lue par le navigateur (entités HTML décodées).
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("worker-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");

    // Le manifeste reste relatif et donc résolu sous /gestion-de-stock/.
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestHref).toBe('./manifest.webmanifest');
    const manifestUrl = new URL(manifestHref!, page.url()).toString();
    expect(manifestUrl).toBe(`${base}manifest.webmanifest`);
    const manifestResponse = await page.request.get(manifestUrl);
    expect(manifestResponse.status()).toBe(200);
    const manifest = await manifestResponse.json();
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');

    // Le service worker est enregistré et limité au sous-chemin du dépôt.
    await waitForServiceWorkerControl(page);
    const sw = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return {
        scope: registration.scope,
        scriptURL: registration.active?.scriptURL ?? '',
        controller: navigator.serviceWorker.controller?.scriptURL ?? '',
      };
    });
    expect(sw.scope).toBe(base);
    expect(sw.scriptURL).toBe(`${base}sw.js`);
    expect(sw.controller).toBe(`${base}sw.js`);

    // Le précache contient bien les ressources sous /gestion-de-stock/ (dont le module PDF).
    const cached = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
      }
      return urls;
    });
    expect(cached).toContain('/gestion-de-stock/index.html');
    expect(cached.some((url) => /^\/gestion-de-stock\/assets\/pdf-.*\.js$/.test(url))).toBe(true);
    expect(cached.some((url) => /^\/gestion-de-stock\/assets\/index-.*\.js$/.test(url))).toBe(true);

    // Hors ligne sous le sous-chemin : rechargement de l'accueil puis navigation par ancre.
    await goOfflineAndReload(page, context);
    await expect(page.locator('.local-pill.is-offline')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await page.goto(`${base}#/caisse`);
    await expect(page).toHaveURL(/#\/caisse$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Caisse' })).toBeVisible();

    // Aucune violation de la politique de sécurité ni erreur JavaScript pendant le parcours.
    expect(cspErrors).toEqual([]);
  });
});
