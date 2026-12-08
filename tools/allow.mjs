#!/usr/bin/env node
// Manage who can sign in to every app that uses google-gate.
//   node tools/allow.mjs list
//   node tools/allow.mjs add <name> <email>     [--apps all|<names>]
//   node tools/allow.mjs remove <name or email> [--apps all|<names>]
//   node tools/allow.mjs sync                   [--apps all|<names>]
//   node tools/allow.mjs check                  [--apps all|<names>]  (changes nothing)
// Only a SHA-256 hash of the email is written to allowed.json.
//
// With --apps, the change is also committed and pushed here, and each app
// (from apps.local.json) gets the new list, committed and pushed: it deploys.
// `sync` does only that last part. Without --apps nothing is committed.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ALLOWED_FILE, readAllowed, hashEmail } from '../hashes.mjs';
import { pickApps, publishList, readApps, syncApps } from './sync.mjs';

const GATE_DIR = fileURLToPath(new URL('..', import.meta.url));
const APPS_FILE = fileURLToPath(new URL('../apps.local.json', import.meta.url));

const argv = process.argv.slice(2);
const appsAt = argv.indexOf('--apps');
const appsArg = appsAt >= 0 ? (argv[appsAt + 1] ?? '') : null;
const [cmd, ...rest] = appsAt >= 0 ? [...argv.slice(0, appsAt), ...argv.slice(appsAt + 2)] : argv;

const list = readAllowed();
const save = (l) => writeFileSync(ALLOWED_FILE, JSON.stringify(l, null, 2) + '\n');
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
const usage = () => fail('Usage: node tools/allow.mjs list | add <name> <email> | remove <name or email> | sync | check   [--apps all|<names>]');

/** Publishes the list (when changed) and updates the apps. Exits 1 if any app was skipped. */
function publishAndSync(message, { dryRun = false } = {}) {
  if (appsArg === '') fail('--apps needs "all" or app names, for example --apps all');
  let apps;
  try {
    apps = pickApps(readApps(APPS_FILE), appsArg);
    if (!dryRun) console.log(publishList(GATE_DIR, message));
  } catch (e) {
    fail(e.message);
  }
  const results = syncApps(apps, { dryRun });
  const mark = { pushed: '✓', 'up-to-date': '=', skipped: '!', ready: '→' };
  for (const r of results) console.log(`${mark[r.status]} ${r.name}: ${r.detail}`);
  const skipped = results.filter((r) => r.status === 'skipped');
  if (skipped.length) {
    const verb = dryRun ? (skipped.length > 1 ? 's would not be' : ' would not be') : (skipped.length > 1 ? 's were not' : ' was not');
    console.log(`\n${skipped.length} app${verb} updated. Fix the reason above, then run: node tools/allow.mjs sync --apps all`);
    process.exit(1);
  }
  if (results.some((r) => r.status === 'pushed')) console.log('\nThe updated apps deploy in about a minute.');
}

if (cmd === 'list' || !cmd) {
  if (!list.length) console.log('Nobody can sign in.');
  for (const p of list) console.log(`${p.name.padEnd(20)} ${p.hash.slice(0, 12)}…`);
} else if (cmd === 'add') {
  const [name, email] = rest;
  if (!name || !email?.includes('@')) usage();
  const hash = hashEmail(email);
  const existing = list.find((p) => p.hash === hash);
  if (existing) {
    console.log(`Already allowed (as ${existing.name}).`);
  } else {
    save([...list, { name, hash }]);
    console.log(`Added ${name}.`);
  }
  if (appsArg !== null) publishAndSync(`Allow ${name}`);
  else if (!existing) console.log('Commit and push, then update the submodule in each app (or use --apps all).');
} else if (cmd === 'remove') {
  const [who] = rest;
  if (!who) usage();
  const hash = who.includes('@') ? hashEmail(who) : null;
  const keep = list.filter((p) => (hash ? p.hash !== hash : p.name.toLowerCase() !== who.toLowerCase()));
  if (keep.length === list.length) fail(`No one called ${who} is on the list.`);
  const gone = list.filter((p) => !keep.includes(p)).map((p) => p.name).join(', ');
  save(keep);
  console.log(`Removed ${gone}.`);
  if (appsArg !== null) publishAndSync(`Remove ${gone}`);
  else console.log('Commit and push, then update the submodule in each app (or use --apps all).');
} else if (cmd === 'check') {
  publishAndSync('', { dryRun: true });
} else if (cmd === 'sync') {
  if (appsArg === null) fail('sync needs --apps all (or app names).');
  publishAndSync('Update sign-in list');
} else {
  usage();
}
