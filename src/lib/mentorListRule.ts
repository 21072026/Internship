// What the admin's mentor list can be narrowed to and sorted by. Pure: the page
// holds the whole list. Who has room is the pickers' own rule
// (getMentorAvailability), so the list never offers somebody an assignment warns about.
import { getMentorAvailability } from '@/lib/mentorAvailability';
import { parseAttributeFilter } from '@/lib/orgAttributesRule';
import { matchesSearch } from '@/lib/searchText';

export const MENTOR_SHOW = ['', 'available', 'at_capacity', 'not_accepting', 'waiting', 'no_expertise'] as const;
export type MentorShow = (typeof MENTOR_SHOW)[number];

export const MENTOR_SORTS = ['newest', 'name', 'most', 'fewest'] as const;
export type MentorSort = (typeof MENTOR_SORTS)[number];

export interface MentorListRow {
  fullName: string;
  skills?: string[] | null;
  mentorCapacity?: number | null;
  acceptingMentees?: boolean | null;
  _count: { mentorRelations: number };
  quietMentees?: number;
  lateMentees?: number;
  tags?: { tag: { id: string; name: string } }[];
  attributeValues?: { value: string; attribute: { key: string } }[];
}

export function mentorStatus(m: MentorListRow) {
  return getMentorAvailability({
    mentorCapacity: m.mentorCapacity,
    activeMenteeCount: m._count.mentorRelations,
    acceptingMentees: m.acceptingMentees,
  }).status;
}

export function mentorShown(m: MentorListRow, show: MentorShow): boolean {
  if (!show) return true;
  if (show === 'waiting') return !!(m.quietMentees || m.lateMentees);
  if (show === 'no_expertise') return !m.skills?.length;
  return mentorStatus(m) === show;
}

/** `newest` is the order the rows came in. Ties go by name. */
export function sortMentors<T extends MentorListRow>(rows: T[], sort: MentorSort, locale: string): T[] {
  if (sort === 'newest') return rows;
  const byName = (a: T, b: T) => a.fullName.localeCompare(b.fullName, locale);
  const way = sort === 'most' ? -1 : 1;
  return [...rows].sort((a, b) => (sort === 'name' ? 0 : way * (a._count.mentorRelations - b._count.mentorRelations)) || byName(a, b));
}

/** The list as the filters leave it: one rule for the screen and for its file. */
export function mentorsListed<T extends MentorListRow & { email: string; isActive: boolean }>(
  rows: T[],
  by: { q: string; show: MentorShow; sort: MentorSort; active: boolean; attr?: string; tag?: string },
  locale: string,
): T[] {
  const q = by.q.trim();
  const attr = parseAttributeFilter(by.attr);
  const found = rows.filter((m) => m.isActive === by.active && mentorShown(m, by.show)
    && (!by.tag || !!m.tags?.some((x) => x.tag.id === by.tag))
    && (!attr || !!m.attributeValues?.some((v) => v.attribute.key === attr.key && v.value === attr.value)) && (!q || matchesSearch(q, [m.fullName, m.email, ...(m.skills ?? [])])));
  return sortMentors(found, by.sort, locale);
}
