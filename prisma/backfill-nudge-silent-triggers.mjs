// Switch off the nudge rules whose trigger nothing ever raised, once (#4840).
//
// `relation.created` and `meeting.completed` could be picked in the editor but
// had no producer, so an enabled rule on them has never mailed anyone. The
// release that raises both events would start those rules by itself; an admin
// turns them on again after reading the text. The registry runs it once. If the
// ledger is lost, a rule that has already sent something is left alone.
//
// Run: node prisma/backfill-nudge-silent-triggers.mjs [--dry-run]
import { PrismaClient } from '@prisma/client';

export const SILENT_TRIGGERS = ['relation.created', 'meeting.completed'];

/** Is this stored trigger one that never fired? */
export function neverFired(trigger) {
  return trigger?.kind === 'event' && SILENT_TRIGGERS.includes(trigger.event);
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const prisma = new PrismaClient();
  try {
    const enabled = await prisma.nudgeRule.findMany({ where: { enabled: true, sends: { none: {} } }, select: { id: true, trigger: true } });
    const ids = enabled.filter((r) => neverFired(r.trigger)).map((r) => r.id);
    if (!dryRun && ids.length > 0) await prisma.nudgeRule.updateMany({ where: { id: { in: ids } }, data: { enabled: false } });
    console.log(`backfill-nudge-silent-triggers: ${ids.length} rule(s) ${dryRun ? 'would be ' : ''}switched off`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.error('backfill-nudge-silent-triggers failed:', error);
    process.exit(1);
  });
}
