/** What sending the sign-in links did: the answer of POST /api/admin/candidates/bulk (sendAccess) as one line. */
export function accessResult(
  c: { accessSent: string; accessSkipped: string; accessFailed: string },
  { updated = 0, skipped = 0, failed = 0 }: { updated?: number; skipped?: number; failed?: number },
): string {
  return [
    c.accessSent.replace('{n}', String(updated)),
    skipped > 0 && c.accessSkipped.replace('{n}', String(skipped)),
    failed > 0 && c.accessFailed.replace('{n}', String(failed)),
  ].filter(Boolean).join(' ');
}
