// The report registry's DEFINITIONS (#1903) — what each named report is, never
// how it is loaded. Pure on purpose: no Prisma, no Next, so the check:reports
// guard (scripts/check-reports.ts) and the unit tests can read it, and a
// client screen could list the catalogue without pulling a server module in.
//
// WHY A REGISTRY AND NOT A BUILDER. Every competitor ships a custom report
// builder and every one of them is still reviewed as "inflexible": the builder
// is not what wins. A small set of named, correct, exportable reports is. So
// there is no field picker, no user-defined join, no computed column here —
// a report is chosen from this list and parameterised, and that is what a
// saved view or a scheduled delivery will store (#1905). This file is the list.
//
// LABELS ARE KEYS. Every title, description and column label is a dot-path
// into the `reports` block of src/i18n/dictionaries.ts, resolved from the
// caller's locale at the route boundary — one definition serves EN, TR and DE.
// `npm run check:reports` fails on a key that is missing in any language.

import type { VerticalCapability } from '@/lib/verticals';

// `number` is a COUNT (summable across groups); `average` is a number that is
// not (the privacy floor's bucket leaves it empty — see privacyFloor.ts).
export type ColumnType = 'string' | 'number' | 'average' | 'percent' | 'date';

export interface ReportColumn {
  key: string;
  /** Dot-path under `reports` in the dictionaries, e.g. 'col.cohort'. */
  labelKey: string;
  type: ColumnType;
}

/**
 * Whose org-defined attributes slice this report (#1920): the mentee of each
 * relation / the attributed lead, or the mentor. Absent = not segmentable.
 */
export type SegmentSubject = 'mentee' | 'mentor';

export interface ReportDefinition {
  key: string;
  titleKey: string;
  descriptionKey: string;
  columns: ReportColumn[];
  /**
   * An aggregate report's rows are GROUPS of people (a cohort, a source, a
   * company). Any group smaller than `minCohort` is suppressed into one named
   * bucket — the privacy floor, which no admin can switch off (see
   * src/lib/reports/privacyFloor.ts and docs/analytics.md).
   */
  aggregate: boolean;
  /** Smallest group an aggregate report may show on its own (default 5). */
  minCohort?: number;
  /** Aggregate reports: the column holding each group's size. */
  sizeColumn?: string;
  /** Aggregate reports: the column naming the group (the bucket's label goes here). */
  labelColumn?: string;
  /** A report that only exists for a vertical with this module. */
  capability?: VerticalCapability;
  /** Sliceable by an org attribute of this person (`?segmentBy=`); see segmentRule.ts. */
  segmentSubject?: SegmentSubject;
  /**
   * Accepts a `from`/`to` day range (#4326): the records that ARRIVED in it —
   * a relation by its start, a person by their sign-up, an invitation or an
   * announcement by when it was sent, a placement by its date. Absent on a
   * report whose period is part of its meaning ("the last 7 days", "this term").
   */
  dateRange?: true;
}

/** The privacy floor when a definition does not raise it. */
export const DEFAULT_MIN_COHORT = 5;

export const REPORT_DEFINITIONS: readonly ReportDefinition[] = [
  {
    key: 'pipeline-funnel',
    dateRange: true,
    segmentSubject: 'mentee',
    titleKey: 'pipelineFunnel.title',
    descriptionKey: 'pipelineFunnel.description',
    aggregate: false,
    columns: [
      { key: 'stage', labelKey: 'col.stage', type: 'string' },
      { key: 'count', labelKey: 'col.count', type: 'number' },
    ],
  },
  // The headline numbers plus the stage distribution, in one table (#1905):
  // what the weekly analytics e-mail carried before it became a subscription.
  // Row-level, like the funnel — it names no person and no small group.
  {
    key: 'pipeline-summary',
    segmentSubject: 'mentee',
    titleKey: 'pipelineSummary.title',
    descriptionKey: 'pipelineSummary.description',
    aggregate: false,
    columns: [
      { key: 'metric', labelKey: 'col.metric', type: 'string' },
      { key: 'value', labelKey: 'col.value', type: 'number' },
      { key: 'share', labelKey: 'col.share', type: 'percent' },
    ],
  },
  {
    key: 'cohort-comparison',
    segmentSubject: 'mentee',
    titleKey: 'cohortComparison.title',
    descriptionKey: 'cohortComparison.description',
    aggregate: true,
    sizeColumn: 'total',
    labelColumn: 'cohort',
    capability: 'mentorship',
    columns: [
      { key: 'cohort', labelKey: 'col.cohort', type: 'string' },
      { key: 'total', labelKey: 'col.total', type: 'number' },
      { key: 'inProgress', labelKey: 'col.inProgress', type: 'number' },
      { key: 'reachedOutcome', labelKey: 'col.reachedOutcome', type: 'number' },
      { key: 'dropped', labelKey: 'col.dropped', type: 'number' },
      { key: 'conversion', labelKey: 'col.conversion', type: 'percent' },
      { key: 'avgDaysToOutcome', labelKey: 'col.avgDaysToOutcome', type: 'average' },
    ],
  },
  {
    key: 'source-conversion',
    dateRange: true,
    segmentSubject: 'mentee',
    titleKey: 'sourceConversion.title',
    descriptionKey: 'sourceConversion.description',
    aggregate: true,
    sizeColumn: 'total',
    labelColumn: 'source',
    columns: [
      { key: 'source', labelKey: 'col.source', type: 'string' },
      { key: 'total', labelKey: 'col.total', type: 'number' },
      { key: 'inPipeline', labelKey: 'col.inPipeline', type: 'number' },
      { key: 'reachedOutcome', labelKey: 'col.reachedOutcome', type: 'number' },
      { key: 'conversion', labelKey: 'col.conversion', type: 'percent' },
    ],
  },
  {
    key: 'mentor-workload',
    segmentSubject: 'mentor',
    titleKey: 'mentorWorkload.title',
    descriptionKey: 'mentorWorkload.description',
    aggregate: false,
    capability: 'mentorship',
    columns: [
      { key: 'mentor', labelKey: 'col.mentor', type: 'string' },
      { key: 'active', labelKey: 'col.active', type: 'number' },
      { key: 'reachedOutcome', labelKey: 'col.reachedOutcome', type: 'number' },
    ],
  },
  // Time given per mentor, for a funder or a volunteer's certificate. What counts
  // as held is src/lib/mentoringTime.ts. Row-level, like the workload.
  {
    key: 'mentoring-time',
    dateRange: true,
    segmentSubject: 'mentor',
    titleKey: 'mentoringTime.title',
    descriptionKey: 'mentoringTime.description',
    aggregate: false,
    capability: 'mentorship',
    columns: [
      { key: 'mentor', labelKey: 'col.mentor', type: 'string' },
      { key: 'mentees', labelKey: 'col.menteesMet', type: 'number' },
      { key: 'meetings', labelKey: 'col.meetingsHeld', type: 'number' },
      { key: 'sessions', labelKey: 'col.groupSessions', type: 'number' },
      { key: 'hours', labelKey: 'col.hours', type: 'average' },
      { key: 'logged', labelKey: 'col.loggedByHand', type: 'number' },
    ],
  },
  {
    key: 'placement-outcomes',
    dateRange: true,
    segmentSubject: 'mentee',
    titleKey: 'placementOutcomes.title',
    descriptionKey: 'placementOutcomes.description',
    aggregate: true,
    sizeColumn: 'placements',
    labelColumn: 'company',
    capability: 'placements',
    columns: [
      { key: 'company', labelKey: 'col.company', type: 'string' },
      { key: 'placements', labelKey: 'col.placements', type: 'number' },
      { key: 'valued', labelKey: 'col.valued', type: 'number' },
    ],
  },
  {
    key: 'weekly-report-compliance',
    segmentSubject: 'mentee',
    titleKey: 'weeklyReportCompliance.title',
    descriptionKey: 'weeklyReportCompliance.description',
    aggregate: false,
    capability: 'mentorship',
    columns: [
      { key: 'intern', labelKey: 'col.intern', type: 'string' },
      { key: 'mentor', labelKey: 'col.mentor', type: 'string' },
      { key: 'company', labelKey: 'col.company', type: 'string' },
      { key: 'expected', labelKey: 'col.expected', type: 'number' },
      { key: 'submitted', labelKey: 'col.submitted', type: 'number' },
      { key: 'missing', labelKey: 'col.missing', type: 'number' },
      { key: 'late', labelKey: 'col.late', type: 'number' },
      { key: 'rate', labelKey: 'col.rate', type: 'percent' },
    ],
  },
  // The invitation funnel (#1921): per role, every invitation ever sent in the
  // org. The stages and what "signed in" means are src/lib/invitationFunnelRule.ts
  // — the same numbers the invitation board's funnel card shows. Not segmentable:
  // most invitees have no account, so no attribute to slice by.
  {
    key: 'invitation-funnel',
    dateRange: true,
    titleKey: 'invitationFunnel.title',
    descriptionKey: 'invitationFunnel.description',
    aggregate: true,
    sizeColumn: 'sent',
    labelColumn: 'role',
    columns: [
      { key: 'role', labelKey: 'col.role', type: 'string' },
      { key: 'sent', labelKey: 'col.sent', type: 'number' },
      { key: 'opened', labelKey: 'col.opened', type: 'number' },
      { key: 'registered', labelKey: 'col.registered', type: 'number' },
      { key: 'activated', labelKey: 'col.activated', type: 'number' },
      { key: 'activation', labelKey: 'col.activation', type: 'percent' },
    ],
  },
  // Announcement reach (#1921): one row per sent announcement, newest first —
  // recipients, e-mailed, and read in the app. Row-level: a row is an
  // announcement, not a group of people. The read count is withheld (empty)
  // below the floor and once the retention sweep has thinned the bell rows;
  // the rule is src/lib/announcementReachRule.ts, the same the history shows.
  {
    key: 'announcement-reach',
    dateRange: true,
    titleKey: 'announcementReach.title',
    descriptionKey: 'announcementReach.description',
    aggregate: false,
    columns: [
      { key: 'sentAt', labelKey: 'col.sentAt', type: 'date' },
      { key: 'announcement', labelKey: 'col.announcement', type: 'string' },
      { key: 'audience', labelKey: 'col.audience', type: 'string' },
      { key: 'recipients', labelKey: 'col.recipients', type: 'number' },
      { key: 'emailed', labelKey: 'col.emailed', type: 'number' },
      { key: 'read', labelKey: 'col.read', type: 'number' },
      { key: 'readRate', labelKey: 'col.readRate', type: 'percent' },
    ],
  },
];

export function getReportDefinition(key: string): ReportDefinition | null {
  return REPORT_DEFINITIONS.find((d) => d.key === key) ?? null;
}

/** The reports an organization with these modules can open; the rest would answer 404. */
export function availableReports(capabilities: readonly VerticalCapability[]): readonly ReportDefinition[] {
  return REPORT_DEFINITIONS.filter((d) => !d.capability || capabilities.includes(d.capability));
}
