/**
 * Clé de secours administrateur : génération et normalisation.
 * Format affiché : SF-XXXX-XXXX-XXXX-XXXX-XXXX (20 caractères utiles, 100 bits).
 * La clé en clair n'est jamais stockée : seul son hachage PBKDF2 est conservé.
 */

export const RECOVERY_KEY_PREFIX = 'SF';
/** Alphabet sans caractères ambigus (I, O, 0, 1). */
export const RECOVERY_KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const RECOVERY_KEY_LENGTH = 20;
const GROUP_LENGTH = 4;

export type RecoveryRandom = () => number;

function defaultRng(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buffer = new Uint32Array(1);
    crypto.getRandomValues(buffer);
    return buffer[0] / 4294967296;
  }
  return Math.random();
}

/** Met en forme un corps canonique de 20 caractères : `SF-XXXX-XXXX-XXXX-XXXX-XXXX`. */
export function formatRecoveryKey(body: string): string {
  const groups: string[] = [];
  for (let index = 0; index < body.length; index += GROUP_LENGTH) {
    groups.push(body.slice(index, index + GROUP_LENGTH));
  }
  return `${RECOVERY_KEY_PREFIX}-${groups.join('-')}`;
}

/** Génère une nouvelle clé de secours affichable. La source aléatoire est injectable en test. */
export function generateRecoveryKey(rng: RecoveryRandom = defaultRng): string {
  let body = '';
  for (let index = 0; index < RECOVERY_KEY_LENGTH; index += 1) {
    const draw = Math.min(0.999999, Math.max(0, rng()));
    body += RECOVERY_KEY_ALPHABET[Math.floor(draw * RECOVERY_KEY_ALPHABET.length)];
  }
  return formatRecoveryKey(body);
}

/**
 * Normalise une saisie utilisateur vers le corps canonique de 20 caractères.
 * Tolère minuscules, espaces, tirets et préfixe `SF` facultatif. Renvoie null si invalide.
 */
export function normalizeRecoveryKey(value: string): string | null {
  const compact = String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  let body = compact;
  if (compact.length === RECOVERY_KEY_LENGTH + RECOVERY_KEY_PREFIX.length && compact.startsWith(RECOVERY_KEY_PREFIX)) {
    body = compact.slice(RECOVERY_KEY_PREFIX.length);
  }
  if (body.length !== RECOVERY_KEY_LENGTH) return null;
  for (const char of body) {
    if (!RECOVERY_KEY_ALPHABET.includes(char)) return null;
  }
  return body;
}
