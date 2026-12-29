import assert from 'node:assert/strict';
import test from 'node:test';
import { planOffers, seatOffers, softwareApplicationLd } from '../../src/lib/pricingJsonLd.ts';

const URL_ = 'https://x.test/pricing';
const APP = { name: 'X', description: 'd', url: 'https://x.test/', languages: ['en', 'de'] };

test('a plan without a yearly price has no offer, a free one is an offer of 0', () => {
  const offers = planOffers([{ name: 'Free', prices: { MONTHLY: 0, YEARLY: 0 } }, { name: 'Odd', prices: { MONTHLY: 9, YEARLY: null } }], URL_);
  assert.deepEqual(offers.map((o) => [o.name, o.price]), [['Free', 0]]);
  assert.equal(offers[0].priceSpecification.valueAddedTaxIncluded, false);
});

test('seat prices leave minor units and keep the currency of the list', () => {
  const list = { currency: 'CHF', plans: [{ key: 'team', annualSeatMinor: 4950, monthlySeatMinor: null, minSeats: 1, onboardingMinor: 0 }] };
  const [o] = seatOffers(list, () => 'Team', URL_);
  assert.equal(o.price, 49.5);
  assert.equal(o.priceCurrency, 'CHF');
  assert.equal(o.priceSpecification.unitText, 'user per month');
});

test('no published price, no application', () => {
  assert.equal(softwareApplicationLd(APP, []), null);
  assert.equal(softwareApplicationLd(APP, planOffers([{ name: 'Free', prices: { MONTHLY: 0, YEARLY: 0 } }], URL_))['@type'], 'SoftwareApplication');
});
