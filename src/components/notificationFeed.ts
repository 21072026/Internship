'use client';

// The notification bell's data, ONE copy per tab (#3573).
//
// ResponsiveShell renders a <NotificationBell> twice — in the mobile top bar
// and in the desktop strip; CSS hides one — and each bell fetched on mount,
// polled every 60 s and re-fetched on every realtime signal. Every page load
// paid /api/notifications twice, and a new row raised its browser
// notification twice. The fetching now lives here: the first mounted bell
// starts the feed, every bell renders the same snapshot, the last one to
// unmount stops it, and concurrent loads share one request.

import { useEffect, useSyncExternalStore } from 'react';
import { subscribeRealtimeClient } from '@/lib/realtimeClient';

export interface FeedNote {
  id: string;
  type: string;
  text?: string | null;
  params?: unknown;
  link?: string | null;
  read: boolean;
  createdAt: string;
  /** The sentence, rendered on the server (#4116) — present once a sentence was asked for. */
  display?: string;
}

export interface FeedSnapshot {
  items: FeedNote[];
  unread: number;
}

type NewNoteHandler = (note: FeedNote) => void;

const EMPTY: FeedSnapshot = { items: [], unread: 0 };
const POLL_MS = 60_000;

let snapshot: FeedSnapshot = EMPTY;
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
// Something changed while a load was in the air: its answer may predate the
// change, so one more load follows it.
let stale = false;
let users = 0;
let stop: (() => void) | null = null;
// Ids already accounted for, so a browser notification fires once per new
// row. null until the first load sets the baseline: the unread rows that were
// already there must not raise a burst of popups.
let seenIds: Set<string> | null = null;
let onNewNote: NewNoteHandler | null = null;
// When the last load STARTED. A `tick` (the realtime client's "maybe something
// changed": window focus, a polling round, the tab coming back) inside this
// window is answered by the load that just ran — the window regaining focus
// right after a page load used to fetch the bell a second time.
let lastLoadAt = 0;
const TICK_COALESCE_MS = 10_000;

function publish(next: FeedSnapshot) {
  snapshot = next;
  for (const l of listeners) l();
}

// Bells that are open (#4116): while one is, every load asks for the sentences.
let openBells = 0;

const needsDisplay = (n: FeedNote) => n.display === undefined && !n.text;

async function fetchFeed(display: boolean): Promise<{ items: FeedNote[]; unread: number } | null> {
  // `view=bell`: the rows and the unread count only, no total, no type list
  // (the native app and /notifications keep the default shape). `display=1`
  // adds the server-rendered sentence — the web dictionary no longer carries
  // the event templates into every page (#4116), so it is asked for only when
  // someone is about to read it.
  const res = await fetch(display ? '/api/notifications?view=bell&display=1' : '/api/notifications?view=bell');
  if (!res.ok) return null;
  const d = await res.json();
  return { items: d.items ?? [], unread: d.unread ?? 0 };
}

/** Load the bell's rows once, however many callers ask at the same time. */
export function loadFeed(opts: { display?: boolean } = {}): Promise<void> {
  if (inflight) {
    // A sentence was asked for while a plain load runs: chain one more load
    // after it rather than lose the request.
    if (!opts.display) return inflight;
    return inflight.then(() => (snapshot.items.some(needsDisplay) ? loadFeed(opts) : undefined));
  }
  lastLoadAt = Date.now();
  inflight = (async () => {
    try {
      const display = !!opts.display || openBells > 0;
      let got = await fetchFeed(display);
      if (!got) return;
      // Sentences already fetched stay with their rows across the cheap polls.
      const known = new Map(snapshot.items.filter((n) => n.display !== undefined).map((n) => [n.id, n.display]));
      const fresh = seenIds === null ? [] : got.items.filter((n) => !seenIds!.has(n.id) && !n.read);
      // A new unread row raises a browser notification, which needs its sentence.
      if (!display && fresh.some(needsDisplay)) got = (await fetchFeed(true)) ?? got;
      const items = got.items.map((n) => (n.display === undefined && known.has(n.id) ? { ...n, display: known.get(n.id) } : n));
      if (seenIds === null) {
        seenIds = new Set(items.map((n) => n.id));
      } else {
        for (const n of items) {
          if (seenIds.has(n.id)) continue;
          seenIds.add(n.id);
          if (!n.read) onNewNote?.(n);
        }
      }
      publish({ items, unread: got.unread });
    } catch {
      /* a failed poll keeps the last snapshot; the next one retries */
    } finally {
      inflight = null;
      if (stale && users > 0) {
        stale = false;
        void loadFeed();
      }
    }
  })();
  return inflight;
}

/** The rows are known to have changed: load them, after the current load if one runs. */
function reloadFeed() {
  if (inflight) stale = true;
  else void loadFeed();
}

/**
 * A bell is about to show its rows (opened, hovered or focused): make sure
 * every row has its sentence, and keep asking for them while it stays open.
 * Returns the close function for an open bell; a hover passes `hold: false`.
 */
export function wantDisplay(hold = true): () => void {
  if (hold) openBells += 1;
  // An empty snapshot is asked too: a bell can open before the first load
  // lands (and `next dev` can re-evaluate this module under a mounted bell).
  if (snapshot.items.length === 0 || snapshot.items.some(needsDisplay)) void loadFeed({ display: true });
  let released = !hold;
  return () => {
    if (released) return;
    released = true;
    openBells = Math.max(0, openBells - 1);
  };
}

/**
 * The bell was opened: everything up to its newest row has been seen. The badge
 * clears at once; if the server does not take it, the next load brings the
 * count back, because the rows are still unread.
 */
export async function markSeen(): Promise<void> {
  const before = snapshot.items[0]?.createdAt;
  if (!before) return;
  publish({ unread: 0, items: snapshot.items.map((n) => ({ ...n, read: true })) });
  try {
    await fetch('/api/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ before }),
    });
  } catch {
    /* offline: the reload below, or the next poll, shows the truth */
  }
  reloadFeed();
}

function start() {
  void loadFeed();
  // Kept as a backstop under the live stream (#1464): the stream carries the
  // unread *count*, but the dropdown's rows are fetched, and a run of the
  // hourly crons can create rows with nobody publishing.
  const id = setInterval(() => void loadFeed(), POLL_MS);
  // A new row arrived, or the viewer read a thread and its message.* rows were
  // retired with it (#1464) — either way the bell's contents just changed.
  // A `tick` is only a "maybe": it is coalesced with a load that just ran.
  const unsubscribe = subscribeRealtimeClient((signal) => {
    if (signal.type === 'notification' || signal.type === 'read') reloadFeed();
    else if (signal.type === 'tick' && Date.now() - lastLoadAt >= TICK_COALESCE_MS) void loadFeed();
  });
  return () => {
    clearInterval(id);
    unsubscribe();
  };
}

/**
 * The shared feed. `active` is false until the session is authenticated, so a
 * signed-out bell starts nothing. `onNew` is called once per new unread row,
 * whichever bell registered last — every bell passes the same handler.
 */
export function useNotificationFeed(active: boolean, onNew: NewNoteHandler): FeedSnapshot {
  useEffect(() => {
    onNewNote = onNew;
  }, [onNew]);

  useEffect(() => {
    if (!active) return;
    users += 1;
    if (users === 1) stop = start();
    return () => {
      users -= 1;
      if (users === 0) {
        stop?.();
        stop = null;
        // Signed out (or every bell unmounted): forget the rows and the
        // baseline, so the next person to sign in on this tab never sees the
        // previous one's notifications, not even for a frame.
        resetFeedForTests();
        publish(EMPTY);
      }
    };
  }, [active]);

  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => snapshot,
    () => EMPTY,
  );
}

/** Forget everything (the last bell stopped, or a test). */
export function resetFeedForTests() {
  snapshot = EMPTY;
  seenIds = null;
  inflight = null;
  stale = false;
  lastLoadAt = 0;
  openBells = 0;
}
