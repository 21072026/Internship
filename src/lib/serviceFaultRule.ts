// What an outside service's refusal means for the admin who reads it. Webhook
// receivers, chat apps, calendars and audit receivers answer in their own
// codes; this sorts those into the few things a person can act on. Pure, and
// deliberately cautious: a text it does not know stays as it is, unexplained.

export const SERVICE_FAULTS = ['auth', 'gone', 'busy', 'remote', 'timeout', 'certificate', 'unreachable'] as const;
export type ServiceFault = (typeof SERVICE_FAULTS)[number];

const PATTERNS: [ServiceFault, RegExp][] = [
  ['certificate', /certificate|\bCERT_|ERR_TLS|SELF_SIGNED/i],
  ['timeout', /time(d)?[ _-]?out|ETIMEDOUT|\bAbortError\b|operation was aborted/i],
  ['unreachable', /ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|fetch failed/i],
  ['auth', /invalid_auth|not_authed|token_(revoked|expired)|account_inactive|invalid_grant|invalid_token|unauthori[sz]ed|\bno_token\b|missing_scope/i],
  ['gone', /channel_not_found|user_not_found|is_archived/i],
  ['busy', /rate_?limited|too many requests/i],
];

function byStatus(status: number): ServiceFault | null {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404 || status === 410) return 'gone';
  if (status === 429) return 'busy';
  if (status >= 500 && status <= 599) return 'remote';
  return null;
}

/** The kind of refusal, from the HTTP status when there is one, else from the text. */
export function serviceFault(raw: string | null | undefined, status?: number | null): ServiceFault | null {
  if (status != null) return byStatus(status);
  if (!raw) return null;
  const http = /\bHTTP (\d{3})\b|\banswered (\d{3})\b/i.exec(raw);
  const known = http ? byStatus(Number(http[1] ?? http[2])) : null;
  return known ?? PATTERNS.find(([, re]) => re.test(raw))?.[0] ?? null;
}
