'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { openFloatingWindow, type FloatingWindow } from '@/lib/floatingWindow';

// Notes taken during a meeting, in a window that stays on top of everything
// (#1057). The window is a real DOM rendered through a React portal, so this is
// ordinary UI code — only its host document differs.

const AUTOSAVE_MS = 2000;
const MAX_LENGTH = 5000;
// Belt and braces: whatever is typed also lands in localStorage on every
// keystroke, so a failed request, a closed tab or a crashed window can't take
// the notes with it.
const DRAFT_KEY = 'floating-note-draft';

interface OpenOptions {
  meetingId?: string;
  title?: string;
}

interface NotesApi {
  /**
   * MUST be called from a live user gesture and NOT awaited behind anything
   * else — see openFloatingWindow. Returns whether a window actually opened.
   */
  open: (opts: OpenOptions) => Promise<boolean>;
  /**
   * Fill in the meeting once it exists. Starting a call opens the window in the
   * same click (the gesture can't wait for the API round trip), so the room's
   * id arrives a moment later (#1058).
   */
  attach: (opts: OpenOptions) => void;
  close: () => void;
}

const NotesContext = createContext<NotesApi | null>(null);

export function useFloatingNotes() {
  const api = useContext(NotesContext);
  if (!api) throw new Error('useFloatingNotes must be used inside FloatingNotesProvider');
  return api;
}

// Per-device preference (like the composer's enter-to-send): should starting a
// meeting also open the notes window? Default on; once turned off, it stays off.
const AUTO_OPEN_KEY = 'meeting-notes-auto-open';

export function meetingNotesAutoOpen(): boolean {
  try {
    return localStorage.getItem(AUTO_OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setMeetingNotesAutoOpen(on: boolean) {
  try {
    localStorage.setItem(AUTO_OPEN_KEY, on ? '1' : '0');
  } catch {
    /* storage disabled */
  }
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export function FloatingNotesProvider({ children }: { children: React.ReactNode }) {
  const [floating, setFloating] = useState<FloatingWindow | null>(null);
  const [context, setContext] = useState<OpenOptions>({});
  const [blocked, setBlocked] = useState(false);

  const close = useCallback(() => {
    setFloating((current) => {
      try {
        current?.win.close();
      } catch {
        /* already closed */
      }
      return null;
    });
  }, []);

  const open = useCallback(async (opts: OpenOptions) => {
    setBlocked(false);
    // No await before this call — see openFloatingWindow's contract: the user
    // gesture must still be live.
    const win = await openFloatingWindow({ title: opts.title });
    if (!win) {
      setBlocked(true);
      return false;
    }
    setContext(opts);
    setFloating(win);
    // The opener owns this window; if it goes away on its own (the user closed
    // it, or the opener tab navigated), drop our reference.
    win.win.addEventListener('pagehide', () => setFloating(null), { once: true });
    return true;
  }, []);

  // Late-binding the meeting: the window is opened by the click, the room comes
  // back from the server a moment later.
  const attach = useCallback((opts: OpenOptions) => {
    setContext((prev) => ({ ...prev, ...opts }));
  }, []);

  const api = useMemo(() => ({ open, attach, close }), [open, attach, close]);

  // Closing the opener must not leave an orphan window floating over the desktop.
  useEffect(() => {
    if (!floating) return;
    const onUnload = () => {
      try {
        floating.win.close();
      } catch {
        /* nothing to do */
      }
    };
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, [floating]);

  return (
    <NotesContext.Provider value={api}>
      {children}
      {blocked && <PopupBlockedNotice onDismiss={() => setBlocked(false)} />}
      {floating &&
        createPortal(
          <NotesWindowBody
            kind={floating.kind}
            win={floating.win}
            meetingId={context.meetingId}
            title={context.title}
            onClose={close}
          />,
          floating.mount
        )}
    </NotesContext.Provider>
  );
}

function PopupBlockedNotice({ onDismiss }: { onDismiss: () => void }) {
  const t = useT();
  return (
    <div
      role="alert"
      data-testid="floating-notes-blocked"
      className="fixed bottom-4 left-4 z-[200] max-w-sm rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-lg dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <p>{t.meetingRoom.notesWindow.blocked}</p>
      <button type="button" onClick={onDismiss} className="mt-1 font-medium underline">
        {t.meetingRoom.notesWindow.close}
      </button>
    </div>
  );
}

function NotesWindowBody({
  kind,
  win,
  meetingId,
  title,
  onClose,
}: {
  kind: 'pip' | 'popup';
  // The floating window itself. This component's code runs in the *opener's* JS
  // context — a portal moves DOM, not execution — so a bare `window` here is the
  // opener, and unload listeners have to be attached to this one explicitly.
  win: Window;
  meetingId?: string;
  title?: string;
  onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [state, setState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  // The note row is created on first save and updated after that, so a session
  // of typing is one note rather than a dozen fragments.
  const noteIdRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef('');
  // What the server has, and whether a save is on its way. Saves run one after
  // another: a second one started before the first had answered did not know the
  // note's id yet and wrote the same meeting's notes a second time.
  const stored = useRef('');
  const saving = useRef(false);
  const saveAgain = useRef(false);
  const meetingRef = useRef(meetingId);

  // Recover anything a previous window left behind before it could save.
  useEffect(() => {
    try {
      const draft = localStorage.getItem(DRAFT_KEY);
      if (draft) {
        setText(draft);
        latest.current = draft;
      }
    } catch {
      /* storage disabled */
    }
  }, []);

  const saveOnce = useCallback(async () => {
    const body = latest.current.trim();
    if (!body) return;
    const payload = JSON.stringify({ body, category: 'MEETING', ...(meetingRef.current ? { meetingId: meetingRef.current } : {}) });
    if (payload === stored.current) return;
    setState('saving');
    try {
      const res = await fetch(noteIdRef.current ? `/api/notes/${noteIdRef.current}` : '/api/notes', {
        method: noteIdRef.current ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        // The last save is often made while the window is closing.
        keepalive: true,
      });
      if (!res.ok) {
        setState('error');
        return;
      }
      const data = await res.json();
      if (data?.note?.id) noteIdRef.current = data.note.id;
      stored.current = payload;
      setState('saved');
      // Read as a distance ("1 dk. önce"), the clock time on hover: this is
      // "saved a moment ago", not an appointment.
      setSavedAt(new Date());
      // Only now is it safe to drop the local copy, and only when nothing was
      // typed meanwhile: that newer text is in no other place yet.
      try {
        if (latest.current.trim() === body) localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* storage disabled */
      }
    } catch {
      setState('error');
    }
  }, []);

  const save = useCallback(async () => {
    if (saving.current) {
      saveAgain.current = true;
      return;
    }
    saving.current = true;
    try {
      do {
        saveAgain.current = false;
        await saveOnce();
      } while (saveAgain.current);
    } finally {
      saving.current = false;
    }
  }, [saveOnce]);

  // The meeting is known a moment after the window opened (#1058): a note that
  // is already stored gets it now, not with the next keystroke.
  useEffect(() => {
    meetingRef.current = meetingId;
    if (noteIdRef.current) void save();
  }, [meetingId, save]);

  const onChange = (value: string) => {
    setText(value);
    latest.current = value;
    try {
      localStorage.setItem(DRAFT_KEY, value);
    } catch {
      /* storage disabled */
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => void save(), AUTOSAVE_MS);
  };

  // Last write wins on the way out: a debounce timer that never fired would
  // otherwise lose the final sentence — the one people actually care about.
  useEffect(() => {
    const flush = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      void save();
    };
    // Both windows: the floating one closing, and the opener going away (which
    // takes the floating one with it).
    win.addEventListener('pagehide', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      win.removeEventListener('pagehide', flush);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [save, win]);

  const remaining = MAX_LENGTH - text.length;

  return (
    <div className="flex h-screen flex-col bg-white p-3 text-gray-900 dark:bg-gray-900 dark:text-gray-100">
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold" title={title}>
            {title || t.meetingRoom.notesWindow.title}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {state === 'saving' && t.meetingRoom.notesWindow.saving}
            {state === 'saved' && savedAt && (
              <>
                {t.meetingRoom.notesWindow.saved} · <RelativeTime date={savedAt} />
              </>
            )}
            {state === 'error' && (
              <span className="text-red-600 dark:text-red-400">{t.meetingRoom.notesWindow.saveFailed}</span>
            )}
            {state === 'idle' && t.meetingRoom.notesWindow.hint}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-auto rounded px-2 py-1 text-xs text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800"
        >
          {t.meetingRoom.notesWindow.close}
        </button>
      </div>

      {kind === 'popup' && (
        <p
          data-testid="floating-notes-popup-warning"
          className="mb-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-100"
        >
          {t.meetingRoom.notesWindow.notOnTop}
        </p>
      )}

      <textarea
        data-testid="floating-notes-textarea"
        autoFocus
        value={text}
        maxLength={MAX_LENGTH}
        onChange={(e) => onChange(e.target.value)}
        aria-label={t.meetingRoom.notesWindow.placeholder}
        placeholder={t.meetingRoom.notesWindow.placeholder}
        className="min-h-0 flex-1 resize-none rounded-lg border border-gray-300 bg-white p-2 text-sm text-gray-900 outline-none focus:border-blue-500 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100"
      />

      <div className="mt-1.5 flex items-center gap-2 text-xs text-gray-400">
        {/* Silently refusing further keystrokes at the cap would read as a
            broken keyboard, so warn while there is still room to react. */}
        {remaining < 500 && <span className={remaining < 100 ? 'text-amber-600' : ''}>{remaining}</span>}
        <button
          type="button"
          onClick={() => void save()}
          className="ml-auto rounded px-2 py-1 font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950"
        >
          {t.meetingRoom.notesWindow.saveNow}
        </button>
      </div>
    </div>
  );
}
