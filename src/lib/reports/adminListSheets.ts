// The admin lists (mentorships, enquiries, mentors, users) as export sheets, labels
// already in the caller's language. Pure: src/app/api/admin/export/[dataset]/route.ts reads
// the rows by the screens' own filters.
import type { Dictionary } from '@/i18n/dictionaries';
import { csvTime } from '@/lib/csvCell';
import { accountStateWord, type AccountState } from '@/lib/accountState';
import { realEmail } from '@/lib/leadEmail';
import { mentorStatus, type MentorListRow } from '@/lib/mentorListRule';
import { projectOwner, type ProjectListRow } from '@/lib/projectListRule';
import type { TeamMember } from '@/lib/projectTeam';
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

export interface MentorExportRow extends MentorListRow {
  id: string;
  email: string;
  phone?: string | null;
  department?: string | null;
  isActive: boolean;
}

function mentorStatusWord(r: MentorExportRow, t: Dictionary): string {
  const status = mentorStatus(r);
  // Closed to mentees who pick for themselves: an admin can still assign somebody.
  return t.mentors.status[status === 'self_match_full' ? 'available' : status];
}

export function mentorsSheet(rows: MentorExportRow[], t: Dictionary): Sheet {
  const p = t.fileText.person;
  return sheetOf(t.mentors.title, rows, [
    [p.name, (r) => r.fullName],
    [p.email, (r) => realEmail(r.email) ?? ''],
    [p.phone, (r) => r.phone ?? ''],
    [p.department, (r) => r.department ?? ''],
    [t.mentors.skillsLabel, (r) => (r.skills ?? []).join(', ')],
    [p.tags, (r) => (r.tags ?? []).map((x) => x.tag.name).join(', ')],
    [t.mentorDetail.activeMentees, (r) => r._count.mentorRelations],
    [t.mentors.capacityLabel, (r) => r.mentorCapacity ?? ''],
    [t.fileText.enquiry.status, (r) => (r.isActive ? mentorStatusWord(r, t) : t.usersAdmin.stateDeactivated)],
  ]);
}

export interface ProjectExportRow extends ProjectListRow {
  startDate: string | null;
  repoUrl: string | null;
  team?: TeamMember[];
  tasks?: { done: boolean }[];
}

export function projectsSheet(rows: ProjectExportRow[], t: Dictionary): Sheet {
  const p = t.projects;
  const c = t.fileText.project;
  const people = (r: ProjectExportRow, mentees: boolean) => (r.team ?? []).filter((m) => (m.role === 'MENTEE') === mentees).map((m) => m.fullName).join(', ');
  return sheetOf(p.title, rows, [
    [p.name, (r) => r.name],
    [p.status, (r) => p[r.status.toLowerCase() as Lowercase<typeof r.status>]],
    [p.owner, (r) => projectOwner(r) ?? ''],
    [`${p.roleOwner}, ${p.roleMentorMember}`, (r) => people(r, false)],
    [p.roleMentee, (r) => people(r, true)],
    [p.technologies, (r) => r.technologies.join(', ')],
    [p.startDate, (r) => day(r.startDate)],
    [p.endDate, (r) => day(r.endDate)],
    [c.goals, (r) => (r.tasks ?? []).length],
    [c.goalsDone, (r) => (r.tasks ?? []).filter((g) => g.done).length],
    [p.joinRequests, (r) => r._count?.joinRequests ?? 0],
    [p.repoUrl, (r) => r.repoUrl ?? ''],
  ]);
}

export interface AgreementExportRow {
  menteeName: string;
  mentorName: string;
  mentorAcceptedAt: Date | null;
  menteeAcceptedAt: Date | null;
}

/** Who accepted the mentoring agreement in force, and when: what an HR or legal reviewer asks for. */
export function agreementsSheet(rows: AgreementExportRow[], version: string | null, t: Dictionary): Sheet {
  const a = t.agreementsAdmin;
  const day = (at: Date | null) => at?.toISOString().slice(0, 10) ?? '';
  return sheetOf(a.title, rows, [
    [a.menteeSide, (r) => r.menteeName],
    [`${a.menteeSide}: ${a.accepted}`, (r) => day(r.menteeAcceptedAt)],
    [a.mentorSide, (r) => r.mentorName],
    [`${a.mentorSide}: ${a.accepted}`, (r) => day(r.mentorAcceptedAt)],
    [a.versionInForce, () => version ?? ''],
  ]);
}

export interface UserExportRow {
  id: string;
  fullName: string;
  email: string;
  role: string;
  accountState: AccountState;
  activeMentees: number;
}

export function usersSheet(rows: UserExportRow[], dates: Map<string, { createdAt: Date; lastLoginAt: Date | null }>, t: Dictionary): Sheet {
  const p = t.fileText.person;
  const roles = t.roleNames as Record<string, string>;
  return sheetOf(t.usersAdmin.title, rows, [
    [p.name, (r) => r.fullName],
    [p.email, (r) => realEmail(r.email) ?? ''],
    [t.fileText.account.role, (r) => roles[r.role.toLowerCase()] ?? r.role],
    [t.fileText.enquiry.status, (r) => accountStateWord(r.accountState, t.usersAdmin)],
    [t.fileText.subscriber.signedUp, (r) => csvTime(dates.get(r.id)?.createdAt ?? null)],
    [t.fileText.account.lastSignIn, (r) => csvTime(dates.get(r.id)?.lastLoginAt ?? null)],
    // Only somebody who looks after people has a number here.
    [t.mentorDetail.activeMentees, (r) => (r.role === 'MENTOR' || r.activeMentees > 0 ? r.activeMentees : '')],
  ]);
}
