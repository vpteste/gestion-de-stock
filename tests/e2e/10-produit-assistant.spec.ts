import { expect, test } from '@playwright/test';
import { completeSetup, expectNoHorizontalOverflow } from './helpers';

test.describe('Assistant produit, codes aléatoires et carnet de fournisseurs', () => {
  test('créer un fournisseur, un produit en 3 étapes avec codes aléatoires, puis retrouver le lien fournisseur → produit', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await completeSetup(page);

    // 1. Carnet de fournisseurs : création d'une fiche complète.
    await page.goto('/#/fournisseurs');
    await expect(page.getByRole('heading', { level: 1, name: 'Fournisseurs' })).toBeVisible();
    await expect(page.locator('.empty-state-title')).toContainText('Aucun fournisseur');
    await page.locator('.page-actions').getByRole('button', { name: 'Nouveau fournisseur' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nouveau fournisseur' });
    await dialog.locator('#supplier-name').fill('Papeterie du Plateau');
    await dialog.locator('#supplier-contact').fill('M. Ndiaye');
    await dialog.locator('#supplier-phone').fill('+221 33 000 00 00');
    await dialog.locator('#supplier-email').fill('contact@papeterie.example');
    await dialog.locator('#supplier-address').fill('Dakar, Plateau');
    await dialog.locator('#supplier-notes').fill('Livraison le mardi.');
    await dialog.getByRole('button', { name: 'Créer le fournisseur' }).click();
    await expect(dialog).toBeHidden();
    const supplierRow = page.locator('table tbody tr', { hasText: 'Papeterie du Plateau' });
    await expect(supplierRow).toContainText('M. Ndiaye');
    await expect(supplierRow).toContainText('+221 33 000 00 00');
    await expect(supplierRow).toContainText('0 produit');

    // 2. Assistant produit : étapes cliquables et navigation Précédent / Suivant.
    await page.goto('/#/produits/nouveau');
    const steps = page.locator('.wizard-step');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('#pf-name')).toBeVisible();
    await expect(page.locator('#pf-sku')).toHaveCount(0);

    await page.fill('#pf-name', 'Carnet de notes A5');
    await page.fill('#pf-category', 'Papier');
    await page.selectOption('#pf-supplier', { label: 'Papeterie du Plateau' });

    // Étape cliquable : aller directement à la Photo puis revenir aux Infos.
    await steps.nth(2).click();
    await expect(page.locator('.tile-preview .tile-name')).toContainText('Carnet de notes A5');
    await expect(page.locator('.wizard-recap')).toContainText('Papeterie du Plateau');
    await steps.nth(0).click();
    await expect(page.locator('#pf-name')).toHaveValue('Carnet de notes A5');

    // Suivant : étape Prix, stock, codes.
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
    const skuInput = page.locator('#pf-sku');
    const barcodeInput = page.locator('#pf-barcode');
    const sku1 = await skuInput.inputValue();
    const barcode1 = await barcodeInput.inputValue();
    expect(sku1).toMatch(/^REF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(barcode1).toMatch(/^200\d{10}$/);

    // Régénérer : de nouveaux codes aléatoires, toujours valides et différents.
    await page.getByRole('button', { name: 'Régénérer le SKU' }).click();
    await page.getByRole('button', { name: 'Régénérer le code-barres' }).click();
    const sku2 = await skuInput.inputValue();
    const barcode2 = await barcodeInput.inputValue();
    expect(sku2).not.toBe(sku1);
    expect(sku2).toMatch(/^REF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(barcode2).not.toBe(barcode1);
    expect(barcode2).toMatch(/^200\d{10}$/);

    await page.fill('#pf-price', '2500');
    await page.fill('#pf-minstock', '5');
    await page.fill('#pf-initial', '8');

    // Précédent puis Suivant conservent les valeurs saisies.
    await page.getByRole('button', { name: 'Précédent' }).click();
    await expect(page.locator('#pf-name')).toHaveValue('Carnet de notes A5');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(skuInput).toHaveValue(sku2);
    await page.getByRole('button', { name: 'Suivant' }).click();

    // Étape Photo et aperçu : l'enregistrement reste visible.
    await expect(steps.nth(2)).toHaveAttribute('aria-current', 'step');
    await expect(page.locator('.tile-preview .tile-name')).toContainText('Carnet de notes A5');
    await expect(page.locator('.tile-preview .tile-price')).toContainText(/2\s?500/);
    await expect(page.getByRole('button', { name: 'Créer le produit' })).toBeVisible();
    await page.getByRole('button', { name: 'Créer le produit' }).click();
    await expect(page).toHaveURL(/#\/produits$/);
    await expect(page.getByText('Carnet de notes A5', { exact: true })).toBeVisible();
    await expect(page.getByText(sku2, { exact: true })).toBeVisible();

    // 3. Le fournisseur retrouve le produit fourni dans sa fiche.
    await page.goto('/#/fournisseurs');
    const linkedRow = page.locator('table tbody tr', { hasText: 'Papeterie du Plateau' });
    await expect(linkedRow).toContainText('1 produit');
    await linkedRow.getByRole('button', { name: 'Voir la fiche de Papeterie du Plateau' }).click();
    const detail = page.getByRole('dialog', { name: 'Papeterie du Plateau' });
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('M. Ndiaye');
    await expect(detail).toContainText('Livraison le mardi.');
    await expect(detail.locator('.history-row', { hasText: 'Carnet de notes A5' })).toContainText(sku2);
    await detail.getByRole('link', { name: 'Ouvrir' }).click();
    await expect(page).toHaveURL(/#\/produits\//);
    await expect(page.locator('#pf-supplier option:checked')).toHaveText('Papeterie du Plateau');

    // 4. Export CSV du carnet.
    await page.goto('/#/fournisseurs');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Exporter CSV' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^fournisseurs-.*\.csv$/);

    // 5. Archiver le fournisseur : il quitte les actifs mais reste lié au produit.
    await linkedRow.getByRole('button', { name: 'Archiver Papeterie du Plateau' }).click();
    const confirmDialog = page.getByRole('dialog', { name: /Archiver « Papeterie du Plateau »/ });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.getByRole('button', { name: 'Archiver' }).click();
    await expect(page.locator('.toast', { hasText: 'Fournisseur archivé' })).toBeVisible();
    await expect(page.locator('table tbody tr', { hasText: 'Papeterie du Plateau' })).toHaveCount(0);
    await page.getByRole('tab', { name: /Archivés/ }).click();
    await expect(page.locator('table tbody tr', { hasText: 'Papeterie du Plateau' })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('produit à déclinaisons : chaque déclinaison reçoit des codes aléatoires distincts', async ({ page }) => {
    await completeSetup(page);
    await page.goto('/#/produits/nouveau');
    await page.fill('#pf-name', 'Affiche promo');
    await page.locator('#pf-variants').check();
    await page.getByRole('button', { name: 'Suivant' }).click();

    const skus = page.locator('input[id^="v-sku-"]');
    const barcodes = page.locator('input[id^="v-barcode-"]');
    await expect(skus).toHaveCount(1);
    await page.getByRole('button', { name: 'Ajouter une déclinaison' }).click();
    await expect(skus).toHaveCount(2);
    const [skuA, skuB] = [await skus.nth(0).inputValue(), await skus.nth(1).inputValue()];
    const [codeA, codeB] = [await barcodes.nth(0).inputValue(), await barcodes.nth(1).inputValue()];
    expect(skuA).toMatch(/^REF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(skuB).toMatch(/^REF-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
    expect(skuA).not.toBe(skuB);
    expect(codeA).toMatch(/^200\d{10}$/);
    expect(codeB).toMatch(/^200\d{10}$/);
    expect(codeA).not.toBe(codeB);

    // Sans libellé, le passage à l'étape suivante est refusé avec un message clair.
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.locator('.alert-error')).toContainText('libellé');

    const labels = page.locator('input[id^="v-label-"]');
    await labels.nth(0).fill('A3');
    await labels.nth(1).fill('A4');
    const prices = page.locator('input[id^="v-price-"]');
    await prices.nth(0).fill('1500');
    await prices.nth(1).fill('800');
    await page.getByRole('button', { name: 'Suivant' }).click();
    await expect(page.locator('.tile-preview')).toContainText('2 déclinaisons');
    await page.getByRole('button', { name: 'Créer le produit' }).click();
    await expect(page).toHaveURL(/#\/produits$/);
    await expect(page.locator('table tbody tr', { hasText: 'Affiche promo' })).toHaveCount(2);
    await expect(page.getByText('Affiche promo').first()).toBeVisible();
  });

  test('mobile 375 px : assistant produit et carnet fournisseurs sans débordement horizontal', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    await completeSetup(page);
    await page.goto('/#/produits/nouveau');
    await expectNoHorizontalOverflow(page);
    for (const name of ['Infos', 'Prix, stock, codes', 'Photo et aperçu']) {
      await page.locator('.wizard-step', { hasText: name }).click();
      await expectNoHorizontalOverflow(page);
    }
    await page.locator('.wizard-step', { hasText: 'Prix, stock, codes' }).click();
    const sku = page.locator('#pf-sku');
    const barcode = page.locator('#pf-barcode');
    const before = { sku: await sku.inputValue(), barcode: await barcode.inputValue() };
    expect(before.sku).toMatch(/^REF-[A-Z2-9]{6}$/);
    expect(before.barcode).toMatch(/^200\d{10}$/);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/reports/captures/mobile-375-produit-etape2.png', fullPage: true });
    await page.locator('.wizard-step', { hasText: 'Photo et aperçu' }).click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/reports/captures/mobile-375-produit-etape3.png', fullPage: true });

    await page.goto('/#/fournisseurs');
    await expectNoHorizontalOverflow(page);
    await page.locator('.page-actions').getByRole('button', { name: 'Nouveau fournisseur' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nouveau fournisseur' });
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await context.close();
  });
});
