import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { createCustomer, setCustomerActive, updateCustomer } from '../../src/services/customers';
import { createUser } from '../../src/services/users';
import type { SessionUser } from '../../src/types';
import { reset, setupAdmin } from './helpers';

let admin: SessionUser;
let cashier: SessionUser;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
  cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
});

describe('clients', () => {
  it('crée un client avec des valeurs par défaut et journalise l’action', async () => {
    const customer = await createCustomer(admin, {
      name: '  Awa Diallo ',
      phone: ' +221 77 123 45 67 ',
      email: 'awa@example.com',
      address: 'Dakar',
      notes: 'Préfère le matin',
    });
    expect(customer).toMatchObject({
      name: 'Awa Diallo',
      phone: '+221 77 123 45 67',
      email: 'awa@example.com',
      address: 'Dakar',
      notes: 'Préfère le matin',
      loyaltyPoints: 0,
      totalSpent: 0,
      visitCount: 0,
      active: true,
    });
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'customer_created')!;
    expect(log).toMatchObject({ category: 'customers', entityId: customer.id, userId: admin.id });
  });

  it('autorise un caissier à créer un client depuis la caisse', async () => {
    const customer = await createCustomer(cashier, { name: 'Client rapide', phone: '77 000 00 00' });
    expect(customer.name).toBe('Client rapide');
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'customer_created')!;
    expect(log.userRole).toBe('cashier');
  });

  it('valide le nom et l’email', async () => {
    await expect(createCustomer(admin, { name: '   ' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createCustomer(admin, { name: 'Client', email: 'pas-un-email' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createCustomer(admin, { name: 'Client', email: 'a@b' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createCustomer({ ...admin, id: 'inconnu' }, { name: 'Client' })).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(await db.customers.count()).toBe(0);
  });

  it('réserve la modification et l’archivage à l’administrateur', async () => {
    const customer = await createCustomer(admin, { name: 'Client à modifier' });
    await expect(updateCustomer(cashier, customer.id, { name: 'Modifié' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(setCustomerActive(cashier, customer.id, false)).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const updated = await updateCustomer(admin, customer.id, { name: 'Client modifié', phone: '77 111 22 33', email: '' });
    expect(updated).toMatchObject({ name: 'Client modifié', phone: '77 111 22 33', email: '' });
    await expect(updateCustomer(admin, customer.id, { name: ' ' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(updateCustomer(admin, 'inconnu', { name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await setCustomerActive(admin, customer.id, false);
    expect((await db.customers.get(customer.id))?.active).toBe(false);
    await setCustomerActive(admin, customer.id, true);
    expect((await db.customers.get(customer.id))?.active).toBe(true);
    const actions = (await db.auditLogs.toArray()).map((log) => log.action);
    expect(actions).toContain('customer_updated');
    expect(actions).toContain('customer_archived');
    expect(actions).toContain('customer_restored');
  });
});
