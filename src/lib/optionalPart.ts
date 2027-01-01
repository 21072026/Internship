// A part a public page can do without: numbers, stories. When it cannot be read,
// the page is shown without it — a visitor must not lose our front page because
// the database is restarting.

import { logger } from '@/lib/logger';

export async function optionalPart<T>(name: string, load: () => Promise<T>, without: T): Promise<T> {
  try {
    return await load();
  } catch (e) {
    logger.warning('public_page.part_left_out', { part: name, error: e instanceof Error ? e.message : String(e) });
    return without;
  }
}
