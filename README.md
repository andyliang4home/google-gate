# google-gate

One "Sign in with Google" gate and one allowlist, shared by several browser-only web apps. Each app includes this repo as a git submodule, so changing who can sign in is one edit here.

It is a gate in the browser, not server security: it keeps strangers who find an app's link out. The repo is public so Cloudflare Pages can clone it; `allowed.json` holds only a name and a SHA-256 hash of each email, never the email itself.

## Who can sign in

**Easiest:** double-click **Manage Sign-in List.command** in this folder. It shows the list, asks whether to add or remove someone, and then does everything: updates `allowed.json`, pushes it, and in every app listed in `apps.local.json` updates `vendor/google-gate`, commits only that, and pushes (each app redeploys).

The same from Terminal:

```bash
node tools/allow.mjs list
node tools/allow.mjs add Grandma grandma@example.com --apps all
node tools/allow.mjs remove Grandma --apps all
node tools/allow.mjs check --apps all   # what would happen, changes nothing
node tools/allow.mjs sync --apps all    # push the current list to the apps
```

`--apps` takes `all` or app names (`--apps "Drivetime,StudyBun"`). Without `--apps`, `add` and `remove` only edit `allowed.json`.

**apps.local.json** (not committed; start from `apps.example.json`) lists your apps: `name`, `path` (its folder: the repo itself, or the subfolder that holds `vendor/google-gate`, such as `web`) and `branch` (the one that deploys). An app is skipped, with the reason, when it is on another branch, behind or ahead of GitHub, has changes inside `vendor/google-gate`, or has no submodule. Other uncommitted work in an app is never committed. Fix the reason, then run `sync`.

A removed person is signed out the next time the new version of each app opens.

## Adding the gate to an app

1. `git submodule add https://github.com/andyliang4home/google-gate.git vendor/google-gate`
2. In the build script, put the hashes into the bundle (never the emails):
   ```js
   const { allowedHashes } = await import('./vendor/google-gate/hashes.mjs');
   // esbuild define: __ALLOWED_HASHES__: JSON.stringify(allowedHashes())
   ```
3. In the app:
   ```js
   import { requireSignIn, signOut } from '../vendor/google-gate/gate.js';
   const user = await requireSignIn({ clientId, allowed: __ALLOWED_HASHES__, appName: 'My App', storageKey: 'my-app-auth' });
   ```
   The page provides the markup: `#gate` (hidden), `#gate-msg`, `#gate-btn`, `#gate-retry`. Elements matching `block` (default `.app, .tabbar`) are made inert while it shows. `signOut(storageKey)` forgets the sign-in.
4. Google Cloud: add the app's address to the OAuth client's **Authorized JavaScript origins**. One client ID can serve every app.
5. Cloudflare Pages clones public submodules. After a fresh clone run `git submodule update --init`.

## Apps that already sign in with Google

An app that signs in another way (for example the token model, for Drive access) skips `requireSignIn` and checks the email it gets from Google:

```js
import { isAllowedEmail } from '../vendor/google-gate/gate.js';
if (!(await isAllowedEmail(profile.email, __ALLOWED_HASHES__))) signOutAndSayNotAllowed();
```

Check after each sign-in and when the app starts with a saved account, so removing someone from the list signs them out. TypeScript apps get types from `gate.d.ts` and `hashes.d.mts`.

## Rules

- Never change `HASH_PREFIX` in `gate.js`: every hash, every saved sign-in and data keyed by the hash depend on it.
- No dependencies. Tests: `npm test`.
