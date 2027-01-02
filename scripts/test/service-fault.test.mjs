import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serviceFault } from '../../src/lib/serviceFaultRule.ts';

test('a refusal is sorted into what an admin can do about it', () => {
  const cases = [
    ['HTTP 401', 'auth'], ['HTTP 404', 'gone'], ['receiver answered 503', 'remote'], ['HTTP 429', 'busy'],
    ['invalid_auth', 'auth'], ['no_token', 'auth'], ['channel_not_found', 'gone'], ['ratelimited', 'busy'],
    ['TimeoutError: The operation was aborted due to timeout', 'timeout'],
    ['getaddrinfo ENOTFOUND hooks.example', 'unreachable'], ['TypeError: fetch failed', 'unreachable'],
    ['HTTP 503 — paused after 20 consecutive failures; resume the drain once the receiver is back', 'remote'],
    ['self-signed certificate in certificate chain', 'certificate'],
  ];
  for (const [raw, fault] of cases) assert.equal(serviceFault(raw), fault, raw);
});

test('the status decides when there is one, and an unknown text stays unexplained', () => {
  assert.equal(serviceFault(null, 403), 'auth');
  assert.equal(serviceFault(null, 200), null);
  assert.equal(serviceFault('something else'), null);
  assert.equal(serviceFault(null), null);
});
