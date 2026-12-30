// Close the sales records that are lost but still open (#2847).
//
// Entering DEAL_LOST closes a record since #2847 (lossColumns() in
// src/lib/winBackRule.ts): COMPLETED + ENDED_EARLY, dated at the loss. Rows
// written before that stayed ACTIVE, so they were metered, sat in the attention
// queue and counted as open. This gives them the same three columns.
//
// Only organisations of the MARKETING vertical, only ACTIVE rows at DEAL_LOST.
// `completedAt` is the newest move into DEAL_LOST; a record created at that
// stage has no move, and takes its start date.
//
// Idempotent: a closed row no longer matches. Dry-run by default; `--apply`
// writes. To undo one record, move it out of DEAL_LOST: that reopens it.
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

async function main() {
  const rows = await prisma.mentorshipRelation.findMany({
    where: { status: 'ACTIVE', pipelineStatus: 'DEAL_LOST', org: { vertical: 'MARKETING' } },
    select: {
      id: true,
      startDate: true,
      statusChanges: { where: { toStatus: 'DEAL_LOST' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
    },
  });
  let closed = 0;
  for (const row of rows) {
    if (!APPLY) {
      closed++;
      continue;
    }
    // Guarded on what was read: a record moved out of the stage since stays open.
    const { count } = await prisma.mentorshipRelation.updateMany({
      where: { id: row.id, status: 'ACTIVE', pipelineStatus: 'DEAL_LOST' },
      data: {
        status: 'COMPLETED',
        lifecycleState: 'ENDED_EARLY',
        completedAt: row.statusChanges[0]?.createdAt ?? row.startDate,
        pausedAt: null,
        stageDeadlineRemainingDays: null,
      },
    });
    closed += count;
  }
  console.log(`backfill-close-lost-records: ${APPLY ? 'closed' : 'would close'}=${closed}`);
}

main()
  .catch((error) => {
    console.error('backfill-close-lost-records failed:', error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
