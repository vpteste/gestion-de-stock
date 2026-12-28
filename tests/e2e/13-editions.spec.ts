import { expect, test, type Page } from '@playwright/test';
import { completeSetup, expectNoHorizontalOverflow } from './helpers';

const SHOTS = 'docs/reports/captures';

/** Capture pleine page depuis le haut du document, sans focus résiduel. */
async function cleanFullPageShot(page: Page, path: string): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path, fullPage: true });
}

test.describe('Édition d’essai et fonctions Premium', () => {
  test('badge Version d’essai, page Premium depuis l’administration, mobile 375 px et thème sombre', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await completeSetup(page);
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 8000 });

    // La version d'essai affiche un badge discret dans la barre supérieure.
    const badge = page.locator('.topbar .edition-badge');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAccessibleName("Version d'essai");
    await expect(badge.locator('.edition-badge-full')).toBeVisible();

    // La page Premium est accessible depuis la section Administration.
    const premiumLink = page.locator('.sidebar-nav').getByRole('link', { name: 'Premium' });
    await expect(premiumLink).toBeVisible();
    await premiumLink.click();
    await expect(page).toHaveURL(/#\/premium$/);
    await expect(page.getByRole('heading', { level: 1, name: 'StockFacile Premium' })).toBeVisible();

    for (const feature of [
      'Synchronisation multi-appareils',
      'Rapports avancés',
      'Sauvegarde cloud',
      'Multi-boutiques',
    ]) {
      await expect(page.getByRole('heading', { level: 2, name: feature })).toBeVisible();
    }
    await expect(page.getByText('Vos données restent stockées localement sur cet appareil.')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/desktop-essai-premium.png`);

    // Mobile 375 px : badge toujours visible (libellé court « Essai »), aucun débordement horizontal.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.waitForTimeout(250);
    await expect(badge).toBeVisible();
    await expect(badge).toHaveAccessibleName("Version d'essai");
    await expect(badge.locator('.edition-badge-short')).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/mobile-375-premium.png`);

    // Thème sombre : les variables sombres restent appliquées sur la page Premium.
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.waitForTimeout(250);
    const colors = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        scheme: style.colorScheme,
        bg: style.getPropertyValue('--bg').trim(),
        bodyBg: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(colors.scheme).toBe('dark');
    expect(colors.bg).toBe('#111411');
    expect(colors.bodyBg).toBe('rgb(17, 20, 17)');
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/sombre-premium.png`);

    expect(errors).toEqual([]);
  });
});
