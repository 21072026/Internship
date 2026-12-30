// Which stored logo address a page may render (#4558): the page policy loads
// images from our own host and `data:` only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shownLogoUrl } from '../../src/lib/logoUrl.ts';

test('our own path and an inline image are shown', () => {
  assert.equal(shownLogoUrl('/api/company-logo/abc'), '/api/company-logo/abc');
  assert.equal(shownLogoUrl(' data:image/png;base64,AAAA '), 'data:image/png;base64,AAAA');
});

test('another host, a protocol-relative one and an empty value count as no logo', () => {
  for (const v of ['https://acme.example/logo.png', '//acme.example/logo.png', 'javascript:alert(1)', 'data:text/html,x', '', '  ', null, undefined]) {
    assert.equal(shownLogoUrl(v), null, String(v));
  }
});
