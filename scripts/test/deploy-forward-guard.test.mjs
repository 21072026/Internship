// The forward-only guard of infra/deploy-prod.sh asks git whether the live commit
// is an ancestor of the new one. On the runner the clone is shallow, because the
// gate job fetches with --depth=1 into the same directory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = readFileSync('infra/deploy-prod.sh', 'utf8');
const guard = /^clone_is_shallow\(\)[\s\S]*?^ensure_full_history\(\)[\s\S]*?^\}/m.exec(script)?.[0];
const decision = /^if \[ "\$\{FORWARD_ONLY:-0\}" = "1" \][\s\S]*?^fi$/m.exec(script)?.[0];

/** Runs the guard in a clone made the way the runner makes it. */
function deploy({ live, target, reachable = true }) {
  const dir = mkdtempSync(join(tmpdir(), 'forward-guard-'));
  try {
    const setup = `
set -euo pipefail
export GIT_CONFIG_GLOBAL=/dev/null GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@demo.example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@demo.example.com
cd "${dir}"
git init -q -b main origin.git
for i in 1 2 3 4; do git -C origin.git commit -q --allow-empty -m "c$i"; done
sha() { git -C "${dir}/origin.git" rev-parse "main~$((4 - $1))"; }
git -C origin.git config uploadpack.allowAnySHA1InWant true
git init -q box; cd box
git remote add origin "file://${dir}/origin.git"
# One gate + deploy pair per commit, as on the runner.
for i in 2 3 4; do
  git fetch -q --no-tags --depth=1 origin "$(sha $i)"
  git fetch -q --no-tags origin "+refs/heads/*:refs/remotes/origin/*"
done
LIVE_SHA="$(sha ${live})"; GIT_SHA="$(sha ${target})"
${reachable ? '' : 'git remote set-url origin file:///nonexistent'}
FORWARD_ONLY=1 CONTAINER=app STATE_FILE=/nonexistent
warn() { echo "WARN $*"; }
`;
    const program = `${setup}\n${guard}\n${decision}\necho DEPLOYED`;
    try {
      return { code: 0, out: execFileSync('bash', ['-c', program], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: dir } }) };
    } catch (e) {
      return { code: e.status, out: `${e.stdout}${e.stderr}` };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the guard is found in the script', () => {
  assert.ok(guard && decision);
});

test('a newer commit deploys without an off-branch warning', () => {
  assert.deepEqual(deploy({ live: 3, target: 4 }), { code: 0, out: 'DEPLOYED\n' });
});

test('an older commit is refused', () => {
  const r = deploy({ live: 4, target: 3 });
  assert.match(r.out, /refusing to regress/);
  assert.doesNotMatch(r.out, /DEPLOYED/);
});

test('without the history it refuses instead of guessing', () => {
  const r = deploy({ live: 4, target: 3, reachable: false });
  assert.equal(r.code, 1);
  assert.match(r.out, /shallow/);
});
