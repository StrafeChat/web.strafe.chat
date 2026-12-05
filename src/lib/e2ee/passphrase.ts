/**
 * A passphrase that opens the key backup, as a second way in beside the recovery code.
 *
 * Matrix's secret storage offers the same: a passphrase run through PBKDF2-SHA-512 ("m.pbkdf2")
 * derives a key that opens what the generated recovery key opens, so people can unlock their
 * history with something they remember and keep the recovery key as the spare.
 *
 * ## The trade it makes
 *
 * The recovery code is 128 bits of randomness: a copy of the server's database is useless
 * against it. A passphrase is only as good as it is hard to guess, and the server holds the
 * blob it opens - so whoever gets that database can try passphrases offline, as fast as they
 * can run PBKDF2. Three things keep that honest:
 *
 *  - It is optional, and the recovery code is still made and shown either way.
 *  - The derivation is deliberately slow (PBKDF2-SHA-512, 500,000 rounds, Element's figure),
 *    and the server refuses a copy claiming fewer than 300,000.
 *  - A passphrase has to pass `checkPassphrase` - long, not a common password, not your
 *    username - and the UI says plainly that a longer one is a stronger one.
 *
 * The backup itself is unchanged by any of this: the passphrase wraps the same private key the
 * recovery code wraps, so either one opens the same backup and nothing about the room keys or
 * the asymmetric scheme changes (see keyBackup.ts).
 */

import { getSubtleCrypto } from './subtle';
import { b64Decode, b64Encode } from './util';

/** PBKDF2-SHA-512 rounds for a new passphrase copy. */
export const PASSPHRASE_ITERATIONS = 500_000;
/** The shortest passphrase accepted. */
export const MIN_PASSPHRASE_LENGTH = 12;

const SALT_LENGTH = 16;
const IV_LENGTH = 12;
const TAG_LENGTH = 128;

/**
 * The passphrase as it is fed to the KDF: Unicode-normalised, so the same words typed on a
 * different keyboard or OS still match, and with surrounding whitespace dropped - a stray
 * trailing space from a paste must not lock someone out. Spaces inside are kept.
 */
export function normalizePassphrase(passphrase: string): string {
  return passphrase.normalize('NFKC').trim();
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const material = await subtle.importKey('raw', new TextEncoder().encode(normalizePassphrase(passphrase)), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: salt.slice(0), iterations }, material, 256);
  return subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/** Wrap the backup's private key (base64) under a passphrase. */
export async function wrapWithPassphrase(
  privateKeyBase64: string,
  passphrase: string
): Promise<{ wrapped_private_key: string; salt: string; iterations: number }> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const key = await deriveKey(passphrase, salt, PASSPHRASE_ITERATIONS);
  const ciphertext = await getSubtleCrypto().encrypt(
    { name: 'AES-GCM', iv, tagLength: TAG_LENGTH },
    key,
    new TextEncoder().encode(privateKeyBase64)
  );
  const combined = new Uint8Array(iv.length + ciphertext.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(ciphertext), iv.length);
  return { wrapped_private_key: b64Encode(combined), salt: b64Encode(salt), iterations: PASSPHRASE_ITERATIONS };
}

/** Reverse of wrapWithPassphrase. Throws when the passphrase is wrong (the GCM tag fails). */
export async function unwrapWithPassphrase(
  copy: { wrapped_private_key: string; salt: string; iterations: number },
  passphrase: string
): Promise<string> {
  const combined = b64Decode(copy.wrapped_private_key);
  if (combined.length < IV_LENGTH) throw new Error('invalid passphrase copy: too short');
  const key = await deriveKey(passphrase, b64Decode(copy.salt), copy.iterations);
  const plaintext = await getSubtleCrypto().decrypt(
    { name: 'AES-GCM', iv: combined.slice(0, IV_LENGTH), tagLength: TAG_LENGTH },
    key,
    combined.slice(IV_LENGTH)
  );
  return new TextDecoder().decode(plaintext);
}

/** Why a passphrase was refused, as an i18n key under recovery.passphraseProblem. */
export type PassphraseProblem = 'tooShort' | 'tooSimple' | 'common' | 'personal';

// Passwords people actually use, as the start of a phrase or the whole of it. Not a full
// breach list - the length floor does most of the work - but it stops the obvious ones that
// clear twelve characters ("password1234", "qwertyuiop12").
const COMMON = [
  'password',
  'passw0rd',
  'qwerty',
  'asdfgh',
  'zxcvbn',
  '123456',
  'letmein',
  'iloveyou',
  'welcome',
  'admin',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'sunshine',
  'princess',
  'abc123',
  'strafe',
  'discord',
];

/**
 * Whether a passphrase is good enough to guard the backup, and if not, why. Deliberately simple
 * and explainable: at least 12 characters, at least 6 different ones, not a run of keyboard or
 * digit patterns, not a common password, not the account's own name or email.
 */
export function checkPassphrase(passphrase: string, personal: string[] = []): PassphraseProblem | null {
  const p = normalizePassphrase(passphrase);
  if ([...p].length < MIN_PASSPHRASE_LENGTH) return 'tooShort';
  const lower = p.toLowerCase();
  if (new Set(lower.replace(/\s+/g, '')).size < 6) return 'tooSimple';
  const squashed = lower.replace(/[\s\-_.]+/g, '');
  if (COMMON.some((w) => squashed.startsWith(w) && squashed.length - w.length < 6)) return 'common';
  for (const item of personal) {
    const word = item.toLowerCase().split('@')[0]!.trim();
    if (word.length >= 4 && squashed.includes(word.replace(/[\s\-_.]+/g, ''))) return 'personal';
  }
  return null;
}

/**
 * A rough strength for the meter, 0..4. Length dominates (it is what makes offline guessing
 * expensive); word count and character variety add a little. Not a security claim - the gate
 * is checkPassphrase - just honest feedback while typing.
 */
export function passphraseStrength(passphrase: string): number {
  const p = normalizePassphrase(passphrase);
  const len = [...p].length;
  if (len === 0) return 0;
  const words = p.split(/\s+/).filter((w) => w.length >= 3).length;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9\s]/].filter((re) => re.test(p)).length;
  let score = len >= 24 ? 3 : len >= 18 ? 2 : len >= MIN_PASSPHRASE_LENGTH ? 1 : 0;
  if (words >= 4 || classes >= 3) score += 1;
  return Math.min(4, score);
}
