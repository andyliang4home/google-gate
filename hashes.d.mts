// Types for TypeScript build configs (hashes.mjs stays plain JavaScript).

export const ALLOWED_FILE: URL;
export function hashEmail(email: string): string;
export function readAllowed(file?: URL | string): { name: string; hash: string }[];
export function allowedHashes(file?: URL | string): string[];
