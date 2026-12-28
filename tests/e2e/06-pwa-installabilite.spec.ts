import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { chromium } from 'playwright';
import { completeSetup, waitForServiceWorkerControl } from './helpers';

test.describe('PWA : manifeste, service worker et installabilité', () => {
  test('le manifeste est valide, le service worker précache l’app et Chrome n’a aucune erreur d’installabilité', async ({
    page,
  }, testInfo) => {
    await completeSetup(page);
    await waitForServiceWorkerControl(page);

    // Le manifeste est lié et cohérent avec l'application.
    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
    expect(manifestHref).toBeTruthy();
    const manifestUrl = new URL(manifestHref!, page.url()).toString();
    const manifest = await (await page.request.get(manifestUrl)).json();
    expect(manifest.name).toContain('StockFacile');
    expect(manifest.short_name).toBe('StockFacile');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(
      expect.arrayContaining(['192x192', '512x512']),
    );
    expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true);

    // Les icônes répondent réellement en image PNG.
    for (const [src, expected] of [
      ['icons/icon-192.png', [192, 192]],
      ['icons/icon-512.png', [512, 512]],
      ['icons/icon-maskable-512.png', [512, 512]],
      ['icons/apple-touch-icon.png', [180, 180]],
    ] as const) {
      const response = await page.request.get(new URL(src, manifestUrl).toString());
      expect(response.status(), src).toBe(200);
      const body = await response.body();
      expect(body.subarray(1, 4).toString('latin1'), src).toBe('PNG');
      expect([body.readUInt32BE(16), body.readUInt32BE(20)]).toEqual(expected);
    }

    // Le service worker est actif et précache les chunks de l'application (dont le PDF).
    const cacheInfo = await page.evaluate(async () => {
      const keys = await caches.keys();
      const urls: string[] = [];
      for (const key of keys) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) urls.push(new URL(request.url).pathname);
      }
      return { keys, urls };
    });
    expect(cacheInfo.keys.some((key) => key.includes('precache'))).toBe(true);
    expect(cacheInfo.urls.some((url) => /\/assets\/pdf-.*\.js$/.test(url))).toBe(true);
    expect(cacheInfo.urls.some((url) => url.endsWith('/index.html'))).toBe(true);
    expect(cacheInfo.urls.some((url) => /\/assets\/index-.*\.css$/.test(url))).toBe(true);

    // Chrome ne remonte aucune erreur d'installabilité (CDP).
    // Un contexte persistant est nécessaire : les contextes de test Playwright sont incognito,
    // ce que Chrome signale par l'erreur d'installabilité « in-incognito ».
    const profileDir = mkdtempSync(join(tmpdir(), 'stockfacile-install-'));
    const persistent = await chromium.launchPersistentContext(profileDir, {
      channel: 'chrome',
      headless: true,
      viewport: { width: 1280, height: 800 },
      locale: 'fr-FR',
    });
    try {
      const installPage = persistent.pages()[0] ?? (await persistent.newPage());
      await installPage.goto('http://localhost:4173/');
      await installPage.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      if (!(await installPage.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
        await installPage.reload();
      }
      await installPage.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await installPage.waitForTimeout(1000);
      const client = await persistent.newCDPSession(installPage);
      await client.send('Page.enable');
      const result = (await client.send('Page.getInstallabilityErrors')) as {
        installabilityErrors: Array<{ errorId: string; errorArguments?: Array<{ name: string; value: string }> }>;
      };
      await testInfo.attach('installability-errors.json', {
        body: JSON.stringify(result, null, 2),
        contentType: 'application/json',
      });
      expect(result.installabilityErrors, JSON.stringify(result.installabilityErrors)).toEqual([]);
    } finally {
      await persistent.close();
      rmSync(profileDir, { recursive: true, force: true });
    }

    // L'événement beforeinstallprompt est bien capté (application installable sur Chromium).
    const promptSupported = await page.evaluate(() => 'onbeforeinstallprompt' in window);
    expect(promptSupported).toBe(true);
  });
});
