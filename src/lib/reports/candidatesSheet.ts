// The candidate (or lead) list as an export sheet. Pure: it only shapes the rows
// GET /api/candidates returned; the labels come in the caller's language.
import type { Dictionary } from '@/i18n/dictionaries';
import { leadAddress } from '@/lib/leadContact';
import { realEmail } from '@/lib/leadEmail';
import { csvTime } from '@/lib/csvCell';
import type { Cell, Sheet } from './render';

type StageLabel = (key: string) => string;

interface CandidateRow {
  fullName: string;
  email: string;
  phone?: string | null;
  whatsapp?: string | null;
  city?: string | null;
  university?: string | null;
  department?: string | null;
  graduationYear?: number | null;
  skills?: string[];
  createdAt?: Date | string | null;
  source?: { name: string } | null;
  tags?: { tag: { name: string } }[];
  company?: { contactEmail: string | null } | null;
  menteeRelations?: {
    id?: string;
    pipelineStatus?: string;
    lastContactAt?: Date | string | null;
    nextActionAt?: Date | string | null;
    nextActionNote?: string | null;
    value?: { expectedCloseOn: Date | string | null } | null;
    mentor?: { fullName: string } | null;
    company?: { name: string } | null;
    project?: { name: string } | null;
    contact?: { email: string | null } | null;
  }[];
}

/** What a deal is estimated to be worth a month; the list itself never carries it (model RelationValue). */
export type DealValues = ReadonlyMap<string, { valueMinor: number; currency: string }>;

/** A calendar day, as a spreadsheet reads it. */
const day = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : '');

/**
 * The candidate list as a sheet, in the caller's language. `programme` is false
 * where people are sales leads: no studies, skills or project then, as on the
 * screen. The address is the one the screen shows, never a lead's stand-in.
 */
export function candidatesSheet(candidates: CandidateRow[], stageLabel: StageLabel, text: Dictionary['fileText'], programme: boolean, values: DealValues = new Map()): Sheet {
  type Row = { c: CandidateRow; rel: NonNullable<CandidateRow['menteeRelations']>[number] | undefined };
  const p = text.person;
  const always = true;
  const worth = (rel: Row['rel']) => (rel?.id ? values.get(rel.id) : undefined);
  const cells: [string, boolean, (r: Row) => Cell][] = [
    [p.name, always, ({ c }) => c.fullName],
    [p.email, always, ({ c }) => realEmail(c.email, leadAddress(c)) ?? ''],
    [p.phone, always, ({ c }) => c.phone ?? ''],
    [p.whatsapp, always, ({ c }) => c.whatsapp ?? ''],
    [p.city, always, ({ c }) => c.city ?? ''],
    [p.university, programme, ({ c }) => c.university ?? ''],
    [p.department, programme, ({ c }) => c.department ?? ''],
    [p.graduation, programme, ({ c }) => c.graduationYear ?? ''],
    [p.skills, programme, ({ c }) => (c.skills ?? []).join('; ')],
    [p.stage, always, ({ rel }) => (rel?.pipelineStatus ? stageLabel(rel.pipelineStatus) : '')],
    [p.company, always, ({ rel }) => rel?.company?.name ?? ''],
    [p.project, programme, ({ rel }) => rel?.project?.name ?? ''],
    [p.mentor, always, ({ rel }) => rel?.mentor?.fullName ?? ''],
    [p.value, !programme, ({ rel }) => { const v = worth(rel); return v ? v.valueMinor / 100 : ''; }],
    [p.currency, !programme, ({ rel }) => worth(rel)?.currency ?? ''],
    [p.expectedClose, !programme, ({ rel }) => day(rel?.value?.expectedCloseOn)],
    [p.source, always, ({ c }) => c.source?.name ?? ''],
    [p.tags, always, ({ c }) => (c.tags ?? []).map((x) => x.tag.name).join('; ')],
    [p.added, always, ({ c }) => day(c.createdAt)],
    [text.pair.followUp, always, ({ rel }) => day(rel?.nextActionAt)],
    [p.followUpNote, always, ({ rel }) => rel?.nextActionNote ?? ''],
    [p.lastContact, always, ({ rel }) => csvTime(rel?.lastContactAt ? new Date(rel.lastContactAt) : null)],
  ];
  const shown = cells.filter(([, on]) => on);
  return {
    name: text.sheets.candidates,
    columns: shown.map(([name]) => name),
    rows: candidates.map((c) => shown.map(([, , cell]) => cell({ c, rel: c.menteeRelations?.[0] }))),
  };
}
