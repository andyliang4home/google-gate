#!/usr/bin/env node
// Manage who can sign in to every app that uses google-gate.
//   node tools/allow.mjs list
//   node tools/allow.mjs add <name> <email>
//   node tools/allow.mjs remove <name or email>
// Only a SHA-256 hash of the email is written to allowed.json.
import { writeFileSync } from 'node:fs';
import { ALLOWED_FILE, readAllowed, hashEmail } from '../hashes.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const list = readAllowed();
const save = (l) => writeFileSync(ALLOWED_FILE, JSON.stringify(l, null, 2) + '\n');
const usage = () => {
  console.error('Usage: node tools/allow.mjs list | add <name> <email> | remove <name or email>');
  process.exit(1);
};

if (cmd === 'list' || !cmd) {
  if (!list.length) console.log('Nobody can sign in.');
  for (const p of list) console.log(`${p.name.padEnd(20)} ${p.hash.slice(0, 12)}…`);
} else if (cmd === 'add') {
  const [name, email] = rest;
  if (!name || !email?.includes('@')) usage();
  const hash = hashEmail(email);
  if (list.some((p) => p.hash === hash)) {
    console.log(`Already allowed (as ${list.find((p) => p.hash === hash).name}).`);
  } else {
    save([...list, { name, hash }]);
    console.log(`Added ${name}. Commit and push, then update the submodule in each app.`);
  }
} else if (cmd === 'remove') {
  const [who] = rest;
  if (!who) usage();
  const hash = who.includes('@') ? hashEmail(who) : null;
  const keep = list.filter((p) => (hash ? p.hash !== hash : p.name.toLowerCase() !== who.toLowerCase()));
  if (keep.length === list.length) {
    console.error(`No one called ${who} is on the list.`);
    process.exit(1);
  }
  save(keep);
  console.log(`Removed ${list.length - keep.length}. Commit and push, then update the submodule in each app.`);
} else {
  usage();
}
