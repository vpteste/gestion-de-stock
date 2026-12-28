import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, BUSINESS, completeSetup, expectNoHorizontalOverflow, login, unlockGestion } from './helpers';

const SHOTS = 'docs/reports/captures';
const KEY_PATTERN = /^SF(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/;

/** Attend la disparition des notifications pour des captures lisibles. */
async function waitForToastsGone(page: Page): Promise<void> {
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 8000 });
}

/** Capture pleine page depuis le haut du document, sans focus résiduel. */
async function cleanFullPageShot(page: Page, path: string): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    window.scrollTo(0, 0);
  });
  await page.screenshot({ path, fullPage: true });
}

async function expectOnLoginWithNotice(page: Page, text: string): Promise<void> {
  await expect(page).toHaveURL(/#\/login$/);
  await expect(page.locator('.alert-info')).toContainText(text);
}

/** Remplit la page de récupération et soumet le formulaire. */
async function submitRecovery(
  page: Page,
  input: { username?: string; key: string; password: string; confirm?: string },
): Promise<void> {
  await page.fill('#recovery-username', input.username ?? ADMIN.username);
  await page.fill('#recovery-key', input.key);
  await page.fill('#recovery-password', input.password);
  await page.fill('#recovery-confirm', input.confirm ?? input.password);
  await page.getByRole('button', { name: 'Réinitialiser le mot de passe' }).click();
}

test.describe('Clé de secours administrateur et récupération du mot de passe', () => {
  test('la configuration affiche la clé une seule fois, puis la récupération rétablit l’accès', async ({
    page,
    context,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);

    // 1. Assistant de premier lancement jusqu'à l'écran « Votre clé de secours ».
    await page.goto('/');
    await expect(page).toHaveURL(/#\/setup$/);
    await page.locator('#setup-business').fill(BUSINESS);
    await page.fill('#setup-name', ADMIN.name);
    await page.fill('#setup-username', ADMIN.username);
    await page.fill('#setup-password', ADMIN.password);
    await page.fill('#setup-confirm', ADMIN.password);
    await page.locator('form button[type="submit"]').click();

    const keyValue = page.getByTestId('recovery-key');
    await expect(keyValue).toBeVisible();
    const recoveryKey = (await keyValue.textContent())?.trim() ?? '';
    expect(recoveryKey).toMatch(KEY_PATTERN);
    await expect(page.getByRole('heading', { level: 1, name: 'Conservez cette clé' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/desktop-cle-secours-setup.png`);

    // Le bouton Continuer reste bloqué tant que la clé n'est pas acquittée.
    const continueButton = page.getByRole('button', { name: 'Continuer vers StockFacile' });
    await expect(continueButton).toBeDisabled();
    await expect(page.locator('#recovery-saved')).not.toBeChecked();

    // Copie dans le presse-papiers.
    await page.getByRole('button', { name: 'Copier la clé' }).click();
    await expect(page.locator('.toast', { hasText: 'Clé de secours copiée.' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(recoveryKey);

    // Téléchargement du fichier texte.
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger (.txt)' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('stockfacile-cle-secours.txt');
    const fileContent = readFileSync((await download.path())!, 'utf8');
    expect(fileContent).toContain(recoveryKey);
    expect(fileContent).toContain('clé de secours');

    await page.locator('#recovery-saved').check();
    await expect(continueButton).toBeEnabled();
    await continueButton.click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();

    // 2. Carte « Clé de secours administrateur » dans Utilisateurs.
    await unlockGestion(page, ADMIN.password);
    await page.goto('/#/utilisateurs');
    const card = page.locator('.security-card');
    await expect(card.getByRole('heading', { name: 'Clé de secours administrateur' })).toBeVisible();
    await expect(card.locator('.badge')).toHaveText('Clé de secours définie');
    await expect(card.getByRole('button', { name: 'Régénérer la clé' })).toBeVisible();
    await waitForToastsGone(page);
    await cleanFullPageShot(page, `${SHOTS}/desktop-utilisateurs-cle-secours.png`);

    // 3. Page de récupération accessible pendant une session ouverte (lien de la connexion).
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await expect(page.getByRole('link', { name: 'Mot de passe oublié ?' })).toBeVisible();
    await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(page).toHaveURL(/#\/recuperation$/);
    await cleanFullPageShot(page, `${SHOTS}/desktop-recuperation.png`);

    // 4. Mauvaise clé : message générique, aucun changement de mot de passe.
    await submitRecovery(page, {
      key: 'SF-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ',
      password: 'nouveau123',
    });
    await expect(page.locator('.alert-error')).toHaveText('Identifiant ou clé de secours incorrect.');
    await expect(page).toHaveURL(/#\/recuperation$/);

    // 5. Bonne clé (saisie tolérante : minuscules, espaces, sans préfixe).
    const typedKey = recoveryKey.replace(/^SF-/, '').toLowerCase().replace(/-/g, ' ');
    await submitRecovery(page, { key: typedKey, password: 'nouveau123' });
    await expectOnLoginWithNotice(page, 'Mot de passe réinitialisé');
    await cleanFullPageShot(page, `${SHOTS}/desktop-connexion-mot-de-passe-reinitialise.png`);

    // 6. Ancien mot de passe refusé, nouveau accepté.
    await page.fill('#login-username', ADMIN.username);
    await page.fill('#login-password', ADMIN.password);
    await page.locator('form button[type="submit"]').click();
    await expect(page.locator('.alert-error')).toContainText('Identifiant ou mot de passe incorrect.');
    await login(page, ADMIN.username, 'nouveau123');
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();

    // 7. Journal d'audit : création de clé, échec puis succès de récupération.
    await page.goto('/#/audit');
    const rows = page.locator('.audit-table tbody tr');
    await expect(rows.filter({ hasText: 'Clé de secours créée' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Échec de récupération de mot de passe' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Mot de passe récupéré' })).toHaveCount(1);

    expect(errors).toEqual([]);
  });

  test('la récupération depuis une session ouverte déconnecte puis régénérer la clé invalide l’ancienne', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });

    const recoveryKey = await completeSetup(page);

    // 1. Récupération sans être déconnecté : la session est fermée et un message s'affiche.
    await page.goto('/#/recuperation');
    await submitRecovery(page, { key: recoveryKey, password: 'premier123' });
    await expectOnLoginWithNotice(page, 'Mot de passe réinitialisé');
    await page.goto('/#/');
    await expect(page).toHaveURL(/#\/login$/);
    await login(page, ADMIN.username, 'premier123');
    await expect(page).toHaveURL(/#\/$/);

    // 2. Régénération : mauvais mot de passe refusé, bon mot de passe accepté.
    await unlockGestion(page, 'premier123');
    await page.goto('/#/utilisateurs');
    const card = page.locator('.security-card');
    await card.getByRole('button', { name: 'Régénérer la clé' }).click();
    const confirmDialog = page.getByRole('dialog', { name: 'Régénérer la clé de secours' });
    await expect(confirmDialog).toBeVisible();
    await confirmDialog.locator('#recovery-current-password').fill('mauvais-mot-de-passe');
    await confirmDialog.getByRole('button', { name: 'Régénérer la clé' }).click();
    await expect(confirmDialog.locator('.alert-error')).toContainText('Mot de passe incorrect.');
    await expect(card.locator('.badge')).toHaveText('Clé de secours définie');

    await confirmDialog.locator('#recovery-current-password').fill('premier123');
    await confirmDialog.getByRole('button', { name: 'Régénérer la clé' }).click();
    const keyDialog = page.getByRole('dialog', { name: 'Nouvelle clé de secours' });
    await expect(keyDialog).toBeVisible();
    const newKey = (await keyDialog.getByTestId('recovery-key').textContent())?.trim() ?? '';
    expect(newKey).toMatch(KEY_PATTERN);
    expect(newKey).not.toBe(recoveryKey);

    // L'acquittement est obligatoire pour fermer la modale et confirmer l'enregistrement.
    const closeButton = keyDialog.getByRole('button', { name: 'J’ai enregistré la nouvelle clé' });
    await expect(closeButton).toBeDisabled();
    await waitForToastsGone(page);
    await page.screenshot({ path: `${SHOTS}/desktop-regenerer-cle-secours.png`, fullPage: true });
    await keyDialog.locator('#recovery-new-saved').check();
    await expect(closeButton).toBeEnabled();
    await closeButton.click();
    await expect(keyDialog).toBeHidden();
    await expect(card.locator('.badge')).toHaveText('Clé de secours définie');

    // 3. L'ancienne clé est immédiatement refusée, la nouvelle fonctionne.
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(page).toHaveURL(/#\/recuperation$/);
    await submitRecovery(page, { key: recoveryKey, password: 'second123' });
    await expect(page.locator('.alert-error')).toHaveText('Identifiant ou clé de secours incorrect.');
    await submitRecovery(page, { key: newKey, password: 'second123' });
    await expectOnLoginWithNotice(page, 'Mot de passe réinitialisé');
    await login(page, ADMIN.username, 'second123');
    await expect(page).toHaveURL(/#\/$/);

    // 4. Audit de la régénération et de la récupération.
    await page.goto('/#/audit');
    const rows = page.locator('.audit-table tbody tr');
    await expect(rows.filter({ hasText: 'Clé de secours régénérée' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Échec de régénération de clé' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Mot de passe récupéré' })).toHaveCount(2);

    expect(errors).toEqual([]);
  });

  test('une sauvegarde sans clé est acceptée et la page de récupération l’explique clairement', async ({ page }) => {
    await completeSetup(page);

    // 1. Exporter la sauvegarde puis retirer le hachage de clé (installation antérieure).
    await page.goto('/#/donnees');
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Télécharger la sauvegarde' }).click();
    const download = await downloadPromise;
    const raw = JSON.parse(readFileSync((await download.path())!, 'utf8'));
    expect(typeof raw.data.settings[0].recoveryKeyHash).toBe('string');
    delete raw.data.settings[0].recoveryKeyHash;

    // 2. Restaurer la sauvegarde sans clé.
    await page.locator('#restore-file').setInputFiles({
      name: 'sauvegarde-sans-cle.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(raw), 'utf8'),
    });
    const preview = page.getByRole('dialog', { name: 'Restaurer cette sauvegarde ?' });
    await preview.getByRole('button', { name: 'Remplacer et restaurer' }).click();
    const confirm = page.getByRole('dialog', { name: /Remplacer toutes les données/ });
    await confirm.getByRole('button', { name: 'Remplacer et restaurer' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await login(page, ADMIN.username, ADMIN.password);

    // 3. La page de récupération explique l'absence de clé et bloque l'envoi.
    await page.goto('/#/recuperation');
    await expect(page.locator('.alert-warn')).toContainText('Aucune clé de secours n’est définie');
    await expect(page.getByRole('button', { name: 'Réinitialiser le mot de passe' })).toBeDisabled();

    // 4. La carte Utilisateurs propose de générer une clé, qui devient fonctionnelle.
    await unlockGestion(page, ADMIN.password);
    await page.goto('/#/utilisateurs');
    const card = page.locator('.security-card');
    await expect(card.locator('.badge')).toHaveText('Aucune clé de secours définie');
    await card.getByRole('button', { name: 'Générer une clé' }).click();
    const dialog = page.getByRole('dialog', { name: 'Générer une clé de secours' });
    await dialog.locator('#recovery-current-password').fill(ADMIN.password);
    await dialog.getByRole('button', { name: 'Générer la clé' }).click();
    const keyDialog = page.getByRole('dialog', { name: 'Votre clé de secours' });
    const generated = (await keyDialog.getByTestId('recovery-key').textContent())?.trim() ?? '';
    expect(generated).toMatch(KEY_PATTERN);
    await keyDialog.locator('#recovery-new-saved').check();
    await keyDialog.getByRole('button', { name: 'J’ai enregistré la clé' }).click();
    await expect(keyDialog).toBeHidden();
    await expect(card.locator('.badge')).toHaveText('Clé de secours définie');

    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(page).toHaveURL(/#\/recuperation$/);
    await expect(page.locator('.alert-warn')).toHaveCount(0);
    await submitRecovery(page, { key: generated, password: 'genere123' });
    await expectOnLoginWithNotice(page, 'Mot de passe réinitialisé');
    await login(page, ADMIN.username, 'genere123');
    await expect(page).toHaveURL(/#\/$/);
  });

  test('mobile 375 px : écran de clé, récupération et carte Utilisateurs sans débordement', async ({ browser }) => {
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

    // 1. Écran de clé de secours au format mobile.
    await page.goto('/');
    await page.locator('#setup-business').fill(BUSINESS);
    await page.fill('#setup-name', ADMIN.name);
    await page.fill('#setup-username', ADMIN.username);
    await page.fill('#setup-password', ADMIN.password);
    await page.fill('#setup-confirm', ADMIN.password);
    const demoCheckbox = page.locator('#setup-demo');
    if (await demoCheckbox.isChecked()) await demoCheckbox.click();
    await page.locator('form button[type="submit"]').click();
    const keyValue = page.getByTestId('recovery-key');
    await expect(keyValue).toBeVisible();
    const recoveryKey = (await keyValue.textContent())?.trim() ?? '';
    expect(recoveryKey).toMatch(KEY_PATTERN);
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/mobile-375-cle-secours-setup.png`);

    // La clé longue ne déborde pas et les boutons empilés restent lisibles.
    const box = await keyValue.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(343);
    await page.locator('#recovery-saved').check();
    await page.getByRole('button', { name: 'Continuer vers StockFacile' }).click();
    await expect(page).toHaveURL(/#\/$/);

    // 2. Déconnexion, connexion et page de récupération au format mobile.
    await page.locator('.topbar').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await waitForToastsGone(page);
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/mobile-375-connexion.png`);
    await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
    await expect(page).toHaveURL(/#\/recuperation$/);
    await expectNoHorizontalOverflow(page);
    await cleanFullPageShot(page, `${SHOTS}/mobile-375-recuperation.png`);

    // 3. Carte Utilisateurs au format mobile.
    await page.goto('/#/login');
    await login(page, ADMIN.username, ADMIN.password);
    await unlockGestion(page, ADMIN.password);
    await page.goto('/#/utilisateurs');
    const card = page.locator('.security-card');
    await expect(card).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await waitForToastsGone(page);
    await cleanFullPageShot(page, `${SHOTS}/mobile-375-utilisateurs-cle-secours.png`);
    await card.getByRole('button', { name: 'Régénérer la clé' }).click();
    const dialog = page.getByRole('dialog', { name: 'Régénérer la clé de secours' });
    await expect(dialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: `${SHOTS}/mobile-375-regenerer-cle-modale.png`, fullPage: false });
    await dialog.locator('#recovery-current-password').fill(ADMIN.password);
    await dialog.getByRole('button', { name: 'Régénérer la clé' }).click();
    const keyDialog = page.getByRole('dialog', { name: 'Nouvelle clé de secours' });
    await expect(keyDialog).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await keyDialog.locator('#recovery-new-saved').scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/mobile-375-nouvelle-cle-modale.png`, fullPage: false });
    await keyDialog.locator('#recovery-new-saved').check();
    await keyDialog.getByRole('button', { name: 'J’ai enregistré la nouvelle clé' }).click();
    await expect(keyDialog).toBeHidden();

    expect(errors).toEqual([]);
  });

  test('thème sombre : écran de clé et page de récupération', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/');
    await page.locator('#setup-business').fill(BUSINESS);
    await page.fill('#setup-name', ADMIN.name);
    await page.fill('#setup-username', ADMIN.username);
    await page.fill('#setup-password', ADMIN.password);
    await page.fill('#setup-confirm', ADMIN.password);
    const demoCheckbox = page.locator('#setup-demo');
    if (await demoCheckbox.isChecked()) await demoCheckbox.click();
    await page.locator('form button[type="submit"]').click();
    await expect(page.getByTestId('recovery-key')).toBeVisible();
    await cleanFullPageShot(page, `${SHOTS}/sombre-desktop-1440-cle-secours.png`);
    await page.locator('#recovery-saved').check();
    await page.getByRole('button', { name: 'Continuer vers StockFacile' }).click();
    await expect(page).toHaveURL(/#\/$/);

    await waitForToastsGone(page);
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await expect(page).toHaveURL(/#\/login$/);
    await page.goto('/#/recuperation');
    await expect(page.getByRole('heading', { level: 1, name: 'Mot de passe oublié' })).toBeVisible();
    await cleanFullPageShot(page, `${SHOTS}/sombre-desktop-1440-recuperation.png`);
  });
});
