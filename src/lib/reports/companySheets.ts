// The company list as a file (#4376). Free of the database, so a test can feed
// the sheet back to the import that reads it.
import { csvTime } from '@/lib/csvCell';
import type { Sheet } from './render';

type StageLabel = (key: string) => string;

export interface AccountExportRow {
  name: string;
  vatId: string | null;
  country: string | null;
  industry: string | null;
  size: string | null;
  address: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  externalId: string | null;
  channels: { channel: string }[];
  /** src/lib/lastContact.ts, over all the company's records. */
  lastContactAt?: Date | null;
  tags?: { tag: { name: string } }[];
  mentorships: {
    pipelineStatus: string;
    value: { valueMinor: number; currency: string } | null;
    startDate: Date;
    trialStartedAt: Date | null;
    trialEndsAt: Date | null;
    contractEndsAt: Date | null;
    nextActionAt: Date | null;
    nextActionNote: string | null;
    mentor: { email: string } | null;
    mentee: { city: string | null; preferredLanguage: string | null; referralSource: string | null };
  }[];
}

const tagNames = (c: AccountExportRow) => (c.tags ?? []).map((x) => x.tag.name).join('; ');

const isoDay = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : '');

/** The fields an account file carries, in the import's order and under the names its column mapping shows. */
const ACCOUNT_CELLS: [string, (c: AccountExportRow, stage: StageLabel) => string][] = [
  ['name', (c) => c.name],
  ['externalId', (c) => c.externalId ?? ''],
  ['vatId', (c) => c.vatId ?? ''],
  ['country', (c) => c.country ?? ''],
  ['city', (c) => c.mentorships[0]?.mentee.city ?? ''],
  ['industry', (c) => c.industry ?? ''],
  ['locale', (c) => c.mentorships[0]?.mentee.preferredLanguage ?? ''],
  ['contactName', (c) => c.contactName ?? ''],
  ['contactEmail', (c) => c.contactEmail ?? ''],
  ['contactPhone', (c) => c.contactPhone ?? ''],
  ['stage', (c, stage) => (c.mentorships[0] ? stage(c.mentorships[0].pipelineStatus) : '')],
  ['ownerEmail', (c) => c.mentorships[0]?.mentor?.email ?? ''],
  ['source', (c) => c.mentorships[0]?.mentee.referralSource ?? ''],
  // The import reads euros. An amount in another currency says so, and is then
  // refused there rather than read as euros.
  ['mrr', (c) => {
    const value = c.mentorships[0]?.value;
    if (!value) return '';
    const amount = (value.valueMinor / 100).toFixed(2);
    return value.currency === 'EUR' ? amount : `${amount} ${value.currency}`;
  }],
  ['channels', (c) => c.channels.map((x) => x.channel).join('; ')],
  ['trialStartedAt', (c) => isoDay(c.mentorships[0]?.trialStartedAt ?? null)],
  ['trialEndsAt', (c) => isoDay(c.mentorships[0]?.trialEndsAt ?? null)],
  ['customerSince', (c) => isoDay(c.mentorships[0]?.startDate ?? null)],
  ['contractEndsAt', (c) => isoDay(c.mentorships[0]?.contractEndsAt ?? null)],
  ['nextActionAt', (c) => isoDay(c.mentorships[0]?.nextActionAt ?? null)],
  ['nextActionNote', (c) => c.mentorships[0]?.nextActionNote ?? ''],
  // For the reader only: the import has no such fields and leaves them out.
  ['lastContactAt', (c) => csvTime(c.lastContactAt)],
  ['tags', tagNames],
];

/**
 * A MARKETING tenant's accounts, each with its newest funnel record. The headers
 * are the import mapping's own labels, so the file can be corrected in Excel
 * and imported again (scripts/test/import-file.test.mjs holds the two together).
 */
export function accountsSheet(rows: AccountExportRow[], sheetName: string, fields: Record<string, string>, stage: StageLabel): Sheet {
  return {
    name: sheetName.slice(0, 31),
    columns: ACCOUNT_CELLS.map(([field]) => fields[field] ?? field),
    rows: rows.map((c) => ACCOUNT_CELLS.map(([, cell]) => cell(c, stage))),
  };
}

/** An internship tenant's companies: the record itself, no funnel. */
export function companiesSheet(
  rows: AccountExportRow[],
  sheetName: string,
  l: Record<'name' | 'industry' | 'size' | 'country' | 'address' | 'vatId' | 'contactName' | 'contactEmail' | 'contactPhone' | 'lastContactAt' | 'tags', string>,
): Sheet {
  const keys = ['name', 'industry', 'size', 'country', 'address', 'vatId', 'contactName', 'contactEmail', 'contactPhone'] as const;
  return { name: sheetName.slice(0, 31), columns: [...keys.map((k) => l[k]), l.lastContactAt, l.tags], rows: rows.map((c) => [...keys.map((k) => c[k] ?? ''), csvTime(c.lastContactAt), tagNames(c)]) };
}
