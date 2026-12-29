import { logger } from '@/lib/logger';

/**
 * Keeps one tenant's (or one row's) failure inside its own step of a sweep.
 *
 * A sweep walks every tenant in one job. An error that escapes the loop costs
 * every tenant after the failing one its run, and a retry stops at the same
 * place. `step()` logs the failure and lets the loop go on; `rethrow()` at the
 * very end fails the job, so the queue retries it — the tenants already served
 * hold their claims and are not served twice — and a tenant that keeps failing
 * still ends in the dead-letter alert instead of a green run.
 *
 * Only for a sweep whose steps are claimed (a unique row, a guarded update).
 */
export function sweepFailures(sweep: string) {
  let failed = 0;
  let last: unknown;
  return {
    async step(context: Record<string, string | null>, run: () => Promise<void>): Promise<void> {
      try {
        await run();
      } catch (error) {
        failed += 1;
        last = error;
        logger.error('Sweep step failed; continuing with the next', { sweep, ...context, error: String(error) });
      }
    },
    rethrow(): void {
      if (failed > 0) throw new Error(`${sweep}: ${failed} step(s) failed, the rest ran. Last: ${last instanceof Error ? last.message : String(last)}`, { cause: last });
    },
  };
}
