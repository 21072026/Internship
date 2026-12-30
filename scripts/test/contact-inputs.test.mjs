import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dialNumber, telHref, whatsAppNumber } from '../../src/lib/telHref.ts';
import { withHttps } from '../../src/lib/webAddress.ts';

test('a number is dialled without the (0) that a country code replaces', () => {
  assert.equal(telHref('+49 (0)30 123-456'), 'tel:+4930123456');
  assert.equal(telHref('0049 (0) 30/123456'), 'tel:004930123456');
  assert.equal(telHref('(030) 123 456'), 'tel:030123456');
  assert.equal(telHref('(0) 30 123456'), 'tel:030123456');
  assert.equal(dialNumber('+90 555 123 45 67'), '+905551234567');
  assert.equal(telHref('–'), undefined);
});

test('WhatsApp gets the country code, or no link at all', () => {
  for (const [typed, want] of [
    ['+49 (0)176 1234567', '491761234567'], ['0049 176 12345678', '4917612345678'], ['0176/12345678', '4917612345678'],
    ['4917612345678', '4917612345678'], ['90 555 123 45 67', '905551234567'], ['030 1234567', null], ['1234', null],
    // 0531 is a German area code and a Turkish mobile prefix.
    ['0531 1234567', null],
  ]) assert.equal(whatsAppNumber(typed, 'de'), want, typed);
  assert.equal(whatsAppNumber('0555 123 45 67', 'tr'), '905551234567');
  assert.equal(whatsAppNumber('555 123 45 67', 'tr'), '905551234567');
});

test('a bare web address gets https, everything else stays as typed', () => {
  assert.equal(withHttps(' linkedin.com/in/jane '), 'https://linkedin.com/in/jane');
  assert.equal(withHttps('www.müller.de'), 'https://www.müller.de');
  for (const same of ['', 'https://a.example', 'http://a.example', 'jane@example.com', 'javascript:alert(1)', 'linkedin', '/api/cv/1', 'my notes. txt']) assert.equal(withHttps(same), same);
});
