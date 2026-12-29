import { escapeHtml } from '@/lib/notifications/templateRender';
import { interpolate } from '@/lib/interpolate';

/**
 * One dictionary sentence as mail HTML: the copy and every value are escaped,
 * and the values named in `strong` are set in bold. The template is filled in
 * one pass, so a name that itself reads "{topic}" is printed, not expanded.
 */
export function mailHtml(template: string, values: Record<string, string> = {}, strong: readonly string[] = []): string {
  const safe: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    safe[key] = strong.includes(key) ? `<strong>${escapeHtml(value)}</strong>` : escapeHtml(value);
  }
  return interpolate(escapeHtml(template), safe);
}
