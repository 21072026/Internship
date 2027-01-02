'use client';

import { StillMissing } from '@/components/ui/StillMissing';
import { ShownOnce } from '@/components/ui/ShownOnce';
import { interpolate } from '@/lib/interpolate';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { fieldKeys } from '@/components/ui/fieldKeys';
import { useOnce } from '@/lib/useOnce';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Input } from '@/components/ui/Input';
import { ServiceFaultText } from '@/components/admin/ServiceFaultText';
import { Button } from '@/components/ui/Button';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { LoadErrorCard, LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useT, useLocale } from '@/i18n/client';
import { groupWebhookEvents, type WebhookEventFamily } from '@/lib/webhookEventFamilies';
import { formatDate, formatDateTime, formatMonth } from '@/lib/relativeTime';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { DEFAULT_API_SCOPES, maxApiKeyExpiry, scopesForCapabilities, type ApiKeyStatus } from '@/lib/apiScopes';
import { verticalCapabilities } from '@/lib/verticals';
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { AuditDrainsCard } from '@/components/admin/AuditDrainsCard';
import { KlaviyoCard } from '@/components/admin/KlaviyoCard';
import { ChatAppsCard } from '@/components/admin/ChatAppsCard';
import { WebhookDeliveries } from '@/components/admin/WebhookDeliveries';
import { useVertical } from '@/lib/verticalClient';
import { isKeyEnding } from '@/lib/integrationsWaiting';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { sendRequest } from '@/lib/sendRequest';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { May } from '@/lib/adminTierClient';

interface Hook {
  id: string;
  url: string;
  events: string[];
  // Stored events of a module this org's product lacks (MKT-6b): kept on the
  // row, never delivered — shown struck through.
  ignoredEvents?: string[];
  active: boolean;
  // Auto-disabled by the delivery job after a failure streak (#1695).
  disabledAt?: string | null;
  disabledReason?: string | null;
  // A company's or a source's self-served hook (#2006); both null = org-wide.
  company?: { id: string; name: string } | null;
  ownerSource?: { id: string; name: string } | null;
}
interface Key {
  id: string;
  name: string;
  scopes: string[];
  // Stored scopes of a module this org's product lacks (MKT-6b): kept on the
  // row, never honoured — shown struck through.
  ignoredScopes?: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
  createdBy: { name: string | null; email: string } | null;
  // A company's or a source's self-served key (#2006); both null = org-wide.
  company?: { id: string; name: string } | null;
  source?: { id: string; name: string } | null;
  status: ApiKeyStatus;
  quotaPeriod: 'day' | 'month' | null;
  quotaLimit: number | null;
  usage: { period: 'day' | 'month'; requests: number; resetAt: string } | null;
}

// The <input type="date"> bounds: no earlier than today, no later than the
// server's own 12-month ceiling.
function maxExpiryInputValue(): string {
  return maxApiKeyExpiry().toISOString().slice(0, 10);
}
function todayInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}
/** `connections` counts the people of the caller's own organization. */
interface GoogleStatus { configured: boolean; connections: number }
// GET /api/admin/integrations/jaas-usage — four numbers and two booleans, no
// identities (#2011). `metered` is whether the webhook feed that produces the
// count is wired at all: without it `active` is a truthful zero rather than a
// measurement, and the card has to say which.
interface JaasUsage {
  configured: boolean;
  metered: boolean;
  period: string;
  active: number;
  allowance: number;
  remaining: number;
}
interface ConnectorHealth {
  connector: string;
  state: string;
  lastOkAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
  detail: Record<string, unknown>;
}

// The state vocabulary of /api/admin/integrations/health (src/lib/integrationHealth.ts).
const STATE_VARIANT: Record<string, 'success' | 'warning' | 'danger' | 'default'> = {
  ok: 'success', degraded: 'warning', failing: 'danger', not_configured: 'default',
};
const STATE_LABEL: Record<string, string> = {
  ok: 'stateOk', degraded: 'stateDegraded', failing: 'stateFailing', not_configured: 'stateNotConfigured',
};
const CONNECTOR_LABEL: Record<string, string> = {
  email: 'connectorEmail',
  webhooks: 'connectorWebhooks',
  google_calendar: 'connectorGoogle',
  sso: 'connectorSso',
  inbound_jaas: 'connectorInboundJaas',
  inbound_email: 'connectorInboundEmail',
  audit_drain: 'connectorAuditDrain',
};

const TABS = ['status', 'apps', 'api'] as const;

export default function IntegrationsPage() {
  const [tab, setTab] = useUrlTab(TABS);
  const t = useT();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const locale = useLocale();
  // The Klaviyo connector feeds the marketing funnel (docs/integrations/klaviyo.md).
  const vertical = useVertical();
  const isMarketing = vertical === 'MARKETING';
  // The scope catalogue of this org's product (MKT-6b) — the same rule the API
  // applies when the key is created and when it is presented.
  const availableScopes = scopesForCapabilities(verticalCapabilities(vertical));
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [eventTypes, setEventTypes] = useState<string[]>([]);
  const [keys, setKeys] = useState<Key[]>([]);
  const [url, setUrl] = useState('');
  const [events, setEvents] = useState<string[]>([]);
  const [secret, setSecret] = useState('');
  // Set by a rotation only: when the replaced secret stops signing (null after a create).
  const [oldSecretUntil, setOldSecretUntil] = useState<string | null>(null);
  // The secret is shown once, above a long form: a rotation is clicked far below it.
  const secretBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (secret) secretBox.current?.scrollIntoView({ block: 'center' });
  }, [secret]);
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>([...DEFAULT_API_SCOPES]);
  const [keyExpiry, setKeyExpiry] = useState('');
  const [keyQuotaPeriod, setKeyQuotaPeriod] = useState<'' | 'day' | 'month'>('');
  const [keyQuotaLimit, setKeyQuotaLimit] = useState('');
  const [quotaEdit, setQuotaEdit] = useState<{ id: string | null; period: '' | 'day' | 'month'; limit: string }>({ id: null, period: '', limit: '' });
  const [newKey, setNewKey] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [testResult, setTestResult] = useState<Record<string, string>>({});
  const [showDeliveries, setShowDeliveries] = useState<string | null>(null);
  // The plan lacks INTEGRATIONS_API (#1744): set when a write answers 403
  // feature_locked, so the refusal is explained instead of swallowed.
  const [apiLocked, setApiLocked] = useState(false);
  const noteLocked = async (res: Response) => {
    if (res.status !== 403) return;
    const d = await res.clone().json().catch(() => ({}));
    if (d.code === 'feature_locked') setApiLocked(true);
  };

  const [google, setGoogle] = useState<GoogleStatus | null>(null);
  const [health, setHealth] = useState<ConnectorHealth[]>([]);
  const [jaas, setJaas] = useState<JaasUsage | null>(null);

  const [failed, setFailed] = useState({ hooks: false, keys: false, google: false, health: false, jaas: false });
  const [read, setRead] = useState({ hooks: false, keys: false });
  const newHook = useNewItem(read.hooks && hooks.length === 0);
  const newKeyForm = useNewItem(read.keys && keys.length === 0);
  const load = useCallback(async () => {
    const [w, k, g, h, v] = await Promise.all([
      sendRequest('/api/admin/webhooks'),
      sendRequest('/api/admin/api-keys'),
      sendRequest('/api/admin/integrations/google/status'),
      sendRequest('/api/admin/integrations/health'),
      sendRequest('/api/admin/integrations/jaas-usage'),
    ]);
    // 401/403/404: not for this reader, so there is nothing to miss.
    const down = (r: Response) => !r.ok && ![401, 403, 404].includes(r.status);
    setFailed({ hooks: !w.ok, keys: !k.ok, google: down(g), health: down(h), jaas: down(v) });
    if (w.ok) { const d = await w.json(); setHooks(d.webhooks ?? []); setEventTypes(d.eventTypes ?? []); }
    if (k.ok) setKeys((await k.json()).keys ?? []);
    setRead((was) => ({ hooks: was.hooks || w.ok, keys: was.keys || k.ok }));
    if (g.ok) setGoogle(await g.json());
    if (h.ok) setHealth((await h.json()).connectors ?? []);
    if (v.ok) setJaas(await v.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  const [busy, once] = useOnce();
  // Said, not cut off: a shortened address would be saved and never reached.
  const urlTooLong = url.trim().length > TEXT_LIMITS.webhookUrl ? interpolate(t.common.addressTooLong, { max: TEXT_LIMITS.webhookUrl, n: url.trim().length }) : undefined;
  const addHook = (e: React.FormEvent) => {
    e.preventDefault();
    void once(async () => {
      if (!url || urlTooLong || events.length === 0) return;
      const res = await write('/api/admin/webhooks', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, events }),
      });
      await noteLocked(res);
      if (res.ok) { const d = await res.json(); setSecret(d.secret); setOldSecretUntil(null); setUrl(''); setEvents([]); await load(); }
    });
  };
  const delHook = async ({ id, url: to }: Hook) => { if (!(await confirm({ message: t.integrations.webhookDeleteConfirm.replace('{url}', () => to), confirmLabel: t.common.delete, danger: true }))) return; await write(`/api/admin/webhooks?id=${id}`, { method: 'DELETE' }); await load(); };

  const patchHook = async (id: string, body: Record<string, unknown>) => {
    const res = await write(`/api/admin/webhooks?id=${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    await noteLocked(res);
    await load();
    return res.ok;
  };
  const startEdit = (h: Hook) => { setEditing(h.id); setEditUrl(h.url); setEditEvents(h.events); };
  const saveEdit = async (id: string) => { if (await patchHook(id, { url: editUrl, events: editEvents })) setEditing(null); };
  const rotate = (id: string) => once(async () => {
    if (!(await confirm({ message: t.integrations.rotateSecretConfirm, confirmLabel: t.integrations.rotateSecret, danger: true }))) return;
    const res = await write(`/api/admin/webhooks/rotate-secret?id=${id}`, { method: 'POST' });
    if (res.ok) { const d = await res.json(); setSecret(d.secret); setOldSecretUntil(d.previousSecretUntil); }
  });
  const sendTest = (id: string) => once(async () => {
    const res = await sendRequest(`/api/admin/webhooks/test?id=${id}`, { method: 'POST' });
    const d = await res.json().catch(() => ({}));
    const message = res.status === 429
      ? t.integrations.testRateLimited
      : d.ok
        ? t.integrations.testOk.replace('{status}', String(d.status)).replace('{ms}', String(d.ms))
        : t.integrations.testFailed;
    setTestResult((p) => ({ ...p, [id]: message }));
  });

  const addKey = (e: React.FormEvent) => {
    e.preventDefault();
    void once(async () => {
      // At least one scope, always — the server enforces the same rule.
      if (!keyName || keyScopes.length === 0) return;
      const res = await write('/api/admin/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: keyName,
          scopes: keyScopes,
          // The picker yields a date; the API wants an instant — end of that day.
          expiresAt: keyExpiry ? new Date(`${keyExpiry}T23:59:59.000Z`).toISOString() : null,
          ...(keyQuotaPeriod && keyQuotaLimit ? { quotaPeriod: keyQuotaPeriod, quotaLimit: Number(keyQuotaLimit) } : {}),
        }),
      });
      await noteLocked(res);
      if (res.ok) {
        const d = await res.json();
        setNewKey(d.key);
        setKeyName('');
        setKeyExpiry('');
        setKeyQuotaPeriod('');
        setKeyQuotaLimit('');
        setKeyScopes([...DEFAULT_API_SCOPES]);
        await load();
      }
    });
  };
  // The period allowance (#2010): set or cleared in place, scopes stay as minted.
  const saveQuota = async (id: string) => {
    const body = quotaEdit.period && quotaEdit.limit ? { quotaPeriod: quotaEdit.period, quotaLimit: Number(quotaEdit.limit) } : { quotaPeriod: null, quotaLimit: null };
    const res = await write(`/api/admin/api-keys?id=${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.ok) { setQuotaEdit({ id: null, period: '', limit: '' }); await load(); }
  };
  const usageLine = (k: Key) => {
    if (!k.usage) return null;
    const period = k.usage.period === 'day' ? t.integrations.keyPeriodDay : t.integrations.keyPeriodMonth;
    const n = k.usage.requests.toLocaleString(locale);
    return k.quotaLimit !== null
      ? t.integrations.keyUsageOf.replace('{n}', n).replace('{limit}', k.quotaLimit.toLocaleString(locale)).replace('{period}', period)
      : t.integrations.keyUsage.replace('{n}', n).replace('{period}', period);
  };
  // Soft revoke: the row stays so the activity log keeps a target to point at.
  const delKey = async ({ id, name }: Key) => { if (!(await confirm({ message: t.integrations.keyRevokeConfirm.replace('{name}', () => name), confirmLabel: t.integrations.keyRevoke, danger: true }))) return; await write(`/api/admin/api-keys?id=${id}`, { method: 'DELETE' }); await load(); };
  const toggleScope = (sc: string) => setKeyScopes((p) => (p.includes(sc) ? p.filter((x) => x !== sc) : [...p, sc]));
  const statusLabel = (st: ApiKeyStatus) =>
    st === 'revoked'
      ? t.integrations.keyStatusRevoked
      : st === 'expired'
        ? t.integrations.keyStatusExpired
        : t.integrations.keyStatusActive;
  const statusClass = (st: ApiKeyStatus) =>
    st === 'revoked'
      ? 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-200'
      : st === 'expired'
        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-100'
        : 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-200';

  const labels = t.integrations as unknown as Record<string, string>;

  const toggleEvent = (ev: string) => setEvents((p) => (p.includes(ev) ? p.filter((x) => x !== ev) : [...p, ev]));
  const toggleEditEvent = (ev: string) => setEditEvents((p) => (p.includes(ev) ? p.filter((x) => x !== ev) : [...p, ev]));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.integrations.title}</h1>
        <p className="text-gray-500 mt-1">{t.integrations.subtitle}</p>
      </div>

      {apiLocked && (
        <div role="alert" data-testid="integrations-locked" className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          {t.integrations.apiLocked}
        </div>
      )}
      {apiLocked && <UpgradePrompt gate={{ code: 'feature_locked', feature: 'INTEGRATIONS_API' }} viewer="admin" className="mb-6" />}

      <TabStrip
        variant="segment"
        className="mb-6"
        label={t.integrations.title}
        tabs={TABS.map((key) => ({ key, label: t.integrations.tabs[key] }))}
        active={tab}
        onSelect={setTab}
        idPrefix="integrations-tab"
      />
      {/* Hidden, not unmounted: a half-filled webhook or key form survives a look at another tab. */}
      <div role="tabpanel" aria-labelledby="integrations-tab-status" hidden={tab !== 'status'}>
      <Card className="mb-6" data-testid="integration-health">
        <CardHeader><CardTitle>{t.integrations.health}</CardTitle></CardHeader>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">{t.integrations.healthDesc}</p>
        <div className="divide-y divide-gray-50 dark:divide-gray-800">
          {failed.health && <LoadErrorLine onRetry={() => void load()} testId="integration-health-error" />}
          {health.map((c) => (
            <div key={c.connector} data-testid={`health-row-${c.connector}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div className="min-w-0">
                <p className="text-sm text-gray-900 dark:text-gray-100">{labels[CONNECTOR_LABEL[c.connector]] ?? c.connector}</p>
                <p className="text-xs text-gray-400">
                  {t.integrations.lastOk}: {c.lastOkAt ? <RelativeTime date={c.lastOkAt} /> : t.integrations.never}
                  {c.lastErrorAt && <> · {t.integrations.lastError}: <RelativeTime date={c.lastErrorAt} /></>}
                </p>
                {c.lastError && <p className="text-xs text-red-600 dark:text-red-400 break-words"><ServiceFaultText raw={c.lastError} /></p>}
                {Number(c.detail?.troubled) > 0 && (
                  <p className="text-xs text-gray-500 dark:text-gray-400" data-testid="health-webhooks-troubled">
                    {t.integrations.webhooksTroubled.replace('{n}', String(c.detail?.troubled)).replace('{total}', String(c.detail?.total))}
                  </p>
                )}
              </div>
              <Badge variant={STATE_VARIANT[c.state] ?? 'default'} data-testid={`health-state-${c.connector}`}>
                {labels[STATE_LABEL[c.state]] ?? c.state}
              </Badge>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>{t.integrations.googleCalendar}</CardTitle></CardHeader>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">{t.integrations.googleCalendarDesc}</p>
          {failed.google && <LoadErrorLine onRetry={() => void load()} testId="google-status-error" />}
          {google && (
            <div className="flex items-center gap-2 mb-3">
              <span
                data-testid="google-status"
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                  google.configured
                    ? 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-200'
                    : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                }`}
              >
                {google.configured ? t.integrations.googleConfigured : t.integrations.googleNotConfigured}
              </span>
            </div>
          )}
          {google && !google.configured && (
            <p className="text-xs text-gray-500 dark:text-gray-400">{t.integrations.googleSetupHint}</p>
          )}
          {google && google.configured && (
            <p className="text-xs text-gray-500 dark:text-gray-400" data-testid="google-connections">
              {google.connections === 0
                ? t.integrations.googleReadyHint
                : google.connections === 1
                  ? t.integrations.googleConnectedOne
                  : t.integrations.googleConnectedCount.replace('{n}', String(google.connections))}
            </p>
          )}
        </Card>

        {/* The video allowance, counted from our own data (#2011). Reported so
            a human can decide about a paid tier from evidence; it charges
            nobody and gates nothing. */}
        {failed.jaas && <LoadErrorCard onRetry={() => void load()} title={t.integrations.videoAllowance} testId="jaas-usage-error" />}
        {jaas && (
        <Card data-testid="jaas-usage">
          <CardHeader><CardTitle>{t.integrations.videoAllowance}</CardTitle></CardHeader>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">{t.integrations.videoAllowanceDesc}</p>
          <p className="text-2xl font-semibold text-gray-900 dark:text-gray-100" data-testid="jaas-usage-count">
            {t.integrations.videoAllowanceCount
              .replace('{used}', String(jaas.active))
              .replace('{limit}', String(jaas.allowance))}
          </p>
          <p className="text-xs text-gray-400 mt-0.5">
            {t.integrations.videoAllowancePeriod.replace('{period}', formatMonth(jaas.period, locale))}
          </p>
          <div
            className="mt-3 h-2 w-full rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden"
            role="img"
            aria-label={t.integrations.videoAllowanceCount
              .replace('{used}', String(jaas.active))
              .replace('{limit}', String(jaas.allowance))}
          >
            <div
              className={jaas.remaining > 0 ? 'h-full bg-blue-600' : 'h-full bg-amber-500'}
              style={{ width: `${jaas.allowance > 0 ? Math.min(100, (jaas.active / jaas.allowance) * 100) : 100}%` }}
            />
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-3" data-testid="jaas-usage-state">
            {!jaas.configured
              ? t.integrations.videoAllowanceUnconfigured
              : !jaas.metered
                ? t.integrations.videoAllowanceUnmetered
                : jaas.remaining > 0
                  ? t.integrations.videoAllowanceRemaining.replace('{n}', String(jaas.remaining))
                  : t.integrations.videoAllowanceSpent}
          </p>
          <p className="text-xs text-gray-400 mt-2">{t.integrations.videoAllowancePrivacy}</p>
        </Card>
        )}
      </div>
      </div>

      <div role="tabpanel" aria-labelledby="integrations-tab-apps" hidden={tab !== 'apps'}>
      {isMarketing && (
        <div className="mb-6">
          <KlaviyoCard />
        </div>
      )}

      <div className="mb-6">
        <ChatAppsCard />
      </div>
      </div>

      <div role="tabpanel" aria-labelledby="integrations-tab-api" hidden={tab !== 'api'}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader><CardTitle>{t.integrations.webhooks}</CardTitle></CardHeader>
          {secret && (
            <ShownOnce boxRef={secretBox} testId="webhook-secret" label={t.integrations.secretOnce} value={secret}>
              {oldSecretUntil && (
                <p className="mt-1" data-testid="webhook-old-secret-until">
                  {t.integrations.rotateSecretOverlap.replace('{when}', formatDateTime(oldSecretUntil, locale))}
                </p>
              )}
            </ShownOnce>
          )}
          <May permission="org.integrations.write"><NewItemCard plain item={newHook} name="new-webhook" title={t.integrations.addWebhook} className="mb-4">
          <form onSubmit={addHook} className="space-y-2">
            <Input label={t.integrations.webhookUrl} inputMode="url" placeholder="https://example.com/webhook" value={url} onChange={(e) => setUrl(e.target.value)} error={urlTooLong} />
            <EventPicker eventTypes={eventTypes} selected={events} onToggle={toggleEvent} />
            <Button type="submit" size="sm" loading={busy} disabled={!url || !!urlTooLong || events.length === 0}>{t.integrations.addWebhook}</Button>
            <StillMissing of={[[t.integrations.webhookUrl, !url], [t.integrations.webhookEvents, events.length === 0]]} />
          </form></NewItemCard></May>
          {failed.hooks ? <LoadErrorLine onRetry={() => void load()} /> : hooks.length === 0 ? <p className="text-sm text-gray-400">{t.integrations.noWebhooks}</p> : (
            <div className="divide-y divide-gray-50">
              {hooks.map((h) => (
                <div key={h.id} className="py-2 text-sm">
                  <div className="space-y-1">
                    <div className="min-w-0">
                      <p className="break-all text-gray-900 dark:text-gray-100">
                        {h.url}
                        {!h.active && (
                          <span className="ml-2 inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                            {t.integrations.paused}
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400 break-words">
                        {h.events.join(', ')}
                        {h.ignoredEvents && h.ignoredEvents.length > 0 && (
                          <> <s data-testid={`webhook-ignored-events-${h.id}`}>{h.ignoredEvents.join(', ')}</s></>
                        )}
                      </p>
                      {(h.company || h.ownerSource) && (
                        <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`webhook-scope-owner-${h.id}`}>
                          {h.company ? <>{t.integrations.ownedByCompany}: <Link href={`/admin/companies/${h.company.id}`} className="text-blue-600 hover:underline dark:text-blue-400">{h.company.name}</Link></> : `${t.integrations.ownedBySource}: ${h.ownerSource?.name}`}
                        </p>
                      )}
                      {h.disabledAt && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-red-700 dark:text-red-300" data-testid={`webhook-disabled-${h.id}`}>
                          <span>
                            {t.integrations.autoDisabled} — <RelativeTime date={h.disabledAt} />: {h.disabledReason}
                          </span>
                          <May permission="org.integrations.write"><button type="button" className="text-blue-600 hover:underline" data-testid={`webhook-reenable-${h.id}`} onClick={() => patchHook(h.id, { active: true })}>
                            {t.integrations.reenable}
                          </button></May>
                        </p>
                      )}
                      {testResult[h.id] && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{testResult[h.id]}</p>}
                    </div>
                    <div className="-ml-3 flex flex-wrap items-center gap-1">
                      <May permission="org.integrations.write"><Button size="sm" variant="ghost" onClick={() => startEdit(h)}>{t.integrations.editWebhook}</Button>
                      <Button size="sm" variant="ghost" data-testid={`webhook-pause-${h.id}`} onClick={() => patchHook(h.id, { active: !h.active })}>
                        {h.active ? t.integrations.pause : t.integrations.resume}
                      </Button>
                      <Button size="sm" variant="ghost" data-testid={`webhook-test-${h.id}`} disabled={busy} onClick={() => sendTest(h.id)}>{t.integrations.sendTest}</Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => rotate(h.id)}>{t.integrations.rotateSecret}</Button></May>
                      <Button size="sm" variant="ghost" data-testid={`webhook-deliveries-toggle-${h.id}`} onClick={() => setShowDeliveries((cur) => (cur === h.id ? null : h.id))}>
                        {showDeliveries === h.id ? t.integrations.deliveriesHide : t.integrations.deliveries}
                      </Button>
                      <May permission="org.integrations.write"><button onClick={() => delHook(h)} aria-label={t.common.delete} title={t.common.delete} className="p-1.5 text-gray-400 hover:text-red-600"><Trash2 className="h-4 w-4" /></button></May>
                    </div>
                  </div>
                  {showDeliveries === h.id && <WebhookDeliveries hookId={h.id} />}
                  {editing === h.id && (
                    <div onKeyDown={fieldKeys} className="mt-2 space-y-2">
                      <Input data-testid="webhook-edit-url" inputMode="url" aria-label={t.integrations.webhookUrl} value={editUrl} onChange={(e) => setEditUrl(e.target.value)} />
                      <EventPicker eventTypes={eventTypes} selected={editEvents} onToggle={toggleEditEvent} />
                      <div className="flex gap-2">
                        <Button size="sm" data-enter disabled={!editUrl || editEvents.length === 0} onClick={() => saveEdit(h.id)}>{t.integrations.save}</Button>
                        <Button size="sm" variant="secondary" data-escape onClick={() => setEditing(null)}>{t.integrations.cancel}</Button>
                      </div>
                      <StillMissing of={[[t.integrations.webhookUrl, !editUrl], [t.integrations.webhookEvents, editEvents.length === 0]]} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHeader><CardTitle>{t.integrations.apiKeys}</CardTitle></CardHeader>
          {newKey && (
            <ShownOnce testId="api-key-new" label={t.integrations.keyOnce} value={newKey} />
          )}
          <May permission="org.integrations.write"><NewItemCard plain item={newKeyForm} name="new-api-key" title={t.integrations.newKey} className="mb-4">
          <form onSubmit={addKey} className="space-y-2" data-testid="api-key-form">
            <Input aria-label={t.integrations.keyName} placeholder={t.integrations.keyName} value={keyName} onChange={(e) => setKeyName(e.target.value)} data-testid="api-key-name" />
            <div>
              <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">{t.integrations.keyScopes}</p>
              <div className="flex flex-wrap gap-3">
                {availableScopes.map((sc) => (
                  <label key={sc} className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                    <input
                      type="checkbox"
                      data-testid={`api-key-scope-${sc}`}
                      checked={keyScopes.includes(sc)}
                      onChange={() => toggleScope(sc)}
                    />
                    <code>{sc}</code>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-400 mt-1">{t.integrations.keyScopesHint}</p>
            </div>
            <div>
              <label htmlFor="api-key-expiry" className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">
                {t.integrations.keyExpiry}
              </label>
              <Input
                id="api-key-expiry"
                type="date"
                data-testid="api-key-expiry"
                value={keyExpiry}
                min={todayInputValue()}
                max={maxExpiryInputValue()}
                onChange={(e) => setKeyExpiry(e.target.value)}
              />
              <p className="text-xs text-gray-400 mt-1">{t.integrations.keyExpiryHint}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-gray-700 dark:text-gray-300 mb-1">{t.integrations.keyQuota}</p>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t.integrations.keyQuota}
                  value={keyQuotaPeriod}
                  onChange={(e) => setKeyQuotaPeriod(e.target.value as '' | 'day' | 'month')}
                  data-testid="api-key-quota-period"
                  className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800"
                >
                  <option value="">{t.integrations.keyQuotaNone}</option>
                  <option value="day">{t.integrations.keyQuotaDay}</option>
                  <option value="month">{t.integrations.keyQuotaMonth}</option>
                </select>
                {keyQuotaPeriod && (
                  <div className="w-32">
                    <Input type="number" min={1} step={1} aria-label={t.integrations.keyQuotaLimit} placeholder={t.integrations.keyQuotaLimit} value={keyQuotaLimit} onChange={(e) => setKeyQuotaLimit(e.target.value)} data-testid="api-key-quota-limit" />
                  </div>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-1">{t.integrations.keyQuotaHint}</p>
            </div>
            {!keyExpiry && (
              <p
                data-testid="api-key-no-expiry-warning"
                className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t.integrations.keyNoExpiryWarning}</span>
              </p>
            )}
            <Button type="submit" size="sm" loading={busy} disabled={!keyName || keyScopes.length === 0}>{t.integrations.generate}</Button>
            {/* The scopes start ticked, so the name alone is missing at first. */}
            <StillMissing of={[[t.integrations.keyName, !keyName], [t.integrations.keyScopes, keyScopes.length === 0]]} />
          </form></NewItemCard></May>
          {failed.keys ? <LoadErrorLine onRetry={() => void load()} /> : keys.length === 0 ? <p className="text-sm text-gray-400">{t.integrations.noKeys}</p> : (
            <div className="divide-y divide-gray-50" data-testid="api-key-list">
              {keys.map((k) => (
                <div key={k.id} data-testid={`api-key-row-${k.id}`} className="flex items-start justify-between gap-2 py-2 text-sm">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-gray-900 dark:text-gray-100">
                      <span className="truncate">{k.name}</span>
                      <span
                        data-testid={`api-key-status-${k.id}`}
                        className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${statusClass(k.status)}`}
                      >
                        {statusLabel(k.status)}
                      </span>
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`api-key-owner-${k.id}`}>
                      {t.integrations.keyOwner}: {k.createdBy?.name || k.createdBy?.email || t.integrations.keyOwnerUnknown}
                    </p>
                    {(k.company || k.source) && (
                      <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`api-key-scope-owner-${k.id}`}>
                        {k.company ? <>{t.integrations.ownedByCompany}: <Link href={`/admin/companies/${k.company.id}`} className="text-blue-600 hover:underline dark:text-blue-400">{k.company.name}</Link></> : `${t.integrations.ownedBySource}: ${k.source?.name}`}
                      </p>
                    )}
                    <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`api-key-expiry-${k.id}`}>
                      {k.expiresAt ? `${t.integrations.keyExpires}: ${formatDate(k.expiresAt, locale)}` : t.integrations.keyNoExpiry}
                    </p>
                    {isKeyEnding(k) && (
                      <p className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300" data-testid={`api-key-ending-${k.id}`}>
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {t.integrations.keyEndingSoon}
                      </p>
                    )}
                    {!k.expiresAt && !k.revokedAt && (
                      <p
                        className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300"
                        data-testid={`api-key-no-expiry-${k.id}`}
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        {t.integrations.keyNoExpiryWarning}
                      </p>
                    )}
                    <p className="text-xs text-gray-400">
                      <code>{k.scopes.join(', ')}</code>
                      {k.ignoredScopes && k.ignoredScopes.length > 0 && (
                        <> <s data-testid={`api-key-ignored-scopes-${k.id}`}><code>{k.ignoredScopes.join(', ')}</code></s></>
                      )}
                    </p>
                    <p className="text-xs text-gray-400">{k.lastUsedAt ? <>{t.integrations.lastUsed}: <RelativeTime date={k.lastUsedAt} /></> : t.integrations.neverUsed}</p>
                    {k.usage && <p className="text-xs text-gray-500 dark:text-gray-400" data-testid={`api-key-usage-${k.id}`}>{usageLine(k)}</p>}
                    {!k.revokedAt && (quotaEdit.id === k.id ? (
                      <div onKeyDown={fieldKeys} className="mt-1 flex flex-wrap items-center gap-2" data-testid={`api-key-quota-edit-${k.id}`}>
                        <select
                          aria-label={t.integrations.keyQuota}
                          value={quotaEdit.period}
                          onChange={(e) => setQuotaEdit((q) => ({ ...q, period: e.target.value as '' | 'day' | 'month' }))}
                          className="rounded border border-gray-300 bg-white px-1.5 py-1 text-xs dark:border-gray-600 dark:bg-gray-800"
                        >
                          <option value="">{t.integrations.keyQuotaNone}</option>
                          <option value="day">{t.integrations.keyQuotaDay}</option>
                          <option value="month">{t.integrations.keyQuotaMonth}</option>
                        </select>
                        {quotaEdit.period && (
                          <input type="number" min={1} step={1} aria-label={t.integrations.keyQuotaLimit} value={quotaEdit.limit} onChange={(e) => setQuotaEdit((q) => ({ ...q, limit: e.target.value }))} className="w-24 rounded border border-gray-300 bg-white px-1.5 py-1 text-xs dark:border-gray-600 dark:bg-gray-800" />
                        )}
                        <button type="button" data-enter onClick={() => void saveQuota(k.id)} className="text-xs text-blue-600 hover:underline">{t.integrations.keyQuotaSave}</button>
                        <May permission="org.integrations.write"><button type="button" data-escape onClick={() => setQuotaEdit({ id: null, period: '', limit: '' })} className="text-xs text-gray-500 hover:underline">{t.integrations.keyQuotaCancel}</button></May>
                      </div>
                    ) : (
                      <May permission="org.integrations.write"><button type="button" onClick={() => setQuotaEdit({ id: k.id, period: k.quotaPeriod ?? '', limit: k.quotaLimit ? String(k.quotaLimit) : '' })} className="mt-0.5 text-xs text-blue-600 hover:underline" data-testid={`api-key-quota-edit-button-${k.id}`}>
                        {t.integrations.keyQuotaEdit}
                      </button></May>
                    ))}
                  </div>
                  {!k.revokedAt && (
                    <May permission="org.integrations.write"><button
                      onClick={() => delKey(k)}
                      aria-label={t.integrations.keyRevoke}
                      title={t.integrations.keyRevoke}
                      data-testid={`api-key-revoke-${k.id}`}
                      className="p-1.5 text-gray-400 hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button></May>
                  )}
                </div>
              ))}
            </div>
          )}
          <p className="text-xs text-gray-400 mt-2">{t.integrations.keyRevokedHint}</p>
          <p className="text-xs text-gray-400 mt-3">{t.integrations.apiHint} <code>GET /api/v1/candidates</code></p>
          <Link href="/developers" className="inline-block text-sm text-blue-600 hover:underline mt-2">{t.integrations.apiDocsLink} →</Link>
          <Link href="/admin/api-explorer" className="block text-sm text-blue-600 hover:underline mt-1">{t.integrations.apiExplorerLink} →</Link>
        </Card>

        {/* The audit stream (#2012): the tenant's AuditLog rows, signed and
            POSTed to a SIEM. Own component — own fetch, own one-time secret
            banner — so this page only mounts it. */}
        <AuditDrainsCard onLocked={() => setApiLocked(true)} />
      </div>
      </div>
    </div>
  );
}

// The subscribable events grouped by family (#1998, src/lib/webhookEventFamilies.ts),
// so thirty-odd names read as a few sections instead of one wall of checkboxes.
function EventPicker({ eventTypes, selected, onToggle }: { eventTypes: string[]; selected: string[]; onToggle: (ev: string) => void }) {
  const t = useT();
  const label: Record<WebhookEventFamily, string> = {
    pipeline: t.integrations.familyPipeline,
    mentorship: t.integrations.familyMentorship,
    activity: t.integrations.familyActivity,
    meetings: t.integrations.familyMeetings,
    interviews: t.integrations.familyInterviews,
    hiring: t.integrations.familyHiring,
    other: t.integrations.familyOther,
  };
  return (
    <div className="space-y-2" data-testid="webhook-event-picker">
      {groupWebhookEvents(eventTypes).map((g) => (
        <fieldset key={g.family} data-testid={`webhook-family-${g.family}`}>
          <legend className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">{label[g.family]}</legend>
          <div className="flex flex-wrap gap-3">
            {g.events.map((ev) => (
              <label key={ev} className="flex items-center gap-1.5 text-xs text-gray-700 dark:text-gray-300">
                <input type="checkbox" checked={selected.includes(ev)} onChange={() => onToggle(ev)} /> {ev}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
