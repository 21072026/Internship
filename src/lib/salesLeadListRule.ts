// The sales lead list (#4153): what its URL may say and which rows that means.
// Pure, unit-tested (scripts/test/sales-lead-list.test.mjs); the page adds the
// tenant and the viewer's read scope around `where`, never this file.

import { searchWhere } from './searchText';

export const LEAD_VIEWS = ['open', 'overdue', 'noNextStep', 'quiet', 'closed', 'all'] as const;
export type LeadView = (typeof LEAD_VIEWS)[number];
export const LEAD_SORTS = ['name', 'company', 'next', 'value', 'newest'] as const;
export type LeadSort = (typeof LEAD_SORTS)[number];
export const LEAD_PAGE_SIZE = 50;
const MAX_QUERY = 100;
/** "No contact lately": this many days without any (src/lib/lastContactRule.ts), and at least as old as that. */
export const LEAD_QUIET_DAYS = 14;

export interface LeadListState {
  view: LeadView;
  stage: string;
  q: string;
  sort: LeadSort;
  desc: boolean;
  team: boolean;
  /** One seller's leads in the team list; '' = everybody's. */
  owner: string;
  page: number;
}

/** Whose rows and which fields the viewer may use: decided by the page from the server's own rules. */
export interface LeadListAccess {
  /** May the viewer read colleagues' records at all? */
  team: boolean;
  /** May they also read a colleague's follow-up and value? Else neither can be filtered or sorted by in the team list. */
  teamDetail: boolean;
}

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';

/** Read the URL, falling back to a default for anything unknown or not allowed. */
export function parseLeadListState(params: Params, stageKeys: readonly string[], access: LeadListAccess): LeadListState {
  const team = access.team && one(params.scope) === 'team';
  const detail = !team || access.teamDetail;
  const view = LEAD_VIEWS.find((v) => v === one(params.view)) ?? 'open';
  const sort = LEAD_SORTS.find((s) => s === one(params.sort)) ?? 'newest';
  const stage = one(params.stage);
  const page = Number.parseInt(one(params.page), 10);
  const safeSort = !detail && (sort === 'next' || sort === 'value') ? 'newest' : sort;
  return {
    view: !detail && (view === 'overdue' || view === 'noNextStep') ? 'open' : view,
    stage: stageKeys.includes(stage) ? stage : '',
    q: one(params.q).trim().slice(0, MAX_QUERY),
    sort: safeSort,
    desc: one(params.dir) === 'desc',
    team,
    owner: team ? one(params.owner).slice(0, 64) : '',
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 1,
  };
}

/** The link back to a state with some parts changed; defaults are left out, and a new filter starts at page 1. */
export function leadListHref(state: LeadListState, change: Partial<LeadListState> = {}): string {
  const s = { ...state, page: 1, ...change };
  const p = new URLSearchParams();
  if (s.team) p.set('scope', 'team');
  if (s.team && s.owner) p.set('owner', s.owner);
  if (s.view !== 'open') p.set('view', s.view);
  if (s.stage) p.set('stage', s.stage);
  if (s.q) p.set('q', s.q);
  if (s.sort !== 'newest') p.set('sort', s.sort);
  if (s.desc) p.set('dir', 'desc');
  if (s.page > 1) p.set('page', String(s.page));
  const qs = p.toString();
  return qs ? `/sales/leads?${qs}` : '/sales/leads';
}

export interface LeadListWhereParts {
  /** A lead somebody was in contact with since `quietSince` (contactSinceWhere, src/lib/lastContact.ts). */
  contactSince: Record<string, unknown>;
  quietSince: Date;
  /**
   * Where the search may also match an e-mail or a phone number: {} for a
   * viewer who reads the contact on every listed row, else their own rows only
   * — or a search would confirm a colleague's contact by finding it.
   */
  contactReadable: Record<string, unknown>;
}

/** Open = an ACTIVE record at a stage that is neither final nor off the path (a won deal stays ACTIVE). */
export function leadListWhere(state: LeadListState, closedStages: readonly string[], startOfToday: Date, parts: LeadListWhereParts): Record<string, unknown> {
  const open = { status: 'ACTIVE', pipelineStatus: { notIn: [...closedStages] } };
  const byView: Record<LeadView, Record<string, unknown>> = {
    open,
    overdue: { ...open, nextActionAt: { lt: startOfToday } },
    noNextStep: { ...open, nextActionAt: null },
    quiet: { ...open, startDate: { lt: parts.quietSince }, NOT: parts.contactSince },
    closed: { OR: [{ status: { not: 'ACTIVE' } }, { pipelineStatus: { in: [...closedStages] } }] },
    all: {},
  };
  const and: Record<string, unknown>[] = [byView[state.view]];
  if (state.stage) and.push({ pipelineStatus: state.stage });
  if (state.owner) and.push({ mentorId: state.owner });
  if (state.q) {
    // The one search rule (docs/search.md): every word, in any of the fields.
    and.push(
      searchWhere<Record<string, unknown>>(state.q, (text) => [
        { mentee: { fullName: text } },
        { company: { name: text } },
        { AND: [parts.contactReadable, { OR: [{ mentee: { email: text } }, { mentee: { phone: text } }, { company: { contactEmail: text } }, { company: { contactPhone: text } }] }] },
      ]),
    );
  }
  return { AND: and };
}

/** Every order ends in the id, so a page boundary never repeats or drops a row. */
export function leadListOrderBy(state: LeadListState): Record<string, unknown>[] {
  const dir = state.desc ? 'desc' : 'asc';
  const by: Record<LeadSort, Record<string, unknown>> = {
    name: { mentee: { fullName: dir } },
    company: { company: { name: dir } },
    next: { nextActionAt: dir },
    value: { value: { valueMinor: dir } },
    newest: { startDate: state.desc ? 'asc' : 'desc' },
  };
  return [by[state.sort], { id: 'asc' }];
}

/**
 * Rows that HAVE the sorted value, or null when every row does. The page lists
 * these first and the rest after them in both directions: MySQL puts NULL first
 * on an ascending sort, so "by next step" would open with the leads without one.
 */
export function leadListHasSortValue(sort: LeadSort): { present: Record<string, unknown>; missing: Record<string, unknown> } | null {
  if (sort === 'next') return { present: { nextActionAt: { not: null } }, missing: { nextActionAt: null } };
  if (sort === 'value') return { present: { value: { isNot: null } }, missing: { value: { is: null } } };
  if (sort === 'company') return { present: { companyId: { not: null } }, missing: { companyId: null } };
  return null;
}

/** Which slice of [present…, missing…] a page takes from each half. */
export function splitPage(page: number, presentCount: number, size = LEAD_PAGE_SIZE) {
  const skip = (page - 1) * size;
  const fromPresent = Math.max(0, Math.min(size, presentCount - skip));
  return {
    present: { skip, take: fromPresent },
    missing: { skip: Math.max(0, skip - presentCount), take: size - fromPresent },
  };
}
