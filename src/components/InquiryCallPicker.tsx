'use client';

import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useLocale, useT } from '@/i18n/client';
import { intlLocaleFor } from '@/lib/intlLocale';
import { loadJson } from '@/lib/loadJson';
import { browserTimeZone } from '@/lib/timezone';

interface Slot { start: string; end: string }

const chip = (on: boolean) =>
  `min-h-[44px] rounded-lg border px-3 text-sm font-medium ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-gray-300 bg-white text-gray-700 hover:border-blue-400'}`;

/**
 * Free hours for a call, under the "we have it" card of the demo form
 * (src/lib/inquiryCall.ts). The request is already in, so with no free hour, or
 * when they cannot be read, nothing is shown.
 */
export function InquiryCallPicker({ token }: { token: string }) {
  const c = useT().forCompanies.call;
  const locale = intlLocaleFor(useLocale());
  const [slots, setSlots] = useState<Slot[]>([]);
  const [day, setDay] = useState('');
  const [start, setStart] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [closed, setClosed] = useState<{ ok: boolean; text: string } | null>(null);
  const outcome = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let live = true;
    void loadJson<{ slots?: Slot[] }>(`/api/company-inquiry/call?token=${encodeURIComponent(token)}`).then((got) => {
      if (live && got.state === 'ok') setSlots(got.data.slots ?? []);
    });
    return () => { live = false; };
  }, [token]);
  useEffect(() => {
    if (closed) outcome.current?.focus();
  }, [closed]);

  const dayOf = (iso: string) => new Date(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const whenOf = (iso: string) => new Date(iso).toLocaleString(locale, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  const take = async () => {
    setSending(true);
    setError('');
    try {
      const res = await fetch('/api/company-inquiry/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, start }),
      });
      if (res.ok) return setClosed({ ok: true, text: c.done.replace('{when}', whenOf(start)) });
      const d = (await res.json().catch(() => ({}))) as { code?: string; slots?: Slot[] };
      if (d.code === 'already') return setClosed({ ok: false, text: c.already });
      if (d.code === 'not_available') return setClosed({ ok: false, text: c.expired });
      if (d.code === 'slot_taken') {
        setSlots(d.slots ?? []);
        setStart('');
        setError(c.taken);
        return;
      }
      setError(c.error);
    } catch {
      setError(c.error);
    } finally {
      setSending(false);
    }
  };

  if (closed) {
    return (
      <p ref={outcome} tabIndex={-1} role="status" data-testid="inquiry-call-outcome" className="flex items-start gap-2 rounded-2xl border border-gray-200 bg-white p-6 text-sm font-medium text-gray-900 focus:outline-none">
        {closed.ok && <Check className="h-5 w-5 shrink-0 text-green-700" aria-hidden="true" />}
        {closed.text}
      </p>
    );
  }
  if (slots.length === 0 && !error) return null;

  const days = [...new Set(slots.map((s) => dayOf(s.start)))];
  const shownDay = days.includes(day) ? day : days[0];
  return (
    <section aria-labelledby="inquiry-call-title" data-testid="inquiry-call" className="rounded-2xl border border-gray-200 bg-white p-6">
      <h3 id="inquiry-call-title" className="text-base font-semibold text-gray-900">{c.title}</h3>
      <p className="mt-1 text-sm text-gray-600">{c.intro} {c.zone.replace('{zone}', browserTimeZone() ?? 'UTC')}</p>
      {days.length > 0 && (
        <>
          <div role="group" aria-label={c.days} className="mt-4 flex flex-wrap gap-2">
            {days.map((d) => (
              <button key={d} type="button" aria-pressed={d === shownDay} onClick={() => { setDay(d); setStart(''); }} className={chip(d === shownDay)}>{d}</button>
            ))}
          </div>
          <div role="group" aria-label={c.times} className="mt-4 flex flex-wrap gap-2">
            {slots.filter((s) => dayOf(s.start) === shownDay).map((s) => (
              <button key={s.start} type="button" aria-pressed={s.start === start} onClick={() => setStart(s.start)} data-testid="inquiry-call-time" className={chip(s.start === start)}>{timeOf(s.start)}</button>
            ))}
          </div>
        </>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
      {start && (
        <Button type="button" className="mt-4" loading={sending} onClick={() => void take()} data-testid="inquiry-call-confirm">
          {sending ? c.sending : c.confirm.replace('{when}', whenOf(start))}
        </Button>
      )}
    </section>
  );
}
