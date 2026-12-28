import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { getSettings, updateSettings } from '../../src/services/settings';
import { createUser } from '../../src/services/users';
import type { SessionUser } from '../../src/types';
import { reset, setupAdmin } from './helpers';

let admin: SessionUser;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
});

describe('paramètres', () => {
  it('crée des paramètres par défaut si la table est vide', async () => {
    await db.settings.clear();
    const settings = await getSettings();
    expect(settings).toMatchObject({ id: 'app', businessName: 'Mon commerce', currency: 'XOF', primaryColor: '#0B5D4B' });
  });

  it('met à jour les paramètres et journalise les champs modifiés', async () => {
    const updated = await updateSettings(admin, {
      businessName: 'Imprimerie Centrale',
      address: '12 rue du Marché',
      phone: '+221 33 000 00 00',
      email: 'contact@imprimerie.test',
      primaryColor: '#7C2D3A',
      accentColor: '#0F766E',
      currency: 'EUR',
      receiptPrefix: 'tk',
      receiptFooter: 'À bientôt !',
      loyaltyEnabled: false,
      loyaltyThreshold: 500,
      logo: 'data:image/png;base64,AAAA',
    });
    expect(updated).toMatchObject({
      businessName: 'Imprimerie Centrale',
      primaryColor: '#7C2D3A',
      accentColor: '#0F766E',
      currency: 'EUR',
      receiptPrefix: 'TK',
      loyaltyEnabled: false,
      loyaltyThreshold: 500,
      logo: 'data:image/png;base64,AAAA',
    });
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'settings_updated')!;
    expect(log.category).toBe('settings');
    expect(log.userId).toBe(admin.id);
    expect(await getSettings()).toEqual(updated);

    const cleared = await updateSettings(admin, { logo: '' });
    expect(cleared.logo).toBeUndefined();
    expect(cleared.businessName).toBe('Imprimerie Centrale');
  });

  it('refuse les valeurs invalides sans modifier les paramètres', async () => {
    const before = await getSettings();
    const invalid = [
      { businessName: '   ' },
      { primaryColor: 'rouge' },
      { accentColor: '#12345' },
      { currency: 'ZZZ' },
      { receiptPrefix: 'ABC DEF' },
      { receiptPrefix: 'ABCDEFGHI' },
      { receiptPrefix: '' },
      { loyaltyThreshold: 0 },
      { loyaltyThreshold: -100 },
      { email: 'pas-un-email' },
      { logo: 'data:text/html;base64,AAAA' },
      { logo: `data:image/png;base64,${'A'.repeat(400_001)}` },
    ];
    for (const patch of invalid) {
      await expect(updateSettings(admin, patch as never)).rejects.toMatchObject({ code: 'VALIDATION' });
    }
    expect(await getSettings()).toEqual(before);
  });

  it('réserve la modification à l’administrateur', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(updateSettings(cashier, { businessName: 'Piraté' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(updateSettings({ ...admin, id: 'inconnu' }, { businessName: 'Piraté' })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect((await getSettings()).businessName).toBe('Boutique Test');
  });
});
