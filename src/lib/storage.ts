/** Aides autour de l'API Storage (persistance et estimation), avec repli silencieux. */

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      return await navigator.storage.persist();
    }
  } catch {
    // API indisponible ou refusée : la sauvegarde JSON reste le filet de sécurité.
  }
  return false;
}

export async function isStoragePersisted(): Promise<boolean | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persisted) {
      return await navigator.storage.persisted();
    }
  } catch {
    // Ignoré : affiché comme « non disponible ».
  }
  return null;
}

export interface StorageEstimateInfo {
  usage?: number;
  quota?: number;
}

export async function getStorageEstimate(): Promise<StorageEstimateInfo | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      return { usage: estimate.usage, quota: estimate.quota };
    }
  } catch {
    // Ignoré.
  }
  return null;
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} o`;
  const units = ['Ko', 'Mo', 'Go', 'To'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })} ${units[unitIndex]}`;
}
