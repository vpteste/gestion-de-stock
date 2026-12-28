import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { getSessionUser, login, logout, setupApp, verifyAdminPassword } from '../../src/services/auth';
import { createUser, updateUser } from '../../src/services/users';
import { verifyPassword } from '../../src/lib/password';
import { AppError } from '../../src/lib/errors';
import { reset, setupAdmin } from './helpers';

beforeEach(async () => {
  await reset();
});

describe('configuration initiale', () => {
  it('crée l’administrateur, les paramètres et une trace d’audit', async () => {
    const result = await setupApp({
      businessName: 'Imprimerie du Marché',
      adminName: 'Awa Diallo',
      username: 'Awa.Admin',
      password: 'secret123',
      confirmPassword: 'secret123',
      currency: 'EUR',
      loadDemo: false,
    });

    expect(result.user).toMatchObject({ name: 'Awa Diallo', username: 'awa.admin', role: 'admin' });
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.settings).toMatchObject({ businessName: 'Imprimerie du Marché', currency: 'EUR' });
    expect(result.settings).not.toHaveProperty('id', undefined);

    const stored = await db.users.get(result.user.id);
    expect(stored?.passwordHash).toMatch(/^pbkdf2_sha256\$/);
    expect(stored?.passwordHash).not.toContain('secret123');
    expect(await verifyPassword('secret123', stored!.passwordHash)).toBe(true);

    const logs = await db.auditLogs.toArray();
    expect(logs.map((log) => log.action)).toContain('setup');
    expect(await db.sales.count()).toBe(0);
  });

  it('refuse une seconde configuration', async () => {
    await setupAdmin();
    await expect(
      setupApp({
        businessName: 'Autre',
        adminName: 'Autre',
        username: 'autre',
        password: 'secret123',
        confirmPassword: 'secret123',
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_SETUP' });
    expect(await db.users.count()).toBe(1);
  });

  it('valide les champs sans rien écrire en cas d’erreur', async () => {
    const base = {
      businessName: 'Boutique',
      adminName: 'Admin',
      username: 'admin',
      password: 'secret123',
      confirmPassword: 'secret123',
    };
    const cases = [
      { ...base, businessName: '   ' },
      { ...base, adminName: '' },
      { ...base, username: 'ab' },
      { ...base, username: 'admin avec espaces' },
      { ...base, password: '123' },
      { ...base, confirmPassword: 'différent' },
      { ...base, currency: 'ZZZ' },
    ];
    for (const input of cases) {
      await expect(setupApp(input)).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    expect(await db.users.count()).toBe(0);
    expect(await db.settings.count()).toBe(0);
  });

  it('charge le catalogue et les ventes de démonstration', async () => {
    const result = await setupApp({
      businessName: 'Démo',
      adminName: 'Admin Démo',
      username: 'admin',
      password: 'secret123',
      confirmPassword: 'secret123',
      currency: 'XOF',
      loadDemo: true,
    });
    expect(await db.products.count()).toBeGreaterThanOrEqual(10);
    expect(await db.sales.count()).toBe(5);
    expect(await db.customers.count()).toBe(3);
    expect(await db.stockMovements.count()).toBeGreaterThan(10);
    const products = await db.products.toArray();
    expect(products.some((product) => product.stock <= product.minStock)).toBe(true);
    const sales = await db.sales.toArray();
    const customer = await db.customers.toArray();
    expect(sales.some((sale) => sale.customerId)).toBe(true);
    expect(customer.some((entry) => entry.loyaltyPoints > 0)).toBe(true);
    expect(result.user.role).toBe('admin');
  });
});

describe('connexion et session', () => {
  it('connecte avec les bons identifiants et journalise la connexion', async () => {
    const { actor } = await setupAdmin();
    const user = await login('ADMIN', 'admin123');
    expect(user).toEqual(actor);
    expect(await getSessionUser(actor.id)).toEqual(actor);
    const logs = await db.auditLogs.toArray();
    expect(logs.some((log) => log.action === 'login' && log.userId === actor.id)).toBe(true);
  });

  it('refuse un mauvais mot de passe et journalise l’échec', async () => {
    await setupAdmin();
    await expect(login('admin', 'mauvais')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const failed = (await db.auditLogs.toArray()).filter((log) => log.action === 'login_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].userName).toBe('admin');
    expect(failed[0].category).toBe('auth');
  });

  it('refuse un utilisateur inconnu ou désactivé', async () => {
    const { actor } = await setupAdmin();
    await expect(login('inconnu', 'secret123')).rejects.toBeInstanceOf(AppError);
    const cashier = await createUser(actor, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await updateUser(actor, cashier.id, { active: false });
    await expect(login('caisse', 'secret123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await getSessionUser(cashier.id)).toBeNull();
  });

  it('journalise la déconnexion', async () => {
    const { actor } = await setupAdmin();
    await logout(actor);
    const logs = await db.auditLogs.toArray();
    expect(logs.some((log) => log.action === 'logout' && log.userId === actor.id)).toBe(true);
    await logout(null);
  });
});

describe('verrouillage de la Gestion', () => {
  it('déverrouille avec le mot de passe de l’administrateur et journalise', async () => {
    const { actor } = await setupAdmin();
    await expect(verifyAdminPassword(actor, 'admin123')).resolves.toBeUndefined();
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'gestion_unlocked');
    expect(log).toMatchObject({ category: 'auth', userId: actor.id });
  });

  it('refuse un mauvais mot de passe et journalise l’échec', async () => {
    const { actor } = await setupAdmin();
    await expect(verifyAdminPassword(actor, 'mauvais')).rejects.toMatchObject({ code: 'INVALID_PASSWORD' });
    const failed = (await db.auditLogs.toArray()).filter((entry) => entry.action === 'gestion_unlock_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ category: 'auth', userId: actor.id });
  });

  it('refuse un caissier ou un administrateur désactivé', async () => {
    const { actor } = await setupAdmin();
    const cashier = await createUser(actor, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(verifyAdminPassword(cashier, 'secret123')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await db.users.update(actor.id, { active: false });
    await expect(verifyAdminPassword({ ...actor }, 'admin123')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
