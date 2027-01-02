'use client';

import { STICKY_SAVE } from '@/components/ui/stickyBar';
import { SettingNumberFields } from '@/components/admin/SettingNumberFields';
import { SETTING_NUMBERS, isSettingNumber } from '@/lib/settingNumbers';
import { tabKeys } from '@/components/ui/rovingKeys';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useRefusal } from '@/hooks/useRefusal';
import { sendRequest } from '@/lib/sendRequest';
import { SettingsFinder } from '@/components/admin/SettingsFinder';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { StarterPackCard } from '@/components/admin/StarterPackCard';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { DayListField } from '@/components/admin/DayListField';
import { ReminderLeadsField } from '@/components/admin/ReminderLeadsField';
import { parseBlackoutDates } from '@/lib/notificationChannelPrefs';
import { SettingProvenance } from '@/components/admin/SettingProvenance';
import type { SettingSource } from '@/lib/settings';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { useT, useLocale } from '@/i18n/client';
import { EmailOptOutProof } from '@/components/admin/EmailOptOutProof';
import { MailQueuePanel } from '@/components/admin/MailQueuePanel';
import { EmailSuppressionPanel } from '@/components/admin/EmailSuppressionPanel';
import { formatDateTime } from '@/lib/relativeTime';
import { EvaluationFrameworkEditor } from '@/components/EvaluationFrameworkEditor';
import { OfferLetterTemplateEditor } from '@/components/OfferLetterTemplateEditor';
import { EvaluationScheduleEditor } from '@/components/EvaluationScheduleEditor';
import { FirstContactAdvanceEditor } from '@/components/FirstContactAdvanceEditor';
import { StageSlaEditor } from '@/components/StageSlaEditor';
import { SlaDayModeCard } from '@/components/admin/SlaDayModeCard';
import { CrmBccCard } from '@/components/CrmBccCard';
import { TerminologyCard } from '@/components/admin/TerminologyCard';
import Link from 'next/link';
import { DEFAULT_BOARD_WIP_LIMIT } from '@/lib/boardWip';
import { useVertical } from '@/lib/verticalClient';
import { useSession } from 'next-auth/react';
import { DEFAULT_DECISION_WINDOW_DAYS, DEFAULT_TRIAL_LENGTH_DAYS, MAX_DECISION_WINDOW_DAYS, MAX_TRIAL_LENGTH_DAYS } from '@/lib/trialReminderRule';
import { verticalHasCapability } from '@/lib/verticals';
import { isValidWonTargetInput, SALES_TARGET_MAX } from '@/lib/salesTargetRule';
import { TwoFactorCoverageCard } from '@/components/admin/TwoFactorCoverageCard';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { coverageFor, isStricterMode, newlyHeldAtGate, parseRequire2faMode, rolesCoveredBy, type RoleCoverage } from '@/lib/twoFactorPolicyRule';
import { parseOutboundApprovalMode, type OutboundApprovalMode } from '@/lib/outboundApprovalRule';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { OptionsError } from '@/components/ui/OptionsError';
import { useStaffOptions } from '@/lib/useOptions';
import { useMailText } from '@/hooks/useMailText';
import { May } from '@/lib/adminTierClient';

// The delivery log answers "did our mail actually go out, and when?", and a
// newsletter or announcement send writes one EmailLog row per recipient — 50
// rows all stamped "25.08.2026 16:30" cannot tell a burst apart from a stall.
// The old `toLocaleString()` here carried seconds; keep them (#1422). For the
// same reason the log rows stay absolute: fifty rows reading "5 min. ago" say
// even less than fifty identical minutes.
const WITH_SECONDS: Intl.DateTimeFormatOptions = { second: '2-digit' };

const SETTINGS_TABS = ['general', 'security', 'notifications', 'pipeline', 'sales', 'evaluation', 'email', 'data'] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];
// The tabs the shared form has fields on; the others hold cards that save themselves.
const FORM_TABS = new Set<SettingsTab>(['general', 'security', 'notifications', 'pipeline', 'sales', 'evaluation']);
// Anchors older links and bookmarks still carry.
const TAB_OF_HASH: Record<string, SettingsTab> = { '#email': 'email', '#first-contact-advance': 'pipeline', '#default-lead-owner': 'sales' };

export default function AdminSettingsPage() {
  const t = useT();
  const refusal = useRefusal();
  const locale = useLocale();
  const { kind: mailKind, reason: mailReasonText } = useMailText();
  const mailUse = (rows: { category: string; transport: string; count: number }[]) => {
    const sums = new Map<string, { kind: string; transport: string; count: number }>();
    for (const { category, transport, count } of rows) {
      const kind = mailKind(category);
      const sum = sums.get(`${kind}-${transport}`) ?? { kind, transport, count: 0 };
      sum.count += count;
      sums.set(`${kind}-${transport}`, sum);
    }
    return [...sums.values()].sort((a, b) => b.count - a.count);
  };
  const [reminderDays, setReminderDays] = useState('14');
  // Meeting reminder lead times in minutes (#1636); '' = the built-in defaults.
  const [meetingLeads, setMeetingLeads] = useState('');
  const [defaultDuration, setDefaultDuration] = useState('');
  const [defaultCadence, setDefaultCadence] = useState('');
  const [endingLead, setEndingLead] = useState('14');
  const [retentionMonths, setRetentionMonths] = useState('12');
  // Notification history window (#1646) — a different thing from the one
  // above, which is about candidate records; the two hints say which is which.
  const [notificationRetentionDays, setNotificationRetentionDays] = useState('180');
  const [supportEmail, setSupportEmail] = useState('');
  const [weeklyDigest, setWeeklyDigest] = useState(true);
  // Notification blackout days (#1714).
  const [blackoutDates, setBlackoutDates] = useState('');
  const [blackoutWeekends, setBlackoutWeekends] = useState(false);
  const [require2fa, setRequire2fa] = useState('off');
  // The policy as last loaded/saved, the coverage rows the card reported, and
  // whether a stricter switch is waiting for the admin's confirmation (#1644).
  const [loadedRequire2fa, setLoadedRequire2fa] = useState('off');
  const [coverageRows, setCoverageRows] = useState<RoleCoverage[] | null>(null);
  const [coverageReload, setCoverageReload] = useState(0);
  const [stricterPending, setStricterPending] = useState(false);
  const [selfRegistration, setSelfRegistration] = useState('auto');
  // Password policy (#1544) — stored as strings; the API range-checks the minimum.
  const [passwordMinLength, setPasswordMinLength] = useState('8');
  const [passwordRequireUpper, setPasswordRequireUpper] = useState(true);
  const [passwordRequireLower, setPasswordRequireLower] = useState(true);
  const [passwordRequireDigit, setPasswordRequireDigit] = useState(false);
  const [passwordRequireSymbol, setPasswordRequireSymbol] = useState(false);
  const [breachedPasswordCheck, setBreachedPasswordCheck] = useState(true);
  // Negative-outcome auto-send (#830) — off by default, deliberately.
  const [outcomeAutoSend, setOutcomeAutoSend] = useState(false);
  // Blind interview review (#819) — org-wide, off by default.
  const [blindReview, setBlindReview] = useState(false);
  const [autoAdvanceOnOfferAccept, setAutoAdvanceOnOfferAccept] = useState(false);
  const [earlyAccessWindowDays, setEarlyAccessWindowDays] = useState('7');
  // Monthly AI call budget (#1625). A real, enforced setting — the AI gate
  // refuses calls once the month's pool is spent — that until now had no UI at
  // all, so it could only be changed with an API call or a DB write. The limit
  // resolves per tenant like every other setting, but the counter behind it
  // does not: `AiUsage` has no `orgId`, so the pool is installation-wide (see
  // docs/ai.md). The hint says that rather than promising a per-org budget.
  const [aiMonthlyQuota, setAiMonthlyQuota] = useState('200');
  // What the API resolved for this field (tenant row → global row → code
  // default). The quota is posted ONLY when it differs from this: a PUT writes
  // the caller's own layer, so posting an untouched inherited value would pin a
  // tenant override at the operator's current number, and the operator's later
  // changes to the global budget would then never reach that tenant.
  const [loadedQuota, setLoadedQuota] = useState('200');
  // Board WIP limit (#1439). Was a hardcoded 8 in the board page, which every
  // column of a large pipeline breached — so the number is the org's now, with
  // a per-stage override in the stage editor below and 0 meaning "no WIP
  // warnings at all". Same load/post dance as the quota above, for the same
  // reason: posting an untouched inherited value would pin a tenant override.
  const [boardWipLimit, setBoardWipLimit] = useState(String(DEFAULT_BOARD_WIP_LIMIT));
  const [loadedWipLimit, setLoadedWipLimit] = useState(String(DEFAULT_BOARD_WIP_LIMIT));
  const [wipLimitError, setWipLimitError] = useState<string | null>(null);
  // Monthly broadcast recipient cap (#1754). Empty = follow the plan's own
  // band; a number can only TIGHTEN it, never lift it, so a tenant admin
  // editing this box cannot raise anybody's ceiling. Same load/post dance as
  // the two above: posting an untouched inherited value would pin a tenant
  // override at the operator's current number.
  const [broadcastQuota, setBroadcastQuota] = useState('');
  const [loadedBroadcastQuota, setLoadedBroadcastQuota] = useState('');
  const [broadcastQuotaError, setBroadcastQuotaError] = useState<string | null>(null);
  // Trial length (#2551) — only meaningful where the funnel has a trial stage,
  // i.e. the MARKETING vertical; shown there only. Same load/post dance as the
  // quotas above: an untouched inherited value is never posted.
  const vertical = useVertical();
  const hasTrialStage = vertical === 'MARKETING';
  const tabs = SETTINGS_TABS.filter((key) =>
    key === 'sales' ? hasTrialStage : key === 'evaluation' ? verticalHasCapability(vertical, 'evaluations') : true,
  );
  const [tab, selectTab] = useUrlTab<SettingsTab>(tabs);
  // A tab's own cards mount on the first visit and then stay, so an unsaved
  // edit in one of them is not lost by looking at another tab.
  const [visited, setVisited] = useState<ReadonlySet<SettingsTab>>(new Set());
  useEffect(() => { setVisited((v) => (v.has(tab) ? v : new Set(v).add(tab))); }, [tab]);
  const opened = new Set<SettingsTab>([...visited, tab]);
  const emailOpened = opened.has('email');
  const group = (key: SettingsTab) => ({
    role: 'tabpanel',
    'aria-labelledby': `settings-tab-${key}`,
    'data-settings-tab': key,
    hidden: tab !== key,
  });
  useEffect(() => {
    const key = TAB_OF_HASH[window.location.hash];
    if (!key || new URLSearchParams(window.location.search).has('tab')) return;
    // Keep the hash: the effect that focuses the linked field reads it later.
    const { hash } = window.location;
    selectTab(key);
    window.history.replaceState(null, '', `?tab=${key}${hash}`);
  }, [selectTab]);
  // The browser cannot focus an invalid field on a hidden tab, so it would drop
  // the save without a word: open the tab of the first such field first.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const reveal = (e: Event) => {
      if (form.querySelector('[data-settings-tab]:not([hidden]) :invalid')) return;
      const key = (e.target as HTMLElement).closest<HTMLElement>('[data-settings-tab]')?.dataset.settingsTab;
      if (key) flushSync(() => selectTab(key as SettingsTab));
    };
    form.addEventListener('invalid', reveal, true);
    return () => form.removeEventListener('invalid', reveal, true);
  }, [selectTab]);
  const [trialLengthDays, setTrialLengthDays] = useState(String(DEFAULT_TRIAL_LENGTH_DAYS));
  const [loadedTrialLengthDays, setLoadedTrialLengthDays] = useState(String(DEFAULT_TRIAL_LENGTH_DAYS));
  const [trialLengthError, setTrialLengthError] = useState<string | null>(null);
  // The decision window after an expired trial (#2927) — MARKETING only, same
  // load/post dance as the trial length.
  const [decisionWindowDays, setDecisionWindowDays] = useState(String(DEFAULT_DECISION_WINDOW_DAYS));
  const [loadedDecisionWindowDays, setLoadedDecisionWindowDays] = useState(String(DEFAULT_DECISION_WINDOW_DAYS));
  const [decisionWindowError, setDecisionWindowError] = useState<string | null>(null);
  // Default owner of a new lead (#2580, #2569) — MARKETING only, like the trial
  // length above. `''` = nobody: web requests wait in the unowned list.
  const [defaultLeadOwnerId, setDefaultLeadOwnerId] = useState('');
  const [loadedDefaultLeadOwnerId, setLoadedDefaultLeadOwnerId] = useState('');
  // Sales won-deal target + team leaderboard (MARKETING only, like the two
  // above; the API refuses both for any other vertical). Same load/post dance:
  // an untouched inherited value is never posted.
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [numbersChecked, setNumbersChecked] = useState(false);
  const [usageConnected, setUsageConnected] = useState(false);
  const [salesWonTarget, setSalesWonTarget] = useState('');
  const [loadedSalesWonTarget, setLoadedSalesWonTarget] = useState('');
  const [salesWonTargetError, setSalesWonTargetError] = useState<string | null>(null);
  const [salesLeaderboardForReps, setSalesLeaderboardForReps] = useState(false);
  const [salesTeamBookForReps, setSalesTeamBookForReps] = useState(true);
  const [inquiryCalls, setInquiryCalls] = useState(false);
  const [loadedInquiryCalls, setLoadedInquiryCalls] = useState(false);
  const [loadedSalesTeamBookForReps, setLoadedSalesTeamBookForReps] = useState(true);
  // A colleague's lead with its contact's e-mail and phone (#4095); off by default.
  const [salesTeamContactsForReps, setSalesTeamContactsForReps] = useState(false);
  const [loadedSalesTeamContactsForReps, setLoadedSalesTeamContactsForReps] = useState(false);
  // Several leads at one account (#4273); off by default.
  const [manyLeads, setManyLeads] = useState(false);
  const [loadedManyLeads, setLoadedManyLeads] = useState(false);
  const [loadedSalesLeaderboardForReps, setLoadedSalesLeaderboardForReps] = useState(false);
  // Outbound approval (#2960) — MARKETING only, same load/post dance.
  const [outboundApproval, setOutboundApproval] = useState<OutboundApprovalMode>('lead_mail');
  const [loadedOutboundApproval, setLoadedOutboundApproval] = useState<OutboundApprovalMode>('lead_mail');
  // Set when the box holds something the API's `\d{1,6}` would reject (empty is
  // the common one — clearing the box is how anybody retypes a number). Without
  // this the whole PUT 400s and every other change on the form is discarded.
  const [quotaError, setQuotaError] = useState<string | null>(null);
  // The form starts on code defaults, so it is locked until the stored values
  // have arrived (#2342): a save or an edit made before `load()` answered was
  // either overwritten by the late load (the typed value silently lost — the
  // e2e-full failure) or posted the defaults over every stored setting.
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  // Which layer each value came from (#1623) — the badge next to a field.
  const [sources, setSources] = useState<Partial<Record<string, SettingSource>>>({});
  // The stored strings as loaded: a save sends only the keys that differ, so an
  // untouched field never becomes an org row ("set here") or a history entry.
  const [loadedRaw, setLoadedRaw] = useState<Record<string, string>>({});
  const [savingSettings, setSavingSettings] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const { data: session } = useSession();
  const [smtpInfo, setSmtpInfo] = useState<{
    smtp?: { ok: boolean; error?: string };
    bulkSmtp?: { configured: boolean; ok: boolean; error?: string };
    channels?: {
      primary: { host: string | null; from: string | null };
      bulk: { host: string | null; from: string | null } | null;
      bulkCategories: string[];
    };
    from?: string | null;
    host?: string | null;
  } | null>(null);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; error?: string; sentAt?: string } | null>(null);

  // The outbound delivery log (#1194) — the only place that can answer "did our
  // mail actually go out?". Without it a broken SMTP setup is indistinguishable
  // from users who simply never replied.
  const [emailLogAllowed, setEmailLogAllowed] = useState(true);
  const [emailLog, setEmailLog] = useState<{
    entries: { id: string; to: string; subject: string; category: string | null; transport: string | null; status: string; error: string | null; createdAt: string }[];
    summary: { SENT: number; FAILED: number; SKIPPED: number; DEFERRED?: number; HELD?: number };
    last24h: { primary: number; bulk: number };
    byCategory: { category: string; transport: string; count: number }[];
  } | null>(null);

  // Derived delivery health (#1190): last success / failures since, computed
  // server-side from the same EmailLog ledger the table below shows.
  const [emailHealth, setEmailHealth] = useState<{
    lastOkAt: string | null;
    lastErrorAt: string | null;
    lastError: string | null;
    failuresSinceOk: number;
    attempts24h: number;
  } | null>(null);

  // The mail queue tab (#2953): offered only to the queue's operators — a
  // super admin, or the ADMIN of the deployment's default organization. Any
  // other admin gets a 403 from the probe and sees no tab at all.
  const [mailTab, setMailTab] = useState<'delivery' | 'queue' | 'suppressions'>('delivery');
  const [queueAllowed, setQueueAllowed] = useState(false);
  const [queueScopeOrg, setQueueScopeOrg] = useState(false);
  useEffect(() => {
    if (!emailOpened) return;
    fetch('/api/admin/mail-queue?probe=1')
      .then(async (r) => {
        setQueueAllowed(r.ok);
        if (r.ok) setQueueScopeOrg((await r.json().catch(() => null))?.scope === 'org');
      })
      .catch(() => {});
  }, [emailOpened]);

  // Three reads, three answers: a health line that did not load is not a healthy one.
  const [smtpInfoFailed, setSmtpInfoFailed] = useState(false);
  const [emailLogFailed, setEmailLogFailed] = useState(false);
  const [emailHealthFailed, setEmailHealthFailed] = useState(false);
  const loadMailServer = useCallback(() => {
    void loadJson<NonNullable<typeof smtpInfo>>('/api/admin/email-test').then((got) => {
      setSmtpInfoFailed(got.state === 'failed');
      if (got.state === 'ok') setSmtpInfo(got.data);
    });
  }, []);

  const loadEmailLog = useCallback(() => {
    // The log is installation-wide (every tenant's recipients), so only a
    // super admin may read it (#2635); a tenant admin gets a 403 and the
    // section is not drawn at all rather than drawn empty.
    void loadJson<NonNullable<typeof emailLog>>('/api/admin/email-log?limit=25').then((got) => {
      setEmailLogFailed(got.state === 'failed');
      if (got.state === 'closed') setEmailLogAllowed(false);
      if (got.state === 'ok') setEmailLog(got.data);
    });
    void loadJson<{ email?: NonNullable<typeof emailHealth> }>('/api/admin/email-health').then((got) => {
      setEmailHealthFailed(got.state === 'failed');
      if (got.state === 'ok' && got.data.email) setEmailHealth(got.data.email);
    });
  }, []);

  useEffect(() => {
    if (!emailOpened) return;
    loadMailServer();
    loadEmailLog();
  }, [emailOpened, loadEmailLog, loadMailServer]);

  const sendTest = async () => {
    if (!testTo.trim()) return;
    setTesting(true); setTestResult(null);
    try {
      const res = await fetch('/api/admin/email-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo.trim() }),
      });
      const d = await res.json();
      setTestResult(res.ok ? d : { ok: false, error: d.error ?? t.common.error });
    } catch {
      setTestResult({ ok: false, error: t.common.error });
    } finally {
      setTesting(false);
      // The probe just wrote a row; show it without a manual refresh.
      loadEmailLog();
    }
  };

  // Everything the one save button below stores, for the question on leaving.
  const markSaved = useUnsavedChanges(loadState === 'ready' ? [
    reminderDays, meetingLeads, defaultDuration, defaultCadence, endingLead,
    retentionMonths, notificationRetentionDays, supportEmail, weeklyDigest, blackoutDates,
    blackoutWeekends, require2fa, selfRegistration, passwordMinLength, passwordRequireUpper,
    passwordRequireLower, passwordRequireDigit, passwordRequireSymbol, breachedPasswordCheck, earlyAccessWindowDays,
    aiMonthlyQuota, boardWipLimit, outcomeAutoSend, blindReview, autoAdvanceOnOfferAccept,
    broadcastQuota, trialLengthDays, decisionWindowDays, defaultLeadOwnerId, salesWonTarget,
    salesLeaderboardForReps, salesTeamBookForReps, salesTeamContactsForReps, manyLeads, inquiryCalls, outboundApproval, numbers,
  ] : null);

  const load = useCallback(async () => {
    setLoadState('loading');
    const res = await fetch('/api/admin/settings').catch(() => null);
    if (!res?.ok) {
      setLoadState('error');
      return;
    }
    const body = await res.json().catch(() => null);
    const settings = body?.settings;
    if (!settings) {
      setLoadState('error');
      return;
    }
    setSources(body?.sources ?? {});
    setLoadedRaw(settings);
    setNumbers(Object.fromEntries(SETTING_NUMBERS.map(({ key }) => [key, settings[key] ?? ''])));
    setUsageConnected(body?.usageConnected === true);
    setReminderDays(settings.reminderDays ?? '14');
    setMeetingLeads(settings.meetingReminderLeadsMinutes ?? '');
    setDefaultDuration(settings.relationDefaultDurationMonths ?? '');
    setDefaultCadence(settings.relationDefaultCadenceWeeks ?? '');
    setEndingLead(settings.relationEndingLeadDays ?? '14');
    setRetentionMonths(settings.retentionMonths ?? '12');
    setNotificationRetentionDays(settings.notificationRetentionDays ?? '180');
    setSupportEmail(settings.supportEmail ?? '');
    setWeeklyDigest(settings.weeklyDigest !== 'false');
    setBlackoutDates(settings.notificationBlackoutDates ?? '');
    setBlackoutWeekends(settings.notificationBlackoutWeekends === 'true');
    setRequire2fa(settings.require2fa ?? 'off');
    setLoadedRequire2fa(settings.require2fa ?? 'off');
    setSelfRegistration(settings.selfRegistration ?? 'auto');
    setPasswordMinLength(settings.passwordMinLength ?? '8');
    setPasswordRequireUpper(settings.passwordRequireUpper !== 'false');
    setPasswordRequireLower(settings.passwordRequireLower !== 'false');
    setPasswordRequireDigit(settings.passwordRequireDigit === 'true');
    setPasswordRequireSymbol(settings.passwordRequireSymbol === 'true');
    setBreachedPasswordCheck(settings.breachedPasswordCheck !== 'false');
    setEarlyAccessWindowDays(settings.earlyAccessWindowDays ?? '7');
    setAiMonthlyQuota(settings.aiMonthlyQuota ?? '200');
    setLoadedQuota(settings.aiMonthlyQuota ?? '200');
    const wip = settings.boardWipLimit ?? String(DEFAULT_BOARD_WIP_LIMIT);
    setBoardWipLimit(wip);
    setLoadedWipLimit(wip);
    setOutcomeAutoSend(settings.outcomeAutoSend === 'true');
    setBlindReview(settings.blindReview === 'true');
    setAutoAdvanceOnOfferAccept(settings.autoAdvanceOnOfferAccept === 'true');
    const broadcast = settings.broadcastMonthlyRecipients ?? '';
    setBroadcastQuota(broadcast);
    setLoadedBroadcastQuota(broadcast);
    const trialDays = settings.trialLengthDays ?? String(DEFAULT_TRIAL_LENGTH_DAYS);
    setTrialLengthDays(trialDays);
    setLoadedTrialLengthDays(trialDays);
    const windowDays = settings.decisionWindowDays ?? String(DEFAULT_DECISION_WINDOW_DAYS);
    setDecisionWindowDays(windowDays);
    setLoadedDecisionWindowDays(windowDays);
    setDefaultLeadOwnerId(settings.defaultLeadOwnerId ?? '');
    setLoadedDefaultLeadOwnerId(settings.defaultLeadOwnerId ?? '');
    setSalesWonTarget(settings.salesMonthlyWonTarget ?? '');
    setLoadedSalesWonTarget(settings.salesMonthlyWonTarget ?? '');
    setSalesLeaderboardForReps(settings.salesLeaderboardForReps === 'true');
    setLoadedSalesLeaderboardForReps(settings.salesLeaderboardForReps === 'true');
    setSalesTeamBookForReps(settings.salesTeamBookForReps !== 'false');
    setInquiryCalls(settings.inquiryCallBooking === 'true');
    setLoadedInquiryCalls(settings.inquiryCallBooking === 'true');
    setLoadedSalesTeamBookForReps(settings.salesTeamBookForReps !== 'false');
    setSalesTeamContactsForReps(settings.salesTeamContactsForReps === 'true');
    setLoadedSalesTeamContactsForReps(settings.salesTeamContactsForReps === 'true');
    setManyLeads(settings.leadsPerAccount === 'many');
    setLoadedManyLeads(settings.leadsPerAccount === 'many');
    const approval = parseOutboundApprovalMode(settings.outboundApproval);
    setOutboundApproval(approval);
    setLoadedOutboundApproval(approval);
    setLoadState('ready');
  }, []);
  // The people a lead may belong to: this org's active admins and reps — the
  // same set the API accepts (src/lib/leadOwner.ts). /api/users is
  // tenant-scoped, so another org's staff never reach the list.
  const leadOwnerOptions = useStaffOptions(hasTrialStage);
  const leadOwners = leadOwnerOptions.items;
  // The reader is an admin, so a list that was read is never empty.
  const leadOwnerMissing = !!defaultLeadOwnerId && !leadOwners.some((o) => o.id === defaultLeadOwnerId);
  const leadOwnerGone = leadOwnerMissing && leadOwners.length > 0;
  useEffect(() => { load(); }, [load]);
  // The launch list links to one field (#4149): focus it once the form is enabled.
  useEffect(() => {
    if (loadState === 'ready' && hasTrialStage && window.location.hash === '#default-lead-owner') {
      document.getElementById('default-lead-owner')?.focus();
    }
  }, [loadState, hasTrialStage]);

  const numberFields = SETTING_NUMBERS.filter(({ needs }) => (needs === 'usage' ? hasTrialStage && usageConnected : verticalHasCapability(vertical, 'placements')));
  const numberFieldsOn = (on: 'pipeline' | 'sales') => (
    <SettingNumberFields
      fields={numberFields.filter((field) => field.tab === on)}
      values={numbers}
      showErrors={numbersChecked}
      onChange={(key, value) => setNumbers((current) => ({ ...current, [key]: value }))}
    />
  );

  // One bad value refuses the whole save: open its tab, name it and put the
  // cursor there. The mark beside each field (SettingProvenance) says which is which.
  const showRefusedField = (body: { code?: string; fields?: string[] } | null) => {
    if (body?.code !== 'invalid_setting') return false;
    for (const key of body.fields ?? []) {
      const mark = formRef.current?.querySelector(`[data-setting-key="${CSS.escape(key)}"]`);
      // The nearest field above the mark: two of them may share one block.
      let control: HTMLInputElement | null = null;
      for (let el = mark?.previousElementSibling; el && !control; el = el.previousElementSibling) {
        control = el.matches('input, select, textarea') ? (el as HTMLInputElement) : el.querySelector<HTMLInputElement>('input, select, textarea');
      }
      const label = control?.labels?.[0]?.textContent?.trim();
      const on = mark?.closest<HTMLElement>('[data-settings-tab]')?.dataset.settingsTab;
      if (!control || !label || !on) continue;
      setSaveError(t.settings.fieldRefused.replace('{field}', label));
      selectTab(on as SettingsTab);
      requestAnimationFrame(() => requestAnimationFrame(() => control.focus()));
      return true;
    }
    return false;
  };

  const saveSettings = async (e?: React.FormEvent, opts?: { stricterConfirmed?: boolean }) => {
    e?.preventDefault();
    // LOCKOUT GUARD (#1644): a stricter policy holds every active account
    // without 2FA in the newly covered roles at the setup gate on its next
    // page load — `all` at 0 % enrolment locks the whole tenant out at once.
    // So a stricter switch is confirmed first, with the number it affects.
    if (!opts?.stricterConfirmed && isStricterMode(parseRequire2faMode(require2fa), parseRequire2faMode(loadedRequire2fa))) {
      setStricterPending(true);
      return;
    }
    setFlash(null); setSaveError(null); setQuotaError(null); setWipLimitError(null); setBroadcastQuotaError(null); setTrialLengthError(null); setDecisionWindowError(null); setSalesWonTargetError(null);
    // The API validates the quota with /^\d{1,6}$/ and rejects the WHOLE
    // payload on a miss, so an unusable number is caught here and reported on
    // the field instead — the rest of the form still saves.
    const quota = aiMonthlyQuota.trim();
    const quotaChanged = quota !== loadedQuota;
    if (quotaChanged && !/^\d{1,6}$/.test(quota)) {
      selectTab('general');
      setQuotaError(t.settings.aiMonthlyQuotaInvalid);
      return;
    }
    // Same shape for the WIP limit: the API's `\d{1,4}` rejects the whole
    // payload on a miss, and clearing the box is how anybody retypes a number.
    const wip = boardWipLimit.trim();
    const wipChanged = wip !== loadedWipLimit;
    if (wipChanged && !/^\d{1,4}$/.test(wip)) {
      selectTab('pipeline');
      setWipLimitError(t.settings.boardWipLimitInvalid);
      return;
    }
    // The broadcast cap is the one field where EMPTY is a legal value — it
    // means "no override, follow the plan" — so only a non-empty non-number is
    // reported on the field.
    const broadcast = broadcastQuota.trim();
    const broadcastChanged = broadcast !== loadedBroadcastQuota;
    if (broadcastChanged && broadcast !== '' && !/^\d{1,7}$/.test(broadcast)) {
      selectTab('notifications');
      setBroadcastQuotaError(t.settings.broadcastQuotaInvalid);
      return;
    }
    const trialDays = trialLengthDays.trim();
    const trialChanged = hasTrialStage && trialDays !== loadedTrialLengthDays;
    if (trialChanged && !(/^\d{1,3}$/.test(trialDays) && Number(trialDays) >= 1 && Number(trialDays) <= MAX_TRIAL_LENGTH_DAYS)) {
      selectTab('pipeline');
      setTrialLengthError(t.settings.trialLengthDaysInvalid);
      return;
    }
    const windowDays = decisionWindowDays.trim();
    const windowChanged = hasTrialStage && windowDays !== loadedDecisionWindowDays;
    if (windowChanged && !(/^\d{1,3}$/.test(windowDays) && Number(windowDays) >= 1 && Number(windowDays) <= MAX_DECISION_WINDOW_DAYS)) {
      selectTab('pipeline');
      setDecisionWindowError(t.settings.decisionWindowDaysInvalid);
      return;
    }
    const ownerChanged = hasTrialStage && defaultLeadOwnerId !== loadedDefaultLeadOwnerId;
    const wonTarget = salesWonTarget.trim();
    const wonTargetChanged = hasTrialStage && wonTarget !== loadedSalesWonTarget;
    if (wonTargetChanged && !isValidWonTargetInput(wonTarget)) {
      selectTab('sales');
      setSalesWonTargetError(t.settings.salesWonTargetInvalid);
      return;
    }
    const boardChanged = hasTrialStage && salesLeaderboardForReps !== loadedSalesLeaderboardForReps;
    const teamBookChanged = hasTrialStage && salesTeamBookForReps !== loadedSalesTeamBookForReps;
    const teamContactsChanged = hasTrialStage && salesTeamContactsForReps !== loadedSalesTeamContactsForReps;
    const inquiryCallsChanged = hasTrialStage && inquiryCalls !== loadedInquiryCalls;
    const manyLeadsChanged = hasTrialStage && manyLeads !== loadedManyLeads;
    const approvalChanged = hasTrialStage && outboundApproval !== loadedOutboundApproval;
    setNumbersChecked(true);
    const badNumber = numberFields.find((field) => !isSettingNumber(field, (numbers[field.key] ?? '').trim()));
    if (badNumber) {
      selectTab(badNumber.tab);
      return;
    }
    setSavingSettings(true);
    try {
      const payload: Record<string, string> = { ...Object.fromEntries(numberFields.map(({ key }) => [key, numbers[key].trim()])), reminderDays, meetingReminderLeadsMinutes: meetingLeads, relationDefaultDurationMonths: defaultDuration.trim(), relationDefaultCadenceWeeks: defaultCadence.trim(), relationEndingLeadDays: endingLead.trim(), retentionMonths, notificationRetentionDays, supportEmail, weeklyDigest: weeklyDigest ? 'true' : 'false', notificationBlackoutDates: blackoutDates.trim(), notificationBlackoutWeekends: blackoutWeekends ? 'true' : 'false', require2fa, selfRegistration, passwordMinLength, passwordRequireUpper: passwordRequireUpper ? 'true' : 'false', passwordRequireLower: passwordRequireLower ? 'true' : 'false', passwordRequireDigit: passwordRequireDigit ? 'true' : 'false', passwordRequireSymbol: passwordRequireSymbol ? 'true' : 'false', breachedPasswordCheck: breachedPasswordCheck ? 'true' : 'false', earlyAccessWindowDays, outcomeAutoSend: outcomeAutoSend ? 'true' : 'false', blindReview: blindReview ? 'true' : 'false', autoAdvanceOnOfferAccept: autoAdvanceOnOfferAccept ? 'true' : 'false', ...(quotaChanged ? { aiMonthlyQuota: quota } : {}), ...(wipChanged ? { boardWipLimit: wip } : {}), ...(broadcastChanged ? { broadcastMonthlyRecipients: broadcast } : {}), ...(trialChanged ? { trialLengthDays: trialDays } : {}), ...(windowChanged ? { decisionWindowDays: windowDays } : {}), ...(ownerChanged ? { defaultLeadOwnerId } : {}), ...(wonTargetChanged ? { salesMonthlyWonTarget: wonTarget } : {}), ...(boardChanged ? { salesLeaderboardForReps: salesLeaderboardForReps ? 'true' : 'false' } : {}), ...(teamBookChanged ? { salesTeamBookForReps: salesTeamBookForReps ? 'true' : 'false' } : {}), ...(teamContactsChanged ? { salesTeamContactsForReps: salesTeamContactsForReps ? 'true' : 'false' } : {}), ...(manyLeadsChanged ? { leadsPerAccount: manyLeads ? 'many' : 'one' } : {}), ...(inquiryCallsChanged ? { inquiryCallBooking: inquiryCalls ? 'true' : 'false' } : {}), ...(approvalChanged ? { outboundApproval } : {}) };
      const changed = Object.fromEntries(Object.entries(payload).filter(([k, v]) => v !== loadedRaw[k]));
      const res = await sendRequest('/api/admin/settings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(changed),
      });
      // A failure used to be silent: the page only reacted to `ok`, so a
      // rejected payload looked exactly like a successful save while every
      // change on the form was dropped.
      if (res.ok) {
        const saved = await res.json().catch(() => null);
        if (saved?.settings) setLoadedRaw(saved.settings);
        if (saved?.sources) setSources(saved.sources);
      }
      if (res.ok) { markSaved(); setFlash(t.settings.saved); setLoadedRequire2fa(require2fa); setCoverageReload((n) => n + 1); setLoadedQuota(quota); setLoadedWipLimit(wip); setLoadedBroadcastQuota(broadcast); if (trialChanged) setLoadedTrialLengthDays(trialDays); if (windowChanged) setLoadedDecisionWindowDays(windowDays); if (ownerChanged) setLoadedDefaultLeadOwnerId(defaultLeadOwnerId); if (wonTargetChanged) setLoadedSalesWonTarget(wonTarget); if (boardChanged) setLoadedSalesLeaderboardForReps(salesLeaderboardForReps); if (teamBookChanged) setLoadedSalesTeamBookForReps(salesTeamBookForReps); if (teamContactsChanged) setLoadedSalesTeamContactsForReps(salesTeamContactsForReps); if (manyLeadsChanged) setLoadedManyLeads(manyLeads); if (inquiryCallsChanged) setLoadedInquiryCalls(inquiryCalls); if (approvalChanged) setLoadedOutboundApproval(outboundApproval); }
      else if (!showRefusedField(await res.clone().json().catch(() => null))) setSaveError(await refusal(res, t.settings.saveFailed));
    } catch {
      setSaveError(t.settings.saveFailed);
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.settings.title}</h1>
        <p className="text-gray-500 mt-1">{t.settings.subtitle}</p>
      </div>

      {/* One tab per subject (#4138), addressable as `?tab=`. The form below spans
          several of them: its state survives a tab change and one save stores
          every change, whichever tab it was made on. */}
      <TabStrip
        className="mb-6"
        label={t.settings.title}
        tabs={tabs.map((key) => ({ key, label: t.settings.tabs[key] }))}
        active={tab}
        onSelect={selectTab}
        idPrefix="settings-tab"
        testId="settings-tabs"
      />
      <SettingsFinder
        tabs={tabs.map((key) => ({ key, label: t.settings.tabs[key] }))}
        onSearch={() => setVisited(new Set(tabs))}
        onOpen={(key) => selectTab(key as SettingsTab)}
      />

      <div className="max-w-4xl">
        <Card className={FORM_TABS.has(tab) ? '' : 'hidden'}>
          <CardHeader><CardTitle>{t.settings.tabs[tab]}</CardTitle></CardHeader>
          {loadState === 'error' && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm" data-testid="settings-load-error">
              {t.settings.loadFailed}{' '}
              <button type="button" onClick={() => { load(); }} className="underline font-medium">{t.settings.retryLoad}</button>
            </div>
          )}
          <form ref={formRef} onSubmit={saveSettings} className="space-y-4" data-state={loadState} data-testid="settings-form">
            {/* A disabled fieldset disables every control inside it, the submit
                button included, until the stored values are in (#2342). */}
            <fieldset disabled={loadState !== 'ready'} className="space-y-4 min-w-0">
            <div {...group('general')} className="space-y-4">
              <div>
                <Input label={t.settings.supportEmail} type="email" value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} hint={t.settings.supportEmailHint} />
                <SettingProvenance settingKey="supportEmail" source={sources.supportEmail} onReverted={load} />
              </div>
              {/* max 999999 mirrors the API's `\d{1,6}` regex, which stays the
                  authority — the number attribute only keeps the form honest. */}
              <div>
                <Input label={t.settings.aiMonthlyQuota} type="number" min={0} max={999999} step={1} value={aiMonthlyQuota} onChange={(e) => { setAiMonthlyQuota(e.target.value); setQuotaError(null); }} hint={t.settings.aiMonthlyQuotaHint} error={quotaError ?? undefined} data-testid="ai-monthly-quota" />
                <SettingProvenance settingKey="aiMonthlyQuota" source={sources.aiMonthlyQuota} onReverted={load} />
              </div>
              {verticalHasCapability(vertical, 'mentorship') && (
                <>
                <div>
                  <Input label={t.relationSchedule.settingsDuration} type="number" min={1} max={36} value={defaultDuration} onChange={(e) => setDefaultDuration(e.target.value)} hint={t.relationSchedule.settingsHint} data-testid="relation-default-duration" />
                  <SettingProvenance settingKey="relationDefaultDurationMonths" source={sources.relationDefaultDurationMonths} onReverted={load} />
                </div>
                <div>
                  <Input label={t.relationSchedule.settingsCadence} type="number" min={1} max={52} value={defaultCadence} onChange={(e) => setDefaultCadence(e.target.value)} data-testid="relation-default-cadence" />
                  <SettingProvenance settingKey="relationDefaultCadenceWeeks" source={sources.relationDefaultCadenceWeeks} onReverted={load} />
                </div>
                <div>
                  <Input label={t.relationSchedule.settingsEndingLead} type="number" min={1} max={90} value={endingLead} onChange={(e) => setEndingLead(e.target.value)} hint={t.relationSchedule.settingsEndingLeadHint} data-testid="relation-ending-lead" />
                  <SettingProvenance settingKey="relationEndingLeadDays" source={sources.relationEndingLeadDays} onReverted={load} />
                </div>
                </>
              )}
            </div>
            <div {...group('security')} className="space-y-4">
              <div>
                <label htmlFor="self-registration" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.selfRegistration}</label>
                <select
                  id="self-registration"
                  value={selfRegistration}
                  onChange={(e) => setSelfRegistration(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                  data-testid="self-registration-select"
                >
                  <option value="auto">{t.settings.selfRegistrationAuto}</option>
                  <option value="manual">{t.settings.selfRegistrationManual}</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">{t.settings.selfRegistrationHint}</p>
                <SettingProvenance settingKey="selfRegistration" source={sources.selfRegistration} onReverted={load} />
              </div>
              <div>
                <label htmlFor="require-2fa" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.require2fa}</label>
                <select
                  id="require-2fa"
                  value={require2fa}
                  onChange={(e) => setRequire2fa(e.target.value)}
                  className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                >
                  <option value="off">{t.settings.require2faOff}</option>
                  <option value="admins">{t.settings.require2faAdmins}</option>
                  <option value="admins_mentors">{t.settings.require2faAdminsMentors}</option>
                  <option value="all">{t.settings.require2faAll}</option>
                </select>
                <p className="text-xs text-gray-500 mt-1">{t.settings.require2faHint}</p>
                <SettingProvenance settingKey="require2fa" source={sources.require2fa} onReverted={load} />
                {require2fa === 'all' && <p className="text-xs text-gray-500 mt-1">{t.settings.require2faAllHint}</p>}
                {/* The coverage of the SELECTED mode, live (#1644): what the gate
                    would hold if this value were saved, not what is saved. */}
                {coverageRows && (() => {
                  const c = coverageFor(coverageRows, rolesCoveredBy(parseRequire2faMode(require2fa)));
                  return (
                    <p className="text-xs text-gray-600 dark:text-gray-400 mt-1" data-testid="two-factor-scope-coverage">
                      {fillTemplate(t.settings.twoFactorCoverageScope, { enabled: c.enabled, total: c.total, percentage: c.percentage })}
                    </p>
                  );
                })()}
              </div>
              <TwoFactorCoverageCard onRows={setCoverageRows} reloadKey={coverageReload} />
              {/* The password policy (#1544): what a new password is judged by, per
                  org. The forms list the same rules (src/lib/passwordPolicyRule.ts);
                  the API refuses a minimum under 8. */}
              <fieldset className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2" data-testid="password-policy">
                <legend className="px-1 text-sm font-medium text-gray-700 dark:text-gray-300">{t.settings.passwordPolicy}</legend>
                <p className="text-xs text-gray-500">{t.settings.passwordPolicyHint}</p>
                <div>
                  <Input id="password-min-length" label={t.settings.passwordMinLength} type="number" min={8} max={128} value={passwordMinLength} onChange={(e) => setPasswordMinLength(e.target.value)} data-testid="password-min-length" />
                  <SettingProvenance settingKey="passwordMinLength" source={sources.passwordMinLength} onReverted={load} />
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={passwordRequireUpper} onChange={(e) => setPasswordRequireUpper(e.target.checked)} data-testid="password-require-upper" /> {t.settings.passwordRequireUpper}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={passwordRequireLower} onChange={(e) => setPasswordRequireLower(e.target.checked)} data-testid="password-require-lower" /> {t.settings.passwordRequireLower}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={passwordRequireDigit} onChange={(e) => setPasswordRequireDigit(e.target.checked)} data-testid="password-require-digit" /> {t.settings.passwordRequireDigit}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={passwordRequireSymbol} onChange={(e) => setPasswordRequireSymbol(e.target.checked)} data-testid="password-require-symbol" /> {t.settings.passwordRequireSymbol}
                </label>
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={breachedPasswordCheck} onChange={(e) => setBreachedPasswordCheck(e.target.checked)} data-testid="breached-password-check" /> {t.settings.breachedPasswordCheck}
                </label>
                <p className="text-xs text-gray-500">{t.settings.breachedPasswordCheckHint}</p>
              </fieldset>
              <div>
                <Input label={t.settings.retentionMonths} type="number" min={1} max={120} value={retentionMonths} onChange={(e) => setRetentionMonths(e.target.value)} hint={t.settings.retentionMonthsHint} />
                <SettingProvenance settingKey="retentionMonths" source={sources.retentionMonths} onReverted={load} />
              </div>
              {/* Immediately below retentionMonths on purpose: the two are easy to
                  confuse (one is candidate records, the other in-app notification
                  rows) and reading them side by side is what tells them apart. */}
              <div>
                <Input label={t.settings.notificationRetentionDays} type="number" min={0} max={3650} value={notificationRetentionDays} onChange={(e) => setNotificationRetentionDays(e.target.value)} hint={t.settings.notificationRetentionDaysHint} data-testid="notification-retention-days" />
                <SettingProvenance settingKey="notificationRetentionDays" source={sources.notificationRetentionDays} onReverted={load} />
              </div>
            </div>
            <div {...group('notifications')} className="space-y-4">
              <div>
                {/* Mentorship reminders: a sales book gets neither (interactionReminderApplies). */}
                {verticalHasCapability(vertical, 'mentorship') && (
                  <>
                <Input label={t.settings.reminderDays} type="number" min={1} max={365} value={reminderDays} onChange={(e) => setReminderDays(e.target.value)} hint={t.settings.reminderDaysHint} />
                <SettingProvenance settingKey="reminderDays" source={sources.reminderDays} onReverted={load} />
                  </>
                )}
                <ReminderLeadsField label={t.settings.meetingReminderLeads} value={meetingLeads} onChange={setMeetingLeads} hint={t.settings.meetingReminderLeadsHint} />
                <SettingProvenance settingKey="meetingReminderLeadsMinutes" source={sources.meetingReminderLeadsMinutes} onReverted={load} />
              </div>
              {verticalHasCapability(vertical, 'mentorship') && (
                <>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={weeklyDigest} onChange={(e) => setWeeklyDigest(e.target.checked)} />
                {t.settings.weeklyDigest}
              </label>
              <SettingProvenance settingKey="weeklyDigest" source={sources.weeklyDigest} onReverted={load} />
                </>
              )}
              <div>
                <DayListField
                  label={t.settings.notificationBlackoutDates}
                  hint={t.settings.notificationBlackoutDatesHint}
                  value={parseBlackoutDates(blackoutDates).map((date) => ({ date, label: date }))}
                  onChange={(days) => setBlackoutDates(days.map((d) => d.date).join(', '))}
                  max={90}
                  testId="notification-blackout-dates"
                />
                <SettingProvenance settingKey="notificationBlackoutDates" source={sources.notificationBlackoutDates} onReverted={load} />
              </div>
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={blackoutWeekends} onChange={(e) => setBlackoutWeekends(e.target.checked)} data-testid="notification-blackout-weekends" />
                {t.settings.notificationBlackoutWeekends}
              </label>
              <SettingProvenance settingKey="notificationBlackoutWeekends" source={sources.notificationBlackoutWeekends} onReverted={load} />
              {/* Empty is a legal value here (follow the plan's band), so this
                  is a text box rather than a number one — a `type="number"`
                  input reports a cleared field as '' too, but reports a typo the
                  same way, and the two must not be indistinguishable for a field
                  whose empty state has its own meaning. */}
              <Input label={t.settings.broadcastQuota} type="text" inputMode="numeric" value={broadcastQuota} onChange={(e) => { setBroadcastQuota(e.target.value); setBroadcastQuotaError(null); }} hint={t.settings.broadcastQuotaHint} error={broadcastQuotaError ?? undefined} data-testid="broadcast-monthly-recipients" />
            </div>
            <div {...group('pipeline')} className="space-y-4">
              {/* max 9999 mirrors the API's `\d{1,4}`; the per-stage override for
                  this number is a row in the stage editor further down. */}
              <div>
                <Input label={t.settings.boardWipLimit} type="number" min={0} max={9999} step={1} value={boardWipLimit} onChange={(e) => { setBoardWipLimit(e.target.value); setWipLimitError(null); }} hint={t.settings.boardWipLimitHint} error={wipLimitError ?? undefined} data-testid="board-wip-limit" />
                <SettingProvenance settingKey="boardWipLimit" source={sources.boardWipLimit} onReverted={load} />
              </div>
              {hasTrialStage && (
                <Input label={t.settings.trialLengthDays} type="number" min={1} max={MAX_TRIAL_LENGTH_DAYS} step={1} value={trialLengthDays} onChange={(e) => { setTrialLengthDays(e.target.value); setTrialLengthError(null); }} hint={t.settings.trialLengthDaysHint} error={trialLengthError ?? undefined} data-testid="trial-length-days" />
              )}
              {hasTrialStage && (
                <Input label={t.settings.decisionWindowDays} type="number" min={1} max={MAX_DECISION_WINDOW_DAYS} step={1} value={decisionWindowDays} onChange={(e) => { setDecisionWindowDays(e.target.value); setDecisionWindowError(null); }} hint={t.settings.decisionWindowDaysHint} error={decisionWindowError ?? undefined} data-testid="decision-window-days" />
              )}
              {verticalHasCapability(vertical, 'placements') && (
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.autoAdvanceOnOfferAccept}</label>
                  <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox"
                      checked={autoAdvanceOnOfferAccept}
                      onChange={(e) => setAutoAdvanceOnOfferAccept(e.target.checked)}
                      data-testid="auto-advance-offer-accept"
                    />
                    {t.settings.autoAdvanceOnOfferAcceptLabel}
                  </label>
                  <p className="text-xs text-gray-500 mt-1">{t.settings.autoAdvanceOnOfferAcceptHint}</p>
                </div>
              )}
              {verticalHasCapability(vertical, 'placements') && (
                <div>
                  <Input label={t.settings.earlyAccessWindow} type="number" min={0} max={365} value={earlyAccessWindowDays} onChange={(e) => setEarlyAccessWindowDays(e.target.value)} hint={t.settings.earlyAccessWindowHint} />
                  <SettingProvenance settingKey="earlyAccessWindowDays" source={sources.earlyAccessWindowDays} onReverted={load} />
                </div>
              )}
              {numberFieldsOn('pipeline')}
            </div>
            {hasTrialStage && (
              <div {...group('sales')} className="space-y-4">
                {hasTrialStage && (
                  <div>
                    <label htmlFor="default-lead-owner" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.defaultLeadOwner}</label>
                    <select
                      id="default-lead-owner"
                      value={defaultLeadOwnerId}
                      onChange={(e) => setDefaultLeadOwnerId(e.target.value)}
                      className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                      data-testid="default-lead-owner-select"
                    >
                      <option value="">{t.settings.defaultLeadOwnerNone}</option>
                      {/* A saved owner who is no longer in the list (left, deactivated)
                          is still shown as selected-but-unknown rather than silently
                          replaced; the server already reads it as "nobody". */}
                      {leadOwnerMissing && (
                        <option value={defaultLeadOwnerId}>{leadOwnerGone ? t.common.accountOff : '—'}</option>
                      )}
                      {leadOwners.map((o) => (
                        <option key={o.id} value={o.id}>{o.fullName}</option>
                      ))}
                    </select>
                    <OptionsError of={[leadOwnerOptions]} />
                    {leadOwnerGone && <p className="mt-1 text-sm text-amber-700 dark:text-amber-400" data-testid="default-lead-owner-gone">{t.settings.defaultLeadOwnerGone}</p>}
                    <p className="text-xs text-gray-500 mt-1">{t.settings.defaultLeadOwnerHint}</p>
                  </div>
                )}
                {hasTrialStage && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={inquiryCalls}
                        disabled={!defaultLeadOwnerId && !inquiryCalls}
                        onChange={(e) => setInquiryCalls(e.target.checked)}
                        aria-describedby="inquiry-calls-hint"
                        data-testid="inquiry-calls"
                      />
                      {t.settings.inquiryCalls}
                    </label>
                    <p id="inquiry-calls-hint" className="text-xs text-gray-500 mt-1">
                      {t.settings.inquiryCallsHint}
                      {loadedDefaultLeadOwnerId && <>{' '}<Link href="/admin/company-inquiries/hours" className="font-medium text-blue-600 underline">{t.settings.inquiryCallsHours}</Link></>}
                    </p>
                  </div>
                )}
                {hasTrialStage && (
                  <Input label={t.settings.salesWonTarget} type="number" min={0} max={SALES_TARGET_MAX} step={1} value={salesWonTarget} onChange={(e) => { setSalesWonTarget(e.target.value); setSalesWonTargetError(null); }} hint={t.settings.salesWonTargetHint} error={salesWonTargetError ?? undefined} data-testid="sales-won-target" />
                )}
                {numberFieldsOn('sales')}
                {hasTrialStage && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={salesLeaderboardForReps}
                        onChange={(e) => setSalesLeaderboardForReps(e.target.checked)}
                        aria-describedby="sales-leaderboard-for-reps-hint"
                        data-testid="sales-leaderboard-for-reps"
                      />
                      {t.settings.salesLeaderboardForReps}
                    </label>
                    <p id="sales-leaderboard-for-reps-hint" className="text-xs text-gray-500 mt-1">{t.settings.salesLeaderboardForRepsHint}</p>
                  </div>
                )}
                {hasTrialStage && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={salesTeamBookForReps}
                        onChange={(e) => setSalesTeamBookForReps(e.target.checked)}
                        aria-describedby="sales-team-book-for-reps-hint"
                        data-testid="sales-team-book-for-reps"
                      />
                      {t.settings.salesTeamBookForReps}
                    </label>
                    <p id="sales-team-book-for-reps-hint" className="text-xs text-gray-500 mt-1">{t.settings.salesTeamBookForRepsHint}</p>
                  </div>
                )}
                {hasTrialStage && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={salesTeamContactsForReps}
                        disabled={!salesTeamBookForReps}
                        onChange={(e) => setSalesTeamContactsForReps(e.target.checked)}
                        aria-describedby="sales-team-contacts-for-reps-hint"
                        data-testid="sales-team-contacts-for-reps"
                      />
                      {t.settings.salesTeamContactsForReps}
                    </label>
                    <p id="sales-team-contacts-for-reps-hint" className="text-xs text-gray-500 mt-1">{t.settings.salesTeamContactsForRepsHint}</p>
                  </div>
                )}
                {hasTrialStage && (
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={manyLeads}
                        onChange={(e) => setManyLeads(e.target.checked)}
                        aria-describedby="leads-per-account-hint"
                        data-testid="leads-per-account"
                      />
                      {t.settings.leadsPerAccount}
                    </label>
                    <p id="leads-per-account-hint" className="text-xs text-gray-500 mt-1">{t.settings.leadsPerAccountHint}</p>
                  </div>
                )}
                {hasTrialStage && (
                  <div>
                    <label htmlFor="outbound-approval" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.outboundApproval}</label>
                    <select
                      id="outbound-approval"
                      value={outboundApproval}
                      onChange={(e) => setOutboundApproval(parseOutboundApprovalMode(e.target.value))}
                      aria-describedby="outbound-approval-hint"
                      className="block w-full rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                      data-testid="outbound-approval-select"
                    >
                      <option value="lead_mail">{t.settings.outboundApprovalLeadMail}</option>
                      <option value="lead_mail_blocked">{t.settings.outboundApprovalLeadMailBlocked}</option>
                    </select>
                    <p id="outbound-approval-hint" className="text-xs text-gray-500 mt-1">
                      {outboundApproval === 'lead_mail_blocked' ? t.settings.outboundApprovalBlockedHint : t.settings.outboundApprovalHint}
                    </p>
                  </div>
                )}
              </div>
            )}
            {verticalHasCapability(vertical, 'evaluations') && (
              <div {...group('evaluation')} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.blindReview}</label>
                  <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox"
                      checked={blindReview}
                      onChange={(e) => setBlindReview(e.target.checked)}
                      data-testid="blind-review"
                    />
                    {t.settings.blindReviewLabel}
                  </label>
                  <p className="text-xs text-gray-500 mt-1">{t.settings.blindReviewHint}</p>
                </div>
                {/* The auto-sent message is a placement outcome; without placements
                    emitOutcomeComms never sends it, so the switch would do nothing. */}
                {verticalHasCapability(vertical, 'placements') && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">{t.settings.outcomeAutoSend}</label>
                    <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                      <input
                        type="checkbox"
                        checked={outcomeAutoSend}
                        onChange={(e) => setOutcomeAutoSend(e.target.checked)}
                        data-testid="outcome-auto-send"
                      />
                      {t.settings.outcomeAutoSendLabel}
                    </label>
                    <p className="text-xs text-gray-500 mt-1">{t.settings.outcomeAutoSendHint}</p>
                  </div>
                )}
              </div>
            )}
            <div className={STICKY_SAVE} data-testid="settings-save-bar">
            {flash && <div role="status" className="p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">✓ {flash}</div>}
            {saveError && <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm" data-testid="settings-save-error">{saveError}</div>}
            <May permission="org.settings.write"><Button type="submit" loading={savingSettings}>{t.settings.save}</Button></May>
            </div>
            </fieldset>
          </form>
        </Card>
        <ConfirmDialog
          open={stricterPending}
          title={t.settings.twoFactorStricterTitle}
          message={
            <>
              <p>
                {coverageRows
                  ? fillTemplate(t.settings.twoFactorStricterMessage, {
                      count: newlyHeldAtGate(parseRequire2faMode(require2fa), parseRequire2faMode(loadedRequire2fa), coverageRows),
                    })
                  : t.settings.twoFactorStricterUnknown}
              </p>
              <p className="mt-2">{t.settings.twoFactorStricterRecovery}</p>
            </>
          }
          confirmLabel={t.settings.twoFactorStricterConfirm}
          cancelLabel={t.common.cancel}
          variant="danger"
          loading={savingSettings}
          onConfirm={() => { setStricterPending(false); void saveSettings(undefined, { stricterConfirmed: true }); }}
          onCancel={() => setStricterPending(false)}
        />

        {opened.has('general') && (
          <div {...group('general')} className="mt-6 space-y-6">
            {/* The org's own nouns (#1629) — the internship product's only: a
                MARKETING tenant's words come from its vertical overlay. */}
            {verticalHasCapability(vertical, 'mentorship') && <May permission="org.settings.write"><TerminologyCard /></May>}
          </div>
        )}

        {opened.has('notifications') && (
          <div {...group('notifications')} className="mt-6 space-y-6">
            {/* The words of the event e-mails (#1719) live on their own screen. */}
            <Card>
              <CardHeader><CardTitle>{t.notificationTemplates.title}</CardTitle></CardHeader>
              <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">{t.notificationTemplates.subtitle}</p>
              <Link href="/admin/notification-templates" className="text-sm font-medium text-blue-700 hover:underline dark:!text-blue-300" data-testid="settings-notification-templates-link">
                {t.notificationTemplates.title} →
              </Link>
            </Card>
          </div>
        )}

        {opened.has('pipeline') && (
          <div {...group('pipeline')} className="mt-6 space-y-6">
            {/* Per-stage service levels (#817) — how long anyone may wait. */}
            <StageSlaEditor />
            {/* How those SLA days are counted: calendar or business days (#1638). */}
            <SlaDayModeCard />
            {/* First-contact auto-advance (#3746): the sales vertical only. */}
            {hasTrialStage && <FirstContactAdvanceEditor />}
          </div>
        )}

        {opened.has('evaluation') && (
          <div {...group('evaluation')} className="mt-6 space-y-6">
            {/* The org's competency framework (#822) — criteria as data, not code.
                Only where the vertical scores anyone (#2558). */}
            {verticalHasCapability(vertical, 'evaluations') && <EvaluationFrameworkEditor />}
            {/* When INTERIM/FINAL fall due, and their reminders (#1891). */}
            {verticalHasCapability(vertical, 'evaluations') && <EvaluationScheduleEditor />}
            {/* Offer letters (#1857) exist only where offers do. */}
            {verticalHasCapability(vertical, 'placements') && <OfferLetterTemplateEditor />}
          </div>
        )}

        {opened.has('email') && (
          <div {...group('email')} className="mt-6 space-y-6">
            <Card>
              <CardHeader><CardTitle>{t.settings.emailHealth}</CardTitle></CardHeader>
              {queueAllowed && (
                /* Wraps rather than spills: three German tab labels (Suppressions, #1692)
                   are wider than a phone's card (e2e/mobile-layout-coverage.spec.ts). */
                <div role="tablist" onKeyDown={tabKeys} aria-label={t.settings.emailHealth} className="mb-4 inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-gray-200 dark:border-gray-800 p-1">
                  {(['delivery', 'queue', 'suppressions'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      id={`mail-tab-${tab}`}
                      aria-selected={mailTab === tab}
                      tabIndex={mailTab === tab ? 0 : -1}
                      aria-controls={`mail-tabpanel-${tab}`}
                      data-testid={`mail-tab-${tab}`}
                      onClick={() => setMailTab(tab)}
                      className={`min-h-9 rounded-md px-3 py-1.5 text-sm transition-colors ${
                        mailTab === tab
                          ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-medium'
                          : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
                      }`}
                    >
                      {tab === 'delivery' ? t.settings.mailTabDelivery : tab === 'queue' ? t.settings.mailTabQueue : t.settings.mailTabSuppressions}
                    </button>
                  ))}
                </div>
              )}
              {queueAllowed && mailTab === 'queue' && (
                <div role="tabpanel" id="mail-tabpanel-queue" aria-labelledby="mail-tab-queue" className="max-w-4xl">
                  <MailQueuePanel />
                </div>
              )}
              {queueAllowed && mailTab === 'suppressions' && (
                <div role="tabpanel" id="mail-tabpanel-suppressions" aria-labelledby="mail-tab-suppressions" className="max-w-4xl">
                  <EmailSuppressionPanel scopeOrg={queueScopeOrg} />
                </div>
              )}
              <div
                className="space-y-3 max-w-2xl"
                hidden={queueAllowed && mailTab !== 'delivery'}
                {...(queueAllowed ? { role: 'tabpanel', id: 'mail-tabpanel-delivery', 'aria-labelledby': 'mail-tab-delivery' } : {})}
              >
                <p className="text-xs text-gray-500 dark:text-gray-400">{t.settings.emailHealthHint}</p>

                {(smtpInfoFailed || emailHealthFailed) && (
                  <LoadErrorLine onRetry={() => { if (smtpInfoFailed) loadMailServer(); if (emailHealthFailed) loadEmailLog(); }} testId="email-health-error" />
                )}

                {smtpInfo && (
                  <div className="text-sm">
                    {smtpInfo.smtp?.ok ? (
                      <span className="text-green-700 dark:text-green-400">● {t.settings.smtpConnected}</span>
                    ) : (
                      <span className="text-red-600 dark:text-red-400">● {t.settings.smtpFailed}{smtpInfo.smtp?.error ? `: ${smtpInfo.smtp.error}` : ''}</span>
                    )}
                    {smtpInfo.from && <span className="text-gray-400"> · {t.settings.sendingFrom} {smtpInfo.from}</span>}
                  </div>
                )}

                {/* The second outbound channel (#1203): bulk/system mail on our own
                    server so digests never eat the relay's daily allowance. */}
                {smtpInfo?.bulkSmtp && (
                  <div className="text-sm">
                    {!smtpInfo.bulkSmtp.configured ? (
                      <span className="text-gray-400">○ {t.settings.bulkChannelOff}</span>
                    ) : smtpInfo.bulkSmtp.ok ? (
                      <span className="text-green-700 dark:text-green-400">
                        ● {t.settings.bulkChannelOn}
                        {smtpInfo.channels?.bulk?.from && (
                          <span className="text-gray-400"> · {t.settings.sendingFrom} {smtpInfo.channels.bulk.from}</span>
                        )}
                      </span>
                    ) : (
                      <span className="text-red-600 dark:text-red-400">
                        ● {t.settings.bulkChannelFailed}{smtpInfo.bulkSmtp.error ? `: ${smtpInfo.bulkSmtp.error}` : ''}
                      </span>
                    )}
                  </div>
                )}

                {emailLog?.last24h && (
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {t.settings.quotaToday
                      .replace('{p}', String(emailLog.last24h.primary))
                      .replace('{b}', String(emailLog.last24h.bulk))}
                  </p>
                )}

                {/* Delivery health (#1190): when did a mail last actually go out, and
                    has anything failed since. Amber at 1-2 failures, red from 3 (the
                    threshold that also fires the ops alert). */}
                {emailHealth && (
                  <div className="text-sm" data-testid="email-delivery-health">
                    <span className="text-gray-600 dark:text-gray-300">
                      {emailHealth.lastOkAt
                        ? fillTemplate(t.settings.deliveryLastOk, {
                            t: <RelativeTime date={emailHealth.lastOkAt} title={formatDateTime(emailHealth.lastOkAt, locale, WITH_SECONDS)} />,
                          })
                        : t.settings.deliveryNeverOk}
                    </span>
                    {emailHealth.failuresSinceOk > 0 ? (
                      <span className={emailHealth.failuresSinceOk >= 3 ? 'text-red-600 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}>
                        {' · '}
                        {t.settings.deliveryFailures.replace('{n}', String(emailHealth.failuresSinceOk))}
                      </span>
                    ) : (
                      emailHealth.lastOkAt && <span className="text-green-700 dark:text-green-400"> · {t.settings.deliveryHealthy}</span>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    aria-label={t.settings.testEmailTo}
                    value={testTo}
                    onChange={(e) => setTestTo(e.target.value)}
                    placeholder="check-auth@verifier.port25.com"
                    className="flex-1 rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
                  />
                  <May permission="org.settings.write"><Button type="button" loading={testing} disabled={!testTo.trim()} onClick={sendTest}>{t.settings.sendTest}</Button></May>
                </div>

                {testResult && (
                  testResult.ok ? (
                    <p className="text-sm text-green-700 dark:text-green-400">✓ {t.settings.testSent}</p>
                  ) : (
                    <p className="text-sm text-red-600 dark:text-red-400">{t.settings.testFailed.replace('{e}', testResult.error ?? '')}</p>
                  )
                )}

                <p className="text-xs text-gray-400">{t.settings.emailTesters}</p>

                {emailLogAllowed && (
                  <div data-testid="email-log-section" className="pt-4 border-t border-gray-200 dark:border-gray-800">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">{t.settings.emailLog}</h3>
                      <Button type="button" variant="ghost" size="sm" onClick={loadEmailLog}>{t.settings.emailLogRefresh}</Button>
                    </div>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">{t.settings.emailLogHint}</p>
                    {/* The opt-out proof (#2054): suppression breakdown + lookup by address. */}
                    <EmailOptOutProof />

                    {emailLogFailed && <LoadErrorLine onRetry={loadEmailLog} testId="email-log-error" />}

                    {emailLog && (
                      <p className="text-xs mb-2">
                        <span className="text-green-700 dark:text-green-400">{t.settings.emailLogSent.replace('{n}', String(emailLog.summary.SENT))}</span>
                        {' · '}
                        <span className={emailLog.summary.FAILED > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400'}>
                          {t.settings.emailLogFailed.replace('{n}', String(emailLog.summary.FAILED))}
                        </span>
                        {' · '}
                        <span className={emailLog.summary.SKIPPED > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400'}>
                          {t.settings.emailLogSkipped.replace('{n}', String(emailLog.summary.SKIPPED))}
                        </span>
                        {/* Queued for a retry after a temporary refusal (#2944): not a failure. */}
                        {' · '}
                        <span className={(emailLog.summary.DEFERRED ?? 0) > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-gray-400'}>
                          {t.settings.emailLogDeferred.replace('{n}', String(emailLog.summary.DEFERRED ?? 0))}
                        </span>
                        {/* Held for approval in the outbox (#2960): only shown once there is one. */}
                        {(emailLog.summary.HELD ?? 0) > 0 && (
                          <>
                            {' · '}
                            <span className="text-amber-700 dark:text-amber-400" data-testid="email-log-held">
                              {t.settings.emailLogHeld.replace('{n}', String(emailLog.summary.HELD ?? 0))}
                            </span>
                          </>
                        )}
                      </p>
                    )}

                    {/* Which categories are spending the relay's allowance — so a noisy
                        job can be moved to the bulk channel instead of paying more. */}
                    {emailLog && emailLog.byCategory.length > 0 && (
                      <div className="mb-3 flex flex-wrap gap-1.5" data-testid="email-category-usage">
                        {mailUse(emailLog.byCategory).slice(0, 8).map((c) => (
                          <span
                            key={`${c.kind}-${c.transport}`}
                            className={`rounded px-1.5 py-0.5 text-[11px] ${
                              c.transport === 'bulk'
                                ? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                                : 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                            }`}
                            title={c.transport === 'bulk' ? t.settings.bulkChannelOn : t.settings.primaryChannel}
                          >
                            {c.kind}: {c.count}
                          </span>
                        ))}
                      </div>
                    )}

                    {emailLog && emailLog.entries.length === 0 && (
                      <p className="text-xs text-gray-400">{t.settings.emailLogNone}</p>
                    )}

                    {emailLog && emailLog.entries.length > 0 && (
                      /* tabIndex makes the scroller reachable by keyboard: the log's
                         rows do not wrap, so without it a mouse-less user cannot pan to
                         the columns past the fold. Same trade-off as the board's
                         HorizontalScrollArea — no `role="region"` to go with it, since
                         an unnamed region would only swap this violation for a
                         `region`-name one. */
                      <div className="overflow-x-auto" tabIndex={0}>
                        <table className="w-full text-xs" data-testid="email-log-table">
                          <tbody>
                            {emailLog.entries.map((e) => (
                              <tr key={e.id} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                                <td className="py-1.5 pr-2 whitespace-nowrap text-gray-400">
                                  {formatDateTime(e.createdAt, locale, WITH_SECONDS)}
                                </td>
                                <td className="py-1.5 pr-2 whitespace-nowrap">
                                  <span
                                    className={
                                      e.status === 'SENT'
                                        ? 'text-green-700 dark:text-green-400'
                                        : e.status === 'DEFERRED' || e.status === 'HELD'
                                          ? 'text-amber-700 dark:text-amber-400'
                                          : 'text-red-600 dark:text-red-400'
                                    }
                                  >
                                    ● {t.settings.emailLogStatus[e.status as keyof typeof t.settings.emailLogStatus] ?? e.status}
                                  </span>
                                </td>
                                <td className="py-1.5 pr-2 text-gray-500 dark:text-gray-400" title={e.category ?? undefined}>
                                  {mailKind(e.category)}
                                  {e.transport === 'bulk' && <span className="text-gray-400"> ·{t.settings.bulkTag}</span>}
                                </td>
                                <td className="py-1.5 pr-2 truncate max-w-[16rem]" title={e.to}>{e.to}</td>
                                <td className="py-1.5 text-gray-500 dark:text-gray-400 truncate max-w-[20rem]" title={e.error ?? e.subject}>
                                  {mailReasonText(e.error) ?? e.subject}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
            {/* BCC-to-CRM address (#2809): on by default for MARKETING, opt-in elsewhere. */}
            <CrmBccCard />
          </div>
        )}

        {opened.has('data') && (
          <div {...group('data')} className="mt-6 space-y-6">
            <Card>
              <p className="text-sm text-gray-600 dark:text-gray-400">
                {t.settings.importMovedHint}{' '}
                <Link href="/admin/import" className="text-blue-600 underline dark:text-blue-400" data-testid="settings-import-link">
                  {t.settings.importMovedLink}
                </Link>
              </p>
            </Card>
            {/* The tenant starter pack (#2066): safe to apply again at any time. */}
            {session?.user?.orgId && <StarterPackCard orgId={session.user.orgId} />}
            <Card>
              <CardHeader><CardTitle>{t.settings.backup}</CardTitle></CardHeader>
              <p className="text-xs text-gray-500 mb-2">{t.settings.backupHint}</p>
              <Link href="/admin/organizations" className="inline-flex items-center px-3 py-1.5 rounded-lg border border-gray-300 text-sm text-gray-700 hover:bg-gray-50" data-testid="settings-org-export-link">
                {t.settings.exportData}
              </Link>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
