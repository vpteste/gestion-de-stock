import { expect, type BrowserContext, type Page } from '@playwright/test';

export const ADMIN = { name: 'Awa Diallo', username: 'admin', password: 'admin123' };
export const BUSINESS = 'Imprimerie Teranga';

export interface SetupOptions {
  demo?: boolean;
  business?: string;
  currency?: string;
  username?: string;
  password?: string;
  /** Déverrouille la section Gestion après la configuration (vrai par défaut). */
  unlock?: boolean;
  /** URL de départ (par défaut « / » ; peut pointer vers un déploiement sous un sous-chemin). */
  url?: string;
}

/**
 * Déverrouille la section Gestion avec le mot de passe administrateur si l'écran de
 * verrouillage s'affiche, puis revient au tableau de bord.
 */
export async function unlockGestion(page: Page, password = ADMIN.password): Promise<void> {
  await page.goto('/#/produits');
  const lockInput = page.locator('#gestion-password');
  if (await lockInput.isVisible().catch(() => false)) {
    await lockInput.fill(password);
    await page.getByRole('button', { name: 'Déverrouiller' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Produits' })).toBeVisible();
  }
  await page.goto('/#/');
  await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
}

/**
 * Termine l'assistant de premier lancement : création de l'espace, écran de la clé de
 * secours (acquittement obligatoire), puis arrivée sur le tableau de bord.
 * Renvoie la clé de secours affichée une seule fois.
 */
export async function completeSetup(page: Page, options: SetupOptions = {}): Promise<string> {
  const {
    demo = true,
    business = BUSINESS,
    currency = 'XOF',
    username = ADMIN.username,
    password = ADMIN.password,
    unlock = true,
    url = '/',
  } = options;
  await page.goto(url);
  await expect(page).toHaveURL(/#\/setup$/);
  await page.locator('#setup-business').fill(business);
  await page.selectOption('#setup-currency', currency);
  await page.fill('#setup-name', ADMIN.name);
  await page.fill('#setup-username', username);
  await page.fill('#setup-password', password);
  await page.fill('#setup-confirm', password);
  const demoCheckbox = page.locator('#setup-demo');
  if ((await demoCheckbox.isChecked()) !== demo) await demoCheckbox.click();
  await page.locator('form button[type="submit"]').click();

  // Écran « Votre clé de secours » : affichage unique avant l'ouverture du tableau de bord.
  const keyValue = page.getByTestId('recovery-key');
  await expect(keyValue).toBeVisible();
  const recoveryKey = (await keyValue.textContent())?.trim() ?? '';
  expect(recoveryKey).toMatch(/^SF(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/);
  const continueButton = page.getByRole('button', { name: 'Continuer vers StockFacile' });
  await expect(continueButton).toBeDisabled();
  await page.locator('#recovery-saved').check();
  await expect(continueButton).toBeEnabled();
  await continueButton.click();

  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Tableau de bord' })).toBeVisible();
  if (unlock) await unlockGestion(page, password);
  return recoveryKey;
}

/** Se connecte avec l'identifiant fourni et attend la sortie de l'écran de connexion. */
export async function login(page: Page, username: string, password: string): Promise<void> {
  await expect(page).toHaveURL(/#\/login$/);
  await page.fill('#login-username', username);
  await page.fill('#login-password', password);
  await page.locator('form button[type="submit"]').click();
  await expect(page).not.toHaveURL(/#\/login$/);
}

/** Attend que le service worker soit installé, actif et contrôle la page courante. */
export async function waitForServiceWorkerControl(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Un rechargement est nécessaire pour que la page soit contrôlée après la première installation.
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 15_000 });
}

/** Vérifie qu'aucun débordement horizontal du document n'apparaît. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth };
  });
  expect(overflow.scrollWidth, `débordement horizontal (${overflow.scrollWidth}px > ${overflow.clientWidth}px)`).toBeLessThanOrEqual(
    overflow.clientWidth + 1,
  );
}

/** Ouvre l'application hors ligne : attend le service worker, coupe le réseau puis recharge. */
export async function goOfflineAndReload(page: Page, context: BrowserContext): Promise<void> {
  await waitForServiceWorkerControl(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.local-pill.is-offline')).toBeVisible();
}
