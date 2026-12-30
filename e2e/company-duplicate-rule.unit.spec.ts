import { test, expect } from '@playwright/test';
import { companyNameKey, findCompanyMatches, findCompanyPairs, websiteDomain, type CompanyRecord } from '@/lib/companyDuplicateRule';
import { normalizePhoneKey } from '@/lib/duplicateDetection';
import { keepsFirstPermission } from '@/lib/contactPermissionRule';

// When two companies are suggested as one, and when never (#4352). Browserless.

// Letters for a number: under 8 of them, so two such names are never "similar".
const word = (i: number) => [...String(i)].map((d) => 'baketolurn'[Number(d)]).join('');
let n = 0;
const company = (over: Partial<CompanyRecord>): CompanyRecord => ({
  id: `c${n++}`, name: word(n), country: null, vatId: null, externalId: null, websiteUrl: null,
  signupDomain: null, contactEmail: null, contactPhone: null, sampleData: false, ...over,
});
const signals = (a: Partial<CompanyRecord>, b: Partial<CompanyRecord>) => findCompanyPairs([company(a), company(b)])[0]?.signals ?? [];

test('a name is compared without its legal form, its spelling of umlauts and its case', { tag: '@smoke' }, () => {
  expect(companyNameKey('Müller & Söhne GmbH')).toEqual({ core: companyNameKey('MUELLER und SOEHNE').core.replace(' und', ''), form: 'gmbh' });
  expect(companyNameKey('Yıldız Tekstil San. ve Tic. A.Ş.')).toEqual({ core: 'yildiz tekstil', form: 'as' });
  expect(companyNameKey('Yıldız Tekstil Ltd. Şti.').form).toBe('ltd');
  expect(companyNameKey('Weiß Handel GmbH & Co. KG')).toEqual({ core: 'weiss handel', form: 'gmbhcokg' });
  // Nothing but a legal form is still a name.
  expect(companyNameKey('AG').core).toBe('ag');
});

test('the signals', { tag: '@smoke' }, () => {
  expect(signals({ name: 'Acme GmbH' }, { name: 'ACME' })).toEqual(['name']);
  expect(signals({ name: 'Nordlicht Handel' }, { name: 'Nordlicht Handl GmbH' })).toEqual(['nameFuzzy']);
  expect(signals({ vatId: 'DE 123 456 789' }, { vatId: 'de123456789' })).toEqual(['vatId']);
  expect(signals({ websiteUrl: 'https://www.acme.test/de' }, { contactEmail: 'info@acme.test' })).toEqual(['domain']);
  expect(signals({ contactPhone: '+49 (0)30 1234567' }, { contactPhone: '030 / 123 45 67' })).toEqual(['phone']);
  expect(signals({ externalId: 'x1' }, { externalId: 'x1' })).toEqual(['externalId']);
});

test('never one company', { tag: '@smoke' }, () => {
  expect(signals({ name: 'Müller GmbH' }, { name: 'Müller KG' })).toEqual([]);
  expect(signals({ name: 'Acme', vatId: 'DE1' }, { name: 'Acme', vatId: 'DE2' })).toEqual([]);
  expect(signals({ name: 'Acme', externalId: 'x1' }, { name: 'Acme', externalId: 'x2' })).toEqual([]);
  expect(signals({ name: 'Acme', country: 'DE' }, { name: 'Acme', country: 'AT' })).toEqual([]);
  expect(signals({ name: 'Acme', sampleData: true }, { name: 'Acme' })).toEqual([]);
  expect(signals({ name: 'Kaufhaus Nord 12' }, { name: 'Kaufhaus Nord 13' })).toEqual([]);
  // A mailbox provider or a marketplace is nobody's own domain.
  expect(signals({ contactEmail: 'a@gmail.com' }, { contactEmail: 'b@gmail.com' })).toEqual([]);
  expect(websiteDomain('https://www.amazon.de/shops/acme')).toBe('');
});

test('one agency looking after many shops does not make them one', () => {
  const shops = Array.from({ length: 8 }, (_, i) => company({ contactEmail: `shop${i}@agency.test` }));
  expect(findCompanyPairs(shops)).toEqual([]);
  expect(findCompanyPairs(shops.slice(0, 2))).toHaveLength(1);
});

test('a scan of 5 000 companies stays quick', () => {
  const many = Array.from({ length: 5_000 }, (_, i) => company({ name: `${word(i * 7919)} Handelsgesellschaft ${word(i)} GmbH` }));
  const start = performance.now();
  findCompanyPairs(many);
  expect(performance.now() - start).toBeLessThan(5_000);
});

test('phone keys: a country code and a trunk zero are the same number', { tag: '@smoke' }, () => {
  expect(normalizePhoneKey('0049 30 1234567')).toBe(normalizePhoneKey('030 1234567'));
  expect(normalizePhoneKey('+43 1 2345678')).toBe(normalizePhoneKey('01 2345678'));
  expect(normalizePhoneKey('+352 123456')).not.toBe('');
});

test('a merge never turns a no into a yes', { tag: '@smoke' }, () => {
  const row = (over: object) => ({ channel: 'EMAIL' as const, basis: 'NONE' as const, revokedAt: null, revokedVia: null, address: null, ...over });
  const doi = row({ basis: 'DOI_CONFIRMED', confirmedAt: new Date(), address: 'eva@acme.test' });
  const objected = row({ revokedAt: new Date(0), revokedVia: 'LINK' });
  const stopped = row({ revokedAt: new Date(), revokedVia: 'ADMIN' });
  for (const [no, yes] of [[objected, doi], [stopped, doi], [objected, stopped]]) {
    expect(keepsFirstPermission(no, yes, 'eva@acme.test')).toBe(true);
    expect(keepsFirstPermission(yes, no, 'eva@acme.test')).toBe(false);
  }
  // Between two live ones: the address that stays, then the stronger basis.
  const other = row({ basis: 'INQUIRY_REPLY', address: 'jan@acme.test' });
  expect(keepsFirstPermission(doi, other, 'jan@acme.test')).toBe(false);
  expect(keepsFirstPermission(doi, other, null)).toBe(true);
});

test('a new company is compared with those on file, strongest first (#4541)', { tag: '@smoke' }, () => {
  const byName = company({ name: 'Acme GmbH' });
  const byMail = company({ contactEmail: 'info@acme.test' });
  const typed = company({ name: 'ACME', contactEmail: 'info@acme.test' });
  expect(findCompanyMatches(typed, [byName, byMail, company({})]).map((m) => m.company.id)).toEqual([byMail.id, byName.id]);
  // An address that many companies share is no sign, and a free mailbox is not either.
  const clients = Array.from({ length: 5 }, (_, i) => company({ contactEmail: `kunde${i}@agentur.test` }));
  expect(findCompanyMatches(company({ contactEmail: 'neu@agentur.test' }), clients)).toEqual([]);
  expect(findCompanyMatches(company({ contactEmail: 'a@gmail.com' }), [company({ contactEmail: 'b@gmail.com' })])).toEqual([]);
});
