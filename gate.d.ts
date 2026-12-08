// Types for TypeScript apps (gate.js stays plain JavaScript).

export const HASH_PREFIX: string;

export interface SignedInUser {
  hash: string;
  name: string;
  at?: number;
}

export type CheckResult =
  | { ok: true; hash: string; name: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'unverified' | 'not-allowed' };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function decodeJwt(token: string): Record<string, unknown>;
export function normaliseEmail(email: string): string;
export function emailHash(email: string): Promise<string>;
export function isAllowedEmail(email: string | null | undefined, allowed: readonly string[]): Promise<boolean>;
export function checkClaims(
  claims: Record<string, unknown> | null,
  o: { clientId: string; allowed: readonly string[]; now?: number },
): Promise<CheckResult>;
export function savedUser(storage: StorageLike, allowed: readonly string[], storageKey: string): SignedInUser | null;
export function messages(appName: string): Record<string, string>;
export function requireSignIn(o: {
  clientId: string;
  allowed: readonly string[];
  appName: string;
  storageKey: string;
  block?: string;
  storage?: StorageLike;
}): Promise<SignedInUser>;
export function signOut(storageKey: string, storage?: StorageLike): void;
