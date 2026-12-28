import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN, completeSetup, goOfflineAndReload, unlockGestion, waitForServiceWorkerControl } from './helpers';

test.describe('Fonctionnement hors ligne (service worker + IndexedDB)', () => {
  test('rechargement, vente et PDF hors réseau', async ({ page, context }) => {
    await completeSetup(page);
    await waitForServiceWorkerControl(page);
    await expect(page.locator('.local-pill')).toContainText('Données locales');

    await goOfflineAndReload(page, context);
    await expect(page.locator('.local-pill')).toContainText('Hors ligne');
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();

    // La Gestion se reverrouille au rechargement ; le déverrouillage fonctionne hors ligne.
    await unlockGestion(page, ADMIN.password);

    // Navigation vers la caisse hors ligne (route hash + fallback précaché).
    await page.locator('.sidebar').getByRole('link', { name: 'Caisse' }).click();
    await expect(page).toHaveURL(/#\/caisse$/);
    await expect(page.locator('.product-tile')).toHaveCount(10);

    // Vente hors ligne : Ramette papier A4 (stock de démo 21 → 20).
    await page.getByRole('button', { name: /Ajouter Ramette papier A4 80g au panier/ }).click();
    await expect(page.locator('.cart-line')).toHaveCount(1);
    const checkout = page.getByRole('button', { name: /^Encaisser 3\s?500/ });
    await expect(checkout).toBeEnabled();
    await checkout.click();

    const success = page.getByRole('dialog', { name: 'Vente enregistrée' });
    await expect(success).toBeVisible();
    await expect(success.locator('.success-total')).toContainText(/3\s?500/);

    // Le reçu et le PDF (chunk jsPDF précaché) fonctionnent aussi hors ligne.
    await success.getByRole('link', { name: 'Voir le reçu' }).click();
    await expect(page.locator('.receipt-paper')).toContainText('Ramette papier A4 80g');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger le PDF' }).click();
    const download = await downloadPromise;
    const pdfPath = await download.path();
    expect(readFileSync(pdfPath!).subarray(0, 5).toString('latin1')).toBe('%PDF-');

    // Rechargement hors ligne sur le reçu (la Gestion se reverrouille) puis déverrouillage hors ligne.
    await page.reload();
    await expect(page.locator('.receipt-paper')).toContainText('Ramette papier A4 80g');
    await unlockGestion(page, ADMIN.password);
    await page.goto('/#/ventes');
    await expect(page.locator('table tbody tr').first()).toContainText('Client de passage');
    await expect(page.locator('.stat-pill', { hasText: 'ventes affichées' })).toContainText('6');
    await expect(page.locator('.local-pill.is-offline')).toBeVisible();

    await page.goto('/#/stock');
    await expect(page.locator('table tbody tr', { hasText: 'Ramette papier A4 80g' })).toContainText('20 rame');

    // Retour en ligne : la pastille redevient « Données locales ».
    await context.setOffline(false);
    await expect(page.locator('.local-pill')).toContainText('Données locales');
  });
});
