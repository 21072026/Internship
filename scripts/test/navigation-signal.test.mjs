import test from 'node:test';
import assert from 'node:assert/strict';
import { isNavigationSignal } from '../../src/lib/navigationSignal.ts';

test('a redirect or a 404 inside a streamed page is not an error', () => {
  const withDigest = (digest) => Object.assign(new Error('Minified React error #419'), { digest });
  assert.ok(isNavigationSignal(withDigest('NEXT_HTTP_ERROR_FALLBACK;404')));
  assert.ok(isNavigationSignal(withDigest('NEXT_REDIRECT;replace;/admin;307;')));
  // A boundary the server really failed to finish carries a hash, or nothing.
  assert.ok(!isNavigationSignal(withDigest('2338476410')));
  assert.ok(!isNavigationSignal(new Error('Minified React error #419')));
  assert.ok(!isNavigationSignal(null));
  assert.ok(!isNavigationSignal('NEXT_REDIRECT'));
});
