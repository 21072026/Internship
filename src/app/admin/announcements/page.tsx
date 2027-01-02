'use client';

import { localDayFromToday } from '@/components/FollowUpFields';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ANNOUNCEMENT_READ_FLOOR } from '@/lib/announcementReachRule';
import { ImagePlus, X, CopyPlus, Pencil, Trash2 } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { ImageLightbox, useImageLightbox } from '@/components/ui/ImageLightbox';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { PlannedThatDay } from '@/components/admin/PlannedThatDay';
import { useT, useLocale } from '@/i18n/client';
import { mailQueueNoticeText } from '@/lib/mailQueueNoticeText';
import { DraftFromBrief, TranslationFillButton, MachineTranslatedChip } from '@/components/ai/TranslationFill';
import { afterEdit } from '@/lib/machineTranslation';
import {
  ANNOUNCEMENT_IMAGE_ACCEPT,
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  validateAnnouncementImage,
  announcementImagePreview,
} from '@/lib/announcementImage';
import { locales, type Locale } from '@/i18n/config';
import { AnnouncementAudiencePicker } from '@/components/admin/AnnouncementAudiencePicker';
import type { Audience } from '@/lib/announcementAudience';
import { formatDateTime } from '@/lib/relativeTime';
import {
  BroadcastQuotaLine,
  useBroadcastQuota,
  useBroadcastQuotaMessage,
} from '@/components/ui/BroadcastQuota';
import { adminFailure } from '@/lib/adminFailure';
import { ShownError, shownMessage } from '@/lib/apiFailure';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { dateTimeToIso, localDateTimeValue } from '@/components/InteractionFields';
import { ListPager } from '@/components/ui/ListPager';
import { useListState } from '@/lib/useListState';
import { useLastPage } from '@/lib/useLastPage';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { loadJson } from '@/lib/loadJson';
import { sendRequest } from '@/lib/sendRequest';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { May } from '@/lib/adminTierClient';
import { useRefusal } from '@/hooks/useRefusal';

type Bodies = Partial<Record<Locale, string>>;

/** The languages a draft has actually been written in. */
const filledLocales = (bodies: Bodies) => locales.filter((l) => !!bodies[l]?.trim());

interface AnnouncementRecord {
  id: string;
  text: string;
  // { en?, tr?, de? } — the languages this announcement was written in (#1163).
  // Empty for a single-language one sent before (or without) translations.
  translations: Bodies;
  /** Locales a machine filled and nobody reviewed yet (#2055). */
  machineTranslated?: Locale[];
  link: string | null;
  imageUrl: string | null;
  /** The author's description of the image (#3388); null = decorative. */
  imageAlt?: string | null;
  sentByName: string | null;
  recipientCount: number;
  emailedCount: number;
  createdAt: string;
  // Targeting, scheduling and read tracking (#1721).
  audience: Audience | null;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELED';
  scheduledAt: string | null;
  delivered: number;
  /** Null when withheld (#1921): a small audience, or rows the retention sweep thinned. */
  read: number | null;
  readRate: number | null;
  readWithheld: 'not_sent' | 'small_audience' | 'pruned' | null;
}

/** The page size of the history route. */
const HISTORY_PAGE = 20;

export default function AdminAnnouncementsPage() {
  const t = useT();
  const toast = useToast();
  const confirm = useConfirm();
  const refusal = useRefusal();
  const lightbox = useImageLightbox();
  const locale = useLocale();
  // One announcement, up to three languages (#1163). The composer keeps a body
  // per language and a tab for the one being typed; each reader is served their
  // own, falling back to whichever was written.
  const [bodies, setBodies] = useState<Bodies>({});
  const [link, setLink] = useState('');
  // Sending empties the composer, which is its saved state again.
  useUnsavedChanges(filledLocales(bodies).map((l) => bodies[l]).concat(link.trim() || []));
  const [machine, setMachine] = useState<Locale[]>([]);
  const [tab, setTab] = useState<Locale>(locale);
  const [email, setEmail] = useState(false);
  // Who it is for and when (#1721): criteria, never a list of people.
  const [audience, setAudience] = useState<Audience>({});
  // `?cohort=` / `?tag=`: a cohort's menu and the tag list open the form already
  // addressed. It goes at once, so a reload does not undo a later choice.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search);
    const cohort = asked.get('cohort');
    const tag = asked.get('tag');
    if (!cohort && !tag) return;
    setAudience({ ...(cohort ? { cohortIds: [cohort] } : {}), ...(tag ? { tagIds: [tag] } : {}) });
    asked.delete('cohort');
    asked.delete('tag');
    window.history.replaceState(null, '', `${window.location.pathname}${asked.size ? `?${asked}` : ''}`);
  }, []);
  const [scheduleAt, setScheduleAt] = useState('');
  const [image, setImage] = useState<{ file: File; url: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [needsText, setNeedsText] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AnnouncementRecord[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyTotal, setHistoryTotal] = useState(0);
  const { page, setPage } = useListState({ page: '1' });
  const fileRef = useRef<HTMLInputElement>(null);
  // Editing a published announcement (#1162): which row is open, and the draft
  // being typed into it. An edit corrects the record — it never re-broadcasts.
  const [editId, setEditId] = useState<string | null>(null);
  const [editBodies, setEditBodies] = useState<Bodies>({});
  const [editMachine, setEditMachine] = useState<Locale[]>([]);
  const [editTab, setEditTab] = useState<Locale>(locale);
  const [editLink, setEditLink] = useState('');
  const [editDropImage, setEditDropImage] = useState(false);
  const [editAt, setEditAt] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [editImageAlt, setEditImageAlt] = useState('');
  const [rowBusy, setRowBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  // The month's broadcast band (#1754). Shown next to the "also send by email"
  // box, because that box is the only thing on this form that spends it.
  const { quota, refreshQuota } = useBroadcastQuota();
  const quotaMessage = useBroadcastQuotaMessage();

  const beginHistory = useLatestRequest();
  const fetchHistory = useCallback(async () => {
    const isLatest = beginHistory();
    setHistoryLoading(true);
    const got = await loadJson<{ announcements?: AnnouncementRecord[]; total?: number }>(`/api/admin/announcements?page=${page}`);
    if (!isLatest()) return;
    setHistoryFailed(got.state !== 'ok');
    if (got.state === 'ok') {
      setHistory(got.data.announcements ?? []);
      setHistoryTotal(got.data.total ?? 0);
    }
    setHistoryLoading(false);
  }, [page, beginHistory]);
  useLastPage(historyLoading || historyFailed ? null : history, historyTotal, HISTORY_PAGE, page, setPage);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // The preview is an object URL, so it has to be released when the picked file
  // is replaced, cleared, or the page unmounts.
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const clearImage = () => {
    setImage(null);
    setImageAlt('');
    if (fileRef.current) fileRef.current.value = '';
  };

  // Validated client-side with the same rules the API applies, so a rejected
  // file is reported while the admin is still looking at the picker instead of
  // after they hit Broadcast.
  const pickImage = async (file: File) => {
    const invalid = await validateAnnouncementImage(file);
    if (fileRef.current) fileRef.current.value = '';
    if (invalid) {
      setError({
        unsupported: t.announcements.imageUnsupported,
        tooLarge: t.announcements.imageTooLarge.replace('{mb}', String(ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024))),
        unreadable: t.announcements.imageUnreadable,
      }[invalid]);
      return;
    }
    // The preview (and the file that is uploaded) carry the SNIFFED type and a
    // checked blob: URL, never the clipboard-declared one (#2149).
    const preview = await announcementImagePreview(file);
    if (!preview) {
      setError(t.announcements.imageUnreadable);
      return;
    }
    setError(null);
    setImage(preview);
  };

  // Paste an image straight from the clipboard into the composer — the same
  // gesture the message composer supports (MessageThreadView). A screenshot is
  // the most common thing an admin attaches to an announcement, and going
  // through "save to disk, then pick the file" for it is pure friction.
  const onPaste = (e: React.ClipboardEvent) => {
    const pasted = Array.from(e.clipboardData.items)
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .find((file): file is File => !!file);
    if (!pasted) return; // plain text paste — leave it to the textarea
    e.preventDefault();
    // Clipboard images arrive as "image.png" or unnamed; the name is only shown
    // next to the preview, but a timestamp keeps two pastes distinguishable.
    pickImage(new File([pasted], `pasted-${Date.now()}.png`, { type: pasted.type }));
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    // At least one language must carry a message; the rest may stay empty.
    setNeedsText(filledLocales(bodies).length === 0);
    if (filledLocales(bodies).length === 0) return;
    setSending(true);
    setResult(null);
    setError(null);
    try {
      // multipart for every submit (the API also still accepts JSON) — one code
      // path whether or not an image is attached.
      const body = new FormData();
      body.append('translations', JSON.stringify(bodies));
      if (machine.length) body.append('machineTranslated', JSON.stringify(machine));
      if (link) body.append('link', link);
      body.append('email', String(email));
      if (Object.keys(audience).length > 0) body.append('audience', JSON.stringify(audience));
      // datetime-local is the admin's own wall clock; toISOString() carries it as an instant.
      if (scheduleAt) body.append('scheduledAt', new Date(scheduleAt).toISOString());
      if (image) {
        body.append('image', image.file);
        body.append('imageAlt', imageAlt);
      }

      const res = await fetch('/api/admin/announcements', { method: 'POST', body });
      const data = await res.json();
      if (!res.ok) {
        // Over the month's broadcast band: nothing was sent, and the composer
        // keeps what was typed so it can go out once the meter allows it.
        const blocked = quotaMessage(data);
        if (blocked) {
          setError(blocked);
          await refreshQuota();
          return;
        }
        throw new ShownError(adminFailure(res, data, t));
      }
      setBodies({}); setMachine([]); setLink(''); setEmail(false); clearImage(); setAudience({}); setScheduleAt('');
      if (data.scheduled) {
        setResult(t.announcements.scheduledResult.replace('{when}', formatDateTime(data.scheduledAt, locale)));
      } else {
        // How many mails wait on the queue and roughly for how long (#2951).
        const queuedLine = mailQueueNoticeText(data.mailQueue, t.mailQueue);
        setResult([t.announcements.sent.replace('{n}', String(data.recipients)), queuedLine].filter(Boolean).join(' '));
      }
      await Promise.all([fetchHistory(), refreshQuota()]);
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setSending(false);
    }
  };

  const cancelScheduled = async (id: string) => {
    setError(null);
    setResult(null);
    const res = await sendRequest(`/api/admin/announcements/${id}/cancel`, { method: 'POST' });
    if (res.ok) toast(t.announcements.canceled);
    else toast(await refusal(res), 'error');
    await fetchHistory();
  };

  const startEdit = (a: AnnouncementRecord) => {
    setError(null);
    setResult(null);
    setEditId(a.id);
    // A row sent before translations existed has only the canonical `text` —
    // seed it under the reader's current language so an edit does not silently
    // drop the original wording.
    const existing = filledLocales(a.translations).length > 0 ? a.translations : { [locale]: a.text };
    setEditBodies(existing);
    setEditMachine(a.machineTranslated ?? []);
    setEditTab(filledLocales(existing)[0] ?? locale);
    setEditLink(a.link ?? '');
    setEditDropImage(false);
    setEditAt(a.status === 'SCHEDULED' && a.scheduledAt ? localDateTimeValue(new Date(a.scheduledAt)) : '');
    setEditImageAlt(a.imageAlt ?? '');
  };

  // The composer with an earlier announcement's words and readers. Its picture
  // and its time are its own.
  const reuse = async (a: AnnouncementRecord) => {
    if (filledLocales(bodies).length > 0 && !(await confirm({ message: t.announcements.reuseReplace, confirmLabel: t.announcements.reuse }))) return;
    const texts = filledLocales(a.translations).length > 0 ? a.translations : { [locale]: a.text };
    setError(null);
    setBodies(texts);
    setMachine(a.machineTranslated ?? []);
    setTab(filledLocales(texts)[0] ?? locale);
    setLink(a.link ?? '');
    setAudience(a.audience ?? {});
    setScheduleAt('');
    setResult(t.announcements.reused);
    window.scrollTo({ top: 0 });
  };

  const cancelEdit = () => {
    setEditId(null);
    setEditDropImage(false);
  };

  const saveEdit = async () => {
    if (!editId || filledLocales(editBodies).length === 0) return;
    const before = history.find((h) => h.id === editId)?.scheduledAt;
    const moved = !!editAt && !!before && editAt !== localDateTimeValue(new Date(before));
    setRowBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/announcements/${editId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          translations: editBodies,
          machineTranslated: editMachine,
          ...(editLink ? { link: editLink } : {}),
          ...(editDropImage ? { imageAction: 'remove' } : {}),
          ...(moved ? { scheduledAt: dateTimeToIso(editAt) } : {}),
          // Only an image that stays gets a description (#3388).
          ...(!editDropImage && history.find((h) => h.id === editId)?.imageUrl ? { imageAlt: editImageAlt } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(adminFailure(res, data, t));
      cancelEdit();
      toast(t.announcements.updated);
      await fetchHistory();
    } catch (err) {
      toast(shownMessage(err, t.common.error), 'error');
    } finally {
      setRowBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    setRowBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/announcements/${deleteId}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new ShownError(adminFailure(res, data, t));
      }
      if (editId === deleteId) cancelEdit();
      setDeleteId(null);
      toast(t.announcements.deleted);
      await fetchHistory();
    } catch (err) {
      toast(shownMessage(err, t.common.error), 'error');
    } finally {
      setRowBusy(false);
    }
  };

  // A row of language tabs with a dot on the ones already written. Long-form
  // bodies do not fit side by side the way the goal-template titles do
  // (src/app/admin/goal-templates/page.tsx), so the languages take turns in one
  // box instead — and the dots keep "which have I filled in?" answerable at a
  // glance.
  const languageTabs = (bodies: Bodies, active: Locale, onPick: (l: Locale) => void, idPrefix: string) => (
    <div className="flex gap-1" role="tablist" onKeyDown={tabKeys}>
      {locales.map((l) => {
        const filled = !!bodies[l]?.trim();
        return (
          <button
            key={l}
            type="button"
            role="tab"
            aria-selected={active === l}
            tabIndex={active === l ? 0 : -1}
            data-testid={`${idPrefix}-tab-${l}`}
            data-filled={filled ? 'true' : 'false'}
            onClick={() => onPick(l)}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold uppercase ${
              active === l
                ? 'bg-blue-600 text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200 dark:!bg-gray-800 dark:!text-gray-300'
            }`}
          >
            {l}
            <span
              aria-hidden
              className={`h-1.5 w-1.5 rounded-full ${
                filled ? (active === l ? 'bg-white' : 'bg-green-500') : 'bg-transparent border border-current opacity-40'
              }`}
            />
          </button>
        );
      })}
    </div>
  );

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.announcements.title}</h1>
        <p className="text-gray-500 mt-1">{t.announcements.subtitle}</p>
      </div>

      {result && <div role="status" className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">✓ {result}</div>}
      {error && <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <May permission="content.write"><Card>
          <CardHeader><CardTitle>{t.announcements.newAnnouncement}</CardTitle></CardHeader>
          <form onSubmit={send} className="space-y-4">
            <div>
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <label className="block text-sm font-medium text-gray-700">{t.announcements.message}</label>
                <span className="flex flex-wrap items-center gap-2">
                  <DraftFromBrief value={bodies} purpose="announcement" onDrafted={(next, m) => { setBodies(next); setMachine(m); }} testId="announcement-draft" />
                  <TranslationFillButton value={bodies} machine={machine} purpose="announcement" onFilled={(next, m) => { setBodies(next); setMachine(m); }} testId="announcement-translate" />
                  {languageTabs(bodies, tab, setTab, 'announcement')}
                </span>
              </div>
              <Textarea
                data-testid="announcement-text"
                value={bodies[tab] ?? ''}
                onChange={(e) => {
                  const next = { ...bodies, [tab]: e.target.value };
                  // An edited machine locale is the admin's now (#2055).
                  setMachine(afterEdit(bodies, next, machine));
                  setBodies(next);
                }}
                onPaste={onPaste}
                rows={4}
                maxLength={TEXT_LIMITS.announcementText}
                showCounter
                aria-label={t.announcements.messagePlaceholder}
                placeholder={t.announcements.messagePlaceholder}
              />
              {machine.includes(tab) && <MachineTranslatedChip label={tab.toUpperCase()} onConfirm={() => setMachine(machine.filter((x) => x !== tab))} testId={`announcement-${tab}-machine`} />}
              {/* Everyone gets a message either way; this says which language
                  the ones you skipped will read. */}
              <p className="mt-1.5 text-xs text-gray-400">
                {filledLocales(bodies).length === 0
                  ? t.announcements.langHint
                  : t.announcements.langFallback.replace(
                      '{lang}',
                      (filledLocales(bodies)[0] ?? '').toUpperCase()
                    )}
              </p>
            </div>
            <Input label={t.announcements.link} type="url" placeholder="https://..." maxLength={TEXT_LIMITS.announcementLink} value={link} onChange={(e) => setLink(e.target.value)} />

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">{t.announcements.image}</label>
              <input
                ref={fileRef}
                data-testid="announcement-image-input"
                type="file"
                accept={ANNOUNCEMENT_IMAGE_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) pickImage(f);
                }}
              />
              {image ? (
                <div className="flex items-start gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.url}
                    alt={image.file.name}
                    data-testid="announcement-image-preview"
                    className="h-24 w-24 rounded-lg object-cover border border-gray-200 dark:border-gray-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-gray-500 truncate">{image.file.name}</p>
                    <div className="flex gap-2 mt-1.5">
                      <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                        {t.announcements.imageReplace}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={clearImage}>
                        <X className="h-4 w-4 mr-1" />
                        {t.announcements.imageRemove}
                      </Button>
                    </div>
                    <label className="mt-2 block text-xs text-gray-600 dark:text-gray-300">
                      {t.imageViewer.altLabel}
                      <input
                        type="text"
                        value={imageAlt}
                        maxLength={TEXT_LIMITS.imageAltText}
                        onChange={(e) => setImageAlt(e.target.value)}
                        data-testid="announcement-image-alt"
                        className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                      />
                      <span className="mt-0.5 block text-[11px] text-gray-500 dark:text-gray-400">{t.imageViewer.altHint}</span>
                    </label>
                  </div>
                </div>
              ) : (
                <div>
                  <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                    <ImagePlus className="h-4 w-4 mr-1" />
                    {t.announcements.imageAdd}
                  </Button>
                  <p className="text-xs text-gray-400 mt-1.5">
                    {t.announcements.imageHint.replace('{mb}', String(ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024)))}
                  </p>
                </div>
              )}
            </div>

            <AnnouncementAudiencePicker value={audience} onChange={setAudience} />

            <div>
              <label htmlFor="announcement-schedule" className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">{t.announcements.schedule}</label>
              <input
                id="announcement-schedule"
                type="datetime-local"
                value={scheduleAt}
                min={`${localDayFromToday(0)}T00:00`}
                onChange={(e) => setScheduleAt(e.target.value)}
                className="rounded-lg border border-gray-300 px-2 py-1 text-sm dark:border-gray-600 dark:bg-gray-800"
                data-testid="announcement-schedule"
              />
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t.announcements.scheduleHint}</p>
              <PlannedThatDay at={scheduleAt} />
            </div>

            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
                {t.announcements.alsoEmail}
              </label>
              {/* Only the e-mail half spends the band — an in-app-only
                  announcement is never metered — so the line lives here rather
                  than at the top of the form. */}
              {email && <BroadcastQuotaLine quota={quota} />}
            </div>
            {needsText && filledLocales(bodies).length === 0 && <p role="alert" className="text-sm text-red-600" data-testid="announcement-needs-text">{t.adminErrors.text_required}</p>}
            <Button type="submit" loading={sending}>{t.announcements.send}</Button>
          </form>
        </Card></May>

        <Card>
          <CardHeader><CardTitle>{t.announcements.history}</CardTitle></CardHeader>
          {historyLoading ? (
            <SkeletonRows rows={4} />
          ) : historyFailed ? (
            <LoadErrorLine onRetry={() => void fetchHistory()} />
          ) : history.length === 0 ? (
            <p className="text-sm text-gray-400">{t.announcements.noHistory}</p>
          ) : (
            <div className="space-y-3">
              {history.map((a) => (
                <div key={a.id} data-testid={`announcement-${a.id}`} className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                  {editId === a.id ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {languageTabs(editBodies, editTab, setEditTab, 'announcement-edit')}
                        <TranslationFillButton value={editBodies} machine={editMachine} purpose="announcement" onFilled={(next, m) => { setEditBodies(next); setEditMachine(m); }} testId="announcement-edit-translate" />
                      </div>
                      <Textarea
                        data-testid="announcement-edit-text"
                        aria-label={t.announcements.message}
                        value={editBodies[editTab] ?? ''}
                        onChange={(e) => {
                          const next = { ...editBodies, [editTab]: e.target.value };
                          setEditMachine(afterEdit(editBodies, next, editMachine));
                          setEditBodies(next);
                        }}
                        rows={4}
                        maxLength={TEXT_LIMITS.announcementText}
                        showCounter
                      />
                      {editMachine.includes(editTab) && <MachineTranslatedChip label={editTab.toUpperCase()} onConfirm={() => setEditMachine(editMachine.filter((x) => x !== editTab))} testId={`announcement-edit-${editTab}-machine`} />}
                      <Input
                        data-testid="announcement-edit-link"
                        aria-label={t.announcements.link}
                        type="url"
                        placeholder="https://..."
                        maxLength={TEXT_LIMITS.announcementLink}
                        value={editLink}
                        onChange={(e) => setEditLink(e.target.value)}
                      />
                      {a.imageUrl && (
                        <label className="flex items-center gap-2 text-xs text-gray-600">
                          <input
                            type="checkbox"
                            data-testid="announcement-edit-drop-image"
                            checked={editDropImage}
                            onChange={(e) => setEditDropImage(e.target.checked)}
                          />
                          {t.announcements.removeImage}
                        </label>
                      )}
                      {a.imageUrl && !editDropImage && (
                        <label className="mt-2 block text-xs text-gray-600 dark:text-gray-300">
                          {t.imageViewer.altLabel}
                          <input
                            type="text"
                            value={editImageAlt}
                            maxLength={TEXT_LIMITS.imageAltText}
                            onChange={(e) => setEditImageAlt(e.target.value)}
                            data-testid="announcement-edit-image-alt"
                            className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                          />
                          <span className="mt-0.5 block text-[11px] text-gray-500 dark:text-gray-400">{t.imageViewer.altHint}</span>
                        </label>
                      )}
                      {/* An edit corrects the record; it does not send again.
                          Saying so here stops "fix a typo" from feeling like it
                          will ping everyone a second time. */}
                      {a.status === 'SCHEDULED' ? (
                        <>
                          <Input
                            label={t.announcements.scheduledFor}
                            type="datetime-local"
                            value={editAt}
                            min={`${localDayFromToday(0)}T00:00`}
                            onChange={(e) => setEditAt(e.target.value)}
                            data-testid="announcement-edit-at"
                          />
                          <PlannedThatDay at={editAt} exceptId={a.id} />
                          <p className="text-xs text-gray-500 dark:text-gray-400">{t.announcements.editScheduled}</p>
                        </>
                      ) : (
                        <p className="text-xs text-gray-500 dark:text-gray-400">{t.announcements.editNoResend}</p>
                      )}
                      <div className="flex gap-2">
                        <Button size="sm" data-testid="announcement-edit-save" loading={rowBusy} disabled={a.status === 'SCHEDULED' && !editAt} onClick={saveEdit}>
                          {t.common.save}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={cancelEdit} disabled={rowBusy}>
                          {t.common.cancel}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-900 whitespace-pre-wrap">{a.text}</p>
                  )}
                  {editId !== a.id && a.imageUrl && (
                    <button
                      type="button"
                      onClick={() => lightbox.open([{ src: a.imageUrl!, alt: a.imageAlt ?? undefined }])}
                      aria-label={a.imageAlt ? t.imageViewer.view.replace('{name}', a.imageAlt) : t.imageViewer.viewImage}
                      className="mt-2 block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={a.imageUrl}
                        // The author's description (#3388); without one the image is
                        // decorative — the announcement text above is the content.
                        alt={a.imageAlt ?? ''}
                        className="max-h-40 rounded-lg border border-gray-200 dark:border-gray-700 object-contain"
                      />
                    </button>
                  )}
                  {a.link && (
                    <a href={a.link} target={a.link.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline block mt-1">
                      {a.link}
                    </a>
                  )}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-2 text-xs text-gray-500">
                    {a.status === 'SCHEDULED' && a.scheduledAt ? (
                      <span className="rounded bg-blue-100 px-1.5 py-0.5 text-blue-800" data-testid={`announcement-status-${a.id}`}>
                        {t.announcements.statusScheduled.replace('{when}', formatDateTime(a.scheduledAt, locale))}
                      </span>
                    ) : a.status === 'CANCELED' ? (
                      <span className="rounded bg-gray-200 px-1.5 py-0.5 text-gray-700" data-testid={`announcement-status-${a.id}`}>{t.announcements.statusCanceled}</span>
                    ) : a.status === 'SENDING' ? (
                      <span data-testid={`announcement-status-${a.id}`}>{t.announcements.statusSending}</span>
                    ) : (
                      <RelativeTime date={a.createdAt} />
                    )}
                    {a.audience && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{t.announcements.audienceTargeted}</span>}
                    {a.sentByName && <span>{t.announcements.sentBy.replace('{name}', a.sentByName)}</span>}
                    {a.status === 'SENT' && <span>{t.announcements.recipients.replace('{n}', String(a.recipientCount))}</span>}
                    {a.emailedCount > 0 && <span>{t.announcements.emailedCount.replace('{n}', String(a.emailedCount))}</span>}
                    {a.status === 'SENT' && a.read !== null && a.readRate !== null && (
                      <span data-testid={`announcement-read-${a.id}`}>
                        {t.announcements.readStats
                          .replace('{r}', String(a.read))
                          .replace('{d}', String(a.delivered))
                          .replace('{p}', String(a.readRate))}
                      </span>
                    )}
                    {/* Withheld, not hidden (#1921): a small audience would name
                        people, and a pruned count would be wrong. */}
                    {a.status === 'SENT' && (a.readWithheld === 'small_audience' || a.readWithheld === 'pruned') && (
                      <span data-testid={`announcement-read-withheld-${a.id}`}>
                        {a.readWithheld === 'small_audience'
                          ? t.announcements.readWithheldSmall.replace('{n}', String(ANNOUNCEMENT_READ_FLOOR))
                          : t.announcements.readWithheldPruned}
                      </span>
                    )}
                    {a.status === 'SCHEDULED' && (
                      <May permission="content.write"><button
                        type="button"
                        data-testid={`announcement-cancel-${a.id}`}
                        onClick={() => cancelScheduled(a.id)}
                        className="rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50"
                      >
                        {t.announcements.cancelSchedule}
                      </button></May>
                    )}
                    {editId !== a.id && (
                      <span className="ml-auto flex flex-wrap items-center gap-1">
                        <May permission="content.write"><button
                          type="button"
                          data-testid={`announcement-reuse-${a.id}`}
                          onClick={() => void reuse(a)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-gray-200 hover:text-gray-700"
                        >
                          <CopyPlus className="h-3.5 w-3.5" aria-hidden />
                          {t.announcements.reuse}
                        </button>
                        <button
                          type="button"
                          data-testid={`announcement-edit-${a.id}`}
                          onClick={() => startEdit(a)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-gray-200 hover:text-gray-700"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          {t.common.edit}
                        </button>
                        <button
                          type="button"
                          data-testid={`announcement-delete-${a.id}`}
                          onClick={() => setDeleteId(a.id)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {t.common.delete}
                        </button></May>
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {!historyLoading && !historyFailed && <ListPager page={page} pageSize={HISTORY_PAGE} total={historyTotal} onPage={setPage} testId="announcement-pager" />}
        </Card>
      </div>

      {/* Deleting also removes the notification rows this broadcast created, so
          the confirmation says so rather than implying only the log entry goes. */}
      <ConfirmDialog
        open={deleteId !== null}
        title={t.announcements.deleteTitle}
        message={t.announcements.deleteConfirm}
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        variant="danger"
        loading={rowBusy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteId(null)}
      />
      <ImageLightbox {...lightbox.lightboxProps} />
    </div>
  );
}
