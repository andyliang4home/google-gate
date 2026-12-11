// tools/sync.mjs against throwaway git repos (local "GitHub" = bare repos in a temp folder).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { git, pickApps, publishList, readApps, syncApp } from '../tools/sync.mjs';

Object.assign(process.env, {
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.test',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.test',
  // Local file:// submodules are off by default in git; allow them for these temp repos only.
  GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'protocol.file.allow', GIT_CONFIG_VALUE_0: 'always',
});

let root;
const H = (c) => c.repeat(64);

function newGate() {
  const remote = path.join(root, `gate-${Math.random().toString(36).slice(2)}.git`);
  git(root, 'init', '--quiet', '--bare', '-b', 'main', remote);
  const work = `${remote}-work`;
  git(root, 'clone', '--quiet', remote, work);
  git(work, 'checkout', '--quiet', '-b', 'main');
  writeFileSync(path.join(work, 'allowed.json'), JSON.stringify([{ name: 'A', hash: H('a') }]));
  git(work, 'add', '.');
  git(work, 'commit', '--quiet', '-m', 'first');
  git(work, 'push', '--quiet', '-u', 'origin', 'main');
  return { remote, work };
}

function newApp(gate, branch = 'main', folder = '') {
  const remote = path.join(root, `app-${Math.random().toString(36).slice(2)}.git`);
  git(root, 'init', '--quiet', '--bare', '-b', branch, remote);
  const work = `${remote}-work`;
  git(root, 'clone', '--quiet', remote, work);
  git(work, 'checkout', '--quiet', '-b', branch);
  const appDir = path.join(work, folder);
  mkdirSync(appDir, { recursive: true });
  writeFileSync(path.join(appDir, 'app.js'), 'one\n');
  git(work, 'add', '.');
  git(work, 'submodule', 'add', '--quiet', `file://${gate.remote}`, path.posix.join(folder, 'vendor/google-gate'));
  git(work, 'commit', '--quiet', '-m', 'app');
  git(work, 'push', '--quiet', '-u', 'origin', branch);
  return { remote, work, app: { name: 'App', path: appDir, branch } };
}

function changeList(gate, name) {
  const f = path.join(gate.work, 'allowed.json');
  const l = JSON.parse(readFileSync(f, 'utf8'));
  writeFileSync(f, JSON.stringify([...l, { name, hash: H('b') }]));
}

const remoteSubmodule = (app) => git(app.remote, 'rev-parse', 'HEAD:vendor/google-gate');

before(() => {
  root = mkdtempSync(path.join(tmpdir(), 'gate-sync-'));
});

test('publishList commits allowed.json only, and pushes', () => {
  const gate = newGate();
  changeList(gate, 'B');
  writeFileSync(path.join(gate.work, 'notes.txt'), 'not mine to commit');
  assert.match(publishList(gate.work, 'Allow B'), /pushed/);
  assert.equal(git(gate.remote, 'log', '-1', '--format=%s'), 'Allow B');
  assert.equal(git(gate.work, 'status', '--porcelain'), '?? notes.txt');
  assert.match(publishList(gate.work, 'again'), /nothing new/);
});

test('syncApp moves the app to the newest list, commits only that, and pushes', () => {
  const gate = newGate();
  const { work, app, remote } = newApp(gate);
  writeFileSync(path.join(work, 'app.js'), 'work in progress\n'); // the owner's uncommitted work
  changeList(gate, 'B');
  publishList(gate.work, 'Allow B');

  const r = syncApp(app);
  assert.equal(r.status, 'pushed', r.detail);
  assert.equal(remoteSubmodule({ remote }), git(gate.remote, 'rev-parse', 'main'));
  assert.equal(git(remote, 'show', 'HEAD:app.js'), 'one');
  assert.equal(git(work, 'status', '--porcelain'), 'M app.js');
  assert.equal(syncApp(app).status, 'up-to-date');
});

test('syncApp updates an app that lives in a subfolder of its repo (e.g. web/)', () => {
  const gate = newGate();
  const { work, app, remote } = newApp(gate, 'main', 'web');
  writeFileSync(path.join(work, 'web/app.js'), 'work in progress\n');
  changeList(gate, 'B');
  publishList(gate.work, 'Allow B');

  assert.equal(syncApp(app, { dryRun: true }).status, 'ready');
  const r = syncApp(app);
  assert.equal(r.status, 'pushed', r.detail);
  assert.equal(git(remote, 'rev-parse', 'HEAD:web/vendor/google-gate'), git(gate.remote, 'rev-parse', 'main'));
  assert.equal(git(remote, 'show', 'HEAD:web/app.js'), 'one');
  assert.equal(git(work, 'status', '--porcelain'), 'M web/app.js');
  assert.equal(syncApp(app).status, 'up-to-date');
});

test('a dry run reports what would happen and changes nothing', () => {
  const gate = newGate();
  const { work, app, remote } = newApp(gate);
  const before = remoteSubmodule({ remote });
  assert.equal(syncApp(app, { dryRun: true }).status, 'up-to-date');
  changeList(gate, 'B');
  publishList(gate.work, 'Allow B');
  const r = syncApp(app, { dryRun: true });
  assert.equal(r.status, 'ready', r.detail);
  assert.equal(remoteSubmodule({ remote }), before);
  assert.equal(git(work, 'status', '--porcelain'), '');
});

test('syncApp skips an app on the wrong branch', () => {
  const gate = newGate();
  const { work, app } = newApp(gate);
  git(work, 'checkout', '--quiet', '-b', 'docs');
  const r = syncApp(app);
  assert.equal(r.status, 'skipped');
  assert.match(r.detail, /on branch docs, not main/);
});

test('syncApp skips an app that is behind or ahead of GitHub', () => {
  const gate = newGate();
  const { work, app, remote } = newApp(gate);
  const other = `${remote}-other`;
  git(root, 'clone', '--quiet', '--recurse-submodules', remote, other);
  writeFileSync(path.join(other, 'app.js'), 'two\n');
  git(other, 'commit', '--quiet', '-am', 'elsewhere');
  git(other, 'push', '--quiet');
  assert.match(syncApp(app).detail, /behind GitHub by 1 commit/);

  git(work, 'pull', '--quiet');
  writeFileSync(path.join(work, 'app.js'), 'three\n');
  git(work, 'commit', '--quiet', '-am', 'local only');
  assert.match(syncApp(app).detail, /1 unpushed commit/);
});

test('syncApp skips when vendor/google-gate was changed by hand', () => {
  const gate = newGate();
  const { work, app } = newApp(gate);
  writeFileSync(path.join(work, 'vendor/google-gate/allowed.json'), '[]');
  assert.match(syncApp(app).detail, /has local changes/);
});

test('syncApp skips a folder that is not an app', () => {
  const r = syncApp({ name: 'Nope', path: path.join(root, 'missing'), branch: 'main' });
  assert.equal(r.status, 'skipped');
  assert.match(r.detail, /no git repo/);
  const plain = path.join(root, 'plain-folder');
  mkdirSync(plain);
  assert.match(syncApp({ name: 'Plain', path: plain, branch: 'main' }).detail, /no git repo/);
});

test('readApps and pickApps', () => {
  const f = path.join(root, 'apps.local.json');
  assert.throws(() => readApps(f), /Copy apps.example.json/);
  writeFileSync(f, JSON.stringify([{ name: 'Tuner', path: '/x', branch: 'main' }, { name: 'Drive', path: '/y', branch: 'main' }]));
  const apps = readApps(f);
  assert.equal(pickApps(apps, 'all').length, 2);
  assert.deepEqual(pickApps(apps, 'drive').map((a) => a.name), ['Drive']);
  assert.throws(() => pickApps(apps, 'nope'), /Unknown app: nope/);
  writeFileSync(f, '[{"name":"x"}]');
  assert.throws(() => readApps(f), /must be a list/);
});
