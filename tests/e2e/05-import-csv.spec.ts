import { expect, test } from '@playwright/test';
import { completeSetup } from './helpers';

test.describe('Import CSV du catalogue', () => {
  test('importer de nouveaux produits et signaler les lignes invalides', async ({ page }) => {
    await completeSetup(page);
    await page.goto('/#/produits');
    await expect(page.locator('.page-sub')).toContainText('10 produits actifs');

    await page.getByRole('button', { name: 'Importer CSV' }).click();
    const dialog = page.getByRole('dialog', { name: 'Importer des produits (CSV)' });
    await expect(dialog).toBeVisible();

    const csv = [
      'sku;nom;variante;description;categorie;unite;code_barres;prix_vente;prix_achat;stock;seuil_alerte;actif',
      'CDR-A5;Carton de ramettes A5;A5;;Papier;carton;;15000;12000;6;2;oui',
      'AGR-001;Chemise à sangle;Standard;Chemise cartonnée;Bureau;pièce;3245678904321;900;600;20;5;oui',
      'BAD-001;Produit sans prix;;;Divers;pièce;;abc;;3;1;oui',
      '',
    ].join('\n');

    await dialog.locator('#products-import-file').setInputFiles({
      name: 'produits.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });

    const result = dialog.locator('.import-result');
    await expect(result).toBeVisible();
    await expect(result.locator('.import-result-title')).toContainText('2 produits créés');
    await expect(result.locator('.import-result-title')).toContainText('0 mis à jour');
    await expect(result.locator('.import-result-title')).toContainText('1 erreur sur 3 lignes');
    await expect(result.locator('.import-errors')).toContainText('Ligne 4');

    await dialog.getByRole('button', { name: 'Fermer' }).last().click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('.page-sub')).toContainText('12 produits actifs');

    const cartonRow = page.locator('table tbody tr', { hasText: 'Carton de ramettes A5' });
    await expect(cartonRow).toContainText('CDR-A5');
    await expect(cartonRow).toContainText('6');

    // Le stock importé est bien disponible en caisse.
    await page.goto('/#/caisse');
    await expect(page.getByRole('button', { name: /Ajouter Carton de ramettes A5/ })).toBeVisible();
  });
});
