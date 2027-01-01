import type { Prisma, ProjectStatus } from '@prisma/client';

// A project that is completed, archived or cancelled meets no more. Its recurring
// meeting stays stored as it was, so opening the project again brings it back, but
// it reminds nobody, stands in no calendar and holds nobody's hour. The same rule a
// standing 1:1 follows with its mentorship (#4279).

const RUNNING: readonly ProjectStatus[] = ['DRAFT', 'ACTIVE'];

export const isRunningProject = (status: ProjectStatus): boolean => RUNNING.includes(status);

/** The projects whose recurring meetings take place. */
export const RUNNING_PROJECT_WHERE = { status: { in: [...RUNNING] } } satisfies Prisma.ProjectWhereInput;

/** The recurring meetings that take place at all: a project still running, or a live mentorship. */
export const TAKING_PLACE_WHERE = {
  OR: [{ project: { is: RUNNING_PROJECT_WHERE } }, { relation: { is: { status: 'ACTIVE' } } }],
} satisfies Prisma.MeetingSeriesWhereInput;
