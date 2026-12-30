import { trDate, MAX_ROWS_SHOWN } from '@/lib/jobs/dlqAlertMessage';

// The new-error mail's rule and text: pure, no Prisma, no transport
// (e2e/error-alert.unit.spec.ts loads this file alone).
//
// ONE MAIL PER ERROR, NOT PER OCCURRENCE. The ledger already groups; the mail
// names what is NEW since the last one, and an error that keeps failing is
// silent until somebody resolves it and it returns. Nothing new sends nothing.

/** A browser error needs this many occurrences: a single one is one visitor's tab. */
export const BROWSER_ALERT_MIN = 3;

export interface AlertGroup {
  id: string;
  source: string;
  type: string;
  message: string;
  route: string | null;
  job: string | null;
  count: number;
  firstSeenAt: Date;
  lastVersion: string | null;
}

/** The `where` of an error the operator has not been told about yet. */
export function alertDueWhere() {
  return {
    resolvedAt: null,
    alertedAt: null,
    // A job attempt that will be retried is a warning; its dead letter is the error.
    level: { not: 'warning' },
    OR: [{ source: { not: 'browser' } }, { count: { gte: BROWSER_ALERT_MIN } }],
  };
}

const SOURCE_TR: Record<string, string> = { server: 'sunucu', browser: 'tarayıcı', job: 'zamanlanmış iş', log: 'yakalanan' };

function esc(value: string): string {
  return value.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] as string);
}

/** `groups` are the newest ones, `total` how many are due. Null when there is nothing to say. */
export function buildErrorAlert(groups: AlertGroup[], total: number, consoleUrl: string): { subject: string; html: string } | null {
  if (groups.length === 0) return null;
  const rows = groups.slice(0, MAX_ROWS_SHOWN).map((g) => {
    const where = g.route ?? g.job;
    const facts = [
      SOURCE_TR[g.source] ?? g.source,
      `${g.count} kez`,
      `ilk: ${trDate(g.firstSeenAt.toISOString())}`,
      ...(g.lastVersion ? [`sürüm ${g.lastVersion}`] : []),
    ];
    return `<li style="margin-bottom:10px;"><b>${esc(g.type)}</b>${where ? ` · <code>${esc(where)}</code>` : ''}<br>${esc(g.message)}<br><span style="font-size:12px;color:#6b7280;">${esc(facts.join(' · '))}</span></li>`;
  });
  const rest = total - rows.length;
  if (rest > 0) rows.push(`<li>… ve ${rest} hata daha</li>`);
  return {
    subject: total === 1 ? `[CRM] Yeni hata: ${groups[0].type}` : `[CRM] ${total} yeni hata`,
    html: `<div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto;">
      <h2 style="color:#b91c1c;">${total === 1 ? 'Yeni bir hata kaydedildi' : `${total} yeni hata kaydedildi`}</h2>
      <ul style="padding-left:18px;">${rows.join('')}</ul>
      <p><a href="${esc(consoleUrl)}">Operasyon konsolunda aç</a></p>
      <p style="font-size:12px;color:#9ca3af;">Aynı hata için ikinci bir e-posta gönderilmez. Çözüldü olarak işaretlenen bir hata geri gelirse yeniden bildirilir.</p>
    </div>`,
  };
}
