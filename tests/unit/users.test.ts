import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { login } from '../../src/services/auth';
import { createUser, listUsers, resetPassword, updateUser } from '../../src/services/users';
import { verifyPassword } from '../../src/lib/password';
import type { SessionUser } from '../../src/types';
import { reset, setupAdmin } from './helpers';

let admin: SessionUser;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
});

describe('gestion des utilisateurs', () => {
  it('crée un caissier avec un mot de passe haché et l’audite', async () => {
    const cashier = await createUser(admin, { name: 'Moussa Caissier', username: 'Moussa', role: 'cashier', password: 'secret123' });
    expect(cashier).toMatchObject({ name: 'Moussa Caissier', username: 'moussa', role: 'cashier', active: true });
    expect(cashier).not.toHaveProperty('passwordHash');
    const stored = await db.users.get(cashier.id);
    expect(stored?.passwordHash).not.toContain('secret123');
    expect(await verifyPassword('secret123', stored!.passwordHash)).toBe(true);
    expect(await login('moussa', 'secret123')).toMatchObject({
      id: cashier.id,
      name: 'Moussa Caissier',
      username: 'moussa',
      role: 'cashier',
    });
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'user_created')!;
    expect(log).toMatchObject({ category: 'users', entityId: cashier.id });
    expect(JSON.stringify(log)).not.toContain('secret123');
  });

  it('refuse les doublons d’identifiant et les champs invalides', async () => {
    await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const invalid = [
      { name: 'Autre', username: 'CAISSE', role: 'cashier', password: 'secret123' },
      { name: 'Autre', username: 'ab', role: 'cashier', password: 'secret123' },
      { name: 'Autre', username: 'avec espace', role: 'cashier', password: 'secret123' },
      { name: 'Autre', username: 'autre', role: 'superadmin', password: 'secret123' },
      { name: '  ', username: 'autre', role: 'cashier', password: 'secret123' },
      { name: 'Autre', username: 'autre', role: 'cashier', password: '123' },
    ];
    for (const input of invalid) {
      await expect(createUser(admin, input as never)).rejects.toBeTruthy();
    }
    await expect(
      createUser(admin, { name: 'Autre', username: 'CAISSE', role: 'cashier', password: 'secret123' }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_USERNAME' });
    expect(await db.users.count()).toBe(2);
  });

  it('refuse toute gestion d’utilisateurs à un caissier ou un acteur inconnu', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const input = { name: 'Intrus', username: 'intrus', role: 'admin' as const, password: 'secret123' };
    await expect(createUser(cashier, input)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(updateUser(cashier, admin.id, { name: 'Piraté' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(resetPassword(cashier, admin.id, 'nouveau123')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(listUsers(cashier)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(createUser({ ...admin, id: 'inconnu' }, input)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('protège le compte courant et le rôle administrateur', async () => {
    await expect(updateUser(admin, admin.id, { role: 'cashier' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(updateUser(admin, admin.id, { active: false })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect((await db.users.get(admin.id))?.role).toBe('admin');

    const second = await createUser(admin, { name: 'Second Admin', username: 'admin2', role: 'admin', password: 'secret123' });
    const renamed = await updateUser(admin, second.id, { name: 'Admin Deux', username: 'admin.deux' });
    expect(renamed).toMatchObject({ name: 'Admin Deux', username: 'admin.deux' });
    const demoted = await updateUser(admin, second.id, { role: 'cashier' });
    expect(demoted.role).toBe('cashier');
    await expect(createUser(second, { name: 'X', username: 'xxx', role: 'cashier', password: 'secret123' })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(updateUser(admin, second.id, { username: 'admin' })).rejects.toMatchObject({ code: 'DUPLICATE_USERNAME' });
    await expect(updateUser(admin, 'inconnu', { name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('désactive un utilisateur puis refuse sa connexion', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const updated = await updateUser(admin, cashier.id, { active: false });
    expect(updated.active).toBe(false);
    await expect(login('caisse', 'secret123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const logs = await db.auditLogs.toArray();
    expect(logs.some((entry) => entry.action === 'user_updated' && entry.entityId === cashier.id)).toBe(true);
  });

  it('réinitialise un mot de passe et exige le mot de passe actuel pour le sien', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await resetPassword(admin, cashier.id, 'nouveau123');
    await expect(login('caisse', 'secret123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await login('caisse', 'nouveau123')).toMatchObject({ id: cashier.id });

    await expect(resetPassword(admin, admin.id, 'nouveau123')).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(resetPassword(admin, admin.id, 'nouveau123', 'mauvais')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await resetPassword(admin, admin.id, 'nouveau123', 'admin123');
    await expect(login('admin', 'admin123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(await login('admin', 'nouveau123')).toMatchObject({ id: admin.id });

    const logs = (await db.auditLogs.toArray()).filter((entry) => entry.action === 'password_changed');
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(logs)).not.toContain('nouveau123');
    await expect(resetPassword(admin, 'inconnu', 'nouveau123')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('liste les utilisateurs sans exposer les hashes', async () => {
    await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const users = await listUsers(admin);
    expect(users).toHaveLength(2);
    expect(users.every((user) => !('passwordHash' in user))).toBe(true);
    expect(users.map((user) => user.role).sort()).toEqual(['admin', 'cashier']);
  });
});
