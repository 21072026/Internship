'use client';

import Link from 'next/link';
import { useLocale, useT } from '@/i18n/client';
import { formatMinorAmount } from '@/lib/money';
import { nameIdsIn, readLogDetail, type LogName, type LogValue } from '@/lib/logDetailRule';
import { interpolate } from '@/lib/interpolate';
import { intlLocaleFor } from '@/lib/intlLocale';

/** Longer lines are cut on one row, so they open on a click or a tap. */
const SHORT = 90;

/** The record a row is about, linked to its page where it has one. */
export function LogRecord({ of }: { of: LogName }) {
  return of.href
    ? <Link href={of.href} className="text-blue-600 hover:underline" data-testid="log-target">{of.name}</Link>
    : <span data-testid="log-target">{of.name}</span>;
}

/** The detail of one log row in the reader's words, with the stored line one click away. */
export function LogDetail({ detail, names, className = '' }: { detail: string | null | undefined; names?: Record<string, LogName>; className?: string }) {
  const t = useT();
  const locale = useLocale();
  const W = t.logDetail;
  const read = readLogDetail(detail);
  if (!read) return null;

  const say = (v: LogValue): string => {
    switch (v.kind) {
      case 'text': return nameIdsIn(v.text, names);
      case 'bool': return v.value ? W.yes : W.no;
      case 'date': return new Date(v.iso).toLocaleString(intlLocaleFor(locale), { dateStyle: 'medium', timeStyle: 'short' });
      case 'money': return formatMinorAmount(v.minor, v.currency, locale);
      case 'hidden': return W.hidden;
      case 'none': return W.empty;
    }
  };

  let words: string;
  if (read.kind === 'text') words = nameIdsIn(read.text, names);
  else if (read.kind === 'denied') {
    const tiers: Record<string, string> = t.adminRoles.tiers;
    const why = interpolate(W.denied, { permission: read.permission, reason: W.denials[read.code] });
    words = read.tier ? `${why} · ${tiers[read.tier] ?? read.tier}` : why;
  } else if (read.kind === 'move') {
    const to = nameIdsIn(read.to, names);
    const why = read.reason && (names?.[read.reason]?.name ?? read.reason);
    words = [read.from ? `${nameIdsIn(read.from, names)} → ${to}` : to, why, read.note].filter(Boolean).join(' · ');
  } else {
    words = read.facts
      .map((f) => {
        const value = f.from ? `${say(f.from)} → ${say(f.value)}` : say(f.value);
        const own = names && Object.hasOwn(names, f.field) ? names[f.field].name : null;
        const name = own ?? (f.key ? W.keys[f.key] : f.name);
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
