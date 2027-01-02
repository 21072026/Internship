'use client';

import { localDayFromToday } from '@/lib/localDay';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Plus, Send, Trash2, X } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import {
  BroadcastQuotaHoldLine,
  BroadcastQuotaLine,
  useBroadcastQuota,
  useBroadcastQuotaMessage,
  type BroadcastQuotaHold,
} from '@/components/ui/BroadcastQuota';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Select';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { localDateTimeValue } from '@/components/InteractionFields';
import { NewsletterRecipients } from '@/components/admin/NewsletterRecipients';
import { Skeleton, SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { PlannedThatDay } from '@/components/admin/PlannedThatDay';
import { useT, useLocale } from '@/i18n/client';
import { mailQueueNoticeText } from '@/lib/mailQueueNoticeText';
import { formatDateTime } from '@/lib/relativeTime';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { locales, type Locale } from '@/i18n/config';
import {
  ANNOUNCEMENT_IMAGE_ACCEPT,
  ANNOUNCEMENT_IMAGE_MAX_BYTES,
  validateAnnouncementImage,
} from '@/lib/announcementImage';
import {
  NEWSLETTER_MAX_TIPS,
  type NewsletterAudience,
  type NewsletterIssueContent,
  type NewsletterTip,
} from '@/lib/newsletter';
import { ListPager } from '@/components/ui/ListPager';
import { useListState } from '@/lib/useListState';
import { useLastPage } from '@/lib/useLastPage';
import { useLatestRequest } from '@/lib/useLatestRequest';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { adminFailure } from '@/lib/adminFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { OptionsError } from '@/components/ui/OptionsError';
import { useOptions } from '@/lib/useOptions';
import { May, useMay } from '@/lib/adminTierClient';
import { useVertical } from '@/lib/verticalClient';
import { useRefusal } from '@/hooks/useRefusal';

/**
 * The newsletter composer and the issue history (#1469).
 *
 * The composer is a FORM over the issue's fields, not a rich-text box — see the
 * header of `lib/newsletter.ts` for why. Everything here follows from that: one
 * tab per language, a tip list with an add button that stops at five, and a
 * preview rendered by the same server code that renders the real mail, so what
 * an admin approves is what the recipient gets.
 *
 * The image rules are imported from `announcementImage.ts` — the same objects
 * the announcement composer validates against, so a file rejected here is
 * rejected for the same reason and with the same limit.
 */

type Bodies = Partial<Record<Locale, NewsletterIssueContent>>;

interface TemplateRecord {
  key: string;
  topic: string;
  audience: NewsletterAudience;
  emoji: string;
  content: Record<Locale, NewsletterIssueContent>;
}

interface IssueRecord {
  id: string;
  templateKey: string | null;
  audience: NewsletterAudience;
  status: 'DRAFT' | 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELED';
  subject: string;
  content: Bodies;
  languages: Locale[];
  scheduledAt: string | null;
  sentAt: string | null;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdAt: string;
  createdByName: string | null;
  createdBySystem: boolean;
  imageUrl: string | null;
  imageAlt: string | null;
  /** Set when the issue is due and its tenant's broadcast band is holding it (#2335). */
  quotaHold?: BroadcastQuotaHold | null;
}

const emptyIssue = (): NewsletterIssueContent => ({ subject: '', intro: '', tips: [{ emoji: '💡', title: '', body: '' }] });

/** A language counts as written once it could actually be sent. */
const isFilled = (c: NewsletterIssueContent | undefined): boolean =>
  !!c && !!c.subject.trim() && !!c.intro.trim() && c.tips.some((t) => t.title.trim());

type Section = 'compose' | 'issues' | 'schedule';
/** A read-only admin has nothing to write here. */
const WITH_LIBRARY = { write: ['compose', 'issues', 'schedule'], read: ['issues', 'schedule'] } as const;
/** The schedule walks the curated library, and a sales organization has none. */
const NO_LIBRARY = { write: ['compose', 'issues'], read: ['issues'] } as const;

/** The page size of the history route. */
const HISTORY_PAGE = 20;

export default function AdminNewslettersPage() {
  const mayWrite = useMay('content.write');
  const byProduct = useVertical() === 'MARKETING' ? NO_LIBRARY : WITH_LIBRARY;
  const sections: readonly Section[] = mayWrite ? byProduct.write : byProduct.read;
  const [section, setSection] = useUrlTab(sections);
  const t = useT();
  const toast = useToast();
  const refusal = useRefusal();
  const locale = useLocale();
  const n = t.newsletter;

  const templateOptions = useOptions<TemplateRecord>('/api/admin/newsletters/templates', 'templates');
  const templates = templateOptions.items;
  const [bodies, setBodies] = useState<Bodies>({ [locale]: emptyIssue() } as Bodies);
  const [tab, setTab] = useState<Locale>(locale);
  const [audience, setAudience] = useState<NewsletterAudience>('MENTEE');
  const [templateKey, setTemplateKey] = useState<string | null>(null);
  // The picked hero image. Deliberately the File and nothing else — see the
  // chip in the markup below for why no object URL is minted from it.
  const [image, setImage] = useState<{ file: File } | null>(null);
  // The hero image's description (#3388); empty = decorative.
  const [imageAlt, setImageAlt] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  // The saved issue the composer writes to; null = the next save creates one.
  const [editing, setEditing] = useState<{ id: string; scheduledAt: string | null; hasImage: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [previewAs, setPreviewAs] = useState<'MENTEE' | 'MENTOR'>('MENTEE');
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);

  const [history, setHistory] = useState<IssueRecord[]>([]);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyTotal, setHistoryTotal] = useState(0);
  const { page, setPage } = useListState({ page: '1' });
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState(false);
  const [shownRecipients, setShownRecipients] = useState<string | null>(null);

  const [cadence, setCadence] = useState('off');
  const [cadenceAudience, setCadenceAudience] = useState<NewsletterAudience>('MENTEE');
  const [cadenceHour, setCadenceHour] = useState('9');
  const [cadenceSaved, setCadenceSaved] = useState(false);
  // Save writes all three values, so it waits for the stored ones: the default
  // here is 'off' and would stop a running schedule (#4200).
  const [cadenceState, setCadenceState] = useState<LoadState>('loading');
  // The month's broadcast band (#1754), shown on the send row and re-read after
  // every dispatch so the figure is never one issue out of date.
  const { quota, refreshQuota } = useBroadcastQuota();
  const quotaMessage = useBroadcastQuotaMessage();

  const current = bodies[tab] ?? emptyIssue();
  const filledLocales = useMemo(() => locales.filter((l) => isFilled(bodies[l])), [bodies]);

  // Read by the dispatcher's own rule, so the number is the one that gets the mail.
  const [reach, setReach] = useState<{ recipients: number; optedOut: number } | null>(null);
  const beginReach = useLatestRequest();
  useEffect(() => {
    if (!mayWrite) return;
    const isLatest = beginReach();
    setReach(null);
    void loadJson<{ recipients: number; optedOut: number }>(`/api/admin/newsletters/audience?audience=${audience}`).then((got) => {
      if (isLatest() && got.state === 'ok') setReach(got.data);
    });
  }, [audience, mayWrite, beginReach]);

  const beginHistory = useLatestRequest();
  const fetchHistory = useCallback(async () => {
    const isLatest = beginHistory();
    setHistoryLoading(true);
    const got = await loadJson<{ newsletters?: IssueRecord[]; total?: number }>(`/api/admin/newsletters?page=${page}`);
    if (!isLatest()) return;
    setHistoryFailed(got.state !== 'ok');
    if (got.state === 'ok') {
      setHistory(got.data.newsletters ?? []);
      setHistoryTotal(got.data.total ?? 0);
    }
    setHistoryLoading(false);
  }, [page, beginHistory]);
  useLastPage(historyLoading || historyFailed ? null : history, historyTotal, HISTORY_PAGE, page, setPage);

  const loadCadence = useCallback(async () => {
    setCadenceState('loading');
    const got = await loadJson<{ settings?: Record<string, string | null> }>('/api/admin/settings');
    const stored = got.state === 'ok' ? got.data.settings : null;
    if (!stored) { setCadenceState('failed'); return; }
    setCadence(stored.newsletterSchedule ?? 'off');
    setCadenceAudience((stored.newsletterAudience as NewsletterAudience) ?? 'MENTEE');
    setCadenceHour(stored.newsletterSendHour ?? '9');
    setCadenceState('ready');
  }, []);

  useEffect(() => {
    fetchHistory();
    void loadCadence();
  }, [fetchHistory, loadCadence]);

  const markSaved = useUnsavedChanges(bodies);
  const [savedText, setSavedText] = useState(() => JSON.stringify(bodies));
  const settle = (saved: Bodies) => { setSavedText(JSON.stringify(saved)); markSaved(); };
  const confirm = useConfirm();
  const mayReplace = async () =>
    JSON.stringify(bodies) === savedText || (await confirm({ message: n.replaceWriting, confirmLabel: n.replaceWritingAction, danger: true }));

  /** Puts an issue into the composer: to go on with it, or as the start of a new one. */
  const openIssue = async (issue: IssueRecord, as: 'edit' | 'copy') => {
    if (!(await mayReplace())) return;
    setBodies({ ...issue.content });
    settle(issue.content);
    setTab(issue.languages.includes(locale) ? locale : issue.languages[0] ?? locale);
    setAudience(issue.audience);
    setTemplateKey(as === 'copy' ? null : issue.templateKey);
    setImage(null);
    setImageAlt(as === 'edit' ? issue.imageAlt ?? '' : '');
    const at = as === 'edit' && issue.status === 'SCHEDULED' ? issue.scheduledAt : null;
    setScheduleAt(at ? localDateTimeValue(new Date(at)) : '');
    setEditing(as === 'edit' ? { id: issue.id, scheduledAt: at, hasImage: !!issue.imageUrl } : null);
    setPreviewHtml(null);
    setError(null);
    setResult(as === 'copy' ? n.copied : null);
    setSection('compose');
  };

  const startNew = async () => {
    if (!(await mayReplace())) return;
    const blank = { [locale]: emptyIssue() } as Bodies;
    setBodies(blank);
    settle(blank);
    setTab(locale);
    setTemplateKey(null);
    setImage(null);
    setImageAlt('');
    setScheduleAt('');
    setEditing(null);
    setPreviewHtml(null);
    setError(null);
    setResult(null);
  };
  const patch = (changes: Partial<NewsletterIssueContent>) =>
    setBodies((prev) => ({ ...prev, [tab]: { ...(prev[tab] ?? emptyIssue()), ...changes } }));

  const patchTip = (index: number, changes: Partial<NewsletterTip>) =>
    patch({ tips: (bodies[tab]?.tips ?? []).map((tip, i) => (i === index ? { ...tip, ...changes } : tip)) });

  const addTip = () => patch({ tips: [...(bodies[tab]?.tips ?? []), { emoji: '✅', title: '', body: '' }] });
  const removeTip = (index: number) => patch({ tips: (bodies[tab]?.tips ?? []).filter((_, i) => i !== index) });

  const applyTemplate = async (template: TemplateRecord) => {
    if (!(await mayReplace())) return;
    // All three languages at once — the point of the library is that the issue
    // is already written for every reader.
    setBodies({ ...template.content });
    settle(template.content); // a library issue is not the reader's own typing
    // A new issue, not the saved one with other words in it.
    setEditing(null);
    setAudience(template.audience);
    setTemplateKey(template.key);
    setPreviewHtml(null);
    setResult(null);
    setError(null);
  };

  const pickImage = async (file: File) => {
    const invalid = await validateAnnouncementImage(file);
    if (fileRef.current) fileRef.current.value = '';
    if (invalid) {
      setError({
        unsupported: n.imageUnsupported,
        tooLarge: n.imageTooLarge.replace('{mb}', String(ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024))),
        unreadable: n.imageUnreadable,
      }[invalid]);
      return;
    }
    setError(null);
    setImage({ file });
  };

  const loadPreview = async () => {
    setError(null);
    const res = await sendRequest('/api/admin/newsletters/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: bodies, audience, locale: tab, asRole: previewAs, ...(editing?.hasImage && !image ? { newsletterId: editing.id } : {}) }),
    });
    if (!res.ok) {
      setPreviewHtml(null);
      setError(n.previewEmpty);
      return;
    }
    const data = await res.json();
    setPreviewHtml(data.html);
  };

  /**
   * Shared by all the verbs; returns the saved issue's id. `keep` stores the text
   * without touching the schedule of an issue that has one.
   */
  const submit = async (action: 'draft' | 'schedule' | 'send' | 'keep'): Promise<string | null> => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.set('content', JSON.stringify(bodies));
      form.set('audience', audience);
      if (!editing) form.set('action', action === 'keep' ? 'draft' : action);
      else if (action === 'draft' || action === 'schedule') form.set('action', action);
      if (templateKey) form.set('templateKey', templateKey);
      if (action === 'schedule') form.set('scheduledAt', new Date(scheduleAt).toISOString());
      if (image) {
        form.set('image', image.file);
        form.set('imageAlt', imageAlt);
      } else if (editing?.hasImage) form.set('imageAlt', imageAlt);
      else if (editing) form.set('removeImage', 'true');

      let res = editing
        ? await fetch(`/api/admin/newsletters/${editing.id}`, { method: 'PATCH', body: form })
        : await fetch('/api/admin/newsletters', { method: 'POST', body: form });
      if (res.ok && editing && action === 'send') {
        res = await fetch(`/api/admin/newsletters/${editing.id}/send`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'now' }),
        });
      }
      const data = await res.json().catch(() => ({}));
      const savedId: string | null = data.id ?? editing?.id ?? null;
      const remember = (scheduledAt: string | null) => {
        if (!savedId) return;
        setEditing({ id: savedId, scheduledAt, hasImage: !!image || !!editing?.hasImage });
        setImage(null);
      };
      if (!res.ok) {
        if (data.status === 'DRAFT') remember(null);
        // Over the month's broadcast band: nothing was sent. The issue itself is
        // kept — but as a DRAFT, never left armed, or the cron would mail it
        // unattended after we said it had not been sent. The refusal sentence
        // says so (`status` in the 403 body), and the history refresh below
        // shows the draft.
        setError(quotaMessage(data) ?? adminFailure(res, data, t, { fallback: n.errorGeneric }));
        await Promise.all([fetchHistory(), refreshQuota()]);
        return null;
      }

      settle(bodies);
      if (action === 'send') {
        // It is out: what is written from here on is the next issue.
        setEditing(null);
        setScheduleAt('');
      } else remember(action === 'schedule' ? new Date(scheduleAt).toISOString() : action === 'keep' ? editing?.scheduledAt ?? null : null);
      if (action === 'draft') setScheduleAt('');
      if (action === 'draft') setResult(n.savedDraft);
      else if (action === 'schedule') setResult(n.scheduled.replace('{when}', formatDateTime(scheduleAt, locale)));
      else if (data.dispatch) {
        // How many copies wait on the mail queue and roughly for how long (#2951).
        const queuedLine = mailQueueNoticeText(data.mailQueue, t.mailQueue);
        setResult(
          [
            n.sentResult
              .replace('{sent}', String(data.dispatch.sent))
              .replace('{recipients}', String(data.dispatch.recipients))
              .replace('{skipped}', String(data.dispatch.skipped))
              .replace('{failed}', String(data.dispatch.failed)),
            queuedLine,
          ]
            .filter(Boolean)
            .join(' ')
        );
      }
      await Promise.all([fetchHistory(), refreshQuota()]);
      return savedId;
    } catch {
      setError(n.errorGeneric);
      return null;
    } finally {
      setBusy(false);
    }
  };

  // A test needs a saved row (the image travels with it), so an unsaved
  // composer is saved as a draft first, and the next save writes to that same
  // draft. An issue on the schedule keeps its time.
  const sendTest = async () => {
    const id = await submit('keep');
    if (!id) return;
    setBusy(true);
    try {
      const res = await sendRequest(`/api/admin/newsletters/${id}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'test' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.emailSent === false) setError(t.adminErrors.mail_failed);
      else if (res.ok) setResult(n.sendTestDone.replace('{email}', data.to ?? ''));
      else setError(adminFailure(res, data, t, { fallback: n.errorGeneric }));
    } finally {
      setBusy(false);
    }
  };

  const rowAction = async (id: string, body: object, method: 'PATCH' | 'POST' | 'DELETE', path = '') => {
    setRowBusy(true);
    try {
      const res = await sendRequest(`/api/admin/newsletters/${id}${path}`, {
        method,
        ...(method === 'DELETE' ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) toast(quotaMessage(data) ?? adminFailure(res, data, t, { fallback: n.errorGeneric }), 'error');
      else {
        // A send from the history row: say how much waits on the mail queue (#2951).
        const queuedLine = mailQueueNoticeText(data?.mailQueue, t.mailQueue);
        if (queuedLine) toast(queuedLine);
        // Sent, cancelled or deleted here: the composer must not write to it any more.
        setEditing((e) => (e?.id === id ? null : e));
      }
      await Promise.all([fetchHistory(), refreshQuota()]);
    } finally {
      setRowBusy(false);
      setDeleteId(null);
    }
  };

  const saveCadence = async () => {
    setCadenceSaved(false);
    const res = await sendRequest('/api/admin/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        newsletterSchedule: cadence,
        newsletterAudience: cadenceAudience,
        newsletterSendHour: cadenceHour,
      }),
    });
    if (res.ok) setCadenceSaved(true);
    else toast(await refusal(res, n.errorGeneric), 'error');
  };

  const audienceOptions = [
    { value: 'MENTEE', label: n.audienceMentee },
    { value: 'MENTOR', label: n.audienceMentor },
    { value: 'BOTH', label: n.audienceBoth },
  ];

  const statusLabel: Record<IssueRecord['status'], string> = {
    DRAFT: n.statusDraft,
    SCHEDULED: n.statusScheduled,
    SENDING: n.statusSending,
    SENT: n.statusSent,
    CANCELED: n.statusCanceled,
  };
  const statusVariant: Record<IssueRecord['status'], 'default' | 'info' | 'warning' | 'success' | 'danger'> = {
    DRAFT: 'default',
    SCHEDULED: 'info',
    SENDING: 'warning',
    SENT: 'success',
    CANCELED: 'danger',
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{n.title}</h1>
        <p className="text-gray-500 mt-1">{n.subtitle}</p>
      </div>

      <TabStrip
        variant="segment"
        label={n.title}
        tabs={sections.map((key) => ({ key, label: n.tabs[key] }))}
        active={section}
        onSelect={setSection}
        idPrefix="newsletter-page-tab"
      />
      {/* Hidden, not unmounted: the issue being written survives a look at the record. */}
      <div role="tabpanel" aria-labelledby="newsletter-page-tab-compose" hidden={section !== 'compose'} className="space-y-6">
      {/* ── The curated library ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{n.libraryTitle}</CardTitle>
          <p className="text-sm text-gray-500 mt-1">{n.libraryHint}</p>
        </CardHeader>
        <div className="p-4 pt-0">
          {templateOptions.failed ? <OptionsError of={[templateOptions]} /> : templateOptions.loading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
              {Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
            </div>
          ) : templates.length === 0 ? (
            <p className="text-sm text-gray-500">{n.libraryEmpty}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="newsletter-library">
              {templates.map((template) => (
                <div key={template.key} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
                  <div className="flex items-start gap-2">
                    <span className="text-xl" aria-hidden>{template.emoji}</span>
                    <p className="flex-1 text-sm font-medium text-gray-900 dark:text-gray-100">
                      {(template.content[locale] ?? template.content.en).subject}
                    </p>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <Badge variant={template.audience === 'MENTEE' ? 'info' : template.audience === 'MENTOR' ? 'purple' : 'success'}>
                      {template.audience === 'MENTEE' ? n.audienceMentee : template.audience === 'MENTOR' ? n.audienceMentor : n.audienceBoth}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => void applyTemplate(template)}
                      data-testid={`newsletter-template-${template.key}`}
                      className="text-sm font-medium text-blue-700 hover:underline dark:text-blue-300"
                    >
                      {n.libraryUse}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      {/* ── Composer ────────────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{editing ? n.composeEditTitle : n.composeTitle}</CardTitle>
          {editing && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500 dark:text-gray-400" data-testid="newsletter-editing">
              <span>{editing.scheduledAt ? n.editingScheduled.replace('{when}', formatDateTime(editing.scheduledAt, locale)) : n.editingDraft}</span>
              <button type="button" onClick={() => void startNew()} data-testid="newsletter-start-new" className="font-medium text-blue-700 hover:underline dark:text-blue-300">
                {n.startNew}
              </button>
            </div>
          )}
        </CardHeader>
        <div className="space-y-4 p-4 pt-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
            <Select
              label={n.audience}
              hint={n.audienceHint}
              options={audienceOptions}
              value={audience}
              onChange={(e) => setAudience(e.target.value as NewsletterAudience)}
            />
              <p role="status" className="mt-1 min-h-5 text-sm text-gray-700 dark:text-gray-200" data-testid="newsletter-reach">
                {reach && [n.reach.replace('{n}', String(reach.recipients)), reach.optedOut > 0 && n.reachOptedOut.replace('{n}', String(reach.optedOut))].filter(Boolean).join(' ')}
              </p>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{n.preview}</span>
              <div className="flex gap-2">
                <Select
                  aria-label={n.previewAs}
                  options={[
                    { value: 'MENTEE', label: n.previewAsMentee },
                    { value: 'MENTOR', label: n.previewAsMentor },
                  ]}
                  value={previewAs}
                  onChange={(e) => setPreviewAs(e.target.value as 'MENTEE' | 'MENTOR')}
                />
                <Button type="button" variant="secondary" onClick={loadPreview} data-testid="newsletter-preview-btn">
                  {n.previewRefresh}
                </Button>
              </div>
            </div>
          </div>

          {/* One tab per language, with a written/empty marker so a half-done
              issue is visible rather than silently sent in one language. */}
          <div className="flex flex-wrap gap-2" role="tablist" onKeyDown={tabKeys}>
            {locales.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={tab === l}
                tabIndex={tab === l ? 0 : -1}
                onClick={() => setTab(l)}
                data-testid={`newsletter-tab-${l}`}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  tab === l
                    ? 'bg-blue-600 text-white'
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200'
                }`}
              >
                {l.toUpperCase()} · {isFilled(bodies[l]) ? n.languageFilled : n.languageEmpty}
              </button>
            ))}
          </div>

          <Input
            label={n.subject}
            placeholder={n.subjectPlaceholder}
            maxLength={TEXT_LIMITS.newsletterSubject}
            value={current.subject}
            onChange={(e) => patch({ subject: e.target.value })}
            data-testid="newsletter-subject"
          />
          <Input
            label={n.preheader}
            placeholder={n.preheaderPlaceholder}
            maxLength={TEXT_LIMITS.newsletterPreheader}
            value={current.preheader ?? ''}
            onChange={(e) => patch({ preheader: e.target.value })}
          />
          <div>
            <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{n.intro}</span>
            <Textarea
              rows={3}
              aria-label={n.introPlaceholder}
              placeholder={n.introPlaceholder}
              maxLength={TEXT_LIMITS.newsletterIntro}
              showCounter
              value={current.intro}
              onChange={(e) => patch({ intro: e.target.value })}
              data-testid="newsletter-intro"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{n.tips}</span>
              <span className="text-xs text-gray-400">{n.tipsHint}</span>
            </div>
            <div className="space-y-3">
              {current.tips.map((tip, i) => (
                <div key={i} className="rounded-xl border border-gray-200 p-3 dark:border-gray-700">
                  <div className="flex gap-2">
                    <input
                      aria-label={n.tipEmojiLabel}
                      value={tip.emoji}
                      onChange={(e) => patchTip(i, { emoji: e.target.value })}
                      className="w-14 rounded-lg border border-gray-300 px-2 py-2 text-center text-lg dark:border-gray-600 dark:bg-gray-800"
                    />
                    <input
                      aria-label={n.tipTitlePlaceholder}
                      placeholder={n.tipTitlePlaceholder}
                      maxLength={TEXT_LIMITS.newsletterTipTitle}
                      value={tip.title}
                      onChange={(e) => patchTip(i, { title: e.target.value })}
                      data-testid={`newsletter-tip-title-${i}`}
                      // `min-w-0` with `flex-1`: without it the field keeps its
                      // intrinsic min-content width — which is the German
                      // placeholder — and the row pushes the composer past a
                      // 360px viewport (#2310).
                      className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800"
                    />
                    {current.tips.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeTip(i)}
                        aria-label={n.removeTip}
                        className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <Textarea
                    rows={2}
                    aria-label={n.tipBodyPlaceholder}
                    placeholder={n.tipBodyPlaceholder}
                    maxLength={TEXT_LIMITS.newsletterTipBody}
                    value={tip.body}
                    onChange={(e) => patchTip(i, { body: e.target.value })}
                    className="mt-2"
                  />
                </div>
              ))}
            </div>
            {current.tips.length < NEWSLETTER_MAX_TIPS && (
              <Button type="button" variant="ghost" onClick={addTip} className="mt-2" data-testid="newsletter-add-tip">
                <Plus className="mr-1 h-4 w-4" />
                {n.addTip}
              </Button>
            )}
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{n.action}</span>
            <Textarea
              rows={2}
              aria-label={n.actionPlaceholder}
              placeholder={n.actionPlaceholder}
              maxLength={TEXT_LIMITS.newsletterAction}
              value={current.action ?? ''}
              onChange={(e) => patch({ action: e.target.value })}
            />
          </div>

          {/* Only meaningful when mentors are in the audience — for a mentee-only
              issue the block would never be rendered to anybody. */}
          {audience !== 'MENTEE' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">{n.mentorNote}</span>
                <span className="text-xs text-gray-400">{n.mentorNoteHint}</span>
              </div>
              <Textarea
                rows={2}
                aria-label={n.mentorNotePlaceholder}
                placeholder={n.mentorNotePlaceholder}
                maxLength={TEXT_LIMITS.newsletterMentorNote}
                value={current.mentorNote ?? ''}
                onChange={(e) => patch({ mentorNote: e.target.value })}
              />
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label={n.ctaLabel}
              placeholder={n.ctaLabelPlaceholder}
              maxLength={TEXT_LIMITS.newsletterCtaLabel}
              value={current.cta?.label ?? ''}
              onChange={(e) => patch({ cta: { label: e.target.value, url: current.cta?.url ?? '' } })}
            />
            <Input
              label={n.ctaUrl}
              placeholder={n.ctaUrlPlaceholder}
              maxLength={TEXT_LIMITS.newsletterCtaUrl}
              value={current.cta?.url ?? ''}
              onChange={(e) => patch({ cta: { label: current.cta?.label ?? '', url: e.target.value } })}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-gray-300">{n.image}</span>
            <input
              ref={fileRef}
              type="file"
              accept={ANNOUNCEMENT_IMAGE_ACCEPT}
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) pickImage(f); }}
            />
            {image || editing?.hasImage ? (
              <div className="flex flex-wrap items-center gap-3">
                {/* The picked file is described, not rendered.
                    A thumbnail would mean `URL.createObjectURL(file)` reaching an
                    `src` attribute, and that flow — DOM read (`input.files`) into
                    a rendered URL — is what CodeQL's js/xss-through-dom reports
                    (high, #1470). In practice it is a false positive: the browser
                    only ever mints `blob:` there. But neither a validating helper
                    nor an inline `startsWith('blob:')` guard is a barrier CodeQL
                    accepts (both verified locally against the real query), so the
                    honest options were to remove the flow or to suppress a
                    high-severity alert in a repo that has never suppressed one.
                    The name and size are what an admin actually checks after
                    picking a file, and the hero image itself is visible in the
                    preview once the issue is saved. */}
                <span className="inline-flex items-center gap-2 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                  <ImagePlus className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="max-w-[16rem] truncate" data-testid="newsletter-image-name">{image ? image.file.name : n.imageSaved}</span>
                  {image && <span className="text-xs text-gray-400">{Math.round(image.file.size / 1024)} KB</span>}
                </span>
                <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}>{n.imageReplace}</Button>
                <Button type="button" variant="ghost" onClick={() => { setImage(null); setImageAlt(''); setEditing((e) => e && { ...e, hasImage: false }); if (fileRef.current) fileRef.current.value = ''; }}>
                  {n.imageRemove}
                </Button>
                <label className="block w-full text-xs text-gray-600 dark:text-gray-300">
                  {t.imageViewer.altLabel}
                  <input
                    type="text"
                    value={imageAlt}
                    maxLength={TEXT_LIMITS.imageAltText}
                    onChange={(e) => setImageAlt(e.target.value)}
                    data-testid="newsletter-image-alt"
                    className="mt-0.5 block w-full rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100"
                  />
                  <span className="mt-0.5 block text-[11px] text-gray-500 dark:text-gray-400">{t.imageViewer.altHint}</span>
                </label>
              </div>
            ) : (
              <Button type="button" variant="secondary" onClick={() => fileRef.current?.click()}>
                <ImagePlus className="mr-1 h-4 w-4" />
                {n.imageAdd}
              </Button>
            )}
            <p className="mt-1 text-xs text-gray-400">
              {n.imageHint.replace('{mb}', String(ANNOUNCEMENT_IMAGE_MAX_BYTES / (1024 * 1024)))}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3 border-t border-gray-200 pt-4 dark:border-gray-700">
            <May permission="content.write"><Button type="button" variant="secondary" loading={busy} onClick={() => submit('draft')} data-testid="newsletter-save-draft">
              {n.saveDraft}
            </Button>
            <Button type="button" variant="secondary" loading={busy} onClick={sendTest} data-testid="newsletter-send-test">
              {n.sendTest}
            </Button></May>
            {/* Wraps and shrinks: at 360px the date control and its button do
                not fit on one line, and an unwrappable pair here dragged the
                whole page past the viewport (#2310). */}
            <div className="flex min-w-0 flex-wrap items-end gap-2">
              <div className="w-56 max-w-full">
                <Input
                  label={n.scheduleFor}
                  type="datetime-local"
                  value={scheduleAt}
                  min={`${localDayFromToday(0)}T00:00`}
                  onChange={(e) => setScheduleAt(e.target.value)}
                  data-testid="newsletter-schedule-at"
                />
                <PlannedThatDay at={scheduleAt} exceptId={editing?.id} />
              </div>
              <May permission="content.write"><Button type="button" variant="secondary" disabled={!scheduleAt} loading={busy} onClick={() => submit('schedule')} data-testid="newsletter-schedule">
                {n.scheduleButton}
              </Button></May>
            </div>
            <May permission="content.write"><Button type="button" loading={busy} disabled={filledLocales.length === 0} onClick={async () => {
              // A sent issue can be neither changed nor taken back.
              if (await confirm({ message: reach ? n.sendConfirmCount.replace('{n}', String(reach.recipients)) : n.sendConfirm, confirmLabel: n.sendNow })) void submit('send');
            }} data-testid="newsletter-send-now">
              <Send className="mr-1 h-4 w-4" />
              {n.sendNow}
            </Button></May>
          </div>

          {/* What sending costs, before it is spent. Every issue is metered,
              unlike an announcement, which only spends the band when its
              e-mail box is ticked. */}
          <BroadcastQuotaLine quota={quota} />

          {result && <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950/40 dark:text-green-200" data-testid="newsletter-result">{result}</p>}
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200" data-testid="newsletter-error">{error}</p>}

          {previewHtml && (
            <iframe
              title={n.preview}
              srcDoc={previewHtml}
              // Fully sandboxed: no allow-* token at all, so the preview document
              // gets an opaque origin and script, forms and navigation are all
              // disabled (CodeQL flagged this srcdoc as an HTML sink, #1470).
              //
              // `srcDoc` renders composed HTML *inside the admin's own page*.
              // Every value in it is escaped by renderNewsletterHtml, but "our
              // own renderer escapes it" is one bug away from being false, and
              // the blast radius without this attribute is an admin session. An
              // e-mail body needs none of the capabilities being withheld — mail
              // clients do not run script either, so a preview that could is not
              // a faithful preview.
              sandbox=""
              data-testid="newsletter-preview"
              className="h-[520px] w-full rounded-xl border border-gray-200 bg-white dark:border-gray-700"
            />
          )}
        </div>
      </Card>
      </div>

      <div role="tabpanel" aria-labelledby="newsletter-page-tab-issues" hidden={section !== 'issues'} className="space-y-6">
      {/* ── The record ──────────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{n.historyTitle}</CardTitle>
        </CardHeader>
        <div className="p-4 pt-0">
          {historyLoading ? (
            <SkeletonRows rows={3} />
          ) : historyFailed ? (
            <LoadErrorLine onRetry={() => void fetchHistory()} />
          ) : history.length === 0 ? (
            <p className="text-sm text-gray-500">{n.historyEmpty}</p>
          ) : (
            <ul className="divide-y divide-gray-200 dark:divide-gray-700" data-testid="newsletter-history">
              {history.map((issue) => (
                <li key={issue.id} className="py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={statusVariant[issue.status]}>{statusLabel[issue.status]}</Badge>
                        <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{issue.subject}</span>
                        <span className="text-xs text-gray-400">{issue.languages.map((l) => l.toUpperCase()).join(' · ')}</span>
                      </div>
                      <p className="mt-1 text-xs text-gray-500">
                        {issue.audience === 'MENTEE' ? n.audienceMentee : issue.audience === 'MENTOR' ? n.audienceMentor : n.audienceBoth}
                        {issue.sentAt && <> · {fillTemplate(n.metaSentAt, { when: <RelativeTime date={issue.sentAt} /> })}</>}
                        {!issue.sentAt && issue.scheduledAt && ` · ${n.metaScheduled.replace('{when}', formatDateTime(issue.scheduledAt, locale))}`}
                        {issue.createdBySystem && ` · ${n.queuedBySystem}`}
                      </p>
                      <BroadcastQuotaHoldLine hold={issue.quotaHold} testId={`newsletter-quota-hold-${issue.id}`} />
                      {issue.status === 'SENT' && (
                        <p className="mt-1 text-xs text-gray-500">
                          {n.metaRecipients.replace('{n}', String(issue.recipientCount))}
                          {' · '}{n.metaSent.replace('{n}', String(issue.sentCount))}
                          {issue.skippedCount > 0 && ` · ${n.metaSkipped.replace('{n}', String(issue.skippedCount))}`}
                          {issue.failedCount > 0 && ` · ${n.metaFailed.replace('{n}', String(issue.failedCount))}`}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {issue.recipientCount > 0 && (
                        <Button
                          type="button"
                          variant="ghost"
                          aria-expanded={shownRecipients === issue.id}
                          onClick={() => setShownRecipients((open) => (open === issue.id ? null : issue.id))}
                          data-testid={`newsletter-row-recipients-${issue.id}`}
                        >
                          {n.recipients}
                        </Button>
                      )}
                      {issue.status !== 'SENDING' && (
                        <May permission="content.write"><Button
                          type="button"
                          variant="secondary"
                          disabled={rowBusy}
                          onClick={() => void openIssue(issue, issue.status === 'DRAFT' || issue.status === 'SCHEDULED' ? 'edit' : 'copy')}
                          data-testid={`newsletter-row-open-${issue.id}`}
                        >
                          {issue.status === 'DRAFT' || issue.status === 'SCHEDULED' ? t.common.edit : t.announcements.reuse}
                        </Button></May>
                      )}
                      {(issue.status === 'DRAFT' || issue.status === 'SCHEDULED') && (
                        <May permission="content.write"><Button
                          type="button"
                          variant="secondary"
                          disabled={rowBusy}
                          onClick={async () => {
                            if (await confirm({ message: n.rowSendConfirm.replace('{subject}', issue.subject), confirmLabel: n.rowSend })) void rowAction(issue.id, { mode: 'now' }, 'POST', '/send');
                          }}
                          data-testid={`newsletter-row-send-${issue.id}`}
                        >
                          {n.rowSend}
                        </Button></May>
                      )}
                      {issue.status === 'SCHEDULED' && (
                        <May permission="content.write"><Button type="button" variant="ghost" disabled={rowBusy} onClick={() => rowAction(issue.id, { action: 'cancel' }, 'PATCH')}>
                          {n.rowCancel}
                        </Button></May>
                      )}
                      {(issue.status === 'DRAFT' || issue.status === 'CANCELED') && (
                        <May permission="content.write"><button
                          type="button"
                          onClick={() => setDeleteId(issue.id)}
                          aria-label={n.rowDelete}
                          title={n.rowDelete}
                          className="rounded-lg p-2 text-gray-400 hover:bg-gray-100 hover:text-red-600 dark:hover:bg-gray-800"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button></May>
                      )}
                    </div>
                  </div>
                  {shownRecipients === issue.id && <NewsletterRecipients id={issue.id} />}
                </li>
              ))}
            </ul>
          )}
          {!historyLoading && !historyFailed && <ListPager page={page} pageSize={HISTORY_PAGE} total={historyTotal} onPage={setPage} testId="newsletter-pager" />}
        </div>
      </Card>
      </div>

      <div role="tabpanel" aria-labelledby="newsletter-page-tab-schedule" hidden={section !== 'schedule'} className="space-y-6">
      {/* ── The automatic cadence ───────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>{n.cadenceTitle}</CardTitle>
          <p className="text-sm text-gray-500 mt-1">{n.cadenceHint}</p>
        </CardHeader>
        {cadenceState === 'failed' && <div className="px-4"><LoadErrorLine onRetry={() => void loadCadence()} testId="cadence-load-error" /></div>}
        <div className="grid gap-4 p-4 pt-0 sm:grid-cols-4">
          <Select
            label={n.cadenceTitle}
            options={[
              { value: 'off', label: n.cadenceOff },
              { value: 'weekly', label: n.cadenceWeekly },
              { value: 'biweekly', label: n.cadenceBiweekly },
              { value: 'monthly', label: n.cadenceMonthly },
            ]}
            value={cadence}
            onChange={(e) => setCadence(e.target.value)}
            data-testid="newsletter-cadence"
          />
          <Select
            label={n.cadenceAudience}
            options={audienceOptions}
            value={cadenceAudience}
            onChange={(e) => setCadenceAudience(e.target.value as NewsletterAudience)}
          />
          <Input
            label={n.cadenceHour}
            type="number"
            min={0}
            max={23}
            value={cadenceHour}
            onChange={(e) => setCadenceHour(e.target.value)}
          />
          <div className="flex items-end gap-2">
            <May permission="content.write"><Button type="button" variant="secondary" disabled={cadenceState !== 'ready'} onClick={saveCadence} data-testid="newsletter-cadence-save">
              {n.cadenceSave}
            </Button></May>
            {cadenceSaved && <span className="pb-2 text-sm text-green-700 dark:text-green-300">{n.cadenceSaved}</span>}
          </div>
        </div>
      </Card>
      </div>

      <ConfirmDialog
        open={!!deleteId}
        title={n.rowDeleteTitle}
        message={n.rowDeleteConfirm}
        confirmLabel={n.rowDelete}
        cancelLabel={n.rowCancel}
        variant="danger"
        loading={rowBusy}
        onConfirm={() => deleteId && rowAction(deleteId, {}, 'DELETE')}
        onCancel={() => setDeleteId(null)}
      />
    </div>
  );
}
