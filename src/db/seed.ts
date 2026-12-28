import { addDays, startOfDay } from '../lib/dates';
import { createCustomer } from '../services/customers';
import { saveProductBundle } from '../services/products';
import { createSale } from '../services/sales';
import { getSettings } from '../services/settings';
import type { SessionUser, Settings } from '../types';
import { db } from './db';

/**
 * Charge un catalogue et une activité de démonstration réaliste (imprimerie + quincaillerie).
 * Les ventes sont datées d'aujourd'hui et d'hier pour alimenter le graphique du tableau de bord.
 */
export async function seedDemoData(actor: SessionUser): Promise<Settings> {
  const now = Date.now();

  // Catalogue — imprimerie
  await saveProductBundle(actor, {
    name: 'Ramette papier A4 80g',
    description: 'Papier blanc 80 g/m², 500 feuilles par ramette.',
    category: 'Papier',
    unit: 'rame',
    hasVariants: false,
    variants: [
      {
        label: '',
        sku: 'PAP-A4-80',
        barcode: '3245678909999',
        price: 3500,
        costPrice: 2800,
        minStock: 6,
        initialStock: 24,
      },
    ],
  });
  await saveProductBundle(actor, {
    name: 'Marteau charpentier',
    description: 'Manche en bois, tête en acier forgé 600 g.',
    category: 'Outillage',
    unit: 'pièce',
    hasVariants: false,
    variants: [
      {
        label: '',
        sku: 'OUT-MAR-01',
        barcode: '3245678901234',
        price: 6500,
        costPrice: 4500,
        minStock: 5,
        initialStock: 4,
      },
    ],
  });
  await saveProductBundle(actor, {
    name: 'Affiche couleur',
    description: 'Impression haute définition sur papier 170 g, livrée le jour même.',
    category: 'Impression',
    unit: 'affiche',
    hasVariants: true,
    variants: [
      { label: 'A2', sku: 'IMP-AFF-A2', price: 3000, costPrice: 1800, minStock: 2, initialStock: 12 },
      { label: 'A3', sku: 'IMP-AFF-A3', price: 1500, costPrice: 800, minStock: 3, initialStock: 18 },
      { label: 'A4', sku: 'IMP-AFF-A4', price: 800, costPrice: 400, minStock: 3, initialStock: 0 },
    ],
  });
  await saveProductBundle(actor, {
    name: 'Encre noire compatible',
    description: 'Cartouche d’encre noire compatible imprimantes jet d’encre.',
    category: 'Impression',
    unit: 'pièce',
    hasVariants: false,
    variants: [{ label: '', sku: 'IMP-ENC-NR', price: 8500, costPrice: 6000, minStock: 2, initialStock: 6 }],
  });
  // Catalogue — quincaillerie
  await saveProductBundle(actor, {
    name: 'Clé plate 10 mm',
    description: 'Clé plate en acier chromé, 10 mm.',
    category: 'Outillage',
    unit: 'pièce',
    hasVariants: false,
    variants: [{ label: '', sku: 'OUT-CLE-10', price: 1500, costPrice: 900, minStock: 4, initialStock: 15 }],
  });
  await saveProductBundle(actor, {
    name: 'Câble électrique 2,5 mm²',
    description: 'Câble rigide H07V-U vendu au mètre.',
    category: 'Électricité',
    unit: 'm',
    hasVariants: false,
    variants: [{ label: '', sku: 'ELC-CAB-25', price: 400, costPrice: 250, minStock: 20, initialStock: 100 }],
  });
  await saveProductBundle(actor, {
    name: 'Peinture acrylique blanche 5 L',
    description: 'Peinture murale blanche mate, pot de 5 litres.',
    category: 'Peinture',
    unit: 'pot',
    hasVariants: false,
    variants: [{ label: '', sku: 'PEI-BLA-5L', price: 12500, costPrice: 9000, minStock: 2, initialStock: 8 }],
  });
  await saveProductBundle(actor, {
    name: 'Sac papier kraft',
    description: 'Lot de 50 sacs kraft avec poignées torsadées.',
    category: 'Emballage',
    unit: 'paquet',
    hasVariants: false,
    variants: [{ label: '', sku: 'EMB-SAC-KR', price: 1200, costPrice: 700, minStock: 5, initialStock: 30 }],
  });

  const products = await db.products.toArray();
  const bySku = new Map(products.map((product) => [product.sku, product]));
  const id = (sku: string): string => {
    const product = bySku.get(sku);
    if (!product) throw new Error(`Produit de démonstration introuvable : ${sku}`);
    return product.id;
  };

  // Clients
  const awa = await createCustomer(actor, {
    name: 'Awa Diallo',
    phone: '+221 77 123 45 67',
    email: 'awa.diallo@example.com',
    address: 'Dakar',
    notes: 'Cliente fidèle, préfère être livrée le matin.',
  });
  const moussa = await createCustomer(actor, {
    name: 'Moussa Ndiaye',
    phone: '+221 76 555 44 33',
    email: 'moussa.ndiaye@example.com',
  });
  const fatou = await createCustomer(actor, {
    name: 'Fatou Sarr',
    phone: '+221 78 222 11 00',
    email: 'fatou.sarr@example.com',
    address: 'Rufisque',
  });

  const hour = 3_600_000;
  const todayStart = startOfDay(now);
  const yesterdayStart = addDays(todayStart, -1);
  // Les ventes du jour restent dans la journée en cours et jamais dans le futur,
  // même juste après minuit (pas de décalage) ou en fin de journée (pas de 1 h).
  const todayStep = Math.min(hour, Math.floor((now - todayStart) / 4));
  const thisMorning = now - 2 * todayStep;
  const yesterdayMorning = yesterdayStart + 10 * hour;

  // Ventes d'hier
  await createSale(
    actor,
    {
      items: [
        { productId: id('ELC-CAB-25'), quantity: 2.5 },
        { productId: id('PAP-A4-80'), quantity: 1 },
      ],
      customerId: awa.id,
      paymentMethod: 'cash',
      amountPaid: 5000,
    },
    { now: yesterdayMorning },
  );
  await createSale(
    actor,
    {
      items: [
        { productId: id('PEI-BLA-5L'), quantity: 1 },
        { productId: id('OUT-CLE-10'), quantity: 2 },
      ],
      customerId: fatou.id,
      paymentMethod: 'card',
    },
    { now: yesterdayMorning + 3 * hour },
  );

  // Ventes d'aujourd'hui (horodatées dans la journée en cours)
  await createSale(
    actor,
    {
      items: [
        { productId: id('PAP-A4-80'), quantity: 2 },
        { productId: id('OUT-MAR-01'), quantity: 1 },
      ],
      customerId: awa.id,
      paymentMethod: 'cash',
      amountPaid: 15000,
    },
    { now: thisMorning },
  );
  await createSale(
    actor,
    {
      items: [
        { productId: id('IMP-AFF-A3'), quantity: 2 },
        { productId: id('IMP-ENC-NR'), quantity: 1 },
      ],
      customerId: moussa.id,
      paymentMethod: 'mobile',
    },
    { now: thisMorning + todayStep },
  );
  await createSale(
    actor,
    {
      items: [{ productId: id('EMB-SAC-KR'), quantity: 3 }],
      paymentMethod: 'cash',
      amountPaid: 5000,
    },
    { now: thisMorning + 2 * todayStep },
  );

  return getSettings();
}
