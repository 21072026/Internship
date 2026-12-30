import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suggestEmail } from '../../src/lib/emailSuggestion.ts';

test('a slip in a well-known domain is offered corrected', () => {
  for (const [typed, want] of [
    ['a@gmial.com', 'a@gmail.com'], ['a@gmal.com', 'a@gmail.com'], ['a@gmaill.com', 'a@gmail.com'], ['a@gmail.con', 'a@gmail.com'],
    ['a@gmail.co', 'a@gmail.com'], ['a@gmaıl.com', 'a@gmail.com'], ['Ayse.Y@GMIAL.COM', 'Ayse.Y@gmail.com'], ['a@gmail', 'a@gmail.com'],
    ['a@gmail.com.tr', 'a@gmail.com'], ['a@hotmal.com', 'a@hotmail.com'], ['a@outlok.de', 'a@outlook.de'], [' a@t-onlin.de ', 'a@t-online.de'],
  ]) assert.equal(suggestEmail(typed), want, typed);
});

test('a real address, a company domain and half an address are left alone', () => {
  for (const typed of ['a@gmail.com', 'a@mail.com', 'a@ymail.com', 'a@email.com', 'a@hotmail.fr', 'a@outlook.es', 'a@gmx.de', 'a@gmx.at', 'a@wed.de', 'a@acme.example', 'a@', 'gmial.com', '', 'a b@gmial.com']) assert.equal(suggestEmail(typed), null, typed);
});
