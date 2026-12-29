import type { Plan } from './plans';
import type { PriceList } from './marketingPriceListRule';

// The price list as schema.org data: the product as a SoftwareApplication with
// one Offer per published plan. Built from the same rows the page prints, so a
// search engine or an assistant never quotes a price that is not on the page.
// No rating, no review count: there are none to report (go-to-market.md § 3.3).

type Offer = Record<string, unknown>;

function offer(name: string, price: number, currency: string, unit: Record<string, string>, url: string): Offer {
  return {
    '@type': 'Offer',
    name,
    price,
    priceCurrency: currency,
    url,
    priceSpecification: { '@type': 'UnitPriceSpecification', price, priceCurrency: currency, valueAddedTaxIncluded: false, ...unit },
  };
}

/** Plans billed per organization and year; a plan without a yearly price is left out. */
export function planOffers(plans: readonly Pick<Plan, 'name' | 'prices'>[], url: string): Offer[] {
  return plans.flatMap((p) => (p.prices.YEARLY == null ? [] : [offer(p.name, p.prices.YEARLY, 'EUR', { unitCode: 'ANN' }, url)]));
}

/** The marketing list: per user and month on an annual contract. */
export function seatOffers(list: PriceList, nameOf: (key: PriceList['plans'][number]['key']) => string, url: string): Offer[] {
  return list.plans.map((p) => offer(nameOf(p.key), p.annualSeatMinor / 100, list.currency, { unitText: 'user per month' }, url));
}

/** Null without a published price: an application with no offer says nothing a page title does not. */
export function softwareApplicationLd(app: { name: string; description: string; url: string; languages: readonly string[] }, offers: Offer[]): object | null {
  if (offers.length === 0) return null;
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: app.name,
    description: app.description,
    url: app.url,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: [...app.languages],
    license: 'https://www.gnu.org/licenses/agpl-3.0.html',
    offers,
  };
}
