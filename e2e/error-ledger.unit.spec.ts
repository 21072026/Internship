// Unit tests for the error ledger's rules: pure node, no browser, no database.
// Run with BASE_URL=http://127.0.0.1:9 to skip the webServer.
import { test, expect } from '@playwright/test';
import { LEDGER_BUFFER_MAX, LedgerBuffer, isNoise, ledgerEntry, messagePattern } from '../src/lib/errorLedgerRule';
import { buildEvent, scrubMessage, type ErrorInput } from '../src/lib/errorTrackingRule';
import { captureError, errorLedgerBuffer } from '../src/lib/errorTracking';
import { logger } from '../src/lib/logger';

const RELEASE = { release: 'abc1234', version: '1.2.3', environment: 'production' };
const event = (input: ErrorInput, at = '2026-12-29T10:00:00Z') => buildEvent(input, RELEASE, 'e'.repeat(32), new Date(at));
const entry = (input: ErrorInput, at?: string) => ledgerEntry(event(input, at));

test.describe('error ledger rules', { tag: '@smoke' }, () => {
  test('a Prisma error keeps its message although it opens with an empty line, and its code', () => {
    expect(scrubMessage('\nInvalid `prisma.user.create()` invocation:\n\n{ data: { email: "a@example.test" } }')).toBe(
      'Invalid `prisma.user.create()` invocation:',
    );
    const e = Object.assign(new Error('\nInvalid `prisma.user.create()` invocation:\n\nUnique constraint failed'), { code: 'P2002' });
    expect(entry({ error: e }).message).toBe('P2002: Invalid `prisma.user.create()` invocation:');
    // Only a machine code: anything else on `code` could be data.
    expect(entry({ error: Object.assign(new Error('x'), { code: 'Ada Lovelace' }) }).message).toBe('x');
  });

  test('occurrences that differ only by an id, a number or a quoted value are one error', () => {
    const a = entry({ error: new Error('Row clx9abc1230000 not found after 3 tries in "alpha"'), tags: { source: 'server', route: '/api/users/[id]' } });
    const b = entry({ error: new Error('Row clz7def4560000 not found after 12 tries in "beta"'), tags: { source: 'server', route: '/api/users/[id]' } });
    expect(a.key).toBe(b.key);
    // Another route, or another database code, is another error.
    expect(entry({ error: new Error('boom'), tags: { route: '/a' } }).key).not.toBe(entry({ error: new Error('boom'), tags: { route: '/b' } }).key);
    expect(messagePattern('P2002: x')).not.toBe(messagePattern('P2025: x'));
  });

  test('a browser path is stored as a route template', () => {
    expect(entry({ error: new Error('x'), tags: { source: 'browser', route: '/admin/candidates/clx9abcdefghijklmnopqrst?tab=cv' } }).route).toBe(
      '/admin/candidates/[id]',
    );
  });

  test('noise is left out, real errors are not', () => {
    const browser = (message: string, extra: object = {}) => event({ error: { name: 'TypeError', message, ...extra }, tags: { source: 'browser', route: '/x' } });
    expect(isNoise(browser('Failed to fetch'))).toBe(true);
    expect(isNoise(browser('ResizeObserver loop completed with undelivered notifications.'))).toBe(true);
    expect(isNoise(browser('x is null', { stack: 'TypeError: x\n    at f (chrome-extension://abcdef/content.js:1:2)' }))).toBe(true);
    // The server already recorded the error behind a digest.
    expect(isNoise(event({ error: new Error('An error occurred'), tags: { source: 'browser', digest: '123' } }))).toBe(true);
    expect(isNoise(browser("Cannot read properties of undefined (reading 'name')"))).toBe(false);
    // On the server the same text is a dependency that did not answer.
    expect(isNoise(event({ error: new Error('Failed to fetch'), tags: { source: 'server' } }))).toBe(false);
  });

  test('the buffer counts repeats, keeps the worst level, and is bounded', () => {
    const buffer = new LedgerBuffer();
    const job = { source: 'job', job: 'usage.rollup' };
    buffer.add(entry({ error: new Error('boom'), level: 'error', tags: job }, '2026-12-29T10:00:00Z'));
    buffer.add(entry({ error: new Error('boom'), level: 'warning', tags: job }, '2026-12-29T10:05:00Z'));
    const [one, ...rest] = buffer.drain();
    expect(rest).toEqual([]);
    expect(one).toMatchObject({ count: 2, level: 'error', job: 'usage.rollup' });
    expect(one.firstSeenAt.toISOString()).toBe('2026-12-29T10:00:00.000Z');
    expect(one.lastSeenAt.toISOString()).toBe('2026-12-29T10:05:00.000Z');
    expect(buffer.size()).toBe(0);

    for (let i = 0; i < LEDGER_BUFFER_MAX + 20; i++) buffer.add(entry({ error: new Error('x'), tags: { route: `/r/p${i}` } }));
    expect(buffer.size()).toBe(LEDGER_BUFFER_MAX);
  });

  test('captureError fills the ledger without a DSN, and nothing in it is personal', async () => {
    const saved = process.env.ERROR_TRACKING_DSN;
    delete process.env.ERROR_TRACKING_DSN;
    errorLedgerBuffer().drain();
    try {
      const id = await captureError({ error: new Error('No mailbox for ada@example.test?token=s3cretvalue1234'), tags: { source: 'server', route: '/api/x' } });
      expect(id).toBeNull(); // nothing left the process
      const rows = errorLedgerBuffer().drain();
      expect(rows).toHaveLength(1);
      expect(JSON.stringify(rows)).not.toMatch(/ada@example|s3cretvalue/);
    } finally {
      if (saved !== undefined) process.env.ERROR_TRACKING_DSN = saved;
    }
  });
});

test.describe('caught errors reach the ledger through the logger', { tag: '@smoke' }, () => {
  // The lines themselves, so a test can read what would have been written.
  let lines: string[] = [];
  const original = console.error;
  test.beforeEach(() => {
    errorLedgerBuffer().drain();
    lines = [];
    console.error = (...args: unknown[]) => void lines.push(args.map(String).join(' '));
  });
  test.afterEach(() => {
    console.error = original;
  });

  const prismaError = () =>
    Object.assign(
      new Error(
        "\nInvalid `prisma.user.create()` invocation:\n\n{ data: { email: 'ada@example.test', name: 'Ada Lovelace' } }\n\nUnique constraint failed on 'Ada Lovelace'",
      ),
      { name: 'PrismaClientKnownRequestError', code: 'P2002' },
    );

  test('counted with its message, type and code, without the other context fields', () => {
    logger.error('Create user error', { error: prismaError(), to: 'ada@example.test', userId: 'u-1' });
    const [one, ...rest] = errorLedgerBuffer().drain();
    expect(rest).toEqual([]);
    expect(one).toMatchObject({
      source: 'log',
      type: 'PrismaClientKnownRequestError',
      message: 'Create user error: P2002: Invalid `prisma.user.create()` invocation:',
      count: 1,
    });
    expect(one.stack).toContain('error-ledger.unit.spec');
    expect(JSON.stringify(one)).not.toMatch(/ada|lovelace|u-1/i);
  });

  test('the log line says what failed without the arguments of the call', () => {
    logger.error('Create user error', { error: prismaError() });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('P2002');
    expect(lines[0]).toContain('Unique constraint failed');
    expect(lines[0]).not.toMatch(/ada|lovelace/i);
  });

  test('an error given as text is told apart by its type', () => {
    logger.error('Sync failed', { error: 'TypeError: x is null' });
    logger.error('Sync failed', { error: 'RangeError' });
    logger.error('Sync failed');
    expect(errorLedgerBuffer().drain().map((e) => [e.type, e.message])).toEqual([
      ['TypeError', 'Sync failed: x is null'],
      ['RangeError', 'Sync failed'],
      ['Error', 'Sync failed'],
    ]);
  });

  test('logged and thrown on is one error; the same object logged twice is two', async () => {
    const e = new Error('boom');
    logger.error('Step failed', { error: e });
    await captureError({ error: e, tags: { source: 'server', route: '/api/x' } });
    expect(errorLedgerBuffer().drain().map((x) => x.source)).toEqual(['log']);
    logger.error('Step failed', { error: e });
    logger.error('Step failed', { error: e });
    expect(errorLedgerBuffer().drain()).toMatchObject([{ count: 2 }]);
  });

  test('warnings and lines that opt out are not counted', () => {
    logger.warning('Slow query', { error: new Error('x') });
    logger.error('mail_ops.alert', { kind: 'x' }, { report: false });
    expect(errorLedgerBuffer().size()).toBe(0);
  });
});
