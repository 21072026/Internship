// The public holidays an administrator would otherwise look up and type: pure,
// for any year, so nothing has to be fetched or kept up to date.
//
// Only days the law fixes by date or by Easter. Turkey's Ramazan and Kurban
// days follow the announced lunar calendar and are added by hand; a holiday of
// single municipalities (Bavaria's 15 August, Saxony's Corpus Christi) is left
// out, a day too many would hold real deadlines.

export interface Holiday { date: string; label: string }

const STATES: Record<string, string> = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
};

/** A country, or a country and one of its states (`DE-BY`), with the state's own name. */
export const HOLIDAY_REGIONS: readonly { code: string; country: string; state?: string }[] = [
  { code: 'DE', country: 'DE' },
  ...Object.entries(STATES).map(([code, state]) => ({ code: `DE-${code}`, country: 'DE', state })),
  { code: 'AT', country: 'AT' },
  { code: 'TR', country: 'TR' },
];

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86_400_000;

/** Easter Sunday (Gregorian, the anonymous algorithm), as UTC milliseconds. */
export function easterSunday(year: number): number {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1);
}

export function publicHolidays(region: string, year: number): Holiday[] {
  const [country, state = ''] = region.split('-');
  const easter = easterSunday(year);
  const out: Holiday[] = [];
  const on = (month: number, day: number, label: string) => out.push({ date: iso(Date.UTC(year, month - 1, day)), label });
  const fromEaster = (days: number, label: string) => out.push({ date: iso(easter + days * DAY), label });
  const inStates = (states: string) => states.split(' ').includes(state);

  if (country === 'DE') {
    on(1, 1, 'Neujahr');
    if (inStates('BW BY ST')) on(1, 6, 'Heilige Drei Könige');
    if (inStates('BE MV')) on(3, 8, 'Internationaler Frauentag');
    fromEaster(-2, 'Karfreitag');
    fromEaster(1, 'Ostermontag');
    on(5, 1, 'Tag der Arbeit');
    fromEaster(39, 'Christi Himmelfahrt');
    fromEaster(50, 'Pfingstmontag');
    if (inStates('BW BY HE NW RP SL')) fromEaster(60, 'Fronleichnam');
    if (inStates('SL')) on(8, 15, 'Mariä Himmelfahrt');
    if (inStates('TH')) on(9, 20, 'Weltkindertag');
    on(10, 3, 'Tag der Deutschen Einheit');
    if (inStates('BB HB HH MV NI SN ST SH TH')) on(10, 31, 'Reformationstag');
    if (inStates('BW BY NW RP SL')) on(11, 1, 'Allerheiligen');
    if (inStates('SN')) {
      // The Wednesday before 23 November.
      const weekday = new Date(Date.UTC(year, 10, 22)).getUTCDay();
      on(11, 22 - ((weekday + 4) % 7), 'Buß- und Bettag');
    }
    on(12, 25, 'Erster Weihnachtstag');
    on(12, 26, 'Zweiter Weihnachtstag');
  } else if (country === 'AT') {
    on(1, 1, 'Neujahr');
    on(1, 6, 'Heilige Drei Könige');
    fromEaster(1, 'Ostermontag');
    on(5, 1, 'Staatsfeiertag');
    fromEaster(39, 'Christi Himmelfahrt');
    fromEaster(50, 'Pfingstmontag');
    fromEaster(60, 'Fronleichnam');
    on(8, 15, 'Mariä Himmelfahrt');
    on(10, 26, 'Nationalfeiertag');
    on(11, 1, 'Allerheiligen');
    on(12, 8, 'Mariä Empfängnis');
    on(12, 25, 'Christtag');
    on(12, 26, 'Stefanitag');
  } else if (country === 'TR') {
    on(1, 1, 'Yılbaşı');
    on(4, 23, 'Ulusal Egemenlik ve Çocuk Bayramı');
    on(5, 1, 'Emek ve Dayanışma Günü');
    on(5, 19, 'Atatürk’ü Anma, Gençlik ve Spor Bayramı');
    on(7, 15, 'Demokrasi ve Millî Birlik Günü');
    on(8, 30, 'Zafer Bayramı');
    on(10, 29, 'Cumhuriyet Bayramı');
  }
  // Two on one day (1 May and Ascension in 2008): the first keeps it.
  return out.filter((h, i) => out.findIndex((x) => x.date === h.date) === i).sort((a, b) => (a.date < b.date ? -1 : 1));
}

const MAX_RANGE_DAYS = 62;

/** Every day from `from` to `to`, both included; only `from` when `to` is empty or earlier. */
export function daysBetween(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  if (!Number.isFinite(start)) return [];
  const end = Date.parse(`${to}T00:00:00Z`);
  const last = Number.isFinite(end) && end > start ? Math.min(end, start + (MAX_RANGE_DAYS - 1) * DAY) : start;
  const out: string[] = [];
  for (let t = start; t <= last; t += DAY) out.push(iso(t));
  return out;
}

/** `value` plus `added`, one entry per day, earliest first; what was there keeps its name. */
export function mergeDays(value: readonly Holiday[], added: readonly Holiday[]): Holiday[] {
  const byDay = new Map([...added, ...value].map((h) => [h.date, h]));
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}
