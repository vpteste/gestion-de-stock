import { db } from '../db/db';
import { AppError } from '../lib/errors';
import { newId } from '../lib/ids';
import type { SessionUser, Supplier } from '../types';
import {
  actorFromUser,
  authorizeActor,
  makeAudit,
  optionalEmail,
  optionalText,
  requireText,
} from './internal';

export interface SupplierInput {
  name: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
}

export type SupplierUpdate = Partial<SupplierInput>;

function cleanSupplierInput(input: SupplierInput) {
  return {
    name: requireText(input.name, 'Le nom du fournisseur', 100),
    contactName: optionalText(input.contactName, 'Le contact', 100) ?? '',
    phone: optionalText(input.phone, 'Le téléphone', 40) ?? '',
    email: optionalEmail(input.email),
    address: optionalText(input.address, 'L’adresse', 300) ?? '',
    notes: optionalText(input.notes, 'Les notes', 500) ?? '',
  };
}

/** Crée une fiche fournisseur (réservé à l'administrateur). */
export async function createSupplier(actor: SessionUser, input: SupplierInput): Promise<Supplier> {
  const fields = cleanSupplierInput(input);
  return db.transaction('rw', [db.users, db.suppliers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const now = Date.now();
    const supplier: Supplier = {
      id: newId(),
      ...fields,
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await db.suppliers.add(supplier);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'supplier_created',
        category: 'catalog',
        summary: `Fournisseur créé : ${supplier.name}`,
        entityType: 'supplier',
        entityId: supplier.id,
        createdAt: now,
      }),
    );
    return supplier;
  });
}

/** Met à jour une fiche fournisseur existante. */
export async function updateSupplier(actor: SessionUser, supplierId: string, patch: SupplierUpdate): Promise<Supplier> {
  return db.transaction('rw', [db.users, db.suppliers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const current = await db.suppliers.get(supplierId);
    if (!current) throw new AppError('NOT_FOUND', 'Fournisseur introuvable.');
    const next: Supplier = { ...current };
    if ('name' in patch) next.name = requireText(patch.name, 'Le nom du fournisseur', 100);
    if ('contactName' in patch) next.contactName = optionalText(patch.contactName, 'Le contact', 100) ?? '';
    if ('phone' in patch) next.phone = optionalText(patch.phone, 'Le téléphone', 40) ?? '';
    if ('email' in patch) next.email = optionalEmail(patch.email);
    if ('address' in patch) next.address = optionalText(patch.address, 'L’adresse', 300) ?? '';
    if ('notes' in patch) next.notes = optionalText(patch.notes, 'Les notes', 500) ?? '';
    next.updatedAt = Date.now();
    await db.suppliers.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: 'supplier_updated',
        category: 'catalog',
        summary: `Fournisseur modifié : ${next.name}`,
        entityType: 'supplier',
        entityId: next.id,
        metadata: { fields: Object.keys(patch) },
        createdAt: next.updatedAt,
      }),
    );
    return next;
  });
}

/** Archive ou réactive un fournisseur. Les produits déjà liés conservent leur référence. */
export async function setSupplierActive(actor: SessionUser, supplierId: string, active: boolean): Promise<Supplier> {
  return db.transaction('rw', [db.users, db.suppliers, db.auditLogs], async () => {
    const user = await authorizeActor(actor, ['admin']);
    const current = await db.suppliers.get(supplierId);
    if (!current) throw new AppError('NOT_FOUND', 'Fournisseur introuvable.');
    const now = Date.now();
    const next: Supplier = { ...current, active, updatedAt: now };
    await db.suppliers.put(next);
    await db.auditLogs.add(
      makeAudit(actorFromUser(user), {
        action: active ? 'supplier_restored' : 'supplier_archived',
        category: 'catalog',
        summary: `${active ? 'Fournisseur réactivé' : 'Fournisseur archivé'} : ${current.name}`,
        entityType: 'supplier',
        entityId: current.id,
        createdAt: now,
      }),
    );
    return next;
  });
}
