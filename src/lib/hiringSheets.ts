// The requisition and the offer list as export sheets: the columns of the screens,
// labels already in the caller's locale. Prisma-free: they format the rows the
// lists' own routes returned (src/app/api/admin/export/[dataset]/route.ts).

import type { Sheet } from '@/lib/reports/render';

const day = (iso: string | Date | null | undefined) => (iso ? new Date(iso).toISOString().slice(0, 10) : '');

export interface RequisitionExportRow {
  title: string;
  status: string;
  openings: number;
  filled: number;
  requiredSkills: unknown;
  city: string | null;
  workMode: string | null;
  startDate: string | null;
  createdAt: string;
  company: { name: string } | null;
  owner: { fullName: string } | null;
  applications: { total: number; new: number };
}

export interface RequisitionSheetDict {
  title: string;
  requisitionTitle: string;
  company: string;
  status: string;
  openings: string;
  filled: string;
  applications: string;
  city: string;
  workMode: string;
  startDate: string;
  owner: string;
  requiredSkills: string;
  createdOn: string;
  statuses: Record<string, string>;
}

export function requisitionsSheet(rows: RequisitionExportRow[], d: RequisitionSheetDict): Sheet {
  return {
    name: d.title,
    columns: [d.requisitionTitle, d.company, d.status, d.openings, d.filled, d.applications, d.city, d.workMode, d.startDate, d.owner, d.requiredSkills, d.createdOn],
    rows: rows.map((r) => [
      r.title,
      r.company?.name ?? '',
      d.statuses[r.status] ?? r.status,
      r.openings,
      r.filled,
      r.applications.total,
      r.city ?? '',
      r.workMode ?? '',
      day(r.startDate),
      r.owner?.fullName ?? '',
      Array.isArray(r.requiredSkills) ? r.requiredSkills.join(', ') : '',
      day(r.createdAt),
    ]),
  };
}

export interface OfferExportRow {
  status: string;
  position: string;
  requisitionTitle: string | null;
  sentAt: string | null;
  expiresAt: string | null;
  decidedAt: string | null;
  declineReasonCode: string | null;
  company: { name: string } | null;
  relation: { mentee: { fullName: string } | null };
}

export interface OfferSheetDict {
  title: string;
  requisition: string;
  columns: Record<'candidate' | 'company' | 'position' | 'status' | 'sent' | 'expires' | 'decided' | 'declineReason', string>;
  statuses: Record<string, string>;
  declineReasons: Record<string, string>;
}

/** What the list shows. Pay is not in it: the list does not show it either. */
export function offersSheet(rows: OfferExportRow[], d: OfferSheetDict): Sheet {
  const c = d.columns;
  return {
    name: d.title,
    columns: [c.candidate, c.company, c.position, d.requisition, c.status, c.sent, c.expires, c.decided, c.declineReason],
    rows: rows.map((r) => [
      r.relation.mentee?.fullName ?? '',
      r.company?.name ?? '',
      r.position,
      r.requisitionTitle ?? '',
      d.statuses[r.status] ?? r.status,
      day(r.sentAt),
      day(r.expiresAt),
      day(r.decidedAt),
      r.declineReasonCode ? (d.declineReasons[r.declineReasonCode] ?? r.declineReasonCode) : '',
    ]),
  };
}
