// infra/deploy-prod.sh hands the container only the variables it lists (#4401).
// A variable set in the server's env file and missing from the list has no effect,
// so: a new .env.example variable is either forwarded or named below with a reason,
// and the deploy says which set variables it leaves behind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const script = readFileSync('infra/deploy-prod.sh', 'utf8');
const example = readFileSync('.env.example', 'utf8');

const names = [...new Set([...example.matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]))];
const fn = (name) => {
  const m = new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}`, 'm').exec(script);
  assert.ok(m, `${name}() not found in infra/deploy-prod.sh`);
  return m[0];
};
const optional = /^OPTIONAL_APP_ENV="([^"]+)"/m.exec(script)[1].split(' ');
const forwarded = new Set([...[...fn('app_env_args').matchAll(/-e ([A-Z0-9_]+)=/g)].map((m) => m[1]), ...optional]);

// Not forwarded, and why. A variable leaves this list by being added to
// app_env_args() (or OPTIONAL_APP_ENV, when unset must stay unset).
const NOT_FORWARDED = [
  [/^(NEXT_PUBLIC|SEED)_/, 'fixed at build time / read by the seeder'],
  [/^REPLICA_ID$/, 'set per container by the deploy itself'],
  [/^(DEMO_MODE|APP_ROOT_DOMAIN|MAIL_SINK_(HOST|PORT)|MAIL_RECIPIENT_ALLOWLIST|MARKETING_HOSTS_NONE)$/, 'demo and topic environments only'],
  [/^ALERT_EMAIL_TO$|^ERROR_ALERT_ENABLED$/, 'switches on operator mail: the operator decides first'],
  [/^ERROR_TRACKING_/, 'sends error data to an outside service: the operator decides first'],
  [/^(AI_MODEL_|ANTHROPIC_)/, 'AI provider, not switched on for the hosted deployment'],
  [/^(GOOGLE|MICROSOFT|GRAPH)_/, 'calendar connection, not switched on for the hosted deployment'],
  [/^(SLACK|TEAMS|CHAT)_/, 'chat apps, not switched on for the hosted deployment'],
  [/^KLAVIYO_/, 'campaign import, not switched on for the hosted deployment'],
  [/^(SUPPORT_|FEEDBACK_REPLAY_)/, 'feedback forwarding and replay, off on the hosted deployment'],
  [/^(SELF_SERVE_SIGNUP|TENANT_HARD_DELETE_)/, 'product switch that stays off until the maintainer turns it on'],
  [/^JAAS_(MONTHLY_ACTIVE_LIMIT|WEBHOOK_SECRET)$/, 'video usage reporting, not switched on'],
  [/^(APP_TIMEZONE|CSP_ENFORCE|CSP_REPORT_ONLY|MAIL_FROM_NAME|REALTIME_CHANNEL|STATUS_SLA_TARGET|UNSUBSCRIBE_MAILTO)$/, 'the default applies on the hosted deployment'],
];

test('every .env.example variable is forwarded or has a reason not to be', () => {
  assert.ok(names.length > 50 && forwarded.size > 50);
  const missing = names.filter((n) => !forwarded.has(n) && !NOT_FORWARDED.some(([re]) => re.test(n)));
  assert.deepEqual(missing, [], `forward these in infra/deploy-prod.sh or give the reason here: ${missing.join(', ')}`);
});

test('no reason is left over for a variable that is forwarded or gone', () => {
  for (const [re] of NOT_FORWARDED) {
    assert.ok(names.some((n) => re.test(n) && !forwarded.has(n)), `${re} matches nothing`);
  }
});

test('the env file is captured with the same optional names', () => {
  const capture = /for k in (DATABASE_URL[\s\S]*?); do/.exec(script)[1].split(/[\s\\]+/);
  for (const n of optional) assert.ok(capture.includes(n), `${n} is lost when the env file is rebuilt from the container`);
});

/** Runs the deploy's own functions against a made-up env file. */
function runDeployFunctions(envFile, body) {
  const dir = mkdtempSync(join(tmpdir(), 'deploy-env-'));
  try {
    writeFileSync(join(dir, 'app.env'), envFile);
    const program = [
      'set -euo pipefail',
      `OPTIONAL_APP_ENV="${optional.join(' ')}"`,
      'DATABASE_URL=x NEXTAUTH_SECRET=x NEXTAUTH_URL=x',
      `set -a; . "${dir}/app.env"; set +a`,
      fn('app_env_args'),
      fn('optional_app_env_args'),
      fn('unforwarded_env_names'),
      "mapfile -d '' -t APP_ENV_ARGS < <(app_env_args; optional_app_env_args)",
      body.replaceAll('ENV_FILE', `"${dir}/app.env"`),
    ].join('\n');
    return execFileSync('bash', ['-c', program], { encoding: 'utf8', env: { PATH: process.env.PATH } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the deploy names a set variable it does not forward, and never its value', () => {
  const out = runDeployFunctions(
    ["ALERT_EMAIL_TO='ops@demo.example.com'", 'SMTP_HOST=relay.example', 'SLACK_CLIENT_ID=', 'BACKUP_KEEP_DAYS=14', 'SEED_ADMIN_NAME=x', 'export APP_TIMEZONE=UTC'].join('\n'),
    'unforwarded_env_names ENV_FILE .env.example',
  );
  assert.deepEqual(out.trim().split('\n'), ['ALERT_EMAIL_TO', 'APP_TIMEZONE']);
});

test('nothing is reported when every set variable is forwarded', () => {
  assert.equal(runDeployFunctions('SMTP_HOST=relay.example\nLOG_LEVEL=warning', 'unforwarded_env_names ENV_FILE .env.example'), '');
});

test('an optional variable is passed only with a value', () => {
  const args = runDeployFunctions('LOG_LEVEL=warning\nDB_SLOW_QUERY_MS=', `printf '%s\\n' "\${APP_ENV_ARGS[@]}"`).split('\n');
  assert.ok(args.includes('LOG_LEVEL=warning'));
  assert.ok(!args.some((a) => a.startsWith('DB_SLOW_QUERY_MS')));
});
