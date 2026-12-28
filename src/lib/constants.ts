import type { Settings } from '../types';

export const APP_NAME = 'StockFacile';
export const APP_VERSION = '1.0.0';

export const SUPPORTED_CURRENCIES = [
  { code: 'XOF', label: 'Franc CFA (UEMOA)' },
  { code: 'XAF', label: 'Franc CFA (CEMAC)' },
  { code: 'EUR', label: 'Euro' },
  { code: 'USD', label: 'Dollar américain' },
  { code: 'MAD', label: 'Dirham marocain' },
  { code: 'DZD', label: 'Dinar algérien' },
  { code: 'TND', label: 'Dinar tunisien' },
  { code: 'CDF', label: 'Franc congolais' },
  { code: 'GNF', label: 'Franc guinéen' },
  { code: 'CAD', label: 'Dollar canadien' },
  { code: 'CHF', label: 'Franc suisse' },
] as const;

export const CURRENCY_CODES = SUPPORTED_CURRENCIES.map((currency) => currency.code) as readonly string[];

export const COMMON_UNITS = [
  'pièce',
  'paquet',
  'carton',
  'rame',
  'rouleau',
  'pot',
  'affiche',
  'kg',
  'g',
  'litre',
  'm',
  'cm',
  'douzaine',
  'heure',
];

export const COLOR_PRESETS = [
  { name: 'Forêt', primary: '#0B5D4B', accent: '#C2410C' },
  { name: 'Ardoise', primary: '#334155', accent: '#047857' },
  { name: 'Bordeaux', primary: '#7C2D3A', accent: '#B45309' },
  { name: 'Océan', primary: '#0E5A8A', accent: '#C2410C' },
  { name: 'Terre', primary: '#7C4A21', accent: '#0F766E' },
  { name: 'Nuit', primary: '#1E293B', accent: '#B45309' },
] as const;

export const DEFAULT_SETTINGS: Omit<Settings, 'id' | 'updatedAt'> = {
  businessName: 'Mon commerce',
  address: '',
  phone: '',
  email: '',
  logo: undefined,
  primaryColor: '#0B5D4B',
  accentColor: '#C2410C',
  currency: 'XOF',
  receiptPrefix: 'V',
  receiptFooter: 'Merci de votre visite !',
  loyaltyEnabled: true,
  loyaltyThreshold: 1000,
  lastBackupAt: undefined,
};

export const DEFAULT_PRODUCT_UNIT = 'pièce';
