// Build-time helpers (Node). Apps call allowedHashes() in their build script
// and put the result into their bundle.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { HASH_PREFIX, normaliseEmail } from './gate.js';

export const ALLOWED_FILE = new URL('./allowed.json', import.meta.url);

/** Same hash as emailHash() in gate.js, synchronous. */
export function hashEmail(email) {
  return createHash('sha256').update(HASH_PREFIX + normaliseEmail(email)).digest('hex');
}

/** Parse and check allowed.json: [{ name, hash }], hashes unique 64-char hex. */
export function readAllowed(file = ALLOWED_FILE) {
  const list = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error('allowed.json must be a list');
  const seen = new Set();
  for (const p of list) {
    if (!p || typeof p.name !== 'string' || !/^[0-9a-f]{64}$/.test(p.hash)) {
      throw new Error(`allowed.json: bad entry ${JSON.stringify(p)}`);
    }
    if (seen.has(p.hash)) throw new Error(`allowed.json: ${p.name} is listed twice`);
    seen.add(p.hash);
  }
  return list;
}

/** The hashes of everyone allowed to sign in. */
export function allowedHashes(file = ALLOWED_FILE) {
  return readAllowed(file).map((p) => p.hash);
}
