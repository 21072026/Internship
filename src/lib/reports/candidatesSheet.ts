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
  company?: { contactEmail: string | null } | null;
  menteeRelations?: {
    pipelineStatus?: string;
    lastContactAt?: Date | string | null;
    mentor?: { fullName: string } | null;
    company?: { name: string } | null;
    project?: { name: string } | null;
    contact?: { email: string | null } | null;
  }[];
}

/**
 * The candidate list as a sheet, in the caller's language. `programme` is false
 * where people are sales leads: no studies, skills or project then, as on the
 * screen. The address is the one the screen shows, never a lead's stand-in.
 */
export function candidatesSheet(candidates: CandidateRow[], stageLabel: StageLabel, text: Dictionary['fileText'], programme: boolean): Sheet {
  type Row = { c: CandidateRow; rel: NonNullable<CandidateRow['menteeRelations']>[number] | undefined };
  const p = text.person;
  const always = true;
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
    [p.lastContact, always, ({ rel }) => csvTime(rel?.lastContactAt ? new Date(rel.lastContactAt) : null)],
  ];
  const shown = cells.filter(([, on]) => on);
  return {
    name: text.sheets.candidates,
    columns: shown.map(([name]) => name),
    rows: candidates.map((c) => shown.map(([, , cell]) => cell({ c, rel: c.menteeRelations?.[0] }))),
  };
}
