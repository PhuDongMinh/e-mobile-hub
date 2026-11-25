import crypto from 'node:crypto';

/**
 * Ambiguity-free Crockford/Base32 alphabet (32 characters: excludes I, O, 0, 1).
 * Because 256 is divisible by 32 (256 = 32 * 8), modulo indexing over crypto.randomBytes
 * preserves an exact uniform distribution with 0 bias (~1.073 billion codes for length 6).
 */
export const SAFE_BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRandomBase32Code(prefix: string, length = 6): string {
  const normalizedPrefix = prefix.trim().replace(/-+$/, '').toUpperCase();
  if (!normalizedPrefix) {
    throw new Error('Code prefix must be a non-empty string.');
  }
  if (!Number.isInteger(length) || length < 1) {
    throw new Error(`Invalid Base32 suffix length: ${length}`);
  }

  const bytes = crypto.randomBytes(length);
  let suffix = '';
  for (let i = 0; i < length; i += 1) {
    suffix += SAFE_BASE32_ALPHABET.charAt((bytes[i] ?? 0) % SAFE_BASE32_ALPHABET.length);
  }
  return `${normalizedPrefix}-${suffix}`;
}

export async function generateUniqueEntityCode(options: {
  prefix: string;
  length?: number;
  maxAttempts?: number;
  exists: (candidateCode: string) => Promise<boolean>;
}): Promise<string> {
  const length = options.length ?? 6;
  const maxAttempts = options.maxAttempts ?? 12;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = generateRandomBase32Code(options.prefix, length);
    const taken = await options.exists(candidate);
    if (!taken) {
      return candidate;
    }
  }

  // Fallback with wider entropy suffix if 12 consecutive probes collide
  return generateRandomBase32Code(options.prefix, length + 2);
}

export function parsePolicyNumber(id: string): number {
  const match = /^POL-(\d+)$/i.exec(String(id).trim());
  if (!match) return Number.MAX_SAFE_INTEGER;
  const num = Number(match[1]);
  return Number.isFinite(num) ? num : Number.MAX_SAFE_INTEGER;
}

export function formatPolicyId(num: number): string {
  const safeNum = Math.max(1, Math.floor(num));
  return `POL-${String(safeNum).padStart(3, '0')}`;
}
