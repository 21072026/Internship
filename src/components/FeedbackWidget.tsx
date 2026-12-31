'use client';

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { MessageSquareWarning, Star, X, Camera, Paperclip, Square } from 'lucide-react';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { PendingAttachmentList } from '@/components/MessageThread';
import { snapshotFeedbackContext } from '@/lib/feedbackCollector';
import { captureViewport, FEEDBACK_UI_ATTR } from '@/lib/feedbackScreenshot';
import { getFeedbackSlot, subscribeFeedbackSlot } from '@/lib/feedbackSlot';
import { FEEDBACK_DESCRIPTION_MAX } from '@/lib/feedbackContext';
import {
  freezeRollingWindow,
  manualElapsedMs,
  packReplay,
  startFeedbackRecorder,
  startManualRecording,
  stopFeedbackRecorder,
  stopManualRecording,
} from '@/lib/feedbackRecorder';
import {
  FEEDBACK_REPLAY_MAX_BYTES,
  formatReplayDuration,
  formatReplaySize,
  type ReplayConfig,
} from '@/lib/feedbackReplayRule';
import { FeedbackReplaySection, type FrozenReplay } from '@/components/FeedbackReplaySection';
import { useLocale } from '@/i18n/client';
import {
  SUPPORT_ATTACHMENT_ACCEPT,
  appendSupportAttachments,
  type PendingSupportAttachment,
} from '@/lib/supportAttachments';

// The floating "Report a problem" button (#3130), on every signed-in screen.
// Opening it takes the screenshot first — before the panel renders, so the
// panel is never in the picture — which makes a report two clicks plus the
// two required answers: open, describe, choose contact, Send. Nothing leaves
// the tab before Send (docs/feedback-reports.md).
//
// With replay on (#3131) the panel can also START a recording: it closes,
// a red "Recording 1:23 · Stop" pill replaces the button, and Stop reopens
// the panel — description kept, a fresh screenshot of where it ended — with
// that recording attached and previewable.

type Shot = { blob: Blob; url: string };

// The person's own last answer to "may we contact you?" (#4001), kept in this
// browser per account. Never a default of ours: a pre-ticked "yes" is not a
// consent, so the first form starts empty; afterwards it starts with what this
// person chose last time. Storage that cannot be read is simply no memory.
// Joined, so the key is not mistaken for a read of the `contact` dictionary (scripts/i18n-scopes.mjs).
const CONTACT_KEY = (userId: string) => ['feedback', 'contact', userId].join('.');

function rememberedContact(userId: string | undefined): '' | 'true' | 'false' {
  if (!userId) return '';
  try {
    const v = window.localStorage.getItem(CONTACT_KEY(userId));
    return v === 'true' || v === 'false' ? v : '';
  } catch {
    return '';
  }
}

function rememberContact(userId: string | undefined, value: 'true' | 'false') {
  if (!userId) return;
  try {
    window.localStorage.setItem(CONTACT_KEY(userId), value);
  } catch {
    // Private window or blocked storage: nothing to remember, nothing broken.
  }
}

export function FeedbackWidget({ replay }: { replay?: ReplayConfig }) {
  const { status, data: session } = useSession();
  const userId = session?.user?.id;
  const t = useT();
  const f = t.feedback;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<'BUG' | 'FEEDBACK'>('BUG');
  const [rating, setRating] = useState<number | null>(null);
  const [description, setDescription] = useState('');
  const [contact, setContact] = useState<'' | 'true' | 'false'>('');
  const [shot, setShot] = useState<Shot | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState(false);
  const [files, setFiles] = useState<PendingSupportAttachment[]>([]);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [attachReplay, setAttachReplay] = useState(true);
  const [frozen, setFrozen] = useState<FrozenReplay | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [replayNotice, setReplayNotice] = useState('');
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [packing, setPacking] = useState(false);
  const locale = useLocale();
  const replayOn = !!replay?.enabled;
  const ids = useId();

  // The replay recorder (#3131) runs only for a signed-in session, and its
  // buffer is dropped on sign-out — it never spans two people on one browser.
  useEffect(() => {
    if (!replay?.enabled) return;
    if (status === 'authenticated') void startFeedbackRecorder(replay);
    else if (status === 'unauthenticated') stopFeedbackRecorder();
  }, [status, replay]);

  const reset = useCallback(() => {
    setType('BUG');
    setRating(null);
    setDescription('');
    setContact(rememberedContact(userId));
    setError('');
    setCaptureError(false);
    setAttachReplay(true);
    setFrozen(null);
    setPreviewing(false);
    setPreviewFailed(false);
    setReplayNotice('');
    setShot((s) => { if (s) URL.revokeObjectURL(s.url); return null; });
    setFiles((list) => { list.forEach((a) => URL.revokeObjectURL(a.url)); return []; });
  }, [userId]);

  const close = useCallback(() => setOpen(false), []);
  const dialogRef = useModalFocus<HTMLDivElement>(open, close);

  const capture = useCallback(async (hidePanel: boolean) => {
    setCapturing(true);
    setCaptureError(false);
    if (hidePanel) setOpen(false);
    try {
      // Let React remove the panel before the DOM is copied.
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const blob = await captureViewport();
      setShot((old) => { if (old) URL.revokeObjectURL(old.url); return { blob, url: URL.createObjectURL(blob) }; });
    } catch {
      setCaptureError(true);
    } finally {
      setCapturing(false);
      setOpen(true);
    }
  }, []);

  const slot = useSyncExternalStore(subscribeFeedbackSlot, getFeedbackSlot, () => null);

  const openPanel = () => {
    reset();
    void capture(false);
  };

  // ── Recording (#3131) ────────────────────────────────────────────────────
  const stopRecording = useCallback(async (reachedLimit: boolean) => {
    const events = stopManualRecording();
    setRecording(false);
    setPreviewing(false);
    setPreviewFailed(false);
    setReplayNotice(reachedLimit ? f.recordingFull : '');
    if (events) {
      setPacking(true);
      const blob = await packReplay(events).catch(() => null);
      setPacking(false);
      if (blob) {
        setFrozen({ kind: 'manual', events, blob });
        setAttachReplay(true);
      }
    }
    // Back to the report, with a screenshot of where the recording ended.
    void capture(false);
  }, [capture, f.recordingFull]);

  const stopRef = useRef(stopRecording);
  stopRef.current = stopRecording;

  const startRecording = () => {
    if (!startManualRecording(() => void stopRef.current(true))) return;
    setFrozen(null);
    setPreviewing(false);
    setReplayNotice('');
    setElapsed(0);
    setRecording(true);
    setOpen(false);
  };

  useEffect(() => {
    if (!recording) return;
    const tick = setInterval(() => setElapsed(manualElapsedMs() ?? 0), 1000);
    // A reload or a typed address throws the in-memory recording away: ask first.
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => { clearInterval(tick); window.removeEventListener('beforeunload', warn); };
  }, [recording]);

  const togglePreview = async () => {
    if (previewing) { setPreviewing(false); return; }
    setPreviewFailed(false);
    if (!frozen) {
      // Freeze the rolling window now: the preview and the send are one recording.
      const events = freezeRollingWindow();
      if (!events) { setPreviewFailed(true); setPreviewing(true); return; }
      setPacking(true);
      const blob = await packReplay(events).catch(() => null);
      setPacking(false);
      if (!blob) { setPreviewFailed(true); setPreviewing(true); return; }
      setFrozen({ kind: 'window', events, blob });
    }
    setPreviewing(true);
  };

  const addFiles = async (selected: FileList | File[]) => {
    const { attachments, error: rejected } = await appendSupportAttachments(files, selected, t.support);
    setFiles(attachments);
    setError(rejected);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) { setError(f.descriptionRequired); return; }
    if (!contact) { setError(f.contactRequired); return; }
    setSending(true);
    setError('');
    try {
      const form = new FormData();
      form.append('type', type);
      if (rating) form.append('rating', String(rating));
      form.append('description', description.trim());
      form.append('contactAllowed', contact);
      form.append('url', window.location.href);
      form.append('viewport', `${window.innerWidth}x${window.innerHeight}`);
      form.append('context', JSON.stringify(snapshotFeedbackContext()));
      if (shot) form.append('screenshot', new File([shot.blob], 'screenshot.jpg', { type: 'image/jpeg' }));
      files.forEach(({ file }) => form.append('files', file));
      if (replayOn && attachReplay) {
        // The recording the person previewed (or made) is the one sent. Without
        // one, the window is frozen now — time-boxed, so a recording that
        // cannot be packed in time is left out rather than holding the report.
        const blob = frozen?.blob ?? await Promise.race([
          (async () => { const ev = freezeRollingWindow(); return ev ? packReplay(ev) : null; })().catch(() => null),
          new Promise<null>((r) => setTimeout(() => r(null), 8000)),
        ]);
        if (blob && blob.size > FEEDBACK_REPLAY_MAX_BYTES) {
          setError(f.replayTooLarge
            .replace('{size}', formatReplaySize(blob.size, locale))
            .replace('{max}', formatReplaySize(FEEDBACK_REPLAY_MAX_BYTES, locale)));
          setSending(false);
          return;
        }
        if (blob) form.append('replay', new File([blob], 'replay.json.gz', { type: 'application/gzip' }));
      }
      const res = await fetch('/api/support/reports', { method: 'POST', body: form });
      if (!res.ok) throw new Error(String(res.status));
      rememberContact(userId, contact);
      setOpen(false);
      reset();
      toast(f.sent, 'success');
    } catch {
      setError(f.sendFailed);
    } finally {
      setSending(false);
    }
  };

  if (status !== 'authenticated') return null;

  // z-30: over the page, under every dialog (z-50 and up) and the phone menu.
  // It used to lie on top of them, on a dialog's own Save button on a phone.
  const openButton = (
    <button
      type="button"
      onClick={openPanel}
      disabled={capturing}
      aria-label={f.open}
      title={f.open}
      data-testid="feedback-open"
      {...{ [FEEDBACK_UI_ATTR]: '' }}
      className={
        slot
          ? 'rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-60 dark:hover:bg-gray-800'
          : 'fixed right-4 bottom-[calc(1rem+var(--fixed-bottom-inset,0px))] z-30 flex h-12 w-12 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 disabled:opacity-60 print:hidden'
      }
    >
      <MessageSquareWarning className="h-5 w-5" aria-hidden="true" />
    </button>
  );

  return (
    <div {...{ [FEEDBACK_UI_ATTR]: '' }}>
      {recording && (
        <div
          role="status"
          data-testid="feedback-recording"
          className={`fixed right-4 z-[150] flex items-center gap-3 rounded-full bg-gray-900 py-2 pl-4 pr-2 text-sm text-white shadow-lg print:hidden ${
            slot ? 'top-[calc(4rem+env(safe-area-inset-top,0px))]' : 'bottom-[calc(1rem+var(--fixed-bottom-inset,0px))]'
          }`}
        >
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden="true" />
          <span className="tabular-nums">{f.recordingNow.replace('{time}', formatReplayDuration(elapsed))}</span>
          <button
            type="button"
            onClick={() => void stopRecording(false)}
            aria-label={f.recordingStopLabel}
            data-testid="feedback-record-stop"
            className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 font-medium text-white hover:bg-red-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
          >
            <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> {f.recordingStop}
          </button>
        </div>
      )}

      {!open && !recording && (slot ? createPortal(openButton, slot) : openButton)}

      {open && (
        <div className="fixed inset-0 z-[190] flex justify-end bg-black/30" onClick={close}>
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${ids}-title`}
            data-testid="feedback-panel"
            onClick={(e) => e.stopPropagation()}
            onPaste={(e) => {
              const pasted = Array.from(e.clipboardData.files);
              if (pasted.length) { e.preventDefault(); void addFiles(pasted); }
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (e.dataTransfer.files.length) void addFiles(e.dataTransfer.files); }}
            className="flex h-full w-full max-w-md flex-col overflow-y-auto bg-white p-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] shadow-xl dark:bg-gray-900"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 id={`${ids}-title`} className="text-lg font-semibold text-gray-900 dark:text-gray-100">{f.title}</h2>
              <button type="button" onClick={close} aria-label={f.close} className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="mb-1 text-sm text-gray-600 dark:text-gray-300">{f.intro}</p>
            {/* What became of earlier reports (#3877). */}
            <Link href="/account/feedback" onClick={close} className="mb-4 inline-block text-sm text-blue-600 hover:underline dark:text-blue-400" data-testid="feedback-my-reports">
              {t.myFeedback.link}
            </Link>

            <form onSubmit={submit} className="space-y-4" noValidate>
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-gray-800 dark:text-gray-200">{f.typeLabel}</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {(['BUG', 'FEEDBACK'] as const).map((v) => (
                    <label key={v} className="flex items-center gap-1.5 text-gray-800 dark:text-gray-200">
                      <input type="radio" name="feedback-type" value={v} checked={type === v} onChange={() => setType(v)} />
                      {v === 'BUG' ? f.typeBug : f.typeFeedback}
                    </label>
                  ))}
                </div>
              </fieldset>

              <fieldset>
                <legend className="mb-1 text-sm font-medium text-gray-800 dark:text-gray-200">{f.ratingLabel}</legend>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={rating === n}
                      aria-label={f.ratingStar.replace('{n}', String(n))}
                      onClick={() => setRating(rating === n ? null : n)}
                      className="rounded p-0.5 text-amber-600 hover:bg-amber-50 dark:text-amber-400 dark:hover:bg-gray-800"
                    >
                      <Star className={`h-6 w-6 ${rating && n <= rating ? 'fill-current' : ''}`} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </fieldset>

              <div>
                <label htmlFor={`${ids}-desc`} className="mb-1 block text-sm font-medium text-gray-800 dark:text-gray-200">{f.descriptionLabel}</label>
                <textarea
                  id={`${ids}-desc`}
                  data-testid="feedback-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={FEEDBACK_DESCRIPTION_MAX}
                  rows={5}
                  required
                  placeholder={f.descriptionPlaceholder}
                  className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                />
              </div>

              <div>
                <p className="mb-1 text-sm font-medium text-gray-800 dark:text-gray-200">{f.screenshotLabel}</p>
                {shot ? (
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a local object URL */}
                    <img src={shot.url} alt={f.screenshotAlt} data-testid="feedback-screenshot" className="max-h-40 rounded border border-gray-200 dark:border-gray-700" />
                    <button
                      type="button"
                      onClick={() => setShot((s) => { if (s) URL.revokeObjectURL(s.url); return null; })}
                      aria-label={f.removeScreenshot}
                      className="absolute -right-2 -top-2 rounded-full bg-gray-800 p-1 text-white"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : captureError ? (
                  <p className="text-sm text-amber-800 dark:text-amber-300">{f.captureFailed}</p>
                ) : null}
                <div className="mt-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => void capture(true)} disabled={capturing} data-testid="feedback-capture">
                    <Camera className="mr-1 h-4 w-4" aria-hidden="true" />
                    {capturing ? f.capturing : shot ? f.recapture : f.capture}
                  </Button>
                </div>
              </div>

              <div>
                <input
                  id={`${ids}-files`}
                  type="file"
                  multiple
                  accept={SUPPORT_ATTACHMENT_ACCEPT}
                  className="sr-only"
                  data-testid="feedback-files"
                  onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }}
                />
                <label htmlFor={`${ids}-files`} className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-blue-700 hover:underline dark:text-blue-400">
                  <Paperclip className="h-4 w-4" aria-hidden="true" /> {f.attachLabel}
                </label>
                <PendingAttachmentList
                  attachments={files}
                  removeLabel={t.support.removeAttachment}
                  onRemove={(i) => setFiles((list) => {
                    const next = [...list];
                    const [gone] = next.splice(i, 1);
                    if (gone) URL.revokeObjectURL(gone.url);
                    return next;
                  })}
                />
              </div>

              {replayOn && (
                <FeedbackReplaySection
                  seconds={replay!.seconds}
                  attach={attachReplay}
                  onAttachChange={setAttachReplay}
                  frozen={frozen}
                  previewing={previewing}
                  previewFailed={previewFailed}
                  onPreviewToggle={() => void togglePreview()}
                  onPreviewFailed={() => setPreviewFailed(true)}
                  onStartRecording={startRecording}
                  onDiscard={() => { setFrozen(null); setPreviewing(false); setReplayNotice(''); }}
                  notice={replayNotice}
                  busy={packing || sending}
                />
              )}

              <fieldset>
                <legend className="mb-1 text-sm font-medium text-gray-800 dark:text-gray-200">{f.contactLabel}</legend>
                <div className="flex flex-wrap gap-3 text-sm">
                  {(['true', 'false'] as const).map((v) => (
                    <label key={v} className="flex items-center gap-1.5 text-gray-800 dark:text-gray-200">
                      <input type="radio" name="feedback-contact" value={v} checked={contact === v} onChange={() => setContact(v)} data-testid={`feedback-contact-${v}`} />
                      {v === 'true' ? f.contactYes : f.contactNo}
                    </label>
                  ))}
                </div>
              </fieldset>

              <p className="text-xs text-gray-600 dark:text-gray-400">{t.feedback.privacy}</p>
              {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

              <Button type="submit" disabled={sending || capturing || packing} className="w-full" data-testid="feedback-send">
                {sending ? f.sending : f.send}
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
