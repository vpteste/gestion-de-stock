import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN, completeSetup, login, unlockGestion } from './helpers';

test.describe('Sauvegarde et restauration', () => {
  test('exporter une sauvegarde complète puis la restaurer remplace les données', async ({ page }) => {
    await completeSetup(page);
    await page.goto('/#/donnees');

    // 1. Télécharger la sauvegarde JSON.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger la sauvegarde' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^stockfacile-sauvegarde-.*\.json$/);
    const backupPath = await download.path();
    expect(backupPath).toBeTruthy();

    const backup = JSON.parse(readFileSync(backupPath!, 'utf8'));
    expect(backup.app).toBe('stockfacile');
    expect(backup.formatVersion).toBe(1);
    expect(backup.data.products).toHaveLength(10);
    expect(backup.data.sales).toHaveLength(5);
    expect(backup.data.customers).toHaveLength(3);
    expect(backup.data.users).toHaveLength(1);
    expect(backup.data.users[0].username).toBe(ADMIN.username);
    expect(backup.data.users[0].passwordHash).toBeTruthy();
    expect(backup.data.users[0].passwordHash).not.toContain(ADMIN.password);
    expect(typeof backup.exportedAt).toBe('number');
    await expect(page.getByText(/Dernière sauvegarde/)).not.toContainText('Jamais');

    // 2. Modifier les données après la sauvegarde.
    await page.goto('/#/produits/nouveau');
    await page.fill('#pf-name', 'Produit éphémère');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await page.fill('#pf-sku', 'EPH-001');
    await page.fill('#pf-price', '1000');
    await page.getByRole('button', { name: 'Créer le produit' }).click();
    await expect(page).toHaveURL(/#\/produits$/);
    await expect(page.getByText('Produit éphémère', { exact: true })).toBeVisible();
    await expect(page.locator('.page-sub')).toContainText('11 produits actifs');

    // 3. Restaurer la sauvegarde.
    await page.goto('/#/donnees');
    await page.locator('#restore-file').setInputFiles(backupPath!);
    const preview = page.getByRole('dialog', { name: 'Restaurer cette sauvegarde ?' });
    await expect(preview).toBeVisible();
    await expect(preview.locator('.restore-counts')).toContainText('10');
    await preview.getByRole('button', { name: 'Remplacer et restaurer' }).click();

    // Confirmation explicite (focus initial sur Annuler).
    const confirm = page.getByRole('dialog', { name: /Remplacer toutes les données/ });
    await expect(confirm).toBeVisible();
    await confirm.getByRole('button', { name: 'Remplacer et restaurer' }).click();

    // 4. Session fermée, reconnexion demandée avec un compte de la sauvegarde.
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.locator('.alert-info')).toContainText('restaurée');
    await login(page, ADMIN.username, ADMIN.password);
    await expect(page).toHaveURL(/#\/$/);
    // La Gestion se reverrouille après une nouvelle connexion.
    await unlockGestion(page, ADMIN.password);

    await page.goto('/#/produits');
    await expect(page.getByText('Produit éphémère', { exact: true })).toHaveCount(0);
    await expect(page.locator('.page-sub')).toContainText('10 produits actifs');
    await expect(page.getByRole('tab', { name: /Archivés/ })).toContainText('0');

    // Le journal d'audit garde la trace de la restauration.
    await page.goto('/#/audit');
    await expect(page.locator('table tbody tr', { hasText: 'Sauvegarde restaurée' }).first()).toBeVisible();
  });

  test('un fichier invalide est refusé sans toucher aux données', async ({ page }) => {
    await completeSetup(page);
    await page.goto('/#/donnees');
    await page.locator('#restore-file').setInputFiles({
      name: 'faux.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ app: 'autre', data: {} }), 'utf8'),
    });
    await expect(page.getByRole('dialog', { name: 'Restaurer cette sauvegarde ?' })).toHaveCount(0);
    await expect(page.locator('.alert-error').first()).toBeVisible();
    await page.goto('/#/produits');
    await expect(page.locator('.page-sub')).toContainText('10 produits actifs');
  });
});
