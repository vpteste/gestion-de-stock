import { expect, test, type Page } from '@playwright/test';
import { completeSetup, expectNoHorizontalOverflow } from './helpers';

const SHOTS = 'docs/reports/captures';

async function assertNoOverflowOnMainPages(page: Page, routes: string[]): Promise<void> {
  for (const route of routes) {
    await page.goto(route);
    await page.waitForTimeout(250);
    await expectNoHorizontalOverflow(page);
  }
}

test.describe('Responsive, thème sombre et mouvement réduit', () => {
  test('mobile 375 px : navigation inférieure, panier en feuille, paiement et absence de débordement', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await completeSetup(page);
    await page.waitForTimeout(3500); // laisse le toast d'accueil disparaître pour les captures
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `${SHOTS}/mobile-375-tableau-de-bord.png`, fullPage: true });

    // Navigation inférieure : 4 liens + le bouton « Plus ».
    const bottomNav = page.locator('.bottom-nav');
    await expect(bottomNav).toBeVisible();
    await expect(bottomNav.locator('a.bottom-link')).toHaveCount(4);
    await expect(bottomNav.locator('button.bottom-more')).toHaveCount(1);
    await expect(page.locator('.sidebar')).toBeHidden();

    // Caisse mobile : ajout au panier, barre flottante puis feuille panier.
    await bottomNav.getByRole('link', { name: 'Caisse' }).click();
    await expect(page).toHaveURL(/#\/caisse$/);
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: /Ajouter Sac papier kraft au panier/ }).click();
    const cartBar = page.locator('.cart-bar');
    await expect(cartBar).toBeVisible();
    await expect(cartBar).toContainText(/1\s?200/);
    await page.screenshot({ path: `${SHOTS}/mobile-375-caisse.png`, fullPage: false });

    await cartBar.getByRole('button', { name: 'Voir le panier' }).click();
    const sheet = page.locator('.cart-sheet');
    await expect(sheet).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/mobile-375-panier.png`, fullPage: false });
    const checkout = sheet.getByRole('button', { name: /^Encaisser 1\s?200/ });
    // La feuille défile pour atteindre le paiement, comme le ferait l'utilisateur.
    await checkout.scrollIntoViewIfNeeded();
    await expect(checkout).toBeInViewport();
    await page.screenshot({ path: `${SHOTS}/mobile-375-panier-paiement.png`, fullPage: false });
    await checkout.click();

    const success = page.getByRole('dialog', { name: 'Vente enregistrée' });
    await expect(success).toBeVisible();
    const box = await success.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(375);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/mobile-375-vente-ok.png`, fullPage: false });
    await success.getByRole('button', { name: 'Nouvelle vente' }).click();
    await expect(success).toBeHidden();

    // Menu « Plus » : accès aux autres pages.
    await page.locator('.bottom-nav .bottom-more').click();
    const more = page.locator('.modal-sheet');
    await expect(more).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/mobile-375-plus.png`, fullPage: false });
    await expect(more.getByRole('link', { name: 'Paramètres' })).toBeVisible();
    await more.getByRole('link', { name: 'Ventes' }).click();
    await expect(page).toHaveURL(/#\/ventes$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Ventes' })).toBeVisible();

    // Reçu sur mobile.
    await page.locator('table tbody tr').first().getByRole('link', { name: /Voir le reçu/ }).click();
    await expect(page.locator('.receipt-paper')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `${SHOTS}/mobile-375-recu.png`, fullPage: true });

    await assertNoOverflowOnMainPages(page, ['/#/', '/#/stock', '/#/clients', '/#/fournisseurs', '/#/utilisateurs', '/#/audit', '/#/donnees', '/#/parametres', '/#/produits/nouveau']);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('mobile paysage 812×375 : la caisse et le panier restent utilisables', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 812, height: 375 },
      isMobile: true,
      hasTouch: true,
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    await completeSetup(page);
    await page.goto('/#/caisse');
    await page.getByRole('button', { name: /Ajouter Encre noire compatible au panier/ }).click();
    const cartBar = page.locator('.cart-bar');
    await expect(cartBar).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await cartBar.getByRole('button', { name: 'Voir le panier' }).click();
    const sheet = page.locator('.cart-sheet');
    await expect(sheet).toBeVisible();
    const sheetBox = await sheet.boundingBox();
    expect(sheetBox!.width).toBeLessThanOrEqual(812);
    await expect(sheet.getByRole('button', { name: /^Encaisser 8\s?500/ })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/mobile-paysage-caisse.png`, fullPage: false });

    // Les boutons principaux respectent la cible tactile de 44 px.
    const sizes = await page.evaluate(() => {
      const selectors = ['.bottom-link', '.icon-btn', '.stepper-btn', '.segmented-btn'];
      const result: Record<string, number> = {};
      for (const selector of selectors) {
        const element = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
          (candidate) => candidate.getBoundingClientRect().height > 0 && candidate.getBoundingClientRect().width > 0,
        );
        if (element) result[selector] = Math.round(element.getBoundingClientRect().height);
      }
      return result;
    });
    expect(Object.keys(sizes).sort()).toEqual(['.bottom-link', '.icon-btn', '.segmented-btn', '.stepper-btn']);
    for (const [selector, height] of Object.entries(sizes)) {
      expect(height, `cible tactile ${selector}`).toBeGreaterThanOrEqual(44);
    }
    await context.close();
  });

  test('thème sombre et mouvement réduit respectés', async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      colorScheme: 'dark',
      reducedMotion: 'reduce',
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    await completeSetup(page);
    await page.waitForTimeout(3500);
    const colors = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        scheme: style.colorScheme,
        bg: style.getPropertyValue('--bg').trim(),
        surface: style.getPropertyValue('--surface').trim(),
        ink: style.getPropertyValue('--ink').trim(),
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(colors.scheme).toBe('dark');
    expect(colors.bg).toBe('#111411');
    expect(colors.bodyBg).toBe('rgb(17, 20, 17)');

    // Mouvement réduit : les transitions sont neutralisées.
    const durations = await page.evaluate(() => {
      const element = document.querySelector<HTMLElement>('.btn');
      if (!element) return [] as string[];
      return getComputedStyle(element).transitionDuration.split(',').map((value) => value.trim());
    });
    expect(durations.length).toBeGreaterThan(0);
    for (const value of durations) {
      // 0.01ms (valeur de neutralisation) vaut 1e-05s une fois calculé par le navigateur.
      expect(parseFloat(value), `transitionDuration=${value}`).toBeLessThanOrEqual(0.001);
    }

    await page.screenshot({ path: `${SHOTS}/sombre-tableau-de-bord.png`, fullPage: false });
    await page.goto('/#/caisse');
    await page.waitForTimeout(3500);
    await page.getByRole('button', { name: /Ajouter Sac papier kraft au panier/ }).click();
    await page.screenshot({ path: `${SHOTS}/sombre-caisse.png`, fullPage: false });
    await context.close();
  });
});
