// Publishing the list and updating the apps that use it.
//
// publishList(): commits allowed.json in this repo and pushes it.
// syncApps():    in each app, moves vendor/google-gate to the newest list,
//                commits only that, and pushes (which deploys the app).
//
// It never touches an app it shouldn't: wrong branch, behind its remote,
// changes inside vendor/google-gate, or no submodule. Those are skipped with
// a reason. Other uncommitted work in an app is left alone and not committed.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const SUBMODULE = 'vendor/google-gate';

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** True when dir is inside a git work tree (at its top or in a subfolder such as web/). */
function inGitWorkTree(dir) {
  if (!existsSync(dir)) return false;
  try {
    return git(dir, 'rev-parse', '--is-inside-work-tree') === 'true';
  } catch {
    return false;
  }
}

function currentBranch(cwd) {
  return git(cwd, 'rev-parse', '--abbrev-ref', 'HEAD');
}

/** [ahead, behind] relative to origin/<branch>, after fetching. */
function aheadBehind(cwd, branch) {
  git(cwd, 'fetch', '--quiet', 'origin', branch);
  const [ahead, behind] = git(cwd, 'rev-list', '--left-right', '--count', `HEAD...origin/${branch}`).split(/\s+/).map(Number);
  return [ahead, behind];
}

/** Reads apps.local.json: [{ name, path, branch }]. */
export function readApps(file) {
  if (!existsSync(file)) {
    throw new Error(`No ${path.basename(file)}. Copy apps.example.json to apps.local.json and set your app folders.`);
  }
  const apps = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(apps) || !apps.every((a) => a && typeof a.name === 'string' && typeof a.path === 'string' && typeof a.branch === 'string')) {
    throw new Error(`${path.basename(file)} must be a list of { "name", "path", "branch" }.`);
  }
  return apps;
}

/** Picks apps by "all" or a comma-separated list of names (case-insensitive). */
export function pickApps(apps, which) {
  if (!which || which === 'all') return apps;
  const wanted = which.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  const unknown = wanted.filter((w) => !apps.some((a) => a.name.toLowerCase() === w));
  if (unknown.length) throw new Error(`Unknown app: ${unknown.join(', ')}. Known: ${apps.map((a) => a.name).join(', ')}.`);
  return apps.filter((a) => wanted.includes(a.name.toLowerCase()));
}

/**
 * Commits allowed.json and pushes it. Returns a short status line.
 * Refuses when this repo isn't on main or is behind origin/main.
 */
export function publishList(gateDir, message, { branch = 'main' } = {}) {
  const on = currentBranch(gateDir);
  if (on !== branch) throw new Error(`google-gate is on branch ${on}, not ${branch}. Switch back first.`);
  const [, behind] = aheadBehind(gateDir, branch);
  if (behind) throw new Error(`google-gate is behind GitHub. Run git pull in it first.`);
  if (git(gateDir, 'status', '--porcelain', '--', 'allowed.json')) {
    git(gateDir, 'commit', '--quiet', '-m', message, '--', 'allowed.json');
  }
  const [ahead] = aheadBehind(gateDir, branch);
  if (!ahead) return 'google-gate: nothing new to publish';
  git(gateDir, 'push', '--quiet', 'origin', branch);
  return `google-gate: pushed (${git(gateDir, 'rev-parse', '--short', 'HEAD')})`;
}

/**
 * Updates one app. Returns { name, status: 'pushed'|'up-to-date'|'skipped'|'ready', detail }.
 * With dryRun, changes nothing (it only fetches) and reports 'ready' when an update would be pushed.
 */
export function syncApp(app, { message = 'Update sign-in list (google-gate)', dryRun = false } = {}) {
  const done = (status, detail) => ({ name: app.name, status, detail });
  const dir = app.path;
  if (!inGitWorkTree(dir)) return done('skipped', `no git repo at ${dir}`);
  if (!existsSync(path.join(dir, SUBMODULE, 'allowed.json'))) return done('skipped', `${SUBMODULE} is missing (run git submodule update --init there)`);
  try {
    const on = currentBranch(dir);
    if (on !== app.branch) return done('skipped', `on branch ${on}, not ${app.branch}`);
    const [ahead, behind] = aheadBehind(dir, app.branch);
    if (behind) return done('skipped', `behind GitHub by ${behind} commit${behind > 1 ? 's' : ''}: pull first`);
    if (ahead) return done('skipped', `has ${ahead} unpushed commit${ahead > 1 ? 's' : ''}: push or review them first`);
    if (git(path.join(dir, SUBMODULE), 'status', '--porcelain')) return done('skipped', `${SUBMODULE} has local changes`);
    // A pointer change already staged or made by hand would be committed too: refuse.
    if (git(dir, 'status', '--porcelain', '--', SUBMODULE)) return done('skipped', `${SUBMODULE} already has an uncommitted change`);

    if (dryRun) {
      const sub = path.join(dir, SUBMODULE);
      git(sub, 'fetch', '--quiet', 'origin');
      const target = git(sub, 'rev-parse', '--short', 'origin/HEAD');
      return git(sub, 'rev-parse', '--short', 'HEAD') === target
        ? done('up-to-date', 'already has the newest list')
        : done('ready', `would update the list to ${target} and push to ${app.branch}`);
    }
    git(dir, 'submodule', 'update', '--quiet', '--remote', SUBMODULE);
    if (!git(dir, 'status', '--porcelain', '--', SUBMODULE)) return done('up-to-date', 'already has the newest list');
    git(dir, 'commit', '--quiet', '-m', message, '--', SUBMODULE);
    git(dir, 'push', '--quiet', 'origin', app.branch);
    return done('pushed', `pushed ${git(dir, 'rev-parse', '--short', 'HEAD')} to ${app.branch}`);
  } catch (e) {
    return done('skipped', `git failed: ${String(e.stderr || e.message).trim().split('\n')[0]}`);
  }
}

export function syncApps(apps, options) {
  return apps.map((app) => syncApp(app, options));
}
