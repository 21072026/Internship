import test from 'node:test';
import assert from 'node:assert/strict';
import { inquiryReplyHref, quotedEnquiry, REPLY_QUOTE_MAX } from '../../src/lib/inquiryReply.ts';

const texts = { subject: 'Ihre Anfrage — {company}', body: 'Guten Tag {name},\n\nvielen Dank für Ihre Anfrage.' };
const read = (href) => {
  const [to, query] = href.slice('mailto:'.length).split('?');
  const params = new URLSearchParams(query.replace(/\+/g, '%2B'));
  return { to: decodeURIComponent(to), subject: params.get('subject'), body: params.get('body') };
};

test('the draft greets the sender and quotes their words', () => {
  const r = read(inquiryReplyHref(texts, { email: 'ada+x@acme.example', companyName: 'Acme & Söhne', contactName: 'Ada $& Example', message: '[Plan: Team]\n\nZwei Fragen:\nPreis?' }));
  assert.equal(r.to, 'ada+x@acme.example');
  assert.equal(r.subject, 'Ihre Anfrage — Acme & Söhne');
  assert.ok(r.body.startsWith('Guten Tag Ada $& Example,\r\n\r\nvielen Dank'));
  assert.ok(r.body.includes('> Zwei Fragen:\r\n> Preis?'));
  assert.ok(!r.body.includes('[Plan'));
});

test('no message, no quote', () => {
  assert.equal(quotedEnquiry(null), '');
  assert.equal(quotedEnquiry('[Mentoring programme]'), '');
  assert.ok(!read(inquiryReplyHref(texts, { email: 'a@acme.example', companyName: 'A', contactName: 'B', message: null })).body.includes('>'));
});

test('a long message is cut, never inside a character', () => {
  const q = quotedEnquiry('🙂'.repeat(REPLY_QUOTE_MAX + 5));
  assert.equal(Array.from(q).length, REPLY_QUOTE_MAX + 3);
  assert.doesNotThrow(() => encodeURIComponent(q));
});
