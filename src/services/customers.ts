import { db } from '../db/db';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import type { Customer, SessionUser } from '../types';
import {
  actorFromUser,
  authorizeActor,
  makeAudit,
  optionalEmail,
  optionalText,
  requireText,
} from './internal';

export interface CustomerInput {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
}

export type CustomerUpdate = Partial<CustomerInput>;

function cleanCustomerInput(input: CustomerInput) {
  return {
    name: requireText(input.name, 'Le nom du client', 100),
    phone: optionalText(input.phone, 'Le téléphone', 40) ?? '',
    email: optionalEmail(input.email),
    address: optionalText(input.address, 'L’adresse', 300) ?? '',
    notes: optionalText(input.notes, 'Les notes', 500) ?? '',
  };
}

export async function createCustomer(actor: SessionUser, input: CustomerInput): Promise<Customer> {
  const fields = cleanCustomerInput(input);
  return db.transaction('rw', [db.users, db.customers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin', 'cashier']);
    const now = Date.now();
    const customer: Customer = {
      id: newId(),
      ...fields,
      loyaltyPoints: 0,
      totalSpent: 0,
      visitCount: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.customers.add(customer);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'customer_created',
        category: 'customers',
        summary: `Client créé : ${customer.name}`,
        entityType: 'customer',
        entityId: customer.id,
        createdAt: now,
      }),
    );
    return customer;
  });
}

export async function updateCustomer(actor: SessionUser, customerId: string, patch: CustomerUpdate): Promise<Customer> {
  return db.transaction('rw', [db.users, db.customers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const current = await db.customers.get(customerId);
    if (!current) throw new AppError('NOT_FOUND', 'Client introuvable.');
    const next: Customer = { ...current };
    if ('name' in patch) next.name = requireText(patch.name, 'Le nom du client', 100);
    if ('phone' in patch) next.phone = optionalText(patch.phone, 'Le téléphone', 40) ?? '';
    if ('email' in patch) next.email = optionalEmail(patch.email);
    if ('address' in patch) next.address = optionalText(patch.address, 'L’adresse', 300) ?? '';
    if ('notes' in patch) next.notes = optionalText(patch.notes, 'Les notes', 500) ?? '';
    next.updatedAt = Date.now();
    await db.customers.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'customer_updated',
        category: 'customers',
        summary: `Client modifié : ${next.name}`,
        entityType: 'customer',
        entityId: next.id,
        metadata: { fields: Object.keys(patch) },
        createdAt: next.updatedAt,
      }),
    );
    return next;
  });
}

export async function setCustomerActive(actor: SessionUser, customerId: string, active: boolean): Promise<Customer> {
  return db.transaction('rw', [db.users, db.customers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const current = await db.customers.get(customerId);
    if (!current) throw new AppError('NOT_FOUND', 'Client introuvable.');
    const now = Date.now();
    const next: Customer = { ...current, active, updatedAt: now };
    await db.customers.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: active ? 'customer_restored' : 'customer_archived',
        category: 'customers',
        summary: `${active ? 'Client réactivé' : 'Client archivé'} : ${current.name}`,
        entityType: 'customer',
        entityId: current.id,
        createdAt: now,
      }),
    );
    return next;
  });
}
