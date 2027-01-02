'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Pause, Pencil, Play, Send, Trash2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { parseGateError } from '@/lib/upgradePrompt';
import type { PremiumFeature } from '@/lib/entitlementsCatalog';
import { PremiumAnalyticsLocked } from '@/components/admin/PremiumAnalyticsLocked';
import { useLocale, useT } from '@/i18n/client';
import { intlLocaleFor } from '@/lib/intlLocale';
import { formatTime } from '@/lib/relativeTime';
import { availableReports, REPORT_DEFINITIONS } from '@/lib/reports/definitions';
import { useCapabilities } from '@/lib/capabilitiesClient';
import { CADENCES, FORMATS, SUBSCRIPTION_LOCALES } from '@/lib/reportSubscriptions';
import { LoadErrorCard } from '@/components/ui/LoadErrorCard';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { sendRequest } from '@/lib/sendRequest';
import { OptionsError } from '@/components/ui/OptionsError';
import { useStaffOptions } from '@/lib/useOptions';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { ReportSlicePickers, useSliceAttributes, useSliceText, type SliceAttribute } from '@/components/admin/ReportSlice';
import { May } from '@/lib/adminTierClient';

// /admin/reports/subscriptions (#1905): the org's scheduled reports. The
// rules — what is valid, who may receive, when it is due — are all server-side
// (src/lib/reportSubscriptions.ts, src/lib/reportSubscriptionAdmin.ts); this
// screen only collects the choice and shows what the API answers, including
// why a delivery was skipped.

interface Send {
  periodKey: string;
  status: 'SENT' | 'SKIPPED' | 'FAILED' | 'CLAIMED';
  error: string | null;
  sentAt: string;
}
interface Subscription {
  id: string;
  reportKey: string;
  /** The stored slice: { segmentBy, segment? }. */
  params: unknown;
  cadence: 'WEEKLY' | 'MONTHLY' | 'QUARTERLY';
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  hour: number;
  locale: 'en' | 'tr' | 'de';
  format: 'EMAIL_SUMMARY' | 'CSV' | 'XLSX';
  recipientEmail: string | null;
  recipientName: string | null;
  recipientUser: { id: string; fullName: string; email: string; isActive: boolean } | null;
  isActive: boolean;
  lastSentAt: string | null;
  sends: Send[];
}

function pick(obj: unknown, path: string): string {
  const v = path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj);
  return typeof v === 'string' ? v : path;
}

const BLANK = {
  reportKey: REPORT_DEFINITIONS[0].key,
  kind: 'external' as 'team' | 'external',
  recipientUserId: '',
  recipientEmail: '',
  recipientName: '',
  cadence: 'WEEKLY' as string,
  dayOfWeek: 1,
  dayOfMonth: 1,
  hour: 7,
  locale: 'en' as string,
  format: 'EMAIL_SUMMARY' as string,
  segmentBy: '',
  segment: '',
};

type Schedule = Pick<typeof BLANK, 'cadence' | 'dayOfWeek' | 'dayOfMonth' | 'hour' | 'locale' | 'format' | 'segmentBy' | 'segment'>;

const isSliceable = (reportKey: string) => !!REPORT_DEFINITIONS.find((d) => d.key === reportKey)?.segmentSubject;

/** What the API takes for a schedule, from the form of a new or an existing one. */
const scheduleBody = (s: Schedule) => ({
  cadence: s.cadence,
  dayOfWeek: s.cadence === 'WEEKLY' ? s.dayOfWeek : null,
  dayOfMonth: s.cadence === 'WEEKLY' ? null : s.dayOfMonth,
  hour: s.hour,
  locale: s.locale,
  format: s.format,
});

const sliceBody = (s: Schedule, reportKey: string) =>
  isSliceable(reportKey) && s.segmentBy ? { segmentBy: s.segmentBy, segment: s.segment.trim() || null } : { segmentBy: null, segment: null };

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** When, in which language and form, and which slice: the part that can be changed later. */
function ScheduleFields({ value, onChange, reportKey, attributes, localTime }: {
  value: Schedule;
  onChange: (patch: Partial<Schedule>) => void;
  reportKey: string;
  attributes: SliceAttribute[];
  /** An hour in UTC on the reader's own clock; '' where the two agree. */
  localTime: (hour: number) => string;
}) {
  const U = useT().reportSubscriptions.ui;
  return (
    <>
      <Select
        label={U.cadenceLabel}
        value={value.cadence}
        onChange={(e) => onChange({ cadence: e.target.value })}
        options={CADENCES.map((c) => ({ value: c, label: U.cadences[c] }))}
      />
      {value.cadence === 'WEEKLY' ? (
        <Select
          label={U.weekday}
          value={String(value.dayOfWeek)}
          onChange={(e) => onChange({ dayOfWeek: Number(e.target.value) })}
          options={U.weekdays.map((d, i) => ({ value: String(i + 1), label: d }))}
        />
      ) : (
        <Input label={U.dayOfMonth} type="number" min={1} max={28} value={value.dayOfMonth} onChange={(e) => onChange({ dayOfMonth: Number(e.target.value) })} />
      )}
      <Select
        label={U.hour}
        value={String(value.hour)}
        onChange={(e) => onChange({ hour: Number(e.target.value) })}
        options={HOURS.map((hour) => ({ hour, utc: `${String(hour).padStart(2, '0')}:00 UTC`, local: localTime(hour) }))
          .sort((x, y) => (x.local || x.utc).localeCompare(y.local || y.utc))
          .map(({ hour, utc, local }) => ({ value: String(hour), label: local ? `${local} (${utc})` : utc }))}
      />
      <Select
        label={U.language}
        value={value.locale}
        onChange={(e) => onChange({ locale: e.target.value })}
        options={SUBSCRIPTION_LOCALES.map((l) => ({ value: l, label: U.languages[l] }))}
      />
      <Select
        label={U.formatLabel}
        value={value.format}
        onChange={(e) => onChange({ format: e.target.value })}
        options={FORMATS.map((f) => ({ value: f, label: U.formats[f] }))}
      />
      {/* An org without attributes has nothing to slice by. */}
      {attributes.length > 0 && (
        <ReportSlicePickers
          attributes={attributes}
          sliceable={isSliceable(reportKey)}
          segmentBy={value.segmentBy}
          segment={value.segment}
          onChange={onChange}
        />
      )}
    </>
  );
}

export default function ReportSubscriptionsPage() {
  const capabilities = useCapabilities();
  const t = useT();
  const write = useAdminWrite();
  const locale = useLocale();
  const U = t.reportSubscriptions.ui;
  const toast = useToast();
  const [subs, setSubs] = useState<Subscription[] | null>(null);
  const [failed, setFailed] = useState(false);
  const newItem = useNewItem(subs?.length === 0);
  const [locked, setLocked] = useState(false);
  // Which entitlement the 403 named (#1745): export or analytics, read from its `code` body.
  const [lockedFeature, setLockedFeature] = useState<PremiumFeature>('REPORT_EXPORT');
  const staffOptions = useStaffOptions(!locked);
  const { options: attributeOptions, attributes } = useSliceAttributes(!locked);
  const sliceText = useSliceText(attributes);
  const [form, setForm] = useState<typeof BLANK>({ ...BLANK, locale });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Subscription | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await fetch('/api/admin/report-subscriptions').catch(() => null);
    if (!res) { setFailed(true); return; }
    if (res.status === 403) {
      const wall = await parseGateError(res);
      if (wall?.code === 'feature_locked') setLockedFeature(wall.feature);
      setLocked(true); setSubs([]); return;
    }
    if (res.ok) setSubs((await res.json()).subscriptions);
    else setFailed(true);
  }, []);
  useEffect(() => { load(); }, [load]);
  // The hour is stored in UTC. What it means on the reader's own clock is known in
  // the browser only, so it appears after mount; nothing to add where the two agree.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const localTime = (hour: number) => {
    if (!mounted) return '';
    const at = new Date();
    at.setUTCHours(hour, 0, 0, 0);
    if (at.getTimezoneOffset() === 0) return '';
    return formatTime(at, intlLocaleFor(locale));
  };

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const errorText = (code: string | undefined) => (code && (U.errors as Record<string, string>)[code]) || U.errors.generic;
  const reasonText = (code: string | null | undefined) => (code && (U.reasons as Record<string, string>)[code]) || code || '';
  const reportTitle = (key: string) => {
    const def = REPORT_DEFINITIONS.find((d) => d.key === key);
    return def ? pick(t.reports, def.titleKey) : key;
  };
  const schedule = (s: Subscription) => {
    const tpl = s.cadence === 'WEEKLY' ? U.scheduleWeekly : s.cadence === 'MONTHLY' ? U.scheduleMonthly : U.scheduleQuarterly;
    const day = s.cadence === 'WEEKLY' ? U.weekdays[(s.dayOfWeek ?? 1) - 1] : String(s.dayOfMonth);
    const local = localTime(s.hour);
    return tpl.replace('{day}', day).replace('{hour}', String(s.hour).padStart(2, '0')) + (local && ` (${U.hourLocal.replace('{time}', local)})`);
  };
  // Absolute on purpose: the German sentence is "Zuletzt gesendet am {date}",
  // which cannot take "vor 5 Tagen". The delivery history below is relative.
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

  const patchForm = (patch: Partial<Schedule>) => setForm((f) => ({ ...f, ...patch }));

  // The recipient and the report stay: another one is another subscription.
  const [editing, setEditing] = useState<{ sub: Subscription; draft: Schedule } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const startEdit = (s: Subscription) => {
    const { segmentBy = '', segment = '' } = (s.params ?? {}) as { segmentBy?: string; segment?: string };
    setEditError(null);
    setEditing({
      sub: s,
      draft: { cadence: s.cadence, dayOfWeek: s.dayOfWeek ?? 1, dayOfMonth: s.dayOfMonth ?? 1, hour: s.hour, locale: s.locale, format: s.format, segmentBy, segment },
    });
  };
  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const { sub, draft } = editing;
    const before = (sub.params ?? {}) as { segmentBy?: string; segment?: string };
    const sliceChanged = draft.segmentBy !== (before.segmentBy ?? '') || draft.segment.trim() !== (before.segment ?? '');
    setBusy(sub.id);
    setEditError(null);
    try {
      const res = await sendRequest(`/api/admin/report-subscriptions/${sub.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...scheduleBody(draft), ...(sliceChanged ? sliceBody(draft, sub.reportKey) : {}) }),
      });
      if (!res.ok) {
        setEditError(errorText((await res.json().catch(() => ({}))).code));
        return;
      }
      setEditing(null);
      await load();
    } finally {
      setBusy(null);
    }
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const res = await sendRequest('/api/admin/report-subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportKey: form.reportKey,
          ...scheduleBody(form),
          ...sliceBody(form, form.reportKey),
          ...(form.kind === 'team'
            ? { recipientUserId: form.recipientUserId || null }
            : { recipientEmail: form.recipientEmail || null, recipientName: form.recipientName || null }),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setFormError(errorText(body.code));
        return;
      }
      toast(U.created, 'success');
      setForm({ ...BLANK, locale });
      await load();
    } finally {
      setSaving(false);
    }
  };

  const testSend = async (s: Subscription) => {
    setBusy(s.id);
    try {
      const res = await sendRequest(`/api/admin/report-subscriptions/${s.id}/test`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (body.outcome === 'SENT') toast(U.testSent, 'success');
      else toast(U.testNotSent.replace('{reason}', reasonText(body.reason) || U.errors.generic), 'error');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (s: Subscription) => {
    setBusy(s.id);
    try {
      const res = await sendRequest(`/api/admin/report-subscriptions/${s.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !s.isActive }),
      });
      if (!res.ok) toast(errorText((await res.json().catch(() => ({}))).code), 'error');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await write(`/api/admin/report-subscriptions/${deleting.id}`, { method: 'DELETE' });
      setDeleting(null);
      await load();
    } finally {
      setBusy(null);
    }
  };

  if (locked) {
    return (
      <div>
        <h1 className="mb-6 text-2xl font-bold text-gray-900 dark:text-gray-100">{U.title}</h1>
        <PremiumAnalyticsLocked feature={lockedFeature} />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{U.title}</h1>
        <p className="mt-1 text-gray-500 dark:text-gray-400">{U.subtitle}</p>
      </div>

      <May permission="content.write"><NewItemCard item={newItem} title={U.newTitle} className="mb-6">
        <form onSubmit={create} className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid="report-sub-form">
          <Select
            label={U.report}
            value={form.reportKey}
            onChange={(e) => set('reportKey', e.target.value)}
            options={availableReports(capabilities).map((d) => ({ value: d.key, label: pick(t.reports, d.titleKey) }))}
          />
          <Select
            label={U.recipientKind}
            value={form.kind}
            onChange={(e) => set('kind', e.target.value as 'team' | 'external')}
            options={[{ value: 'external', label: U.recipientExternal }, { value: 'team', label: U.recipientTeam }]}
          />
          {form.kind === 'team' ? (
            <div>
            <Select
              label={U.teamMember}
              value={form.recipientUserId}
              onChange={(e) => set('recipientUserId', e.target.value)}
              placeholder={U.pickMember}
              options={staffOptions.items.map((p) => ({ value: p.id, label: p.fullName }))}
            />
            <OptionsError of={[staffOptions]} />
            </div>
          ) : (
            <>
              <Input label={U.email} type="email" value={form.recipientEmail} onChange={(e) => set('recipientEmail', e.target.value)} maxLength={320} required />
              <Input label={U.name} value={form.recipientName} onChange={(e) => set('recipientName', e.target.value)} maxLength={191} />
            </>
          )}
          <ScheduleFields value={form} onChange={patchForm} reportKey={form.reportKey} attributes={attributes} localTime={localTime} />
          <div className="sm:col-span-2">
            <OptionsError of={[attributeOptions]} />
            {formError && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-300" data-testid="report-sub-error">{formError}</p>}
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">{U.floorHint}</p>
            <Button type="submit" disabled={saving}>{U.create}</Button>
          </div>
        </form>
      </NewItemCard></May>

      {failed ? (
        <LoadErrorCard onRetry={() => void load()} />
      ) : subs === null ? (
        <SkeletonRows />
      ) : subs.length === 0 ? (
        <Card className="mb-6"><p className="text-sm text-gray-500 dark:text-gray-400" data-testid="report-subs-empty">{U.empty}</p></Card>
      ) : (
        <ul className="mb-6 space-y-3" data-testid="report-subs-list">
          {subs.map((s) => (
            <li key={s.id} data-testid={`report-sub-${s.id}`}>
              <Card>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-gray-100">
                      <CalendarClock className="mr-1.5 inline h-4 w-4 align-[-2px] text-gray-400" aria-hidden />
                      {reportTitle(s.reportKey)}
                    </p>
                    <p className="mt-0.5 break-words text-sm text-gray-600 dark:text-gray-300">
                      {s.recipientUser ? s.recipientUser.fullName : s.recipientName ? `${s.recipientName} · ${s.recipientEmail}` : s.recipientEmail}
                      {s.recipientUser && !s.recipientUser.isActive && <span className="text-amber-700 dark:text-amber-400" data-testid="report-sub-recipient-off"> ({t.common.accountOff})</span>}
                    </p>
                    {sliceText(s.params) && <p className="mt-0.5 break-words text-sm text-gray-600 dark:text-gray-300" data-testid="report-sub-slice">{sliceText(s.params)}</p>}
                    <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                      {schedule(s)} · {U.languages[s.locale]} · {U.formats[s.format]} ·{' '}
                      <span className={s.isActive ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                        {s.isActive ? U.active : U.paused}
                      </span>{' '}
                      · {s.lastSentAt ? U.lastSent.replace('{date}', date(s.lastSentAt)) : U.neverSent}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:shrink-0">
                    <May permission="content.write"><Button size="sm" variant="outline" onClick={() => testSend(s)} disabled={busy === s.id} data-testid="report-sub-test">
                      <Send className="mr-1 h-3.5 w-3.5" />{U.test}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => startEdit(s)} disabled={busy === s.id} aria-expanded={editing?.sub.id === s.id} data-testid="report-sub-edit">
                      <Pencil className="mr-1 h-3.5 w-3.5" />{t.common.edit}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => toggle(s)} disabled={busy === s.id} data-testid="report-sub-toggle">
                      {s.isActive ? <Pause className="mr-1 h-3.5 w-3.5" /> : <Play className="mr-1 h-3.5 w-3.5" />}
                      {s.isActive ? U.pause : U.resume}
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setDeleting(s)} disabled={busy === s.id} aria-label={`${U.delete}: ${reportTitle(s.reportKey)}`} title={`${U.delete}: ${reportTitle(s.reportKey)}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button></May>
                  </div>
                </div>
                {editing?.sub.id === s.id && (
                  <form onSubmit={saveEdit} className="mt-4 grid grid-cols-1 gap-4 border-t border-gray-100 pt-4 dark:border-gray-800 sm:grid-cols-2" data-testid="report-sub-edit-form">
                    <ScheduleFields
                      value={editing.draft}
                      onChange={(patch) => setEditing((e) => e && { ...e, draft: { ...e.draft, ...patch } })}
                      reportKey={s.reportKey}
                      attributes={attributes}
                      localTime={localTime}
                    />
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      {editError && <p role="alert" className="w-full text-sm text-red-700 dark:text-red-300">{editError}</p>}
                      <Button type="submit" size="sm" disabled={busy === s.id}>{t.common.save}</Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>{t.common.cancel}</Button>
                    </div>
                  </form>
                )}
                <details className="mt-3 text-sm">
                  <summary className="cursor-pointer text-gray-600 dark:text-gray-300">{U.history}</summary>
                  {s.sends.length === 0 ? (
                    <p className="mt-2 text-gray-500 dark:text-gray-400">{U.historyEmpty}</p>
                  ) : (
                    <ul className="mt-2 space-y-1" data-testid="report-sub-history">
                      {s.sends.map((h) => (
                        <li key={h.periodKey} className="text-gray-600 dark:text-gray-300">
                          <span className="font-mono text-xs">{h.periodKey.startsWith('test-') ? U.test_period : h.periodKey}</span> · <RelativeTime date={h.sentAt} /> ·{' '}
                          <strong>{U.statuses[h.status]}</strong>
                          {h.error && h.error !== 'test' ? ` — ${reasonText(h.error)}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={U.deleteTitle}
        message={U.deleteBody}
        confirmLabel={U.delete}
        cancelLabel={U.cancel}
        variant="danger"
        loading={busy === deleting?.id}
        onConfirm={remove}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
