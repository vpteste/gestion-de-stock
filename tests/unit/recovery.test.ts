import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { formatRecoveryKey, generateRecoveryKey, normalizeRecoveryKey } from '../../src/lib/recovery';
import { verifyPassword } from '../../src/lib/password';
import {
  login,
  recoverAdminPassword,
  regenerateRecoveryKey,
  setupApp,
} from '../../src/services/auth';
import { createBackup, restoreBackup, validateBackup } from '../../src/services/backup';
import { createUser, updateUser } from '../../src/services/users';
import { reset, setupAdmin } from './helpers';

beforeEach(async () => {
  await reset();
});

describe('clé de secours — format et normalisation', () => {
  it('génère une clé SF-XXXX-XXXX-XXXX-XXXX-XXXX sans caractères ambigus', () => {
    for (let index = 0; index < 25; index += 1) {
      const key = generateRecoveryKey();
      expect(key).toMatch(/^SF(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/);
      expect(key).not.toMatch(/[IO01]/);
    }
  });

  it('produit des clés différentes à chaque tirage', () => {
    const keys = new Set(Array.from({ length: 50 }, () => generateRecoveryKey()));
    expect(keys.size).toBe(50);
  });

  it('est reproductible avec une source aléatoire injectée', () => {
    let index = 0;
    const key = generateRecoveryKey(() => (index++ + 0.5) / 32);
    expect(key).toBe('SF-ABCD-EFGH-JKLM-NPQR-STUV');
    expect(formatRecoveryKey('ABCDEFGHJKLMNPQRSTUV')).toBe('SF-ABCD-EFGH-JKLM-NPQR-STUV');
  });

  it('normalise la saisie : minuscules, espaces, sans tirets ni préfixe', () => {
    const body = 'ABCDEFGHJKLMNPQRSTUV';
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STUV')).toBe(body);
    expect(normalizeRecoveryKey('sf-abcd-efgh-jklm-npqr-stuv')).toBe(body);
    expect(normalizeRecoveryKey('ABCD EFGH JKLM NPQR STUV')).toBe(body);
    expect(normalizeRecoveryKey(body)).toBe(body);
    expect(normalizeRecoveryKey('  sf abcd efgh jklm npqr stuv  ')).toBe(body);
  });

  it('accepte un corps commençant par SF sans préfixe', () => {
    const body = 'SFABCDEFGHJKLMNPQRST';
    expect(body).toHaveLength(20);
    expect(normalizeRecoveryKey(body)).toBe(body);
    expect(normalizeRecoveryKey(`SF-${body}`)).toBe(body);
  });

  it('refuse une clé de mauvaise longueur ou avec des caractères ambigus', () => {
    expect(normalizeRecoveryKey('')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STUVW')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STU0')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STUI')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STUO')).toBeNull();
    expect(normalizeRecoveryKey('SF-ABCD-EFGH-JKLM-NPQR-STU1')).toBeNull();
  });
});

const KEY_PATTERN = /^SF(-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){5}$/;

describe('clé de secours — configuration initiale', () => {
  it('génère une clé affichée une fois et n’enregistre que son hachage', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    expect(recoveryKey).toMatch(KEY_PATTERN);
    const settings = await db.settings.get('app');
    const body = normalizeRecoveryKey(recoveryKey)!;
    expect(settings?.recoveryKeyHash).toMatch(/^pbkdf2_sha256\$/);
    expect(settings?.recoveryKeyHash).not.toContain(recoveryKey);
    expect(settings?.recoveryKeyHash).not.toContain(body);
    expect(await verifyPassword(body, settings!.recoveryKeyHash!)).toBe(true);

    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'recovery_key_created');
    expect(log).toMatchObject({ category: 'auth' });

    const backup = await createBackup(actor);
    const json = JSON.stringify(backup);
    expect(json).not.toContain(recoveryKey);
    expect(json).not.toContain(body);
  });

  it('fournit aussi la clé avec les données de démonstration', async () => {
    const result = await setupApp({
      businessName: 'Démo',
      adminName: 'Admin Démo',
      username: 'admin',
      password: 'secret123',
      confirmPassword: 'secret123',
      currency: 'XOF',
      loadDemo: true,
    });
    expect(result.recoveryKey).toMatch(KEY_PATTERN);
    const settings = await db.settings.get('app');
    expect(await verifyPassword(normalizeRecoveryKey(result.recoveryKey)!, settings!.recoveryKeyHash!)).toBe(true);
  });
});

describe('clé de secours — récupération du mot de passe', () => {
  it('réinitialise le mot de passe d’un administrateur avec la bonne clé et journalise', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    await recoverAdminPassword({
      username: 'ADMIN',
      recoveryKey,
      newPassword: 'nouveau123',
      confirmPassword: 'nouveau123',
    });

    await expect(login('admin', 'admin123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    await expect(login('admin', 'nouveau123')).resolves.toMatchObject({ id: actor.id, role: 'admin' });
    const stored = await db.users.get(actor.id);
    expect(await verifyPassword('nouveau123', stored!.passwordHash)).toBe(true);

    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'password_recovered');
    expect(log).toMatchObject({ category: 'auth', userId: actor.id });

    // La clé reste valide jusqu'à sa régénération.
    await recoverAdminPassword({
      username: 'admin',
      recoveryKey,
      newPassword: 'encore123',
      confirmPassword: 'encore123',
    });
    await expect(login('admin', 'encore123')).resolves.toMatchObject({ id: actor.id });
  });

  it('tolère une saisie en minuscules avec espaces', async () => {
    const { recoveryKey } = await setupAdmin();
    const typed = recoveryKey.toLowerCase().replace(/-/g, ' ');
    await recoverAdminPassword({ username: 'admin', recoveryKey: typed, newPassword: 'nouveau123', confirmPassword: 'nouveau123' });
    await expect(login('admin', 'nouveau123')).resolves.toMatchObject({ username: 'admin' });
  });

  it('refuse une mauvaise clé avec un message générique et journalise l’échec', async () => {
    const { recoveryKey } = await setupAdmin();
    const wrong = formatRecoveryKey('ZZZZZZZZZZZZZZZZZZZZ');
    expect(wrong).not.toBe(recoveryKey);
    await expect(
      recoverAdminPassword({ username: 'admin', recoveryKey: wrong, newPassword: 'nouveau123', confirmPassword: 'nouveau123' }),
    ).rejects.toMatchObject({ code: 'INVALID_RECOVERY', message: 'Identifiant ou clé de secours incorrect.' });
    await expect(login('admin', 'admin123')).resolves.toMatchObject({ username: 'admin' });

    const failed = (await db.auditLogs.toArray()).filter((entry) => entry.action === 'password_recovery_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ category: 'auth' });
    expect(failed[0].userId).toBeUndefined();
  });

  it('refuse un identifiant inconnu, un caissier ou un administrateur désactivé avec le même message', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    await createUser(actor, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    const second = await createUser(actor, { name: 'Second Admin', username: 'second', role: 'admin', password: 'secret123' });
    await updateUser(actor, second.id, { active: false });

    for (const username of ['inconnu', 'caisse', 'second']) {
      await expect(
        recoverAdminPassword({ username, recoveryKey, newPassword: 'nouveau123', confirmPassword: 'nouveau123' }),
      ).rejects.toMatchObject({ code: 'INVALID_RECOVERY', message: 'Identifiant ou clé de secours incorrect.' });
    }

    expect((await db.auditLogs.toArray()).filter((entry) => entry.action === 'password_recovery_failed')).toHaveLength(3);
    await expect(login('caisse', 'secret123')).resolves.toMatchObject({ role: 'cashier' });
    await expect(login('second', 'secret123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('valide le nouveau mot de passe sans consommer la clé', async () => {
    const { recoveryKey } = await setupAdmin();
    await expect(
      recoverAdminPassword({ username: 'admin', recoveryKey, newPassword: '123', confirmPassword: '123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION', message: 'Le mot de passe doit contenir au moins 6 caractères.' });
    await expect(
      recoverAdminPassword({ username: 'admin', recoveryKey, newPassword: 'nouveau123', confirmPassword: 'different' }),
    ).rejects.toMatchObject({ code: 'VALIDATION', message: 'Les deux mots de passe ne correspondent pas.' });

    await expect(login('admin', 'admin123')).resolves.toMatchObject({ username: 'admin' });
    await recoverAdminPassword({
      username: 'admin',
      recoveryKey,
      newPassword: 'nouveau123',
      confirmPassword: 'nouveau123',
    });
    await expect(login('admin', 'nouveau123')).resolves.toMatchObject({ username: 'admin' });
  });

  it('signale l’absence de clé de secours sur une installation existante', async () => {
    await setupAdmin();
    const current = (await db.settings.get('app'))!;
    delete current.recoveryKeyHash;
    await db.settings.put(current);

    await expect(
      recoverAdminPassword({
        username: 'admin',
        recoveryKey: 'SF-ABCD-EFGH-JKLM-NPQR-STUV',
        newPassword: 'nouveau123',
        confirmPassword: 'nouveau123',
      }),
    ).rejects.toMatchObject({ code: 'RECOVERY_NOT_CONFIGURED' });
  });
});

describe('clé de secours — régénération', () => {
  it('génère une nouvelle clé avec le mot de passe actuel et invalide l’ancienne', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    const next = await regenerateRecoveryKey(actor, 'admin123');
    expect(next).toMatch(KEY_PATTERN);
    expect(next).not.toBe(recoveryKey);

    const settings = await db.settings.get('app');
    expect(await verifyPassword(normalizeRecoveryKey(next)!, settings!.recoveryKeyHash!)).toBe(true);
    expect(await verifyPassword(normalizeRecoveryKey(recoveryKey)!, settings!.recoveryKeyHash!)).toBe(false);

    await expect(
      recoverAdminPassword({ username: 'admin', recoveryKey, newPassword: 'nouveau123', confirmPassword: 'nouveau123' }),
    ).rejects.toMatchObject({ code: 'INVALID_RECOVERY' });
    await recoverAdminPassword({
      username: 'admin',
      recoveryKey: next,
      newPassword: 'nouveau123',
      confirmPassword: 'nouveau123',
    });
    await expect(login('admin', 'nouveau123')).resolves.toMatchObject({ id: actor.id });

    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'recovery_key_regenerated');
    expect(log).toMatchObject({ category: 'auth', userId: actor.id });
  });

  it('refuse un mauvais mot de passe actuel sans changer la clé', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    await expect(regenerateRecoveryKey(actor, 'mauvais')).rejects.toMatchObject({
      code: 'INVALID_PASSWORD',
      message: 'Mot de passe incorrect.',
    });
    const failed = (await db.auditLogs.toArray()).filter((entry) => entry.action === 'recovery_key_regeneration_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]).toMatchObject({ category: 'auth', userId: actor.id });

    await recoverAdminPassword({
      username: 'admin',
      recoveryKey,
      newPassword: 'nouveau123',
      confirmPassword: 'nouveau123',
    });
  });

  it('refuse un caissier ou un administrateur désactivé', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    const cashier = await createUser(actor, {
      name: 'Caissier',
      username: 'caisse',
      role: 'cashier',
      password: 'secret123',
    });
    await expect(regenerateRecoveryKey(cashier, 'secret123')).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const other = await createUser(actor, {
      name: 'Autre Admin',
      username: 'autre',
      role: 'admin',
      password: 'secret123',
    });
    await updateUser(actor, other.id, { active: false });
    await expect(regenerateRecoveryKey({ ...other }, 'secret123')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    const settings = await db.settings.get('app');
    expect(await verifyPassword(normalizeRecoveryKey(recoveryKey)!, settings!.recoveryKeyHash!)).toBe(true);
  });
});

describe('clé de secours — sauvegarde et restauration', () => {
  it('conserve le hachage dans la sauvegarde sans exporter la clé en clair', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    const backup = await createBackup(actor);
    expect(backup.data.settings[0].recoveryKeyHash).toBeTypeOf('string');

    const json = JSON.stringify(backup);
    expect(json).not.toContain(recoveryKey);
    expect(json).not.toContain(normalizeRecoveryKey(recoveryKey)!);

    const validated = validateBackup(JSON.parse(json));
    expect(validated.data.settings[0].recoveryKeyHash).toBe(backup.data.settings[0].recoveryKeyHash);
  });

  it('accepte une sauvegarde sans clé de secours et restaure sans clé', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    const raw = JSON.parse(JSON.stringify(await createBackup(actor)));
    delete raw.data.settings[0].recoveryKeyHash;
    const validated = validateBackup(raw);
    expect(validated.data.settings[0].recoveryKeyHash).toBeUndefined();

    await restoreBackup(actor, raw);
    expect((await db.settings.get('app'))?.recoveryKeyHash).toBeUndefined();
    await expect(
      recoverAdminPassword({ username: 'admin', recoveryKey, newPassword: 'nouveau123', confirmPassword: 'nouveau123' }),
    ).rejects.toMatchObject({ code: 'RECOVERY_NOT_CONFIGURED' });
  });

  it('refuse un hachage de clé de secours qui n’est pas une chaîne', async () => {
    const { actor } = await setupAdmin();
    const raw = JSON.parse(JSON.stringify(await createBackup(actor)));
    raw.data.settings[0].recoveryKeyHash = 42;
    expect(() => validateBackup(raw)).toThrow(/Sauvegarde invalide/);
  });

  it('restaure une clé de secours fonctionnelle et invalide la clé régénérée après', async () => {
    const { actor, recoveryKey } = await setupAdmin();
    const raw = JSON.parse(JSON.stringify(await createBackup(actor)));
    const regenerated = await regenerateRecoveryKey(actor, 'admin123');

    await restoreBackup(actor, raw);
    await expect(
      recoverAdminPassword({
        username: 'admin',
        recoveryKey: regenerated,
        newPassword: 'x123456',
        confirmPassword: 'x123456',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_RECOVERY' });
    await recoverAdminPassword({
      username: 'admin',
      recoveryKey,
      newPassword: 'x123456',
      confirmPassword: 'x123456',
    });
    await expect(login('admin', 'x123456')).resolves.toMatchObject({ username: 'admin' });
  });
});
