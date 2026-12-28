import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/db/db';
import { createSupplier, setSupplierActive, updateSupplier } from '../../src/services/suppliers';
import { createUser } from '../../src/services/users';
import { addProduct, reset, setupAdmin, singleProduct } from './helpers';
import { saveProductBundle } from '../../src/services/products';
import { suppliersToCsv } from '../../src/services/exporters';
import type { SessionUser } from '../../src/types';

let admin: SessionUser;

beforeEach(async () => {
  await reset();
  admin = (await setupAdmin()).actor;
});

describe('carnet de fournisseurs', () => {
  it('crée un fournisseur avec ses coordonnées et trace l’audit', async () => {
    const supplier = await createSupplier(admin, {
      name: 'Papeterie du Plateau',
      contactName: 'M. Ndiaye',
      phone: '+221 33 000 00 00',
      email: 'contact@papeterie.example',
      address: 'Dakar, Plateau',
      notes: 'Livraison le mardi.',
    });
    expect(supplier).toMatchObject({
      name: 'Papeterie du Plateau',
      contactName: 'M. Ndiaye',
      phone: '+221 33 000 00 00',
      email: 'contact@papeterie.example',
      address: 'Dakar, Plateau',
      notes: 'Livraison le mardi.',
      active: true,
    });
    expect(await db.suppliers.count()).toBe(1);
    const log = (await db.auditLogs.toArray()).find((entry) => entry.action === 'supplier_created');
    expect(log).toMatchObject({ category: 'catalog', entityId: supplier.id, userId: admin.id });
  });

  it('valide les champs obligatoires et l’e-mail', async () => {
    await expect(createSupplier(admin, { name: '   ' })).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(createSupplier(admin, { name: 'Fournisseur', email: 'pas-un-email' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    await expect(createSupplier(admin, { name: 'x'.repeat(101) })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await db.suppliers.count()).toBe(0);
  });

  it('met à jour une fiche existante', async () => {
    const supplier = await createSupplier(admin, { name: 'Fournisseur A', phone: '111' });
    const updated = await updateSupplier(admin, supplier.id, {
      name: 'Fournisseur A modifié',
      phone: '222',
      email: 'a@example.com',
    });
    expect(updated).toMatchObject({ name: 'Fournisseur A modifié', phone: '222', email: 'a@example.com' });
    expect(updated.updatedAt).toBeGreaterThanOrEqual(supplier.updatedAt);
    expect((await db.auditLogs.toArray()).some((entry) => entry.action === 'supplier_updated')).toBe(true);
    await expect(updateSupplier(admin, 'inconnu', { name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('archive puis réactive un fournisseur sans toucher aux produits liés', async () => {
    const supplier = await createSupplier(admin, { name: 'Fournisseur B' });
    const product = await addProduct(admin, { name: 'Produit lié', supplierId: supplier.id }, { sku: 'LIE-1' });

    const archived = await setSupplierActive(admin, supplier.id, false);
    expect(archived.active).toBe(false);
    expect((await db.products.get(product.id))?.supplierId).toBe(supplier.id);

    const restored = await setSupplierActive(admin, supplier.id, true);
    expect(restored.active).toBe(true);
    const actions = (await db.auditLogs.toArray()).map((entry) => entry.action);
    expect(actions).toContain('supplier_archived');
    expect(actions).toContain('supplier_restored');
  });

  it('refuse un caissier et renvoie une erreur de droits', async () => {
    const cashier = await createUser(admin, { name: 'Caissier', username: 'caisse', role: 'cashier', password: 'secret123' });
    await expect(createSupplier(cashier, { name: 'Interdit' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const supplier = await createSupplier(admin, { name: 'Fournisseur C' });
    await expect(updateSupplier(cashier, supplier.id, { name: 'Interdit' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(setSupplierActive(cashier, supplier.id, false)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await db.suppliers.count()).toBe(1);
  });

  it('exporte les fournisseurs en CSV', async () => {
    await createSupplier(admin, { name: 'Fournisseur CSV', phone: '77 000', email: 'csv@example.com', notes: 'Note' });
    const csv = suppliersToCsv(await db.suppliers.toArray());
    expect(csv).toContain('nom;contact;telephone;email;adresse;notes;actif');
    expect(csv).toContain('Fournisseur CSV');
    expect(csv).toContain('csv@example.com');
    expect(csv).toContain(';oui');
  });
});

describe('lien produit → fournisseur', () => {
  it('enregistre le fournisseur sur un produit simple et sur ses déclinaisons', async () => {
    const supplier = await createSupplier(admin, { name: 'Grossiste Quincaillerie' });
    const simple = await addProduct(admin, { name: 'Marteau', supplierId: supplier.id }, { sku: 'MART-1' });
    expect(simple.supplierId).toBe(supplier.id);

    const bundle = await saveProductBundle(admin, {
      name: 'Affiche',
      unit: 'affiche',
      supplierId: supplier.id,
      hasVariants: true,
      variants: [
        { label: 'A3', sku: 'AFF-A3', price: 1500, minStock: 1, initialStock: 0 },
        { label: 'A4', sku: 'AFF-A4', price: 800, minStock: 1, initialStock: 0 },
      ],
    });
    expect(bundle.products.every((product) => product.supplierId === supplier.id)).toBe(true);
  });

  it('refuse un fournisseur inconnu ou archivé à la création', async () => {
    await expect(addProduct(admin, { name: 'Produit X', supplierId: 'inconnu' }, { sku: 'X-1' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const supplier = await createSupplier(admin, { name: 'Ancien fournisseur' });
    await setSupplierActive(admin, supplier.id, false);
    await expect(addProduct(admin, { name: 'Produit Y', supplierId: supplier.id }, { sku: 'Y-1' })).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(await db.products.count()).toBe(0);
  });

  it('conserve un fournisseur archivé déjà lié, mais refuse d’en lier un nouveau', async () => {
    const archivedSupplier = await createSupplier(admin, { name: 'Archivé' });
    const other = await createSupplier(admin, { name: 'Actif' });
    const product = await addProduct(admin, { name: 'Produit lié', supplierId: archivedSupplier.id }, { sku: 'KEEP-1' });
    await setSupplierActive(admin, archivedSupplier.id, false);

    const editInput = (name: string, supplierId: string) => ({
      ...singleProduct({ id: product.id, name, supplierId }),
      variants: [{ ...singleProduct().variants[0], id: product.id, sku: 'KEEP-1' }],
    });

    // Modification sans changer le fournisseur : acceptée.
    const bundle = await saveProductBundle(admin, editInput('Produit lié renommé', archivedSupplier.id));
    expect(bundle.products[0]).toMatchObject({ name: 'Produit lié renommé', supplierId: archivedSupplier.id });

    // Passage vers un autre fournisseur archivé : refusé.
    const second = await createSupplier(admin, { name: 'Archivé 2' });
    await setSupplierActive(admin, second.id, false);
    await expect(saveProductBundle(admin, editInput('Produit lié', second.id))).rejects.toMatchObject({ code: 'VALIDATION' });

    // Passage vers un fournisseur actif puis retrait : accepté.
    const switched = await saveProductBundle(admin, editInput('Produit lié', other.id));
    expect(switched.products[0].supplierId).toBe(other.id);
    const cleared = await saveProductBundle(admin, editInput('Produit lié', ''));
    expect(cleared.products[0].supplierId).toBeUndefined();
  });
});
