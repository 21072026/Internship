'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Video, Flag, CheckCircle2, Repeat, Download, Printer, Users, CalendarClock, Hourglass, ListChecks } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useT, useLocale } from '@/i18n/client';
import { buildFeedIcs, feedFilename } from '@/lib/ics';
import { useProductName } from '@/lib/brandClient';
import { saveFile } from '@/lib/saveFile';

// The calendar (#1110).
//
// It used to be a month grid and nothing else, which on a phone meant 30 cells
// roughly a thumbnail wide each — unreadable, and the reason the agenda view
// exists. Four views now share one data fetch and one event renderer:
//
//   month  — the overview; a tapped day opens its own list underneath
//   week   — seven day columns (a stacked list on a phone)
//   day    — one day, in full
//   agenda — "what's coming up", a flat chronological list. Default on phones.
//
// Only the visible range is fetched, so a recurring project meeting can be
// expanded from its rule for whatever window is on screen instead of being
// materialised into rows in the database.

export type CalendarViewMode = 'month' | 'week' | 'day' | 'agenda';

// `followup` and `trial` (#3778) are the sales calendar's: a record's follow-up
// day and a trial's end day. Both are DAYS, sent as `YYYY-MM-DD` with `allDay`,
// and placed on that day whatever the viewer's zone — never through `new Date()`,
// which would read the bare date as UTC midnight and move it a day west of it.
export type CalendarEventType = 'meeting' | 'series' | 'deadline' | 'logged' | 'group' | 'followup' | 'trial' | 'todo';

interface Ev {
  id: string;
  type: CalendarEventType;
  title: string;
  who: string;
  date: string;
  allDay?: boolean;
  /** A follow-up's own time of day (#3901), "HH:MM" as its owner typed it — a wall time, shown as is. */
  wallTime?: string | null;
  durationMinutes?: number | null;
  overdue?: boolean;
  link?: string | null;
  /** A teammate's item in the sales team view (#3778): the owner's initials, and their name. */
  owner?: string | null;
  ownerName?: string | null;
}

type CalendarDict = ReturnType<typeof useT>['calendar'];
const LEGEND_LABEL: Record<CalendarEventType | 'overdue', (t: { calendar: CalendarDict }) => string> = {
  meeting: (t) => t.calendar.meeting,
  series: (t) => t.calendar.recurring,
  group: (t) => t.calendar.groupSession,
  logged: (t) => t.calendar.logged,
  deadline: (t) => t.calendar.deadline,
  followup: (t) => t.calendar.followUp,
  trial: (t) => t.calendar.trialEnd,
  todo: (t) => t.calendar.todo,
  overdue: (t) => t.calendar.overdue,
};

/** The legend the internship calendars always showed; the sales calendar passes its own. */
const DEFAULT_LEGEND: Array<CalendarEventType | 'overdue'> = ['meeting', 'series', 'group', 'logged', 'deadline', 'todo', 'overdue'];

const VIEWS: CalendarViewMode[] = ['month', 'week', 'day', 'agenda'];
const VIEW_STORAGE_KEY = 'crm.calendar.view';
/** A deadline in the download keeps the half-hour marker the subscription feed gives it. */
const DEADLINE_EVENT_MINUTES = 30;
/** How far ahead the agenda looks. */
const AGENDA_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** The local day an event belongs to: an all-day item IS its day string. */
const eventDayKey = (e: Ev) => (e.allDay ? e.date.slice(0, 10) : dayKey(new Date(e.date)));
/** The local Date of an event's day — for an all-day item, that day's local midnight. */
const eventDay = (e: Ev) => (e.allDay ? new Date(`${e.date.slice(0, 10)}T00:00:00`) : new Date(e.date));
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d: Date, n: number) => {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
};
/** Monday-first week start, matching the grid's weekday header. */
const startOfWeek = (d: Date) => addDays(startOfDay(d), -((d.getDay() + 6) % 7));

const CHIP: Record<Ev['type'], string> = {
  meeting: 'bg-blue-100 text-blue-700',
  series: 'bg-indigo-100 text-indigo-700',
  logged: 'bg-emerald-100 text-emerald-700',
  deadline: 'bg-amber-100 text-amber-700',
  group: 'bg-purple-100 text-purple-700',
  followup: 'bg-orange-100 text-orange-700',
  trial: 'bg-pink-100 text-pink-700',
  todo: 'bg-gray-100 text-gray-700',
};
const DOT: Record<Ev['type'], string> = {
  meeting: 'bg-blue-500',
  series: 'bg-indigo-500',
  logged: 'bg-emerald-500',
  deadline: 'bg-amber-500',
  group: 'bg-purple-500',
  followup: 'bg-orange-500',
  trial: 'bg-pink-500',
  todo: 'bg-gray-500',
};
/** An overdue deadline, follow-up or to-do turns red, everywhere it is drawn. */
const chipClass = (e: Ev) => ((e.type === 'deadline' || e.type === 'followup' || e.type === 'todo') && e.overdue ? 'bg-red-100 text-red-700' : CHIP[e.type]);

function EventIcon({ type }: { type: Ev['type'] }) {
  const cls = 'h-3 w-3 flex-shrink-0';
  if (type === 'deadline') return <Flag className={cls} />;
  if (type === 'logged') return <CheckCircle2 className={cls} />;
  if (type === 'series') return <Repeat className={cls} />;
  if (type === 'group') return <Users className={cls} />;
  if (type === 'followup') return <CalendarClock className={cls} />;
  if (type === 'trial') return <Hourglass className={cls} />;
  if (type === 'todo') return <ListChecks className={cls} />;
  return <Video className={cls} />;
}

/** Whose item it is, on a team calendar: initials, the full name for a screen reader and the tooltip. */
function OwnerBadge({ e }: { e: Ev }) {
  if (!e.owner) return null;
  return (
    <span
      className="inline-flex h-4 min-w-4 flex-shrink-0 items-center justify-center rounded-full bg-gray-100 px-1 text-[9px] font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200"
      title={e.ownerName ?? undefined}
      data-testid="calendar-event-owner"
    >
      <span aria-hidden="true">{e.owner}</span>
      <span className="sr-only">{e.ownerName}</span>
    </span>
  );
}

/**
 * What to put on the chip. A recurring project meeting is one event for the
 * whole team, so it is named by its own title with the project as context — it
 * used to be rendered once per mentee, under the mentee's name (#1110).
 */
const titled = (e: Ev) => e.type === 'series' || e.type === 'group' || e.type === 'todo';
function primaryLabel(e: Ev) {
  return titled(e) ? e.title : e.who;
}
function secondaryLabel(e: Ev) {
  return titled(e) ? e.who : e.title;
}

/**
 * The UID an event carries in a calendar file — the subscription feed's own
 * (`/api/calendar/feed/[token]`), so a downloaded copy and a subscribed one
 * name the same occurrence the same way instead of doubling it: a one-off
 * meeting is its bare row id there, a series occurrence and a deadline are
 * already the shared synthetic id.
 */
function icsUid(e: Ev) {
  return e.type === 'meeting' ? e.id.replace(/^meeting-/, '') : e.id;
}

export function CalendarView({
  initialView,
  emptyText,
  source = '/api/calendar-events',
  defaultView = 'month',
  storageKey = VIEW_STORAGE_KEY,
  refreshKey = 0,
  legend = DEFAULT_LEGEND,
}: {
  /** A fixed view: the reader's saved choice and the phone default are ignored. */
  initialView?: CalendarViewMode;
  emptyText?: string;
  /** Where the events come from (#3778): same `?from&to` contract, same shape. */
  source?: string;
  /** The desktop default when the reader has not picked one (phones still get the agenda). */
  defaultView?: CalendarViewMode;
  /** Where the reader's view choice is remembered, so two calendars do not share it. */
  storageKey?: string;
  /** Bump to refetch the window on screen (a meeting was just created). */
  refreshKey?: number;
  /** The kinds the legend explains. */
  legend?: Array<CalendarEventType | 'overdue'>;
}) {
  const t = useT();
  const locale = useLocale();
  const product = useProductName();
  const [events, setEvents] = useState<Ev[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [view, setView] = useState<CalendarViewMode>(initialView ?? defaultView);
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // A phone gets the agenda unless the reader has picked something else: the
  // month grid is the whole reason this component was unusable on mobile.
  useEffect(() => {
    if (initialView) return;
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem(storageKey);
    } catch {
      // A browser that refuses storage: the calendar opens in its default view.
    }
    if (saved && (VIEWS as string[]).includes(saved)) {
      setView(saved as CalendarViewMode);
      return;
    }
    if (window.matchMedia('(max-width: 767px)').matches) setView('agenda');
  }, [initialView, storageKey]);

  const pickView = (next: CalendarViewMode) => {
    setView(next);
    setSelectedDay(null);
    try {
      window.localStorage.setItem(storageKey, next);
    } catch {
      // Private mode / storage disabled — the view just won't be remembered.
    }
  };

  // The window on screen. Everything else (fetching, bucketing, the header
  // label) is derived from it, so adding a view means adding a case here.
  const range = useMemo(() => {
    if (view === 'day') return { start: startOfDay(cursor), end: addDays(startOfDay(cursor), 1) };
    if (view === 'week') return { start: startOfWeek(cursor), end: addDays(startOfWeek(cursor), 7) };
    if (view === 'agenda') {
      const today = startOfDay(new Date());
      return { start: today, end: addDays(today, AGENDA_DAYS) };
    }
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    return { start: startOfWeek(first), end: addDays(startOfWeek(first), 42) };
  }, [view, cursor]);

  const fetchKey = `${range.start.toISOString()}|${range.end.toISOString()}`;
  useEffect(() => {
    const controller = new AbortController();
    const [from, to] = fetchKey.split('|');

    const load = async () => {
      setLoading(true);
      setLoadError(false);
      const qs = new URLSearchParams({ from, to });
      try {
        const res = await fetch(`${source}?${qs}`, { signal: controller.signal });
        if (!res.ok) throw new Error('Failed to load calendar events');
        const d = await res.json();
        setEvents(d.events ?? []);
        setSettledKey(fetchKey);
      } catch {
        if (!controller.signal.aborted) {
          setLoadError(true);
          setSettledKey(fetchKey);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    load();
    return () => controller.abort();
  }, [fetchKey, retryKey, source, refreshKey]);

  // A range change is pending immediately, before its effect runs. Events from
  // the previous range stay in memory but are not rendered as if they belonged
  // to the new range.
  const requestPending = loading || settledKey !== fetchKey;
  const currentError = !requestPending && loadError;
  const displayedEvents = useMemo(
    () => (!requestPending && !currentError ? events : []),
    [currentError, events, requestPending]
  );
  const retry = useCallback(() => {
    setLoading(true);
    setLoadError(false);
    setRetryKey((key) => key + 1);
  }, []);

  // "Download .ics" (#2005): exactly the events on screen, through the one
  // feed builder in src/lib/ics.ts — no second builder, no export route. Built
  // in the browser from what the caller was already allowed to load, so it can
  // never carry more than the screen does. A logged meeting is in the past and
  // a record, not an appointment, so it stays out of the file.
  const downloadable = useMemo(() => displayedEvents.filter((e) => e.type !== 'logged'), [displayedEvents]);
  const downloadIcs = () => {
    const ics = buildFeedIcs(
      product,
      downloadable.map((e) => {
        const label = secondaryLabel(e) ? `${primaryLabel(e)} · ${secondaryLabel(e)}` : primaryLabel(e);
        const marker = e.type === 'deadline' || e.allDay;
        return {
          uid: icsUid(e),
          title:
            e.type === 'deadline'
              ? `${t.calendar.deadline} · ${e.who}`
              : e.type === 'followup'
                ? `${t.calendar.followUp} · ${e.who}`
                : e.type === 'trial'
                  ? `${t.calendar.trialEnd} · ${e.who}`
                  : label,
          // An all-day entry with a time (a follow-up "at 14:30") is on the reader's clock.
          start: e.allDay && e.wallTime ? new Date(`${e.date.slice(0, 10)}T${e.wallTime}:00`) : eventDay(e),
          day: e.allDay && !e.wallTime ? e.date.slice(0, 10) : undefined,
          durationMinutes: marker ? DEADLINE_EVENT_MINUTES : e.durationMinutes ?? null,
        };
      })
    );
    saveFile(new Blob([ics], { type: 'text/calendar;charset=utf-8' }), feedFilename(product).replace(/\.ics$/, `-${dayKey(range.start)}.ics`));
  };

  const byDay = useMemo(() => {
    const map: Record<string, Ev[]> = {};
    for (const e of displayedEvents) (map[eventDayKey(e)] ||= []).push(e);
    for (const list of Object.values(map)) list.sort((a, b) => a.date.localeCompare(b.date));
    return map;
  }, [displayedEvents]);

  // `h23` — the app writes times as "18:30" throughout (the recurring rule, the
  // time inputs); a 12-hour calendar next to a 24-hour form reads as a bug.
  const clock = (iso: string) =>
    new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  // A day-long item (a follow-up, a trial end) has no time of its own — unless
  // the follow-up was given one (#3901), which is shown as typed.
  const time = (e: Ev) => (e.allDay ? e.wallTime || t.calendar.allDay : clock(e.date));
  // The context line of the sales kinds: the follow-up's own step, or what the day is.
  const detail = (e: Ev) =>
    e.type === 'followup' ? e.title || t.calendar.followUp : e.type === 'trial' ? t.calendar.trialEnd : secondaryLabel(e) || (e.type === 'todo' ? t.calendar.todo : '');
  const dayLong = (d: Date) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  // What a month-grid cell is called by assistive tech (#2153): the full date,
  // year included, so "17" becomes "Thursday, 17 September 2026" and a day from
  // the neighbouring month is no longer indistinguishable from this month's.
  const dayFull = (d: Date) =>
    new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);

  const todayKey = dayKey(new Date());
  const step = (dir: 1 | -1) => {
    if (view === 'day') setCursor(addDays(cursor, dir));
    else if (view === 'week') setCursor(addDays(cursor, 7 * dir));
    else setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
    setSelectedDay(null);
  };

  const heading = useMemo(() => {
    if (view === 'agenda') return t.calendar.views.agenda;
    if (view === 'day') return dayLong(cursor);
    if (view === 'week') {
      const s = startOfWeek(cursor);
      const e = addDays(s, 6);
      const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
      return `${fmt.format(s)} – ${fmt.format(e)}`;
    }
    return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(cursor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, cursor, locale, t]);

  // --- shared pieces -------------------------------------------------------

  const Chip = ({ e, withTime = false }: { e: Ev; withTime?: boolean }) => {
    const cls = chipClass(e);
    const inner = (
      <span className="flex items-center gap-1 truncate">
        <EventIcon type={e.type} />
        <OwnerBadge e={e} />
        {withTime && (!e.allDay || e.wallTime) && <span className="tabular-nums opacity-70">{time(e)}</span>}
        <span className="truncate">{primaryLabel(e)}</span>
      </span>
    );
    return (
      <div title={[detail(e), e.who].filter(Boolean).join(' · ')} className={`rounded text-[10px] leading-4 ${e.link ? '' : 'px-1 py-1 '}${cls}`}>
        {e.link ? (
          <a className="block px-1 py-1" href={e.link} target={e.link.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">
            {inner}
          </a>
        ) : (
          inner
        )}
      </div>
    );
  };

  // The full-width row used by day/week/agenda and the month's selected-day
  // panel: a real touch target, with the time and both labels spelled out.
  // `compact` is the week column, ~130px wide on a laptop — there the round
  // badge eats a fifth of the line, so it becomes a colour bar and the time
  // moves onto its own line to leave the title the full width.
  const Row = ({ e, compact = false }: { e: Ev; compact?: boolean }) => {
    const cls = chipClass(e);
    const full = (
      <div className="flex items-start gap-2">
        <span className={`mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full ${cls}`}>
          <EventIcon type={e.type} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 truncate text-sm font-medium text-gray-800 dark:text-gray-200">
            <OwnerBadge e={e} />
            <span className="truncate">{primaryLabel(e)}</span>
          </span>
          <span className="block truncate text-xs text-gray-500">
            <span className="tabular-nums">{time(e)}</span>
            {detail(e) ? ` · ${detail(e)}` : ''}
            {e.overdue && e.type === 'followup' ? ` · ${t.calendar.overdue}` : ''}
            {e.type === 'series' ? ` · ${t.calendar.recurring}` : ''}
          </span>
        </span>
      </div>
    );
    const tight = (
      <div className={`rounded px-1.5 py-1 ${cls}`}>
        <span className="flex items-center gap-1 text-[10px] tabular-nums opacity-80">
          <EventIcon type={e.type} />
          <OwnerBadge e={e} />
          {time(e)}
        </span>
        <span className="mt-0.5 block break-words text-[11px] font-medium leading-tight">{primaryLabel(e)}</span>
      </div>
    );
    // `compact` asks for the tight form *where the column is narrow*: the week's
    // seven columns are ~130px on a laptop but full width once they stack on a
    // phone, so the switch is a breakpoint, not a prop.
    const body = compact ? (
      <>
        <div className="md:hidden">{full}</div>
        <div className="hidden md:block">{tight}</div>
      </>
    ) : (
      full
    );
    return (
      <li data-testid={`calendar-event-${e.id}`} className="rounded-lg px-1 py-1.5 hover:bg-gray-50 dark:hover:bg-gray-800/60">
        {e.link ? (
          <a href={e.link} target={e.link.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="block">
            {body}
          </a>
        ) : (
          body
        )}
      </li>
    );
  };

  const DaySection = ({ d, compact = false }: { d: Date; compact?: boolean }) => {
    const k = dayKey(d);
    const evs = byDay[k] ?? [];
    return (
      <div
        data-testid={`calendar-day-${k}`}
        className={`rounded-xl border p-2 ${k === todayKey ? 'border-blue-300 bg-blue-50/40 dark:bg-blue-950/20' : 'border-gray-100 dark:border-gray-800'}`}
      >
        <div className="mb-1 flex items-baseline gap-2">
          <span className="text-xs font-semibold text-gray-700 dark:text-gray-300">
            {new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(d)}
          </span>
          <span className="text-xs text-gray-400">{d.getDate()}</span>
        </div>
        {evs.length === 0 ? (
          requestPending || currentError ? null : (
            <p className={`text-xs text-gray-400 ${compact ? '' : 'py-1'}`}>{t.calendar.nothingScheduled}</p>
          )
        ) : (
          <ul className="space-y-0.5">
            {evs.map((e) => (
              <Row key={e.id} e={e} compact={compact} />
            ))}
          </ul>
        )}
      </div>
    );
  };

  // --- views ---------------------------------------------------------------

  const monthCells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const gridStart = startOfWeek(first);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursor]);

  const monthView = (
    <>
      <div className="grid grid-cols-7 gap-px text-xs" data-testid="calendar-month-grid">
        {(t.calendar.weekdays as string[]).map((w) => (
          <div key={w} className="pb-1 text-center font-medium text-gray-500">
            {w}
          </div>
        ))}
        {monthCells.map((d) => {
          const k = dayKey(d);
          const evs = byDay[k] ?? [];
          const outside = d.getMonth() !== cursor.getMonth();
          const selected = selectedDay === k;
          return (
            <div
              key={k}
              className={`relative min-h-[54px] rounded-lg border p-1 text-left align-top sm:min-h-[68px] ${
                selected
                  ? 'border-blue-400 ring-1 ring-blue-300'
                  : k === todayKey
                    ? 'border-blue-300 bg-blue-50/40 dark:bg-blue-950/20'
                    : outside
                      ? 'border-gray-100 bg-gray-50 dark:border-gray-800 dark:bg-gray-800/50'
                      : 'border-gray-100 dark:border-gray-800'
              }`}
            >
              {/* The day toggle covers the whole cell but is a SIBLING of the event
                  links, not their parent: a link inside a button is not reachable
                  as a link for a screen reader, and its click also toggled the day. */}
              <button
                type="button"
                onClick={() => setSelectedDay(selected ? null : k)}
                // A toggle: it opens and closes the selected-day panel below (#2153).
                aria-pressed={selected}
                data-testid={`calendar-cell-${k}`}
                className="absolute inset-0 rounded-lg"
              >
                {/* The accessible name (#2153): the full date, then what is on it.
                    The bare visible number is hidden from screen readers. */}
                <span className="sr-only" data-testid="calendar-cell-date">{dayFull(d)}</span>
                {evs.length > 0 && (
                  <span className="sr-only">
                    {` · ${t.calendar.eventCount.replace('{n}', String(evs.length))}: ${evs.slice(0, 3).map(primaryLabel).join(', ')}`}
                  </span>
                )}
              </button>
              <div className="pointer-events-none relative">
                <div
                  aria-hidden="true"
                  className={`mb-0.5 text-[11px] ${outside ? 'text-gray-500 dark:text-gray-300' : 'text-gray-600 dark:text-gray-300'}`}
                  data-testid="calendar-day-number"
                  data-outside-month={outside ? 'true' : 'false'}
                >
                  {d.getDate()}
                </div>
                {/* Phones get dots — three chips in a 45px-wide cell is noise. */}
                <div className="flex flex-wrap gap-0.5 sm:hidden" aria-hidden="true">
                  {evs.slice(0, 4).map((e) => (
                    <span key={e.id} className={`h-1.5 w-1.5 rounded-full ${DOT[e.type]}`} />
                  ))}
                </div>
                <div className="hidden space-y-0.5 sm:block [&_a]:pointer-events-auto">
                  {evs.slice(0, 3).map((e) => (
                    <Chip key={e.id} e={e} />
                  ))}
                  {evs.length > 3 && (
                    <div className="px-1 text-[10px] text-gray-400">
                      {t.calendar.moreEvents.replace('{n}', String(evs.length - 3))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* The tapped day, in full — this is how a phone reads the month grid. */}
      {selectedDay && (
        <div className="mt-3" data-testid="calendar-selected-day">
          <h3 className="mb-1 text-sm font-semibold text-gray-800 dark:text-gray-200">
            {dayLong(new Date(`${selectedDay}T00:00:00`))}
          </h3>
          {(byDay[selectedDay] ?? []).length === 0 ? (
            requestPending || currentError ? null : (
              <p className="text-sm text-gray-400">{t.calendar.nothingScheduled}</p>
            )
          ) : (
            <ul className="space-y-0.5">
              {(byDay[selectedDay] ?? []).map((e) => (
                <Row key={e.id} e={e} />
              ))}
            </ul>
          )}
        </div>
      )}
    </>
  );

  const weekView = (
    <div className="grid grid-cols-1 gap-2 md:grid-cols-7" data-testid="calendar-week">
      {Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(cursor), i)).map((d) => (
        <DaySection key={dayKey(d)} d={d} compact />
      ))}
    </div>
  );

  const dayView = (
    <div data-testid="calendar-day">
      <DaySection d={startOfDay(cursor)} />
    </div>
  );

  const agendaGroups = useMemo(() => {
    const now = Date.now();
    const upcoming = displayedEvents.filter((e) => eventDay(e).getTime() >= now - DAY_MS);
    const groups: { key: string; date: Date; items: Ev[] }[] = [];
    for (const e of upcoming) {
      const d = eventDay(e);
      const k = eventDayKey(e);
      const last = groups[groups.length - 1];
      if (last && last.key === k) last.items.push(e);
      else groups.push({ key: k, date: d, items: [e] });
    }
    return groups;
  }, [displayedEvents]);

  const agendaView = (
    <div data-testid="calendar-agenda">
      {agendaGroups.length === 0 ? (
        requestPending || currentError ? null : (
          <p className="py-6 text-center text-sm text-gray-400">{t.calendar.agendaEmpty}</p>
        )
      ) : (
        <ul className="space-y-3">
          {agendaGroups.map((g) => (
            <li key={g.key}>
              <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
                {g.key === todayKey ? t.calendar.today : dayLong(g.date)}
              </h3>
              <ul className="space-y-0.5">
                {g.items.map((e) => (
                  <Row key={e.id} e={e} />
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <Card id="calendar-print">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-base font-semibold capitalize text-gray-900 dark:text-gray-100 sm:text-lg">{heading}</h2>
        <div className="no-print flex items-center gap-1">
          <button
            type="button"
            onClick={downloadIcs}
            disabled={requestPending || currentError || downloadable.length === 0}
            data-testid="calendar-download-ics"
            title={t.calendar.downloadIcsHint}
            className="flex items-center gap-1 rounded px-2 py-1 text-sm text-gray-600 hover:bg-gray-100 disabled:opacity-40 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">{t.calendar.downloadIcs}</span>
            <span className="sr-only sm:hidden">{t.calendar.downloadIcs}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            data-testid="calendar-print"
            className="flex items-center gap-1 rounded px-2 py-1 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
          >
            <Printer className="h-4 w-4" />
            <span className="hidden sm:inline">{t.calendar.print}</span>
            <span className="sr-only sm:hidden">{t.calendar.print}</span>
          </button>
          {view !== 'agenda' && (
            <>
              <button onClick={() => step(-1)} aria-label={t.calendar.previous} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-gray-100 dark:hover:bg-gray-800">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  setCursor(startOfDay(new Date()));
                  setSelectedDay(null);
                }}
                className="min-h-11 rounded px-2 text-sm text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
              >
                {t.calendar.today}
              </button>
              <button onClick={() => step(1)} aria-label={t.calendar.next} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-gray-100 dark:hover:bg-gray-800">
                <ChevronRight className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* View switcher — a segmented control that survives a 320px screen.
          WCAG 1.4.10: the four labels do not fit on one line at 320px once
          translated ("Monat/Woche/Tag/Demnächst", "Aylık/Haftalık/Günlük/
          Yaklaşan"), and the strip used to answer that with `overflow-x-auto` —
          i.e. sideways scrolling inside a control that has no reason to need it.
          `flex-wrap` lets it fall onto a second row instead; `flex-1` still
          spreads the tabs across the full width on every row, so the control
          looks unchanged from `sm:` upwards.
          A group of toggle buttons, not a tablist (#2153): it used to claim the
          tab pattern without its arrow keys, tabpanel or aria-controls, so a
          screen reader announced "tab, 1 of 4" and the arrows did nothing. */}
      <div
        className="no-print mb-3 flex flex-wrap gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800"
        role="group"
        aria-label={t.calendar.viewSwitcher}
        data-testid="calendar-view-switcher"
      >
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => pickView(v)}
            data-testid={`calendar-view-${v}`}
            className={`min-h-11 flex-1 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
              view === v
                ? 'bg-white text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100'
                : 'text-gray-700 hover:text-gray-900'
            }`}
          >
            {t.calendar.views[v]}
          </button>
        ))}
      </div>

      <div className="relative min-h-40">
        {view === 'month' && monthView}
        {view === 'week' && weekView}
        {view === 'day' && dayView}
        {view === 'agenda' && agendaView}

        {/* Deliberately not <AsyncSection> (#1450): that component REPLACES its
            children, and the calendar must keep its grid and navigation under
            the loading/error state (an overlay), so paging a month does not
            collapse the layout. It keeps the same contract by hand: loading
            wins, and the empty line below shows only when neither is up. */}
        {requestPending && (
          <div
            data-testid="calendar-loading"
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-10 rounded-lg bg-white/90 p-4 dark:bg-gray-900/90"
          >
            <span className="sr-only">{t.common.loading}</span>
            <SkeletonRows rows={3} />
          </div>
        )}

        {currentError && (
          <div
            data-testid="calendar-load-error"
            role="alert"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-lg bg-white/95 p-6 text-center dark:bg-gray-900/95"
          >
            <p className="text-sm text-red-500">{t.calendar.loadError}</p>
            <Button data-testid="calendar-retry" variant="outline" size="sm" onClick={retry}>
              {t.errorBoundary.retry}
            </Button>
          </div>
        )}
      </div>

      {!requestPending && !currentError && events.length === 0 && view !== 'agenda' && (
        <p className="mt-4 text-center text-sm text-gray-400">{emptyText ?? t.calendar.empty}</p>
      )}

      <ul className="no-print mt-4 flex flex-wrap gap-3 text-xs text-gray-500" data-testid="calendar-legend">
        {legend.map((k) => (
          <li key={k} className="flex items-center gap-1">
            <span aria-hidden="true" className={`inline-block h-3 w-3 rounded ${k === 'overdue' ? 'bg-red-100' : CHIP[k].split(' ')[0]}`} />
            {LEGEND_LABEL[k](t)}
          </li>
        ))}
      </ul>
    </Card>
  );
}
