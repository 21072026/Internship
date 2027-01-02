'use client';

import { useRangePick, withRows } from '@/lib/rangePick';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, UserRoundPlus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { useToast } from '@/components/ui/Toast';
import { FollowUpFields, type FollowUpValue } from '@/components/FollowUpFields';
import { localDayFromToday } from '@/lib/localDay';
import type { TeamMember } from '@/components/board/LeadHandoff';
import { useT } from '@/i18n/client';
import { handoffNoteMissing } from '@/lib/leadHandoffRule';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';

// Tick leads in the list, then plan one follow-up day for all of them or hand
// them all to a colleague (#4273). The table stays a server component: this file
// is the selection (a context around it), its checkboxes, and the bar with its
// two dialogs. The write is POST /api/sales/leads/bulk, which decides per lead.

interface Lead {
  id: string;
  name: string;
}
interface Selection {
  leads: Lead[];
  selected: ReadonlySet<string>;
  set: (ids: ReadonlySet<string>) => void;
  pick: ReturnType<typeof useRangePick>;
}

const SelectionContext = createContext<Selection | null>(null);

/** `leads`: the rows of this page the viewer may write — the server page's answer, re-checked by the route. */
export function LeadBulk({ leads, children }: { leads: Lead[]; children: ReactNode }) {
  const [picked, set] = useState<ReadonlySet<string>>(new Set());
  // A lead that left the page (handed over, filtered out) leaves the selection.
  const selected = useMemo(() => new Set(leads.filter((l) => picked.has(l.id)).map((l) => l.id)), [leads, picked]);
  const pick = useRangePick(leads.map((l) => l.id), (rows, on) => set(new Set(withRows([...selected], rows, on))));
  const value = { leads, selected, set, pick };
  return (
    <SelectionContext.Provider value={value}>
      <BulkBar />
      {children}
    </SelectionContext.Provider>
  );
}

const BOX = 'h-4 w-4 rounded border-gray-300 accent-blue-600';

export function LeadSelectAll() {
  const b = useT().sales.leads.bulk;
  const ctx = useContext(SelectionContext);
  if (!ctx || ctx.leads.length === 0) return null;
  const all = ctx.selected.size === ctx.leads.length;
  return (
    <label className="-m-2 inline-flex cursor-pointer p-2">
      <input
        type="checkbox"
        className={BOX}
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = !all && ctx.selected.size > 0;
        }}
        onChange={() => ctx.set(all ? new Set() : new Set(ctx.leads.map((l) => l.id)))}
        aria-label={b.selectAll}
        data-testid="sales-leads-select-all"
      />
    </label>
  );
}

export function LeadSelectBox({ id }: { id: string }) {
  const b = useT().sales.leads.bulk;
  const ctx = useContext(SelectionContext);
  const lead = ctx?.leads.find((l) => l.id === id);
  if (!ctx || !lead) return null;
  return (
    <label className="-m-2 inline-flex cursor-pointer p-2">
      <input
        type="checkbox"
        className={BOX}
        checked={ctx.selected.has(id)}
        onChange={ctx.pick(id)}
        aria-label={b.selectOne.replace('{lead}', () => lead.name)}
        data-testid={`sales-leads-select-${id}`}
      />
    </label>
  );
}

function BulkBar() {
  const b = useT().sales.leads.bulk;
  const ctx = useContext(SelectionContext)!;
  const [dialog, setDialog] = useState<'followUp' | 'handOff' | null>(null);
  const [team, setTeam] = useState<TeamMember[] | null | 'failed'>(null);
  const [tries, setTries] = useState(0);
  const n = ctx.selected.size;
  const wanted = n > 0;

  // The team is asked for once a lead is ticked, not on every visit of the list.
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    void loadJson<{ members?: TeamMember[] }>('/api/sales/team').then((got) => {
      if (alive) setTeam(got.state === 'ok' ? (got.data.members ?? []).filter((m) => m.acceptsHandoffs !== false) : 'failed');
    });
    return () => {
      alive = false;
    };
  }, [wanted, tries]);

  const members = Array.isArray(team) ? team : [];
  return (
    <>
      {/* Always in the document, so the count is spoken when the first box is ticked. */}
      <p role="status" className="sr-only">{n > 0 ? b.selected.replace('{n}', String(n)) : ''}</p>
      {n > 0 && (
        <div className="sticky-bar md:sticky md:top-16 md:z-[15] lg:top-2 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 dark:!bg-gray-900 px-3 py-2 text-sm text-blue-700" data-testid="sales-leads-bulk-bar">
          <span className="mr-1 font-medium">{b.selected.replace('{n}', String(n))}</span>
          <Button type="button" size="sm" variant="secondary" onClick={() => setDialog('followUp')} data-testid="sales-leads-bulk-follow-up">
            <CalendarClock className="mr-1 h-4 w-4" aria-hidden="true" />
            {b.followUp}
          </Button>
          {members.some((m) => !m.self) && (
            <Button type="button" size="sm" variant="secondary" onClick={() => setDialog('handOff')} data-testid="sales-leads-bulk-hand-off">
              <UserRoundPlus className="mr-1 h-4 w-4" aria-hidden="true" />
              {b.handOff}
            </Button>
          )}
          <button type="button" onClick={() => ctx.set(new Set())} className="ml-auto min-h-9 px-2 hover:underline" data-testid="sales-leads-bulk-clear">
            {b.clear}
          </button>
          {team === 'failed' && <LoadErrorLine onRetry={() => setTries((x) => x + 1)} testId="sales-leads-bulk-team-error" />}
        </div>
      )}
      {dialog && n > 0 && <BulkDialog op={dialog} members={members} onClose={() => setDialog(null)} />}
    </>
  );
}

function BulkDialog({ op, members, onClose }: { op: 'followUp' | 'handOff'; members: TeamMember[]; onClose: () => void }) {
  const t = useT();
  const b = t.sales.leads.bulk;
  const h = t.leadHandoff;
  const router = useRouter();
  const toast = useToast();
  const ctx = useContext(SelectionContext)!;
  const handOff = op === 'handOff';
  const [busy, setBusy] = useState(false);
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useModalFocus<HTMLDivElement>(true, close);
  const [step, setStep] = useState<FollowUpValue>({ action: 'call', date: localDayFromToday(handOff ? 0 : 1), time: '', note: '' });
  const [keep, setKeep] = useState(true);
  const [toUserId, setToUserId] = useState('');
  const [error, setError] = useState('');
  const errors: Record<string, string> = { ...h.errors, missing: b.notYours };
  const n = ctx.selected.size;
  const ready = handOff ? !!toUserId && (keep || !handoffNoteMissing(step.note)) : !!step.date;

  const submit = async () => {
    setBusy(true);
    setError('');
    const when = { dueOn: step.date || null, dueAt: step.time || null, note: step.note.trim() || null };
    const res = await sendRequest('/api/sales/leads/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        op,
        ids: [...ctx.selected],
        ...(!handOff ? when : { toUserId, action: step.action ?? 'call', ...(keep ? { keepFollowUp: true } : when) }),
      }),
    });
    const body = (await res.json().catch(() => null)) as { done?: string[]; skipped?: { id: string; code: string }[] } | null;
    setBusy(false);
    if (!res.ok || !body?.done) {
      setError(b.failed);
      return;
    }
    const skipped = body.skipped ?? [];
    if (body.done.length > 0) {
      const name = members.find((m) => m.id === toUserId)?.fullName ?? '';
      toast((handOff ? b.handedOff : b.planned).replace('{n}', String(body.done.length)).replace('{name}', () => name), 'success');
      router.refresh();
    }
    if (skipped.length === 0) {
      ctx.set(new Set());
      onClose();
      return;
    }
    // What was left out stays ticked, with the reason, so it can be dealt with.
    ctx.set(new Set(skipped.map((s) => s.id)));
    const nameOf = new Map(ctx.leads.map((l) => [l.id, l.name]));
    setError([b.leftOut.replace('{n}', String(skipped.length)), ...skipped.map((s) => `${nameOf.get(s.id) ?? ''}: ${errors[s.code] ?? b.failed}`)].join('\n'));
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4" onClick={close}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lead-bulk-title"
        data-testid="lead-bulk-dialog"
        tabIndex={-1}
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-lg bg-white p-5 shadow-xl dark:bg-gray-800"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="lead-bulk-title" className="mb-4 text-base font-semibold text-gray-900 dark:text-gray-100">
          {(handOff ? b.handOffTitle : b.followUpTitle).replace('{n}', String(n))}
        </h2>
        <div className="space-y-4">
          {handOff && (
            <>
              <Select
                label={h.recipientLabel}
                required
                data-testid="lead-bulk-recipient"
                value={toUserId}
                onChange={(e) => setToUserId(e.target.value)}
                placeholder={h.recipientPlaceholder}
                options={members.map((m) => ({ value: m.id, label: m.self ? `${m.fullName} (${h.you})` : m.fullName }))}
              />
              <fieldset>
                <legend className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{h.followUpChoice}</legend>
                <div className="flex flex-col gap-1.5 text-sm text-gray-700 dark:text-gray-200">
                  <label className="inline-flex items-center gap-2">
                    <input type="radio" name="lead-bulk-keep" checked={keep} onChange={() => setKeep(true)} data-testid="lead-bulk-keep" />
                    {b.keepOwn}
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input type="radio" name="lead-bulk-keep" checked={!keep} onChange={() => setKeep(false)} data-testid="lead-bulk-new" />
                    {b.newForAll}
                  </label>
                </div>
              </fieldset>
            </>
          )}
          {(!handOff || !keep) && (
            <FollowUpFields
              value={step}
              onChange={(v) => setStep({ ...v, time: v.date ? v.time : '' })}
              idPrefix="lead-bulk"
              testIdPrefix="lead-bulk"
              actions={handOff}
              quickDates
              disabled={busy}
              notePlaceholder={handOff ? h.notePlaceholder : b.noteKeeps}
            />
          )}
          {error && <p role="alert" className="whitespace-pre-line text-sm text-red-600" data-testid="lead-bulk-error">{error}</p>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={close}>{h.cancel}</Button>
          <Button type="button" variant="primary" loading={busy} disabled={!ready || busy} onClick={submit} data-testid="lead-bulk-confirm">
            {handOff ? h.confirm : b.save}
          </Button>
        </div>
      </div>
    </div>
  );
}
