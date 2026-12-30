'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CalendarClock, ChevronDown, ChevronRight, GitCommitHorizontal, Info, MessageSquare, Plus, StickyNote, Video } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { interpolate } from '@/lib/interpolate';
import { useToast } from '@/components/ui/Toast';
import { LEAD_NOTE_MAX } from '@/lib/leadNoteRule';
import { AddInteractionForm, type CurrentFollowUp, type InteractionFormDraft } from '@/components/AddInteractionForm';
import { InteractionTypeBadge } from '@/components/InteractionTypeBadge';
import { CallDetailsLine } from '@/components/CallDetailsLine';
import { Badge } from '@/components/ui/Badge';
import { isAttempt } from '@/lib/interactionOutcome';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { contentLang } from '@/lib/contentLanguage';
import { INTERACTION_DRAFT_EVENT, isTypingTarget, type InteractionDraftRequest } from './interactionDraft';
import { InteractionEditForm } from './InteractionEditForm';
import { FollowUpImageThumbs } from '@/components/FollowUpImages';

// The lead page's interactions (#3737/#3738): what already happened, next to
// the follow-up (what comes next) at the top of the page. The log form leads
// the card; the newest three entries follow, and "Show all" opens the rest the
// page already read. It replaces the separate one-line "Last interaction" box
// (#3653) — the newest entry is simply the first row here.
//
// The form opens pre-set from elsewhere on the page (interactionDraft.ts): the
// follow-up's "Complete" (#3740), the contact's phone/e-mail links (#3741) and
// the N key (#3742). Posting stays POST /api/interactions (owner-checked).
//
// A row is two lines (#3803): the type, the headline and how long ago on the
// first, the note — one line, clipped — on the second; a click opens the whole
// note. Rows are divided by a hairline, so one entry cannot run into the next.
// The distance is in calendar days (relativeDay): the form logs a day, the
// call prompt an instant, and "15 hours ago" would invent a time for the first.
//
// Earlier owners' periods (#3817): after a hand-off the lead page passes the
// interactions logged under the earlier records of the chain
// (src/lib/leadJourney.ts). Each period is its own section under the current
// list, collapsed by default and named by its owner and dates, so the earlier
// work is reachable without being re-attributed to the current owner. Whether
// they are open is remembered in this browser (a convenience, never relied on).
//
// Follow-up history (#3819): what happened to the follow-up — set, moved,
// completed, removed, handed over — joins the list as muted system lines
// (FollowUpEvent, src/lib/followUpEvents.ts). They are not interactions: they
// never count as a contact, and the page passes them only to viewers who may
// read the follow-up.
//
// Stage history and the filter (#3820): the record's stage moves (StatusChange,
// the audit row every move writes) are system lines too, and a segmented
// "All · Interactions · System" control above the list narrows it without
// splitting the chronology into tabs. All is the default; the choice is
// remembered in this browser (a convenience, never relied on). The control
// appears only once there is a system line to filter — and without it the
// remembered choice does not apply: a lead with no system line always reads
// All, or a "System" picked on another lead hid every interaction here with
// no control in sight to undo it (#3879).

export interface LeadInteraction {
  id: string;
  date: string;
  type: string;
  subject: string | null;
  notes: string;
  /** REACHED, or NOT_REACHED for an attempt nobody answered (#3902). */
  outcome?: string;
  /** A call's direction and length (#4162), when noted. */
  callDirection?: string | null;
  callMinutes?: number | null;
}

/** A follow-up history line (#3819), already worded by the page in the viewer's language. */
/** A colleague a note may be sent to (#3996, src/lib/leadNotes.ts noteRecipients). */
export interface NoteRecipientView {
  id: string;
  fullName: string;
}

export interface LeadSystemEvent {
  id: string;
  /** A follow-up line (#3819), a stage move read from StatusChange (#3820), a meeting read from Meeting (#3837) or a free note (#3978). */
  source: 'followUp' | 'stage' | 'meeting' | 'note';
  at: string;
  headline: string;
  detail: string | null;
  by: string;
  /** The images this follow-up line set (#3932); thumbnails under the line. */
  imageIds?: string[];
}

type Entry = { kind: 'interaction'; at: number; row: LeadInteraction } | { kind: 'system'; at: number; row: LeadSystemEvent };

export interface EarlierPeriodView {
  relationId: string;
  ownerName: string;
  from: string;
  to: string | null;
  interactions: LeadInteraction[];
  /** That period's follow-up history lines (#3870), when the viewer may read the follow-up. */
  events?: LeadSystemEvent[];
}

const FIRST_ROWS = 3;
const EARLIER_OPEN_KEY = 'sales.lead.earlierPeriodsOpen';

function readEarlierOpen(): boolean {
  try {
    return window.localStorage.getItem(EARLIER_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeEarlierOpen(open: boolean) {
  try {
    window.localStorage.setItem(EARLIER_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* private window or blocked storage: the section simply starts collapsed */
  }
}

// One interaction (#4034). Closed, the headline and the note are one line each,
// and a click on either opens the row. Open, the whole text is plain, wrapping
// and SELECTABLE — a button's text cannot be selected for copying — and only the
// chevron closes it, so selecting a phrase never collapses the row.
//
// `onChanged` makes an open row correctable (#4273): the record's writer may fix
// or delete what they logged. Absent on a read-only record and on an earlier
// owner's period.
function InteractionRow({ row, open, onToggle, onChanged }: { row: LeadInteraction; open: boolean; onToggle: () => void; onChanged?: () => void }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const attempt = isAttempt(row);
  // Without a subject the note is the headline, and there is no second line.
  const headline = row.subject || row.notes;
  const detail = row.subject ? row.notes : '';
  const headlineLang = row.subject ? undefined : contentLang(row.notes);
  return (
    <li className="py-2 text-sm first:pt-0 last:pb-0" data-testid="sales-lead-interaction-row" data-outcome={attempt ? 'NOT_REACHED' : 'REACHED'} data-open={open ? 'true' : undefined}>
      <div className={`flex min-w-0 gap-2 ${open ? 'items-start' : 'items-center'}`}>
        <InteractionTypeBadge type={row.type} />
        {/* An attempt (#3902): logged, but nobody was reached — not a contact. */}
        {attempt && (
          <Badge variant="danger" className="shrink-0 text-[10px]" data-testid="sales-lead-attempt-badge">
            {t.sales.lead.attemptBadge}
          </Badge>
        )}
        <CallDetailsLine row={row} />
        {open ? (
          <span lang={headlineLang} className="min-w-0 flex-1 select-text whitespace-pre-line break-words font-medium text-gray-900 dark:text-gray-100" data-testid="sales-lead-interaction-headline">
            {headline}
          </span>
        ) : (
          <button
            type="button"
            lang={headlineLang}
            onClick={onToggle}
            aria-expanded={false}
            title={headline}
            className="min-w-0 flex-1 truncate rounded text-left font-medium text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-100"
            data-testid="sales-lead-interaction-headline"
          >
            {headline}
          </button>
        )}
        <RelativeTime date={row.date} granularity="day" withTime className="shrink-0 text-xs text-gray-500 dark:text-gray-400" />
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={open ? t.sales.lead.collapseInteraction : t.sales.lead.expandInteraction}
          className="shrink-0 rounded p-0.5 text-gray-400 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:text-gray-200"
          data-testid="sales-lead-interaction-toggle"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      </div>
      {detail &&
        (open ? (
          <p lang={contentLang(detail)} className="mt-0.5 select-text whitespace-pre-line break-words text-gray-600 dark:text-gray-300" data-testid="sales-lead-interaction-note">
            {detail}
          </p>
        ) : (
          <button
            type="button"
            lang={contentLang(detail)}
            onClick={onToggle}
            aria-expanded={false}
            title={detail}
            className="mt-0.5 block w-full truncate rounded text-left text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-gray-300"
            data-testid="sales-lead-interaction-note"
          >
            {detail}
          </button>
        ))}
      {open && onChanged && !editing && (
        <button type="button" onClick={() => setEditing(true)} className="mt-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400" data-testid="sales-lead-interaction-edit">
          {t.logInteraction.edit}
        </button>
      )}
      {open && onChanged && editing && (
        <InteractionEditForm
          row={row}
          onCancel={() => setEditing(false)}
          onDone={() => {
            setEditing(false);
            onChanged();
          }}
        />
      )}
    </li>
  );
}

// A system line is muted and says so: it records what happened to the
// follow-up, not a contact with the lead.
// One line (#3820): icon, what happened, the detail and who, then when. The
// whole text is the hover title, and a line with a detail opens on a click
// (#3995), since a narrow card clips it.
// A free note (#3978): the author's own words, so the whole text, wrapped —
// never cut to one line like the system lines around it.
function NoteRow({ row, label }: { row: LeadSystemEvent; label: string }) {
  return (
    <li className="py-2 text-sm first:pt-0 last:pb-0" data-testid="sales-lead-note-row">
      <div className="flex min-w-0 items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
        <StickyNote className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
        <span className="font-medium text-gray-700 dark:text-gray-200">{label}</span>
        <span className="min-w-0 flex-1 truncate">· {row.by}</span>
        <RelativeTime date={row.at} className="shrink-0" />
      </div>
      {row.detail && (
        <p className="mt-1 whitespace-pre-wrap break-words pl-5 text-gray-800 dark:text-gray-100" lang={contentLang(row.detail)} data-testid="sales-lead-note-text">
          {row.detail}
        </p>
      )}
    </li>
  );
}

function LeadNoteForm({ relationId, recipients, onAdded }: { relationId: string; recipients: NoteRecipientView[]; onAdded: () => void }) {
  const t = useT();
  const n = t.sales.lead.note;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  // The colleague to send it to (#3996): optional, one of the server's list.
  const [notifyUserId, setNotifyUserId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const length = [...text.trim()].length;
  if (!open) {
    return (
      <Button type="button" variant="secondary" size="sm" className="mt-2 w-full" onClick={() => setOpen(true)} data-testid="sales-lead-note-open">
        <StickyNote className="mr-1 h-4 w-4" aria-hidden />
        {n.add}
      </Button>
    );
  }
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/sales/leads/${relationId}/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, notifyUserId: notifyUserId || null }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.code === 'too_long' ? n.tooLong : body.code === 'empty' ? n.empty : body.code === 'invalid_recipient' ? n.invalidRecipient : n.failed);
        return;
      }
      const body = await res.json().catch(() => ({}));
      const named = recipients.find((r) => r.id === notifyUserId);
      toast(named ? n.savedSentTo.replace('{name}', () => named.fullName) : body.notified ? n.savedNotified : n.saved, 'success');
      setText('');
      setNotifyUserId('');
      setOpen(false);
      onAdded();
    } catch {
      setError(n.failed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-2 space-y-2" data-testid="sales-lead-note-form">
      <label htmlFor={`lead-note-${relationId}`} className="block text-sm font-medium text-gray-700 dark:text-gray-300">{n.label}</label>
      <textarea
        id={`lead-note-${relationId}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={LEAD_NOTE_MAX + 20}
        autoFocus
        placeholder={n.placeholder}
        className="block w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
        data-testid="sales-lead-note-input"
      />
      {recipients.length > 0 && (
        <Select
          id={`lead-note-notify-${relationId}`}
          label={n.notifyLabel}
          value={notifyUserId}
          onChange={(e) => setNotifyUserId(e.target.value)}
          options={[{ value: '', label: n.notifyNobody }, ...recipients.map((r) => ({ value: r.id, label: r.fullName }))]}
          data-testid="sales-lead-note-notify"
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-xs ${length > LEAD_NOTE_MAX ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`} data-testid="sales-lead-note-count">
          {length}/{LEAD_NOTE_MAX} · {n.hint}
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setOpen(false); setError(null); }} data-testid="sales-lead-note-cancel">{n.cancel}</Button>
          <Button size="sm" loading={busy} disabled={length === 0 || length > LEAD_NOTE_MAX} onClick={() => void save()} data-testid="sales-lead-note-save">{n.save}</Button>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

/**
 * The note as a card of its own (#4049), in the record's right column above the
 * estimated value: a teammate's note was a small link under the interactions
 * and went unnoticed. Same form and API as before (#3978/#3996).
 */
export function LeadNoteCard({ relationId, recipients }: { relationId: string; recipients: NoteRecipientView[] }) {
  const t = useT();
  const n = t.sales.lead.note;
  const router = useRouter();
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900" data-testid="sales-lead-note-card">
      <p className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
        <StickyNote className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        {n.cardTitle}
      </p>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{n.cardHint}</p>
      <LeadNoteForm relationId={relationId} recipients={recipients} onAdded={() => router.refresh()} />
    </div>
  );
}

function SystemRow({ row, badge }: { row: LeadSystemEvent; badge: string }) {
  const Icon = row.source === 'stage' ? GitCommitHorizontal : row.source === 'meeting' ? Video : CalendarClock;
  const text = [row.headline, row.detail, row.by].filter(Boolean).join(' · ');
  // Every line opens on a click or a key, like an interaction's note (#3995):
  // a follow-up's words sit in the headline itself (ASSIGNED / CHANGED) or in
  // the detail (a hand-off's instruction), and the hover title alone left the
  // rest unreadable on a touch screen.
  const [open, setOpen] = useState(false);
  return (
    <li
      className="flex min-w-0 flex-wrap items-center gap-2 py-1.5 text-xs text-gray-500 first:pt-0 last:pb-0 dark:text-gray-400"
      data-testid="sales-lead-system-row"
      data-source={row.source}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-label={badge} />
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={open ? undefined : text}
        className={`min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${open ? 'whitespace-pre-line break-words' : 'truncate'}`}
        data-testid="sales-lead-system-headline"
      >
        {row.headline}
        {row.detail ? <span lang={contentLang(row.detail)}> · {row.detail}</span> : null}
        <span> · {row.by}</span>
      </button>
      <RelativeTime date={row.at} className="shrink-0" />
      {row.imageIds && row.imageIds.length > 0 && (
        <div className="basis-full pl-5">
          <FollowUpImageThumbs images={row.imageIds.map((id) => ({ id }))} testId="sales-lead-system-images" size="sm" />
        </div>
      )}
    </li>
  );
}

// `interactions` is contact only; `attempts` the calls nobody answered (#3902).
type Filter = 'all' | 'interactions' | 'attempts' | 'system';
const FILTERS: readonly Filter[] = ['all', 'interactions', 'attempts', 'system'];
const FILTER_KEY = 'sales.lead.interactionFilter';

function readFilter(): Filter {
  try {
    const v = window.localStorage.getItem(FILTER_KEY);
    return (FILTERS as readonly string[]).includes(v ?? '') ? (v as Filter) : 'all';
  } catch {
    return 'all';
  }
}

function writeFilter(f: Filter) {
  try {
    window.localStorage.setItem(FILTER_KEY, f);
  } catch {
    /* private window or blocked storage: the filter simply starts at All */
  }
}

const entryKey = (e: Entry) => (e.kind === 'interaction' ? e.row.id : e.row.source === 'note' ? `n-${e.row.id}` : `s-${e.row.id}`);

/** One line of the list, whichever kind it is — the open period's and an earlier owner's alike. */
function EntryRow({ entry, ...interaction }: { entry: Entry; open: boolean; onToggle: () => void; onChanged?: () => void }) {
  const s = useT().sales.lead;
  if (entry.kind === 'interaction') return <InteractionRow row={entry.row} {...interaction} />;
  if (entry.row.source === 'note') return <NoteRow row={entry.row} label={s.followUpEvent.note} />;
  return <SystemRow row={entry.row} badge={s.followUpEvent.badge} />;
}

export function SalesInteractionsCard({
  relationId,
  canLog,
  interactions,
  systemEvents = [],
  attemptCount = 0,
  earlierPeriods = [],
  nextFollowUp,
  cappedAt,
}: {
  relationId: string;
  canLog: boolean;
  interactions: LeadInteraction[];
  systemEvents?: LeadSystemEvent[];
  /** Every attempt on this record (#3902), counted by the page over all rows. */
  attemptCount?: number;
  earlierPeriods?: EarlierPeriodView[];
  /** The interaction form's "next follow-up" (#4052): the record's owner only; `recipients` for its colleague note (#4051). */
  nextFollowUp?: { recipients?: NoteRecipientView[]; current?: CurrentFollowUp | null };
  /** Set when the page read only the newest rows: how many. */
  cappedAt?: number;
}) {
  const t = useT();
  const s = t.sales.lead;
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const [draft, setDraft] = useState<InteractionFormDraft | null>(null);
  // All on the server and on first paint; the remembered choice applies after hydration.
  const [remembered, setFilter] = useState<Filter>('all');
  useEffect(() => setFilter(readFilter()), []);
  // A filter is offered only for what the record has: no "System" without a
  // system line, no "Attempts" without an attempt (#3902). A remembered choice
  // that this record cannot show reads All, or it would hide everything with no
  // control in sight to undo it (#3879).
  const hasAttempts = interactions.some(isAttempt);
  const shownFilters = FILTERS.filter((key) => (key === 'system' ? systemEvents.length > 0 : key === 'attempts' ? hasAttempts : true));
  const filter: Filter = shownFilters.length > 2 && shownFilters.includes(remembered) ? remembered : 'all';
  const pick = (f: Filter) => {
    setFilter(f);
    writeFilter(f);
  };
  // Collapsed on the server and on first paint; the remembered choice applies after hydration.
  const [earlierOpen, setEarlierOpen] = useState(false);
  useEffect(() => setEarlierOpen(readEarlierOpen()), []);
  const toggleEarlier = () =>
    setEarlierOpen((prev) => {
      writeEarlierOpen(!prev);
      return !prev;
    });

  const openDraft = (request: InteractionDraftRequest) => setDraft({ nonce: Date.now() + Math.random(), ...request });
  useEffect(() => {
    if (!canLog) return;
    const open = (request: InteractionDraftRequest) => setDraft({ nonce: Date.now() + Math.random(), ...request });
    const onDraft = (e: Event) => open((e as CustomEvent<InteractionDraftRequest>).detail ?? {});
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'n' && e.key !== 'N') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || isTypingTarget(e.target)) return;
      e.preventDefault();
      open({});
    };
    window.addEventListener(INTERACTION_DRAFT_EVENT, onDraft);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener(INTERACTION_DRAFT_EVENT, onDraft);
      window.removeEventListener('keydown', onKey);
    };
  }, [canLog]);

  // One timeline, newest first: the interactions and the follow-up's history lines.
  const entries: Entry[] = [
    ...interactions.map((row): Entry => ({ kind: 'interaction', at: Date.parse(row.date), row })),
    ...systemEvents.map((row): Entry => ({ kind: 'system', at: Date.parse(row.at), row })),
  ]
    .filter((e) =>
      filter === 'all'
        ? true
        : filter === 'system'
          ? e.kind === 'system'
          : e.kind === 'interaction' && (filter === 'attempts') === isAttempt(e.row),
    )
    .sort((a, b) => b.at - a.at);
  const rows = showAll ? entries : entries.slice(0, FIRST_ROWS);
  const anything = interactions.length + systemEvents.length > 0;
  const f = s.interactionFilter;

  return (
    <div id="sales-lead-interactions-card" className="scroll-mt-20 rounded-lg border border-gray-200 p-3 dark:border-gray-700" data-testid="sales-lead-interactions-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-200">
          <MessageSquare className="h-4 w-4 text-gray-500 dark:text-gray-400" aria-hidden="true" />
          {s.interactions}
          {attemptCount > 0 && (
            <span className="text-xs font-normal text-gray-500 dark:text-gray-400" data-testid="sales-lead-attempt-count">
              · {s.attemptCount.replace('{n}', String(attemptCount))}
            </span>
          )}
        </p>
        {/* A clear way in (#4049): the button at the card's top right; the "N"
            shortcut lives in its tooltip and the info icon beside it. */}
        {canLog && (
          <div className="flex items-center gap-1.5">
            <span
              tabIndex={0}
              role="img"
              aria-label={s.shortcutTitle}
              title={s.shortcutTitle}
              className="hidden rounded text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:inline-flex dark:hover:text-gray-200"
              data-testid="sales-lead-shortcut-hint"
            >
              <Info className="h-4 w-4" aria-hidden="true" />
            </span>
            <Button type="button" size="sm" onClick={() => openDraft({})} title={s.shortcutTitle} data-testid="sales-lead-add-interaction">
              <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
              {t.logInteraction.add}
            </Button>
          </div>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{s.interactionsHint}</p>
      {canLog && (
        <div data-testid="sales-lead-log-interaction">
          <AddInteractionForm relationId={relationId} onAdded={() => router.refresh()} draft={draft} hideOpener nextFollowUp={nextFollowUp} />
        </div>
      )}
      {shownFilters.length > 2 && (
        <div role="group" aria-label={f.label} className="mt-3 inline-flex rounded-md border border-gray-200 p-0.5 text-xs dark:border-gray-700" data-testid="sales-lead-interaction-filter">
          {shownFilters.map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={filter === key}
              onClick={() => pick(key)}
              className={`rounded px-2 py-1 font-medium ${
                filter === key
                  ? 'bg-gray-800 text-white dark:bg-gray-200 dark:text-gray-900'
                  : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-gray-100'
              }`}
              data-testid={`sales-lead-interaction-filter-${key}`}
            >
              {f[key]}
            </button>
          ))}
        </div>
      )}
      {entries.length === 0 ? (
        <p className="mt-3 text-sm text-gray-500" data-testid="sales-lead-interactions-empty">
          {anything ? f.empty : s.interactionsEmpty}
        </p>
      ) : (
        <>
          <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800" data-testid="sales-lead-interactions">
            {rows.map((e) => (
              <EntryRow key={entryKey(e)} entry={e} open={opened.has(e.row.id)} onToggle={() => toggle(e.row.id)} onChanged={canLog ? () => router.refresh() : undefined} />
            ))}
          </ul>
          {entries.length > FIRST_ROWS && (
            <button
              type="button"
              className="mt-3 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              data-testid="sales-lead-interactions-toggle"
            >
              {showAll ? s.showFewer : s.showAll.replace('{n}', String(entries.length))}
            </button>
          )}
        </>
      )}
      {cappedAt && (showAll || entries.length <= FIRST_ROWS) && (
        <p className="mt-2 text-xs text-gray-600 dark:text-gray-400" data-testid="sales-lead-interactions-capped">
          {interpolate(t.common.listCapped, { count: String(cappedAt) })}
        </p>
      )}
      {earlierPeriods.map((period) => (
        <section key={period.relationId} className="mt-3 border-t border-gray-100 pt-2 dark:border-gray-800" data-testid="sales-lead-earlier-period">
          <button
            type="button"
            className="flex w-full items-center gap-1 text-left text-xs font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
            aria-expanded={earlierOpen}
            onClick={toggleEarlier}
            data-testid="sales-lead-earlier-toggle"
          >
            <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${earlierOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
            <span>
              {s.earlierPeriod
                .replace('{owner}', period.ownerName)
                .replace('{from}', period.from)
                .replace('{to}', period.to ?? '…')
                .replace('{n}', String(period.interactions.length))}
            </span>
          </button>
          {earlierOpen &&
            (period.interactions.length + (period.events?.length ?? 0) === 0 ? (
              <p className="mt-2 text-sm text-gray-500" data-testid="sales-lead-earlier-empty">{s.earlierPeriodEmpty}</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100 opacity-90 dark:divide-gray-800" data-testid="sales-lead-earlier-interactions">
                {[
                  ...period.interactions.map((row): Entry => ({ kind: 'interaction', at: Date.parse(row.date), row })),
                  ...(period.events ?? []).map((row): Entry => ({ kind: 'system', at: Date.parse(row.at), row })),
                ]
                  .sort((a, b) => b.at - a.at)
                  .map((e) => (
                    <EntryRow key={entryKey(e)} entry={e} open={opened.has(e.row.id)} onToggle={() => toggle(e.row.id)} />
                  ))}
              </ul>
            ))}
        </section>
      ))}
    </div>
  );
}
