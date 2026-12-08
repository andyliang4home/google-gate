// google-gate: a "Sign in with Google" gate shared by Andy's web apps.
// Google Identity Services, once per device; after that the app opens
// straight away, offline too.
//
// There is no server: the check runs in the browser. It keeps strangers who
// find the link out, but it is not strong security (anyone who reads the
// code could get past it). Nothing is stored at Google; only the name and a
// hash of the email are kept in localStorage.
//
// Who may sign in is the list in allowed.json (SHA-256 hashes, never the
// emails). Apps read it at build time with allowedHashes() from hashes.mjs.

// Kept from the first app (Hayley's Tuner) so its existing sign-ins and the
// saved data keyed by the hash stay valid. Changing it locks everyone out.
export const HASH_PREFIX = 'bunny-tuner:';
const GSI_URL = 'https://accounts.google.com/gsi/client';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SKEW_S = 300; // allowed clock difference, seconds

/** Decode the payload of a JWT (no signature check: see the note above). */
export function decodeJwt(token) {
  const part = String(token).split('.')[1];
  if (!part) throw new Error('not a JWT');
  const b64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Normalise an email the same way everywhere (trimmed, lower-case). */
export function normaliseEmail(email) {
  return String(email).trim().toLowerCase();
}

/** Hex SHA-256 of the normalised email (same as tools/allow.mjs). */
export async function emailHash(email) {
  const data = new TextEncoder().encode(HASH_PREFIX + normaliseEmail(email));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * For apps that already sign in with Google another way (for example the
 * token model, for Drive access): is this verified email on the list?
 */
export async function isAllowedEmail(email, allowed) {
  return Boolean(email) && allowed.includes(await emailHash(email));
}

/**
 * Check a Google ID token's claims.
 * @returns {Promise<{ok:true, hash:string, name:string} | {ok:false, reason:'invalid'|'expired'|'unverified'|'not-allowed'}>}
 */
export async function checkClaims(claims, { clientId, allowed, now = Date.now() }) {
  if (!claims || claims.aud !== clientId || !ISSUERS.includes(claims.iss)) return { ok: false, reason: 'invalid' };
  if (!(claims.exp + SKEW_S > now / 1000)) return { ok: false, reason: 'expired' };
  if (!claims.email || claims.email_verified === false || claims.email_verified === 'false') {
    return { ok: false, reason: 'unverified' };
  }
  const hash = await emailHash(claims.email);
  if (!allowed.includes(hash)) return { ok: false, reason: 'not-allowed' };
  return { ok: true, hash, name: claims.given_name || claims.name || claims.email };
}

/** The saved sign-in, if it is still on the allowed list. */
export function savedUser(storage, allowed, storageKey) {
  try {
    const u = JSON.parse(storage.getItem(storageKey) || 'null');
    return u && typeof u.hash === 'string' && allowed.includes(u.hash) ? u : null;
  } catch {
    return null;
  }
}

/** The messages shown on the sign-in screen, with the app's name filled in. */
export function messages(appName) {
  return {
    invalid: 'That sign-in did not work. Please try again.',
    expired: 'That sign-in took too long. Please try again.',
    unverified: 'This Google account has no confirmed email address.',
    'not-allowed': `This Google account is not allowed to use ${appName}. Ask a parent to add it.`,
    offline: `Connect to the internet to sign in the first time. After that ${appName} works offline.`,
    setup: 'Sign-in is not set up yet (no Google client ID).',
    load: 'Could not reach Google. Check the internet connection and try again.',
  };
}

function loadGsi() {
  if (globalThis.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GSI_URL;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { s.remove(); reject(new Error('gsi')); };
    document.head.append(s);
  });
}

/**
 * Show the sign-in screen unless this device is already signed in.
 *
 * The page provides the markup: #gate (hidden), #gate-msg, #gate-btn and
 * #gate-retry. Elements matching `block` are made inert while it shows.
 *
 * @param {{clientId:string, allowed:string[], appName:string, storageKey:string,
 *          block?:string, storage?:Storage}} o
 * @returns {Promise<{hash:string, name:string}>} resolves once signed in
 */
export function requireSignIn({ clientId, allowed, appName, storageKey, block = '.app, .tabbar', storage = localStorage }) {
  const user = savedUser(storage, allowed, storageKey);
  if (user) return Promise.resolve(user);

  const text = messages(appName);
  const gate = document.getElementById('gate');
  const msg = document.getElementById('gate-msg');
  const slot = document.getElementById('gate-btn');
  const retry = document.getElementById('gate-retry');
  const blocked = document.querySelectorAll(block);
  blocked.forEach((e) => e.setAttribute('inert', ''));
  gate.hidden = false;

  const say = (key) => { msg.textContent = key ? text[key] : ''; msg.hidden = !key; };

  return new Promise((resolve) => {
    async function onCredential(res) {
      let result;
      try {
        result = await checkClaims(decodeJwt(res.credential), { clientId, allowed });
      } catch {
        result = { ok: false, reason: 'invalid' };
      }
      if (!result.ok) { say(result.reason); return; }
      const u = { hash: result.hash, name: result.name, at: Date.now() };
      try { storage.setItem(storageKey, JSON.stringify(u)); } catch { /* private mode: sign in again next time */ }
      gate.hidden = true;
      blocked.forEach((e) => e.removeAttribute('inert'));
      resolve(u);
    }

    async function show() {
      retry.hidden = true;
      if (!clientId) { say('setup'); return; }
      if (!navigator.onLine) { say('offline'); retry.hidden = false; return; }
      say(null);
      try {
        await loadGsi();
      } catch {
        say('load');
        retry.hidden = false;
        return;
      }
      google.accounts.id.initialize({ client_id: clientId, callback: onCredential, auto_select: true });
      slot.textContent = '';
      google.accounts.id.renderButton(slot, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', width: 260 });
    }

    retry.addEventListener('click', show);
    addEventListener('online', () => { if (!gate.hidden) show(); });
    show();
  });
}

/** Forget the sign-in on this device and show the sign-in screen again. */
export function signOut(storageKey, storage = localStorage) {
  try { storage.removeItem(storageKey); } catch { /* ignore */ }
  globalThis.google?.accounts?.id?.disableAutoSelect();
  location.reload();
}
