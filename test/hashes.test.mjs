import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { emailHash } from '../gate.js';
import { hashEmail, readAllowed, allowedHashes } from '../hashes.mjs';

const tmpFile = (content) => {
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'gate-')), 'allowed.json');
  writeFileSync(f, content);
  return f;
};
const H = 'a'.repeat(64);

test('hashEmail (build) matches emailHash (browser)', async () => {
  assert.equal(hashEmail(' Someone@Example.com'), await emailHash('someone@example.com'));
});

test('the real allowed.json is valid', () => {
  assert.ok(readAllowed().length > 0);
  assert.ok(allowedHashes().every((h) => /^[0-9a-f]{64}$/.test(h)));
});

test('readAllowed rejects bad entries and duplicates', () => {
  assert.deepEqual(allowedHashes(tmpFile(JSON.stringify([{ name: 'A', hash: H }]))), [H]);
  assert.throws(() => readAllowed(tmpFile('{}')), /must be a list/);
  assert.throws(() => readAllowed(tmpFile(JSON.stringify([{ name: 'A', hash: 'x' }]))), /bad entry/);
  assert.throws(() => readAllowed(tmpFile(JSON.stringify([{ name: 'A', hash: H }, { name: 'B', hash: H }]))), /twice/);
});

test('allowed.json never holds an email address', () => {
  assert.ok(!JSON.stringify(readAllowed()).includes('@'));
});

test('tools/allow.mjs list runs', () => {
  const out = execFileSync(process.execPath, [fileURLToPath(new URL('../tools/allow.mjs', import.meta.url)), 'list']).toString();
  assert.ok(out.length > 0);
});
