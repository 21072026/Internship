// A long transaction can lose an InnoDB deadlock to any other write on the same
// tables: Prisma answers P2034, everything is rolled back, and the very same
// work succeeds a moment later. `run` starts from nothing on every attempt, so
// it must not keep state from the one before.
const isWriteConflict = (error: unknown) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2034';

export async function withWriteConflictRetry<T>(run: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      if (!isWriteConflict(error) || attempt >= attempts) throw error;
      // The jitter keeps two merges that met once from meeting again.
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt + Math.random() * 50));
    }
  }
}
