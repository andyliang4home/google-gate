import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decodeJwt, emailHash, checkClaims, savedUser, messages, isAllowedEmail } from '../gate.js';

const CLIENT = 'test-client.apps.googleusercontent.com';
const KEY = 'test-app-auth';
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const jwt = (claims) => `${b64url({ alg: 'RS256' })}.${b64url(claims)}.sig`;
const now = Date.UTC(2026, 11, 6, 12);
const claims = (over = {}) => ({
  iss: 'https://accounts.google.com',
  aud: CLIENT,
  exp: now / 1000 + 3600,
  email: 'Hayley@Example.com',
  email_verified: true,
  given_name: 'Hayley',
  ...over,
});

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('decodeJwt reads the payload, including non-ASCII names', () => {
  const c = claims({ name: 'Zoë 小提琴' });
  assert.deepEqual(decodeJwt(jwt(c)), c);
  assert.throws(() => decodeJwt('nope'));
});

test('emailHash keeps the original prefix (trimmed, lower-case)', async () => {
  // Changing this would lock everyone out and lose data keyed by the hash.
  const expected = createHash('sha256').update('bunny-tuner:hayley@example.com').digest('hex');
  assert.equal(await emailHash('  Hayley@Example.COM '), expected);
});

test('checkClaims accepts an allowed, verified, fresh token', async () => {
  const allowed = [await emailHash('hayley@example.com')];
  const r = await checkClaims(claims(), { clientId: CLIENT, allowed, now });
  assert.equal(r.ok, true);
  assert.equal(r.name, 'Hayley');
  assert.equal(r.hash, allowed[0]);
});

test('checkClaims rejects the wrong audience, issuer, expiry, unverified or unlisted email', async () => {
  const allowed = [await emailHash('hayley@example.com')];
  const o = { clientId: CLIENT, allowed, now };
  assert.equal((await checkClaims(claims({ aud: 'other' }), o)).reason, 'invalid');
  assert.equal((await checkClaims(claims({ iss: 'evil.com' }), o)).reason, 'invalid');
  assert.equal((await checkClaims(claims({ exp: now / 1000 - 600 }), o)).reason, 'expired');
  assert.equal((await checkClaims(claims({ email_verified: false }), o)).reason, 'unverified');
  assert.equal((await checkClaims(claims({ email: 'stranger@example.com' }), o)).reason, 'not-allowed');
  assert.equal((await checkClaims(claims(), { ...o, allowed: [] })).reason, 'not-allowed');
  assert.equal((await checkClaims(null, o)).reason, 'invalid');
});

test('savedUser keeps a sign-in only while the account is still allowed', async () => {
  const hash = await emailHash('hayley@example.com');
  const storage = memoryStorage({ [KEY]: JSON.stringify({ hash, name: 'Hayley' }) });
  assert.equal(savedUser(storage, [hash], KEY).name, 'Hayley');
  assert.equal(savedUser(storage, [hash], 'other-app-auth'), null);
  assert.equal(savedUser(storage, [], KEY), null);
  assert.equal(savedUser(memoryStorage({ [KEY]: '{bad json' }), [hash], KEY), null);
  assert.equal(savedUser(memoryStorage(), [hash], KEY), null);
});

test('messages name the app', () => {
  assert.match(messages('Test App')['not-allowed'], /use Test App\./);
  assert.match(messages('Test App').offline, /Test App works offline/);
});

test('isAllowedEmail checks an email from another sign-in', async () => {
  const allowed = [await emailHash('hayley@example.com')];
  assert.equal(await isAllowedEmail(' Hayley@Example.com', allowed), true);
  assert.equal(await isAllowedEmail('stranger@example.com', allowed), false);
  assert.equal(await isAllowedEmail('', allowed), false);
  assert.equal(await isAllowedEmail(undefined, allowed), false);
});
