// What the project list can be narrowed to. Pure: the screen holds the whole
// list, and the file (`/api/admin/export/projects`) goes by the same rule.
import { matchesSearch } from '@/lib/searchText';
import { PAST_END_FILTER, isPastEnd } from '@/lib/runningProject';

export const PROJECT_STATUSES = ['DRAFT', 'ACTIVE', 'COMPLETED', 'ARCHIVED', 'CANCELLED'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** `REQUESTS`: somebody asked to join and nobody answered. */
export const PROJECT_FILTERS = ['', 'REQUESTS', PAST_END_FILTER, ...PROJECT_STATUSES] as const;
export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

export interface ProjectListRow {
  name: string;
  description: string | null;
  technologies: string[];
  status: ProjectStatus;
  endDate: string | null;
  ownerType: string;
  ownerUser?: { fullName: string } | null;
  ownerCompany?: { name: string } | null;
  team?: { fullName: string }[];
  _count?: { joinRequests?: number };
}

export const projectOwner = (p: ProjectListRow) => (p.ownerType === 'COMPANY' ? p.ownerCompany?.name : p.ownerUser?.fullName);

export const projectsFound = <T extends ProjectListRow>(rows: T[], search: string): T[] =>
  rows.filter((p) => matchesSearch(search.trim(), [p.name, p.description, projectOwner(p), ...(p.team ?? []).map((m) => m.fullName), ...p.technologies]));

export const projectsWithin = <T extends ProjectListRow>(rows: T[], filter: ProjectFilter): T[] =>
  rows.filter((p) => (filter === 'REQUESTS' ? (p._count?.joinRequests ?? 0) > 0 : filter === PAST_END_FILTER ? isPastEnd(p) : !filter || p.status === filter));
