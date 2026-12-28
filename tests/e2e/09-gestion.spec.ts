import { expect, test } from '@playwright/test';
import { ADMIN, completeSetup, expectNoHorizontalOverflow, login } from './helpers';

test.describe('Verrouillage de la Gestion par mot de passe administrateur', () => {
  test('la Gestion est verrouillée à l’ouverture, se déverrouille avec le bon mot de passe et se reverrouille', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    await completeSetup(page, { unlock: false });
    const topbarLock = page.locator('.topbar').getByRole('button', { name: 'Verrouiller la Gestion' });
    await expect(topbarLock).toHaveCount(0);

    // 1. Les cinq pages de Gestion demandent le mot de passe administrateur.
    for (const route of ['/#/produits', '/#/stock', '/#/ventes', '/#/clients', '/#/fournisseurs']) {
      await page.goto(route);
      await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();
      await expect(page.locator('#gestion-password')).toBeVisible();
    }

    // 2. Mauvais mot de passe : refusé et signalé, la page reste verrouillée.
    await page.goto('/#/produits');
    await page.fill('#gestion-password', 'mauvais-mot-de-passe');
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(page.locator('.alert-error')).toContainText('Mot de passe incorrect.');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();
    await expect(page.locator('#gestion-password')).toHaveValue('');

    // 3. Bon mot de passe : la page demandée s'affiche, le bouton « Verrouiller » apparaît.
    await page.fill('#gestion-password', ADMIN.password);
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Produits' })).toBeVisible();
    await expect(topbarLock).toBeVisible();
    await page.goto('/#/fournisseurs');
    await expect(page.getByRole('heading', { level: 1, name: 'Fournisseurs' })).toBeVisible();

    // 4. Verrouiller à la main : la page courante redemande le mot de passe.
    await topbarLock.click();
    await expect(page.locator('.toast', { hasText: 'Gestion verrouillée' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();
    await expect(topbarLock).toHaveCount(0);

    // 5. Un rechargement de page reverrouille la Gestion.
    await page.fill('#gestion-password', ADMIN.password);
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Fournisseurs' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();

    // 6. Déconnexion puis reconnexion : la Gestion reste verrouillée.
    await page.goto('/#/');
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await login(page, ADMIN.username, ADMIN.password);
    await page.goto('/#/produits');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();

    // 7. Le tableau de bord et la caisse ne sont pas verrouillés.
    await page.goto('/#/');
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
    await page.goto('/#/caisse');
    await expect(page.getByRole('heading', { level: 1, name: 'Caisse' })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('mobile 375 px : écran de verrouillage lisible, sans débordement, bouton Verrouiller accessible', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 375, height: 812 },
      isMobile: true,
      hasTouch: true,
      locale: 'fr-FR',
      timezoneId: 'Africa/Dakar',
    });
    const page = await context.newPage();
    await completeSetup(page, { unlock: false });

    await page.goto('/#/produits');
    await expect(page.getByRole('heading', { level: 1, name: 'Gestion verrouillée' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/reports/captures/mobile-375-gestion-verrouillee.png', fullPage: true });

    await page.fill('#gestion-password', ADMIN.password);
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Produits' })).toBeVisible();
    const lockBtn = page.locator('.topbar').getByRole('button', { name: 'Verrouiller la Gestion' });
    await expect(lockBtn).toBeVisible();
    await expect(lockBtn).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    const box = await lockBtn.boundingBox();
    expect(Math.round(box!.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box!.height)).toBeGreaterThanOrEqual(44);
    await page.screenshot({ path: 'docs/reports/captures/mobile-375-produits-verrouiller.png', fullPage: false });
    await context.close();
  });
});
