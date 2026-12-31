// Why a mail did not go out, read back from `EmailLog.error`. The writers
// (`src/services/email/send.ts`, `src/lib/mailOutbox.ts`) store one fixed
// English line per cause; a screen shows the sentence `t.mailReasons` holds for
// it. Pure and client-safe. A line no writer of ours produced (the mail
// server's own answer) comes back as `server`, unchanged.
//
// A new cause gets a line here and a sentence in the three languages;
// scripts/test/mail-reasons.test.mjs reads the writers and fails without it.

export const MAIL_REASON_CODES = [
  'unsubscribed',
  'hardBounce',
  'softBounce',
  'complaint',
  'addedByHand',
  'unsubscribedAll',
  'consent',
  'placeholder',
  'erased',
  'sample',
  'archived',
  'switchedOff',
  'demo',
  'noServer',
  'leadMailOff',
  'customerMailLocked',
  'awaitingApproval',
  'approvalCheckFailed',
  'expired',
  'cancelled',
  'serverPaused',
  'slowServer',
  'server',
] as const;
export type MailReasonCode = (typeof MAIL_REASON_CODES)[number];

export interface MailReason {
  code: MailReasonCode;
  /** `unsubscribed`: the e-mail group; `server`: the server's answer. */
  detail?: string;
}

const RULES: readonly [RegExp, MailReasonCode][] = [
  [/^Unsubscribed: (.+)$/, 'unsubscribed'],
  [/^Suppressed: HARD_BOUNCE$/, 'hardBounce'],
  [/^Suppressed: SOFT_BOUNCE_REPEATED$/, 'softBounce'],
  [/^Suppressed: COMPLAINT$/, 'complaint'],
  [/^Suppressed: MANUAL$/, 'addedByHand'],
  [/^Suppressed: UNSUBSCRIBE_ALL$/, 'unsubscribedAll'],
  [/^Interest consent unavailable$/, 'consent'],
  [/^Unmailable address: placeholder_address$/, 'placeholder'],
  [/^Unmailable address: erased_address$/, 'erased'],
  [/^Unmailable address: sample_address$/, 'sample'],
  [/^Tenant archived$/, 'archived'],
  [/^Account switched off$/, 'switchedOff'],
  [/^Demo mode/, 'demo'],
  [/^SMTP not configured/, 'noServer'],
  [/^Blocked: outbound_blocked/, 'leadMailOff'],
  [/^Customer mail locked/, 'customerMailLocked'],
  [/^Held for approval/, 'awaitingApproval'],
  [/^Outbound approval check failed$/, 'approvalCheckFailed'],
  [/^Expired in the mail queue/, 'expired'],
  [/^Cancelled by an operator/, 'cancelled'],
  [/^Relay paused/, 'serverPaused'],
  [/^Inline send exceeded/, 'slowServer'],
];

export function mailReason(error: string | null | undefined): MailReason | null {
  const line = error?.trim();
  if (!line) return null;
  for (const [pattern, code] of RULES) {
    const hit = pattern.exec(line);
    if (hit) return hit[1] ? { code, detail: hit[1] } : { code };
  }
  return { code: 'server', detail: line };
}
