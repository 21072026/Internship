'use client';

import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { readLogDetail, type LogValue } from '@/lib/logDetailRule';
import { interpolate } from '@/lib/interpolate';
import { intlLocaleFor } from '@/lib/intlLocale';

/** Longer lines are cut on one row, so they open on a click or a tap. */
const SHORT = 90;

/** The detail of one log row in the reader's words, with the stored line one click away. */
export function LogDetail({ detail, className = '' }: { detail: string | null | undefined; className?: string }) {
  const t = useT();
  const locale = useLocale();
  const W = t.logDetail;
  const read = readLogDetail(detail);
  if (!read) return null;

  const say = (v: LogValue): string => {
    switch (v.kind) {
      case 'text': return v.text;
      case 'bool': return v.value ? W.yes : W.no;
      case 'date': return new Date(v.iso).toLocaleString(intlLocaleFor(locale), { dateStyle: 'medium', timeStyle: 'short' });
      case 'money': return formatMinorAmount(v.minor, v.currency, locale);
      case 'hidden': return W.hidden;
      case 'none': return W.empty;
    }
  };

  let words: string;
  if (read.kind === 'text') words = read.text;
  else if (read.kind === 'denied') {
    const tiers: Record<string, string> = t.adminRoles.tiers;
    const why = interpolate(W.denied, { permission: read.permission, reason: W.denials[read.code] });
    words = read.tier ? `${why} · ${tiers[read.tier] ?? read.tier}` : why;
  } else {
    words = read.facts
      .map((f) => {
        const value = f.from ? `${say(f.from)} → ${say(f.value)}` : say(f.value);
        const name = f.key ? W.keys[f.key] : f.name;
        return name ? `${name}: ${value}` : value;
      })
      .join(' · ');
  }

  const stored = detail!.trim();
  const inWords = words !== stored;
  if (!inWords && words.length <= SHORT) return <span className={`block min-w-0 truncate ${className}`} data-testid="log-detail">{words}</span>;
  return (
    <details className={`group min-w-0 ${className}`} data-testid="log-detail">
      <summary className="cursor-pointer truncate group-open:whitespace-normal group-open:break-words">{words || W.more}</summary>
      {inWords && <p className="mt-1 break-all font-mono text-xs text-gray-500" data-testid="log-detail-stored">{stored}</p>}
    </details>
  );
}
