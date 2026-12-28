import { describe, expect, it } from 'vitest';
import { hashPassword, validatePassword, verifyPassword } from '../../src/lib/password';

describe('mots de passe', () => {
  it('hache avec un sel aléatoire et vérifie le bon mot de passe', async () => {
    const first = await hashPassword('secret123');
    const second = await hashPassword('secret123');
    expect(first).not.toBe(second);
    expect(first).toMatch(/^pbkdf2_sha256\$150000\$/);
    expect(first).not.toContain('secret123');
    expect(await verifyPassword('secret123', first)).toBe(true);
    expect(await verifyPassword('secret123', second)).toBe(true);
  });

  it('refuse un mauvais mot de passe ou un hash invalide', async () => {
    const hash = await hashPassword('secret123');
    expect(await verifyPassword('mauvais', hash)).toBe(false);
    expect(await verifyPassword('secret123', 'invalide')).toBe(false);
    expect(await verifyPassword('secret123', 'pbkdf2_sha256$abc$sel$hash')).toBe(false);
  });

  it('valide la longueur minimale', () => {
    expect(validatePassword('12345')).toMatch(/6 caractères/);
    expect(validatePassword('123456')).toBeNull();
  });
});
