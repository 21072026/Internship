// The mentorship list and the enquiry list as export sheets, labels already in
// the caller's language. Pure: src/app/api/admin/export/[dataset]/route.ts reads
// the rows by the screens' own filters.
import type { Dictionary } from '@/i18n/dictionaries';
import { csvTime } from '@/lib/csvCell';
import { realEmail } from '@/lib/leadEmail';
import { effectiveLifecycleState } from '@/lib/relationLifecycle';
import type { Cell, Sheet } from './render';

const day = (v: string | Date | null | undefined) => (v ? new Date(v).toISOString().slice(0, 10) : '');

function sheetOf<T>(name: string, rows: T[], cells: [string, (row: T) => Cell][]): Sheet {
  return { name, columns: cells.map(([c]) => c), rows: rows.map((r) => cells.map(([, cell]) => cell(r))) };
}

export interface MentorshipExportRow {
  id: string;
  menteeId: string;
  cohortId: string | null;
  status: string;
  lifecycleState: string | null;
  endReasonCode: string | null;
  pipelineStatus: string;
  startDate: string;
  expectedEndDate: string | null;
  completedAt: string | null;
  nextActionAt?: string | null;
  mentee: { fullName: string; email: string };
  mentor: { fullName: string; email: string };
  company: { name: string } | null;
}

export function mentorshipsSheet(
  rows: MentorshipExportRow[],
  more: { lastContact: Map<string, Date>; programs: Map<string, string>; stage: (key: string) => string },
  t: Dictionary,
): Sheet {
  const c = t.fileText.pair;
  const p = t.fileText.person;
  const reasons = t.relationLifecycle.reasons as Record<string, string>;
  return sheetOf(t.mentorships.title, rows, [
    [t.mentorships.mentee, (r) => r.mentee.fullName],
    [`${t.mentorships.mentee}: ${p.email}`, (r) => realEmail(r.mentee.email) ?? ''],
    [t.mentorships.mentor, (r) => r.mentor.fullName],
    [`${t.mentorships.mentor}: ${p.email}`, (r) => r.mentor.email],
    [p.company, (r) => r.company?.name ?? ''],
    [t.mentorships.programNeeded, (r) => (r.cohortId ? (more.programs.get(r.cohortId) ?? '') : '')],
    [p.stage, (r) => more.stage(r.pipelineStatus)],
    [c.state, (r) => t.relationLifecycle.states[effectiveLifecycleState(r)]],
    [c.endReason, (r) => (r.endReasonCode ? (reasons[r.endReasonCode] ?? r.endReasonCode) : '')],
    [c.started, (r) => day(r.startDate)],
    [c.plannedEnd, (r) => day(r.expectedEndDate)],
    [c.ended, (r) => day(r.completedAt)],
    [p.lastContact, (r) => csvTime(more.lastContact.get(r.id) ?? null)],
    [c.followUp, (r) => day(r.nextActionAt)],
  ]);
}

export interface InquiryExportRow {
  companyName: string;
  contactName: string;
  email: string;
  phone: string | null;
  openRoles: string | null;
  marketplaces: string | null;
  message: string | null;
  locale: string | null;
  status: string;
  createdAt: Date;
  handledAt: Date | null;
  utmSource: string | null;
  utmCampaign: string | null;
  referrer: string | null;
  entryPath: string | null;
  handledBy: { fullName: string } | null;
  convertedCompany: { name: string } | null;
}

/** `marketing`: the demo form asks where they sell, the employer form for whom they hire. */
export function inquiriesSheet(rows: InquiryExportRow[], t: Dictionary, marketing: boolean): Sheet {
  const c = t.fileText.enquiry;
  const a = t.companyInquiriesAdmin;
  const p = t.fileText.person;
  const statuses: Record<string, string> = { NEW: a.status.new, CONTACTED: a.status.contacted, CLOSED: a.status.closed };
  return sheetOf(a.title, rows, [
    [c.received, (r) => csvTime(r.createdAt)],
    [p.company, (r) => r.companyName],
    [c.contact, (r) => r.contactName],
    [p.email, (r) => r.email],
    [p.phone, (r) => r.phone ?? ''],
    [c.status, (r) => statuses[r.status] ?? r.status],
    marketing ? [a.marketplaces, (r) => r.marketplaces ?? ''] : [a.openRoles, (r) => r.openRoles ?? ''],
    [c.message, (r) => r.message ?? ''],
    [t.fileText.subscriber.language, (r) => r.locale ?? ''],
    [a.source, (r) => [r.utmSource, r.utmCampaign].filter(Boolean).join(' / ') || (r.referrer ?? '')],
    [a.entryPage, (r) => r.entryPath ?? ''],
    [c.handledBy, (r) => r.handledBy?.fullName ?? ''],
    [c.handledAt, (r) => csvTime(r.handledAt)],
    [c.becameAccount, (r) => r.convertedCompany?.name ?? ''],
  ]);
}
