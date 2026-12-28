import { expect, test } from '@playwright/test';
import { ADMIN, completeSetup, expectNoHorizontalOverflow, goOfflineAndReload, login, unlockGestion } from './helpers';

const MASK = '••••';

test.describe('Masquer / révéler les montants', () => {
  test('le bouton masque les montants sur les écrans de vente et de gestion, l’état persiste et les reçus restent lisibles', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await completeSetup(page);
    const toggle = page.getByRole('button', { name: 'Masquer les montants' });

    // 1. Montants visibles au départ (données de démonstration : 28 600 F CFA aujourd'hui).
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.kpi-value').first()).toContainText(/28\s?600/);
    await expect(page.locator('.rank-value').first()).toContainText(/12\s?500/);
    await expect(page.locator('.table tbody tr').first()).toContainText(/3\s?600/);

    // 2. Masquer : KPI, graphique, meilleures ventes et dernières ventes.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    const kpiValues = await page.locator('.kpi-value').allInnerTexts();
    expect(kpiValues[1]).toBe(`${MASK} F CFA`);
    expect(kpiValues[3]).toBe(`${MASK} F CFA`);
    // Les quantités (articles vendus) restent visibles : seuls les montants sont masqués.
    expect(kpiValues[2]).toMatch(/\d/);
    await expect(page.locator('.chart-card')).not.toContainText(/\d\s?F CFA|\d\s?k\s?F|\d\s?k/);
    for (const text of await page.locator('.rank-value').allInnerTexts()) {
      expect(text).toBe(`${MASK} F CFA`);
    }
    const recentTotals = await page.locator('.table tbody tr td.num strong').allInnerTexts();
    expect(recentTotals.length).toBeGreaterThan(0);
    for (const text of recentTotals) expect(text).toBe(`${MASK} F CFA`);

    // 3. L'état survit à un rechargement.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    await expect(page.getByRole('button', { name: 'Masquer les montants' })).toHaveAttribute('aria-pressed', 'true');

    // Le rechargement reverrouille la Gestion : on la déverrouille pour la suite du parcours.
    await unlockGestion(page, ADMIN.password);

    // 4. Caisse : prix des tuiles, panier, paiement et modale de succès masqués.
    await page.goto('/#/caisse');
    await expect(page.locator('.tile-price').first()).toHaveText(`${MASK} F CFA`);
    for (const text of await page.locator('.tile-price').allInnerTexts()) expect(text).toBe(`${MASK} F CFA`);
    const ramette = page.getByRole('button', { name: /Ajouter Ramette papier A4 80g/ });
    await expect(ramette).toHaveAttribute('aria-label', /•••• F CFA/);
    await ramette.click();
    await expect(page.locator('.cart-line-amount')).toHaveText(`${MASK} F CFA`);
    await expect(page.locator('.cart-line-meta')).toHaveText(`${MASK} F CFA / rame`);
    const summaryText = await page.locator('.cart-summary').innerText();
    expect(summaryText).toContain(`${MASK} F CFA`);
    expect(summaryText).not.toMatch(/\d/);
    // Les montants rapides (qui révèlent un ordre de grandeur) sont masqués eux aussi.
    await expect(page.locator('.quick-amounts')).toHaveCount(0);

    // Le champ « Montant reçu » n'affiche pas le total tant que le caissier ne l'a pas saisi.
    const cash = page.locator('#pos-cash');
    await expect(cash).toHaveValue('');
    const checkout = page.getByRole('button', { name: /^Encaisser/ });
    await expect(checkout).toBeDisabled();
    await expect(checkout).toContainText(`${MASK} F CFA`);
    // Paiement explicite : le caissier saisit le montant reçu (bouton Exact).
    await page.getByRole('button', { name: 'Exact', exact: true }).click();
    await expect(cash).toHaveValue('3500');
    await expect(checkout).toBeEnabled();
    await checkout.click();

    const success = page.getByRole('dialog', { name: 'Vente enregistrée' });
    await expect(success).toBeVisible();
    await expect(success.locator('.success-total')).toHaveText(`${MASK} F CFA`);

    // 5. Le reçu reste un document lisible avec ses montants réels (écran, impression, PDF).
    await success.getByRole('link', { name: 'Voir le reçu' }).click();
    const paper = page.locator('.receipt-paper');
    await expect(paper).toContainText('Ramette papier A4 80g');
    await expect(paper).toContainText(/3\s?500\s?F\s?CFA/);

    // 6. Produits, ventes et clients masquent aussi leurs montants.
    await page.goto('/#/produits');
    const productsText = await page.locator('.table tbody').innerText();
    expect(productsText).toContain(`${MASK} F CFA`);
    expect(productsText).not.toMatch(/\d\s?F\s?CFA/);

    await page.goto('/#/ventes');
    const pills = await page.locator('.stat-pill-value').allInnerTexts();
    expect(pills[1]).toBe(`${MASK} F CFA`);
    expect(pills[2]).toBe(`${MASK} F CFA`);
    expect(pills[0]).not.toContain('F CFA');
    expect(pills[3]).not.toContain('F CFA');
    const saleTotals = await page.locator('.table tbody tr td.num strong').allInnerTexts();
    expect(saleTotals.length).toBe(6);
    for (const text of saleTotals) expect(text).toBe(`${MASK} F CFA`);
    // Le détail d'une vente est masqué lui aussi.
    await page.locator('table tbody tr').first().getByRole('button', { name: /Voir le détail/ }).click();
    const detail = page.getByRole('dialog', { name: /Vente V-/ });
    await expect(detail).toBeVisible();
    await expect(detail.locator('.sale-detail-lines strong').first()).toHaveText(`${MASK} F CFA`);
    for (const text of await detail.locator('.sale-detail-lines .cell-sub').allInnerTexts()) {
      expect(text).toContain(`${MASK} F CFA`);
      expect(text).not.toMatch(/\d[\d\s.,]*F\s?CFA/);
    }
    await expect(detail.locator('.sale-detail-total dd')).toHaveText(`${MASK} F CFA`);
    await expect(detail.locator('.detail-grid')).not.toContainText(/\d[\d\s.,]*F\s?CFA/);
    await detail.getByRole('button', { name: 'Fermer' }).first().click();

    await page.goto('/#/clients');
    const clientsText = await page.locator('.table tbody').innerText();
    expect(clientsText).toContain(`${MASK} F CFA`);
    expect(clientsText).not.toMatch(/\d\s?F\s?CFA/);

    // 7. Révéler : les montants réels reviennent (28 600 + 3 500 = 32 100 F CFA aujourd'hui).
    await page.goto('/#/');
    await page.getByRole('button', { name: 'Masquer les montants' }).click();
    await expect(page.getByRole('button', { name: 'Masquer les montants' })).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.kpi-value').first()).toContainText(/32\s?100/);
    await page.goto('/#/caisse');
    await expect(page.locator('.tile-price').first()).toContainText(/F\s?CFA/);
    await expect(page.locator('.tile-price').first()).not.toContainText(MASK);

    // 8. La préférence est propre à l'appareil : elle survit à la déconnexion.
    await page.getByRole('button', { name: 'Masquer les montants' }).click();
    await page.goto('/#/');
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await login(page, ADMIN.username, ADMIN.password);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    await page.getByRole('button', { name: 'Masquer les montants' }).click();
    await expect(page.locator('.kpi-value').first()).toContainText(/32\s?100/);

    expect(errors).toEqual([]);
  });

  test('mobile 375 px : bouton accessible en ligne et hors ligne, aucun débordement', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    await completeSetup(page);
    await expectNoHorizontalOverflow(page);

    const topbarToggle = page.locator('.topbar').getByRole('button', { name: 'Masquer les montants' });
    await expect(topbarToggle).toBeVisible();
    const toggleBox = await topbarToggle.boundingBox();
    expect(Math.round(toggleBox!.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(toggleBox!.height)).toBeGreaterThanOrEqual(44);

    await topbarToggle.click();
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    await expectNoHorizontalOverflow(page);

    // Hors ligne après rechargement : la pastille s'allonge, le bouton reste utilisable.
    await goOfflineAndReload(page, context);
    await expectNoHorizontalOverflow(page);
    await expect(page.locator('.kpi-value').first()).toHaveText(`${MASK} F CFA`);
    await expect(topbarToggle).toBeVisible();
    await expect(topbarToggle).toBeInViewport();

    await page.goto('/#/caisse');
    await expect(page.locator('.tile-price').first()).toHaveText(`${MASK} F CFA`);
    await expectNoHorizontalOverflow(page);
    await context.close();
  });
});
