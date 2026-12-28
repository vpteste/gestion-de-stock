import { readFileSync, statSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test.describe('Parcours principal (premier lancement → vente → reçu)', () => {
  test('configuration, création produit, vente en espèces, stock et PDF', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await completeSetup(page);

    // Tableau de bord alimenté par les données de démonstration.
    await expect(page.locator('.kpi-value').first()).toContainText('F');
    await expect(page.locator('.alert-list .alert-row')).toHaveCount(2);
    await expect(page.locator('.chart-col')).toHaveCount(7);
    await expect(page.locator('.chart-col.is-today')).toBeVisible();

    // Création d'un produit avec stock initial, via l'assistant en 3 étapes.
    await page.goto('/#/produits/nouveau');
    await page.fill('#pf-name', 'Carnet de notes A5');
    await page.fill('#pf-category', 'Papier');
    await page.getByRole('button', { name: 'Suivant' }).click();
    // SKU et code-barres sont générés au hasard : on remplace le SKU par une référence lisible.
    await expect(page.locator('#pf-sku')).toHaveValue(/^REF-[A-Z2-9]{6}$/);
    await expect(page.locator('#pf-barcode')).toHaveValue(/^200\d{10}$/);
    await page.fill('#pf-sku', 'CAR-A5');
    await page.fill('#pf-price', '2500');
    await page.fill('#pf-minstock', '5');
    await page.fill('#pf-initial', '8');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.locator('.tile-preview .tile-name')).toContainText('Carnet de notes A5');
    await page.getByRole('button', { name: 'Créer le produit' }).click();
    await expect(page).toHaveURL(/#\/produits$/);
    await expect(page.getByText('Carnet de notes A5', { exact: true })).toBeVisible();
    await expect(page.getByText('CAR-A5', { exact: true })).toBeVisible();

    // Vente en caisse : un article, paiement en espèces.
    await page.goto('/#/caisse');
    await page.getByRole('button', { name: /Ajouter Carnet de notes A5 au panier/ }).click();
    const checkout = page.getByRole('button', { name: /^Encaisser 2\s?500/ });
    await expect(checkout).toBeEnabled();
    await checkout.click();

    const success = page.getByRole('dialog', { name: 'Vente enregistrée' });
    await expect(success).toBeVisible();
    await expect(success.locator('.success-total')).toContainText(/2\s?500/);
    await expect(success.locator('.success-details')).toContainText('Espèces');

    // Reçu : contenu puis téléchargement du PDF (jsPDF chargé à la demande).
    await success.getByRole('link', { name: 'Voir le reçu' }).click();
    await expect(page).toHaveURL(/#\/recu\//);
    const paper = page.locator('.receipt-paper');
    await expect(paper).toBeVisible();
    await expect(paper).toContainText('Carnet de notes A5');
    await expect(paper).toContainText(/2\s?500/);
    await expect(paper).toContainText('Merci de votre visite !');

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger le PDF' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^Recu-.*\.pdf$/);
    const pdfPath = await download.path();
    expect(pdfPath).toBeTruthy();
    const head = readFileSync(pdfPath!).subarray(0, 5).toString('latin1');
    expect(head).toBe('%PDF-');
    expect(statSync(pdfPath!).size).toBeGreaterThan(800);

    // Stock décrémenté (8 → 7) et mouvement de vente tracé.
    await page.goto('/#/stock');
    const stockRow = page.locator('table tbody tr', { hasText: 'Carnet de notes A5' });
    await expect(stockRow).toContainText('7 pièce');
    await page.getByRole('tab', { name: /Historique/ }).click();
    await expect(page.locator('table tbody tr', { hasText: 'Carnet de notes A5' }).first()).toContainText('Vente');

    // La vente apparaît dans l'historique.
    await page.goto('/#/ventes');
    await expect(page.locator('table tbody tr').first()).toContainText('Client de passage');
    await expect(page.locator('.stat-pill', { hasText: 'ventes affichées' })).toContainText('6');

    expect(errors).toEqual([]);
  });
});
