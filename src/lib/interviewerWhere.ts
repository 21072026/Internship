import type { Prisma } from '@prisma/client';

/**
 * Who can sit on an interview panel: an active mentor or administrator who may
 * write. An OBSERVER is refused every write (src/lib/readOnlyTierRule.ts), so a
 * panel with one on it would wait for a scorecard that can never come.
 */
export const INTERVIEWER_WHERE = {
  isActive: true,
  role: { in: ['ADMIN', 'MENTOR'] },
  // Spelled out: in SQL "not OBSERVER" is not true of an empty column.
  OR: [{ adminLevel: null }, { adminLevel: { not: 'OBSERVER' } }],
} satisfies Prisma.UserWhereInput;
