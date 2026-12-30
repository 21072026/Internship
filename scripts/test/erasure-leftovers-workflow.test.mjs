// The run logs of this repository are public, so the production count may leave
// the server only encrypted. This runs the workflow's own shell step with a fake
// `docker` and reads what would have been logged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const yml = readFileSync(new URL('../../.github/workflows/erasure-leftovers.yml', import.meta.url), 'utf8');
const script = yml.split(/^ {8}run: \|\n/m)[1].replace(/^ {10}/gm, '');

function run(t, certificate, dockerBody) {
  const dir = mkdtempSync(path.join(tmpdir(), 'leftovers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=t', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' });
  writeFileSync(`${dir}/docker`, `#!/bin/sh\n${dockerBody}\n`);
  chmodSync(`${dir}/docker`, 0o755);
  const r = spawnSync('bash', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, CERTIFICATE: certificate ?? readFileSync(`${dir}/cert.pem`).toString('base64') },
  });
  return { dir, status: r.status, log: r.stdout + r.stderr };
}
const decrypt = ({ dir, log }) => {
  writeFileSync(`${dir}/a.pem`, log.match(/-----BEGIN CMS-----[\s\S]*-----END CMS-----/)[0] + '\n');
  return execFileSync('openssl', ['cms', '-decrypt', '-inform', 'PEM', '-in', `${dir}/a.pem`, '-inkey', `${dir}/key.pem`, '-recip', `${dir}/cert.pem`], { encoding: 'utf8' });
};

test('the answer is only in the log encrypted, and the key holder reads it', (t) => {
  const r = run(t, null, 'echo "  4711  invitations"; echo "warning 4712" >&2');
  assert.equal(r.status, 0, r.log);
  assert.doesNotMatch(r.log, /4711|4712|invitations/);
  assert.match(decrypt(r), /4711 {2}invitations[\s\S]*warning 4712/);
});

test('a failing count is red and its message stays encrypted too', (t) => {
  const r = run(t, null, 'echo "secret detail" >&2; exit 3');
  assert.equal(r.status, 3);
  assert.doesNotMatch(r.log, /secret detail/);
  assert.match(decrypt(r), /secret detail/);
});

test('without a usable certificate nothing is counted', (t) => {
  const r = run(t, Buffer.from('nonsense').toString('base64'), 'echo COUNTED');
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.log, /COUNTED|BEGIN CMS/);
});

test('it is started by hand only', () => {
  assert.doesNotMatch(yml, /^ {2}(schedule|push|pull_request|workflow_run):/m);
});
