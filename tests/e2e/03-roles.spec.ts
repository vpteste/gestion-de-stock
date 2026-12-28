import { expect, test } from '@playwright/test';
import { ADMIN, completeSetup, login } from './helpers';

test.describe('Rôles : administrateur et caissier', () => {
  test('le caissier est limité à la caisse, aux reçus et à l’historique', async ({ page }) => {
    await completeSetup(page);

    // Création d'un compte caissier depuis le back-office.
    await page.goto('/#/utilisateurs');
    await page.getByRole('button', { name: 'Nouvel utilisateur' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nouvel utilisateur' });
    await dialog.locator('#user-name').fill('Ibrahima Sow');
    await dialog.locator('#user-username').fill('caisse');
    await dialog.locator('input[name="role"][value="cashier"]').check();
    await dialog.locator('#user-password').fill('caisse123');
    await dialog.locator('#user-password-confirm').fill('caisse123');
    await dialog.getByRole('button', { name: 'Créer le compte' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('table tbody tr', { hasText: 'Ibrahima Sow' })).toContainText('Caissier');

    // Déconnexion de l'administrateur puis connexion du caissier.
    await page.locator('.sidebar').getByRole('button', { name: 'Se déconnecter' }).click();
    await login(page, 'caisse', 'caisse123');
    await expect(page).toHaveURL(/#\/caisse$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Caisse' })).toBeVisible();

    // Aucun lien d'administration dans la navigation.
    const sidebar = page.locator('.sidebar');
    for (const label of ['Tableau de bord', 'Produits', 'Stock', 'Clients', 'Fournisseurs', 'Utilisateurs', 'Journal d’audit', 'Données & sauvegarde', 'Paramètres', 'Premium']) {
      await expect(sidebar.getByRole('link', { name: label })).toHaveCount(0);
    }
    await expect(sidebar.getByRole('link', { name: 'Caisse' })).toBeVisible();
    await expect(sidebar.getByRole('link', { name: 'Ventes' })).toBeVisible();

    // Les routes d'administration redirigent vers la caisse.
    for (const route of ['/#/', '/#/produits', '/#/produits/nouveau', '/#/stock', '/#/clients', '/#/fournisseurs', '/#/utilisateurs', '/#/audit', '/#/donnees', '/#/parametres', '/#/premium']) {
      await page.goto(route);
      await expect(page).toHaveURL(/#\/caisse$/);
    }
    await page.goto('/#/inconnu');
    await expect(page).toHaveURL(/#\/caisse$/);

    // Le caissier peut vendre et consulter le reçu.
    await page.getByRole('button', { name: /Ajouter Sac papier kraft au panier/ }).click();
    await page.getByRole('button', { name: /^Encaisser 1\s?200/ }).click();
    const success = page.getByRole('dialog', { name: 'Vente enregistrée' });
    await expect(success).toBeVisible();
    await success.getByRole('link', { name: 'Voir le reçu' }).click();
    await expect(page.locator('.receipt-paper')).toContainText('Sac papier kraft');
    await expect(page.locator('.receipt-paper')).toContainText('Ibrahima Sow');

    // Historique des ventes accessible, export CSV masqué pour le caissier.
    await page.goto('/#/ventes');
    await expect(page.getByRole('heading', { level: 1, name: 'Ventes' })).toBeVisible();
    const cashierSale = page.locator('table tbody tr', { hasText: 'Ibrahima Sow' }).filter({ hasText: 'Client de passage' });
    await expect(cashierSale).toHaveCount(1);
    await expect(cashierSale).toContainText(/1\s?200/);
    await expect(page.getByRole('button', { name: /Exporter CSV/ })).toHaveCount(0);

    // Le caissier ne peut pas ouvrir une fiche client existante par URL.
    await page.goto('/#/clients');
    await expect(page).toHaveURL(/#\/caisse$/);

    expect(ADMIN.username).toBe('admin');
  });
});
