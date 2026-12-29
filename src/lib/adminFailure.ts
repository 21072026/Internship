import { apiFailure, type ApiFailureCopy } from '@/lib/apiFailure';

/**
 * `apiFailure()` for the administration screens: the same order (the caller's
 * own `codes`, the shared codes, the status) with the refusals only an admin
 * can meet added. They live in their own namespace because `apiErrors` is
 * shipped to every daily screen, and none of those can run into them.
 */
export function adminFailure(
  res: { status: number },
  body: unknown,
  t: ApiFailureCopy & { adminErrors: Record<string, string> },
  { codes, fallback }: { codes?: Record<string, string>; fallback?: string } = {},
): string {
  return apiFailure(res, body, t, { codes: { ...t.adminErrors, ...codes }, fallback });
}
