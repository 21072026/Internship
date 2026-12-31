'use client';

import { useListState } from '@/lib/useListState';
import { SortTh, useTableSort } from '@/components/ui/SortTh';
import { NoMatches } from '@/components/ui/NoMatches';
import { useFilterAnnouncement, resultCountMessage } from '@/hooks/useFilterAnnouncement';
import { scrollBehavior } from '@/lib/motion';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Copy, Check, Plus, Share2, UserPlus, X } from 'lucide-react';
import { TabStrip, useUrlTab } from '@/components/ui/UrlTabs';
import { NewItemCard, useNewItem } from '@/components/admin/NewItemCard';
import { interpolate } from '@/lib/interpolate';
import { FileField } from '@/components/ui/FileField';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { UpgradePrompt } from '@/components/UpgradePrompt';
import { Button } from '@/components/ui/Button';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useT, useLocale } from '@/i18n/client';
import { parseGateBody, type GateInfo } from '@/lib/upgradePrompt';
import { locales, type Locale } from '@/i18n/config';
import { copyToClipboard } from '@/lib/clipboard';
import { orgPlanHasFeature, type OrgPlan, type OrgPlanLimits } from '@/lib/orgPlans';
import { ACCENT_COLORS } from '@/lib/accent';
import { BRAND_ACCENT, brandAssetPath, isBrandVersion } from '@/lib/brandRule';
import { SsoRoleMappings } from '@/components/admin/SsoRoleMappings';
import { ImpersonationPolicyCard } from '@/components/admin/ImpersonationPolicyCard';
import { SsoAttributeMappings } from '@/components/admin/SsoAttributeMappings';
import { SsoCertificateBadge, SsoMetadataImport, SsoTestConnection, type CertificateSummary } from '@/components/admin/SsoOnboarding';
import { ConferencingPolicyCard } from '@/components/admin/ConferencingPolicyCard';
import { OrgLifecycleCard } from '@/components/admin/OrgLifecycleCard';
import { verticalCapabilities, type VerticalCapability } from '@/lib/verticals';
import { matchesSearch } from '@/lib/searchText';
import { adminFailure } from '@/lib/adminFailure';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { changedFields } from '@/lib/changedFields';
import { sendRequest } from '@/lib/sendRequest';
import { May } from '@/lib/adminTierClient';

interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: OrgPlan;
  vertical: string;
  limits: OrgPlanLimits;
  branding: {
    brandName: string | null;
    brandLogoUrl: string | null;
    brandColor: string | null;
    supportEmail: string | null;
    // The per-organization brand (#2922).
    brandTileColor: string | null;
    brandAccent: string | null;
    brandPalette: string | null;
    brandMarkVersion: string | null;
    // The tenant welcome page (#1664).
    welcomeTitle: string | null;
    welcomeBody: string | null;
  };
  sso: {
    ssoEnabled: boolean;
    ssoProvider: string | null;
    ssoIssuer: string | null;
    ssoEntryPoint: string | null;
    ssoLogoutUrl: string | null;
    sloUrl: string;
    ssoCertificateSet: boolean;
    // OpenID Connect (#1926/#1929). The secret is write-only: only whether one is stored.
    ssoClientId: string | null;
    ssoDiscoveryUrl: string | null;
    ssoScopes: string | null;
    ssoClientSecretSet: boolean;
    oidcRedirectUri: string;
    // SAML hardening (#1955).
    ssoSignRequests: boolean;
    ssoRequireInResponseTo: boolean;
    spCertificateSet: boolean;
    certificate: CertificateSummary;
    active: boolean;
    spEntityId: string;
    acsUrl: string;
    metadataUrl: string;
    // Enforced SSO (#1950).
    ssoEnforced: boolean;
    exemptAdmins: number;
    sessionsToEnd: number;
  };
  createdAt: string;
  archivedAt: string | null;
  deletionRequestedAt: string | null;
  deletionEligibleAt: string | null;
  counts: {
    users: number;
    sources: number;
    cohorts: number;
    companies: number;
    projects: number;
    relations: number;
  };
}

// Render "used / limit" and flag over-limit in red (advisory only).
function Usage({ used, limit }: { used: number; limit: number | null }) {
  const over = limit != null && used > limit;
  return (
    <span className={over ? 'text-red-600 font-medium' : ''}>
      {used}{limit != null ? ` / ${limit}` : ' / ∞'}
    </span>
  );
}

// One read-only SP identifier plus a copy button (#1931). The values come from
// the API, never recomputed here — see the comment on the GET handler. `link`
// makes the value clickable so IT can open the metadata document itself.
function SpRow({ label, value, testId, link }: { label: string; value: string; testId: string; link?: boolean }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <div className="flex items-center gap-2 mt-0.5">
        {link ? (
          <a
            href={value}
            target="_blank"
            rel="noreferrer"
            data-testid={testId}
            // min-w-0 + truncate: these URLs are long, and without it the flex
            // item refuses to shrink and pushes the copy button out of the box.
            className="flex-1 min-w-0 truncate font-mono text-xs text-gray-700 underline decoration-dotted"
          >
            {value}
          </a>
        ) : (
          <code data-testid={testId} className="flex-1 min-w-0 truncate font-mono text-xs text-gray-700">{value}</code>
        )}
        <button
          type="button"
          // type="button": this block lives inside the SSO <form>, and a bare
          // button would submit it.
          data-testid={`copy-${testId}`}
          onClick={async () => {
            if (!(await copyToClipboard(value))) return;
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-600 hover:bg-gray-50"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? t.organizations.spCopied : t.organizations.spCopy}
        </button>
      </div>
    </div>
  );
}

// Locked state for a premium editor (#1742). Cosmetic only — the gate is the
// 403 from PATCH /api/admin/organizations; this just stops an admin filling in
// a form whose save can only fail.
function LockedNote({ text, testId }: { text: string; testId: string }) {
  return (
    <p
      data-testid={testId}
      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
    >
      {text}
    </p>
  );
}

// Invite a person as ADMIN into one organization — typically the first admin of
// a new MARKETING tenant (docs/worlds.md § İkinci dünyaya davet). Super-admin
// only; the server is the control (POST /api/admin/organizations/[id]/invite-
// admin), this panel is just the door. Built for a phone: an operator setting
// up a tenant on the go gets the register link back with Copy and (where the
// browser has it) the native share sheet, whether or not the mail went out.
function InviteAdminPanel({ org, onClose }: { org: Organization; onClose: () => void }) {
  const t = useT();
  const uiLocale = useLocale();
  const [email, setEmail] = useState('');
  const [label, setLabel] = useState('');
  const [locale, setLocale] = useState<Locale>(uiLocale);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gate, setGate] = useState<GateInfo | null>(null);
  const [result, setResult] = useState<{ registerUrl: string; emailSent: boolean; email: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  // Decided after mount: `navigator` does not exist during the server render,
  // and a button that appears only on the client would be a hydration mismatch.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    setCanShare(typeof navigator !== 'undefined' && typeof navigator.share === 'function');
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await sendRequest(`/api/admin/organizations/${org.id}/invite-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), label: label.trim() || null, locale }),
      });
      const data = await res.json().catch(() => ({}));
      // The target org's admin-seat quota (#1752).
      const wall = res.ok ? null : parseGateBody(data);
      setGate(wall);
      if (wall) return;
      if (!res.ok) {
        setError(
          data.code === 'email_taken_in_world'
            ? t.organizations.inviteEmailTaken
            : data.code === 'invitation_pending'
              ? t.organizations.invitePending
              : adminFailure(res, data, t)
        );
        return;
      }
      setResult({ registerUrl: data.registerUrl, emailSent: !!data.emailSent, email: email.trim() || null });
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!result) return;
    try {
      await navigator.share({ title: t.organizations.inviteShareTitle.replace('{org}', org.name), url: result.registerUrl });
    } catch {
      // Dismissing the share sheet rejects; nothing to report.
    }
  };

  const reset = () => {
    setResult(null);
    setEmail('');
    setLabel('');
    setCopied(false);
  };

  return (
    <Card className="mb-6 max-w-2xl" data-testid="invite-admin-panel">
      <div className="flex items-start justify-between gap-3 mb-3">
        <CardTitle className="min-w-0 break-words">{t.organizations.inviteAdminTitle.replace('{org}', org.name)}</CardTitle>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.organizations.inviteClose}
          data-testid="invite-admin-close"
          className="shrink-0 rounded-md p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {!result ? (
        <form onSubmit={submit} className="space-y-3" data-testid="invite-admin-form">
          <p className="text-sm text-gray-500">{t.organizations.inviteAdminHint}</p>
          <Input
            label={t.organizations.inviteEmail}
            id="invite-admin-email"
            type="email"
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            data-testid="invite-admin-email"
          />
          <Input
            label={t.organizations.inviteLabel}
            id="invite-admin-label"
            value={label}
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
            data-testid="invite-admin-label"
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="invite-admin-locale">
              {t.organizations.inviteLanguage}
            </label>
            <select
              id="invite-admin-locale"
              data-testid="invite-admin-locale"
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
            >
              {locales.map((l) => <option key={l} value={l}>{t.accountChrome.languages[l]}</option>)}
            </select>
          </div>
          {error && <p role="alert" className="text-sm text-red-600" data-testid="invite-admin-error">{error}</p>}
          {gate && <UpgradePrompt gate={gate} viewer="admin" />}
          <Button type="submit" loading={busy} data-testid="invite-admin-submit" className="w-full sm:w-auto">
            {t.organizations.inviteSubmit}
          </Button>
        </form>
      ) : (
        <div className="space-y-3" data-testid="invite-admin-result">
          <p
            data-testid="invite-admin-mail-status"
            className={
              result.emailSent
                ? 'rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200'
                : 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200'
            }
          >
            {result.emailSent
              ? t.organizations.inviteMailSent.replace('{email}', result.email ?? '')
              : result.email
                ? t.organizations.inviteMailNotSent
                : t.organizations.inviteLinkOnly}
          </p>
          <div className="min-w-0">
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="invite-admin-link">
              {t.organizations.inviteLink}
            </label>
            <input
              id="invite-admin-link"
              readOnly
              value={result.registerUrl}
              data-testid="invite-admin-link"
              onFocus={(e) => e.currentTarget.select()}
              className="block w-full min-w-0 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2.5 font-mono text-xs text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              data-testid="invite-admin-copy"
              onClick={async () => {
                if (!(await copyToClipboard(result.registerUrl))) return;
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? <Check className="h-4 w-4 mr-1.5" /> : <Copy className="h-4 w-4 mr-1.5" />}
              {copied ? t.organizations.spCopied : t.organizations.spCopy}
            </Button>
            {canShare && (
              <Button type="button" variant="outline" data-testid="invite-admin-share" onClick={share}>
                <Share2 className="h-4 w-4 mr-1.5" />
                {t.organizations.inviteShare}
              </Button>
            )}
            <Button type="button" variant="ghost" data-testid="invite-admin-another" onClick={reset}>
              {t.organizations.inviteAnother}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export default function AdminOrganizationsPage() {
  const t = useT();
  const confirm = useConfirm();
  const write = useAdminWrite();
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [plans, setPlans] = useState<OrgPlan[]>([]);
  // Keys come from the server's catalogue (#2350) — never hard-coded here, or
  // adding a vertical would mean editing two lists that can disagree.
  const [verticals, setVerticals] = useState<string[]>([]);
  // Whether this admin may manage every tenant (#1535). Presentation only — the
  // API refuses a cross-tenant write regardless of what is rendered here.
  const [superAdmin, setSuperAdmin] = useState(false);
  // Permanent deletion (#1584): off unless the deployment switches it on.
  const [hardDelete, setHardDelete] = useState<{ enabled: boolean; waitHours: number }>({ enabled: false, waitHours: 72 });
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  // Required (per-world super admins): the server offers only the verticals of
  // this super admin's own world, and the form preselects the first of them.
  const [vertical, setVertical] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { values: { q: search }, set: setList } = useListState({ q: '' });
  // Which org the "invite admin" panel is open for (super admin only).
  const [inviteOrgId, setInviteOrgId] = useState<string | null>(null);
  const inviteOrg = orgs.find((o) => o.id === inviteOrgId) ?? null;

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/organizations').catch(() => null);
    setFailed(!res?.ok);
    if (res?.ok) {
      const data = await res.json();
      setOrgs(data.organizations ?? []);
      setPlans(data.plans ?? []);
      const offered: string[] = data.verticals ?? [];
      setVerticals(offered);
      setVertical((v) => (v && offered.includes(v) ? v : offered[0] ?? ''));
      setSuperAdmin(!!data.superAdmin);
      if (data.hardDelete) setHardDelete(data.hardDelete);
    }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !vertical) return;
    setSaving(true);
    setError(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug, vertical }),
      });
      if (res.ok) { setName(''); setSlug(''); await load(); }
      else setError(adminFailure(res, await res.json().catch(() => ({})), t));
    } finally {
      setSaving(false);
    }
  };

  const changePlan = async (org: Organization, plan: string) => {
    // A billing act that takes effect at once: never on a slip of the select.
    const message = interpolate(t.organizations.changePlanConfirm, { org: org.name, from: org.plan, to: plan });
    if (!(await confirm({ message, confirmLabel: t.organizations.changePlan }))) return;
    const { id } = org;
    setSaving(true);
    try {
      const res = await write('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, plan }),
      });
      if (res.ok) await load();
    } finally {
      setSaving(false);
    }
  };

  // Which product a tenant is (#2350). Super-admin only on the server; the
  // select is disabled for everyone else to match, but that check is cosmetic —
  // the API is the control.
  const changeVertical = async (id: string, next: string) => {
    setSaving(true);
    setError(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, vertical: next }),
      });
      if (res.ok) await load();
      // A move can now be REFUSED (409 `vertical_move_email_conflict`, #2590: it
      // would give one e-mail two accounts in the same product). Say so — the
      // select just snaps back to the stored value, and a silent snap-back reads
      // as "the click did not register". `adminErrors` words it.
      else setError(adminFailure(res, await res.json().catch(() => ({})), t));
    } finally {
      setSaving(false);
    }
  };

  // Branding editor (#546).
  const [brandOrgId, setBrandOrgId] = useState('');
  const [brandName, setBrandName] = useState('');
  const [brandLogoUrl, setBrandLogoUrl] = useState('');
  const [brandColor, setBrandColor] = useState('');
  const [brandSupport, setBrandSupport] = useState('');
  const [brandTile, setBrandTile] = useState('');
  const [brandAccent, setBrandAccent] = useState('');
  const [brandPalette, setBrandPalette] = useState('');
  const [welcomeTitle, setWelcomeTitle] = useState('');
  const [welcomeBody, setWelcomeBody] = useState('');
  const [markFile, setMarkFile] = useState<File | null>(null);
  const [markInputKey, setMarkInputKey] = useState(0);
  // The branding as the form opened with it, so a save sends only what changed.
  const [brandOpened, setBrandOpened] = useState<Partial<Record<string, unknown>>>({});
  const [brandMsg, setBrandMsg] = useState<string | null>(null);

  const selectBrandOrg = (id: string) => {
    setBrandOrgId(id);
    setBrandMsg(null);
    const o = orgs.find((x) => x.id === id);
    setBrandOpened(o?.branding ?? {});
    setBrandName(o?.branding.brandName ?? '');
    setBrandLogoUrl(o?.branding.brandLogoUrl ?? '');
    setBrandColor(o?.branding.brandColor ?? '');
    setBrandSupport(o?.branding.supportEmail ?? '');
    setBrandTile(o?.branding.brandTileColor ?? '');
    setBrandAccent(o?.branding.brandAccent ?? '');
    setBrandPalette(o?.branding.brandPalette ?? '');
    setWelcomeTitle(o?.branding.welcomeTitle ?? '');
    setWelcomeBody(o?.branding.welcomeBody ?? '');
    setMarkFile(null);
    setMarkInputKey((k) => k + 1);
  };

  const saveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandOrgId) return;
    const branding = {
      brandName, brandLogoUrl, brandColor, supportEmail: brandSupport,
      brandTileColor: brandTile, brandAccent, welcomeTitle, welcomeBody,
      // The palette is the operator's (#2922): only a super admin sends it,
      // so a tenant admin's save never clears one they cannot see change.
      ...(superAdmin ? { brandPalette } : {}),
    };
    const changes = changedFields(branding, brandOpened);
    if (Object.keys(changes).length === 0) {
      setBrandMsg(t.organizations.brandingSaved);
      return;
    }
    setSaving(true); setBrandMsg(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: brandOrgId, ...changes }),
      });
      const data = await res.json().catch(() => ({}));
      const failure = data.code === 'feature_locked' ? t.organizations.featureLocked : adminFailure(res, data, t);
      setBrandMsg(res.ok ? t.organizations.brandingSaved : failure);
      if (res.ok) {
        setBrandOpened(branding);
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  // The logo mark (#2922): its own request, multipart, because the server
  // renders the whole icon set from it. Removing it is never plan-gated.
  const markRefusalText = (code: string | undefined, reason: string | undefined) => {
    if (code === 'feature_locked') return t.organizations.featureLocked;
    const e = t.organizations.brandMarkErrors;
    if (reason === 'too_large') return e.tooLarge;
    if (reason === 'too_small') return e.tooSmall;
    if (reason === 'busy') return e.busy;
    if (['too_complex', 'too_many_elements', 'too_many_path_commands', 'use_nesting', 'too_many_uses'].includes(reason ?? '')) return e.tooComplex;
    if (reason === 'not_square' || reason === 'viewbox_not_square' || reason === 'viewbox_missing') return e.notSquare;
    if (['unsupported', 'mismatch', 'not_svg', 'not_utf8', 'encoding', 'malformed', 'unreadable', 'empty', 'missing'].includes(reason ?? '')) return e.unsupported;
    return reason ? e.unsafe : t.common.error;
  };

  const uploadMark = async () => {
    if (!brandOrgId || !markFile) return;
    setSaving(true); setBrandMsg(null);
    try {
      const form = new FormData();
      form.append('file', markFile);
      const res = await sendRequest(`/api/admin/organizations/${brandOrgId}/brand-mark`, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      setBrandMsg(res.ok ? t.organizations.brandMarkUploaded : markRefusalText(data.code, res.status === 429 ? 'busy' : data.reason));
      if (res.ok) { setMarkFile(null); setMarkInputKey((k) => k + 1); await load(); }
    } finally {
      setSaving(false);
    }
  };

  const removeMark = async () => {
    if (!brandOrgId) return;
    if (!(await confirm({ message: t.organizations.brandMarkRemoveConfirm, confirmLabel: t.organizations.brandMarkRemove, danger: true }))) return;
    setSaving(true); setBrandMsg(null);
    try {
      const res = await sendRequest(`/api/admin/organizations/${brandOrgId}/brand-mark`, { method: 'DELETE' });
      setBrandMsg(res.ok ? t.organizations.brandMarkRemoved : t.common.error);
      if (res.ok) await load();
    } finally {
      setSaving(false);
    }
  };

  // SSO config editor (#545).
  const [ssoOrgId, setSsoOrgId] = useState('');
  const [ssoEnabled, setSsoEnabled] = useState(false);
  const [ssoProvider, setSsoProvider] = useState('');
  const [ssoIssuer, setSsoIssuer] = useState('');
  const [ssoEntryPoint, setSsoEntryPoint] = useState('');
  const [ssoLogoutUrl, setSsoLogoutUrl] = useState('');
  const [ssoCertificate, setSsoCertificate] = useState('');
  const [ssoClientId, setSsoClientId] = useState('');
  const [ssoClientSecret, setSsoClientSecret] = useState('');
  const [ssoDiscoveryUrl, setSsoDiscoveryUrl] = useState('');
  const [ssoScopes, setSsoScopes] = useState('');
  const [ssoSignRequests, setSsoSignRequests] = useState(false);
  const [ssoRequireInResponseTo, setSsoRequireInResponseTo] = useState(false);
  const [ssoMsg, setSsoMsg] = useState<string | null>(null);

  const selectSsoOrg = (id: string) => {
    setSsoOrgId(id);
    setSsoMsg(null);
    const o = orgs.find((x) => x.id === id);
    setSsoEnabled(o?.sso.ssoEnabled ?? false);
    setSsoProvider(o?.sso.ssoProvider ?? '');
    setSsoIssuer(o?.sso.ssoIssuer ?? '');
    setSsoEntryPoint(o?.sso.ssoEntryPoint ?? '');
    setSsoLogoutUrl(o?.sso.ssoLogoutUrl ?? '');
    setSsoCertificate(''); // never prefilled; leave blank to keep the stored cert
    setSsoClientId(o?.sso.ssoClientId ?? '');
    setSsoClientSecret(''); // write-only, like the certificate
    setSsoDiscoveryUrl(o?.sso.ssoDiscoveryUrl ?? '');
    setSsoScopes(o?.sso.ssoScopes ?? '');
    setSsoSignRequests(o?.sso.ssoSignRequests ?? false);
    setSsoRequireInResponseTo(o?.sso.ssoRequireInResponseTo ?? false);
  };

  const saveSso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssoOrgId) return;
    setSaving(true); setSsoMsg(null);
    try {
      const body: Record<string, unknown> = {
        id: ssoOrgId, ssoEnabled, ssoProvider, ssoIssuer, ssoEntryPoint, ssoLogoutUrl,
      };
      // Only send the cert when the admin actually typed one (blank = keep).
      if (ssoCertificate.trim()) body.ssoCertificate = ssoCertificate;
      // OIDC (#1929): the client and discovery fields travel with the form;
      // the secret, like the certificate, only when one was typed.
      // SAML hardening (#1955): only for a SAML tenant, and only when changed.
      if (ssoProvider === 'saml') {
        const o = orgs.find((x) => x.id === ssoOrgId);
        if (ssoSignRequests !== (o?.sso.ssoSignRequests ?? false)) body.ssoSignRequests = ssoSignRequests;
        if (ssoRequireInResponseTo !== (o?.sso.ssoRequireInResponseTo ?? false)) body.ssoRequireInResponseTo = ssoRequireInResponseTo;
      }
      if (ssoProvider === 'oidc') {
        Object.assign(body, { ssoClientId, ssoDiscoveryUrl, ssoScopes });
        if (ssoClientSecret.trim()) body.ssoClientSecret = ssoClientSecret;
      }
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      const failure = data.code === 'feature_locked'
        ? t.organizations.featureLocked
        : data.code === 'sso_super_admin_only' ? t.organizations.ssoTrustOperatorOnly : adminFailure(res, data, t);
      setSsoMsg(res.ok ? t.organizations.ssoSaved : failure);
      if (res.ok) { setSsoCertificate(''); setSsoClientSecret(''); await load(); }
    } finally {
      setSaving(false);
    }
  };

  // Is the selected tenant's plan entitled to each premium editor? Nothing is
  // locked until an org is picked (there is no plan to judge before that).
  const brandOrg = orgs.find((o) => o.id === brandOrgId);
  const ssoOrg = orgs.find((o) => o.id === ssoOrgId);
  const brandLocked = !!brandOrgId && !orgPlanHasFeature(brandOrg?.plan, 'WHITE_LABEL');
  const ssoLocked = !!ssoOrgId && !orgPlanHasFeature(ssoOrg?.plan, 'SSO_SAML');
  // The identity provider itself is the operator's to set (#1575); a tenant
  // admin keeps the on/off switch and enforcement. Cosmetic — the API's 403 is
  // the control.
  const ssoTrustLocked = ssoLocked || !superAdmin;

  // Undoing is never gated (the API exempts a payload that can only null
  // columns), so a locked editor still offers the way out: branding a tenant
  // no longer pays for keeps rendering in every branded e-mail and on the
  // certificate PDF until someone removes it, and a dead SSO switch left on is
  // the thing an admin most wants to turn off.
  const brandStored = !!(brandOrg && (brandOrg.branding.brandName || brandOrg.branding.brandLogoUrl
    || brandOrg.branding.brandColor || brandOrg.branding.supportEmail
    || brandOrg.branding.brandTileColor || brandOrg.branding.brandAccent
    || brandOrg.branding.brandPalette || brandOrg.branding.brandMarkVersion
    || brandOrg.branding.welcomeTitle || brandOrg.branding.welcomeBody));
  const markVersion = brandOrg?.branding.brandMarkVersion ?? null;

  const clearBranding = async () => {
    if (!brandOrgId) return;
    if (!(await confirm({ message: t.organizations.brandingClearConfirm, confirmLabel: t.organizations.brandingClear, danger: true }))) return;
    setSaving(true); setBrandMsg(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: brandOrgId, brandName: '', brandLogoUrl: '', brandColor: '', supportEmail: '',
          brandTileColor: '', brandAccent: '', brandPalette: '', welcomeTitle: '', welcomeBody: '',
        }),
      });
      const data = await res.json().catch(() => ({}));
      let markFailed = false;
      // The mark goes with the rest (#2922); removing it is never plan-gated.
      if (res.ok && brandOrg?.branding.brandMarkVersion) {
        const mark = await sendRequest(`/api/admin/organizations/${brandOrgId}/brand-mark`, { method: 'DELETE' });
        markFailed = !mark.ok;
      }
      setBrandMsg(markFailed ? t.common.error : res.ok ? t.organizations.brandingSaved : adminFailure(res, data, t));
      if (res.ok) {
        setBrandName(''); setBrandLogoUrl(''); setBrandColor(''); setBrandSupport('');
        setBrandTile(''); setBrandAccent(''); setBrandPalette('');
        setBrandOpened({});
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  // Enforced SSO (#1950). Deliberately its own request rather than a field on
  // the config form: switching it on ENDS every password session in the tenant,
  // and an action with that consequence must be pressed on purpose, after a
  // confirmation that names the number.
  const toggleEnforcement = async (next: boolean) => {
    const org = orgs.find((x) => x.id === ssoOrgId);
    if (!org) return;
    const question = next
      ? t.organizations.ssoEnforceConfirm.replace('{count}', String(org.sso.sessionsToEnd))
      : t.organizations.ssoRelaxConfirm;
    if (!(await confirm({ message: question, confirmLabel: t.common.save, danger: next }))) return;
    setSaving(true); setSsoMsg(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ssoOrgId, ssoEnforced: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const blockers: string[] = Array.isArray(data.blockers) ? data.blockers : [];
        setSsoMsg(
          blockers.includes('SSO_NOT_ACTIVE')
            ? t.organizations.ssoEnforceNeedsActive
            : blockers.includes('NO_EXEMPT_ADMIN')
              ? t.organizations.ssoEnforceNeedsExempt
              : adminFailure(res, data, t)
        );
        return;
      }
      setSsoMsg(
        next
          ? t.organizations.ssoEnforceDone.replace('{count}', String(data.sessionsEnded ?? 0))
          : t.organizations.ssoRelaxDone
      );
      await load();
    } finally {
      setSaving(false);
    }
  };

  const disableSso = async () => {
    if (!ssoOrgId) return;
    setSaving(true); setSsoMsg(null);
    try {
      const res = await sendRequest('/api/admin/organizations', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ssoOrgId, ssoEnabled: false }),
      });
      const data = await res.json().catch(() => ({}));
      setSsoMsg(res.ok ? t.organizations.ssoSaved : adminFailure(res, data, t));
      if (res.ok) { setSsoEnabled(false); await load(); }
    } finally {
      setSaving(false);
    }
  };

  // The one organization the settings section below edits.
  const [settingsOrgId, setSettingsOrgId] = useState('');
  const settingsOrg = orgs.find((o) => o.id === settingsOrgId) ?? null;
  const settingsTabs = [
    ['branding', t.organizations.branding],
    ['sso', t.organizations.sso],
    ['conferencing', t.organizations.conferencing],
    ['impersonation', t.organizations.impersonationTitle],
    ['lifecycle', superAdmin ? t.orgLifecycle.title : t.orgLifecycle.exportTitle],
  ] as const;
  const [settingsTab, setSettingsTab] = useUrlTab(settingsTabs.map(([key]) => key));
  const selectSettingsOrg = (id: string) => {
    setSettingsOrgId(id);
    selectBrandOrg(id);
    selectSsoOrg(id);
  };
  // A tenant admin has exactly one organization: nothing to pick.
  const onlyOrgId = orgs.length === 1 ? orgs[0].id : null;
  useEffect(() => {
    if (onlyOrgId) selectSettingsOrg(onlyOrgId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per org, not on every refetch: that would drop unsaved edits
  }, [onlyOrgId]);

  const q = search.trim();
  const filtered = orgs.filter((o) => matchesSearch(q, [o.name, o.slug]));
  const { rows: ordered, sort } = useTableSort(filtered, { name: (o) => o.name, plan: (o) => o.plan, users: (o) => o.counts.users, relations: (o) => o.counts.relations, companies: (o) => o.counts.companies });
  // A super admin's world has one product today, and a cross-world move is refused
  // by the API (per-world super admins): with one choice there is nothing to show.
  const newOrg = useNewItem(false);
  const pickVertical = superAdmin && verticals.length > 1;
  // A column no listed organization can fill (a sales tenant has no cohorts) is not drawn.
  const listHas = (cap: VerticalCapability) => orgs.some((o) => verticalCapabilities(o.vertical).includes(cap));
  // WCAG 4.1.3 (#2864): the list is rewritten in place without moving focus,
  // so the new result count is spoken (debounced) while a filter is active.
  useFilterAnnouncement(!loading && q !== '' ? resultCountMessage(t.a11y, filtered.length) : null);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.organizations.title}</h1>
        {!loading && !failed && (superAdmin ? (
          <p className="text-gray-500 mt-1">{t.organizations.subtitle}</p>
        ) : (
          <p data-testid="tenant-scope-note" className="text-gray-500 mt-1">{t.organizations.tenantScopeNote}</p>
        ))}
      </div>

      {superAdmin && (
        // The operator queue of plan-change requests (#1743) — a super-admin
        // surface, so it is linked from here rather than from every sidebar.
        <Link href="/admin/plan-requests" data-testid="plan-requests-link" className="mb-6 inline-block text-sm font-medium text-blue-600 hover:underline dark:text-blue-400">
          {t.organizations.planRequestsLink}
        </Link>
      )}

      {superAdmin && !loading && (
        // The full flow (plan, branding, starter pack, first admin, #2065) is the page's
        // main action; the short form stays for a bare tenant.
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <Link
            href="/admin/organizations/new"
            data-testid="new-org-wizard-link"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" aria-hidden /> {t.organizations.newOrg}
          </Link>
          <NewItemCard item={newOrg} name="new-org" title={t.organizations.newOrgQuick} description={t.organizations.slugHint} className={newOrg.open ? 'w-full max-w-3xl' : ''} quiet>
            <form onSubmit={create} className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[180px]">
                <Input label={t.organizations.name} value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="flex-1 min-w-[160px]">
                <Input label={t.organizations.slug} value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="acme-inc" />
              </div>
              {verticals.length > 1 && (
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="new-org-vertical">
                    {t.organizations.vertical}
                  </label>
                  <select
                    id="new-org-vertical"
                    data-testid="new-org-vertical"
                    value={vertical}
                    onChange={(e) => setVertical(e.target.value)}
                    required
                    className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                  >
                    {verticals.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
              )}
              <May permission="org.settings.write"><Button type="submit" loading={saving}>{t.organizations.create}</Button></May>
            </form>
          </NewItemCard>
        </div>
      )}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      {!loading && (superAdmin || orgs.length > 1) && orgs.length > 0 && (
        <div className="flex items-center mb-4">
          <input
            type="search"
            data-testid="org-search"
            value={search}
            onChange={(e) => setList({ q: e.target.value })}
            aria-label={t.organizations.searchPlaceholder}
            placeholder={t.organizations.searchPlaceholder}
            className="w-full sm:w-64 rounded-lg border border-gray-300 px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
          />
        </div>
      )}

      {superAdmin && inviteOrg && (
        <div id="invite-admin-anchor">
          <InviteAdminPanel key={inviteOrg.id} org={inviteOrg} onClose={() => setInviteOrgId(null)} />
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>{t.organizations.title} ({filtered.length})</CardTitle></CardHeader>
        {loading ? (
          <SkeletonRows rows={5} />
        ) : failed ? (
          <LoadErrorLine onRetry={() => void load()} />
        ) : orgs.length === 0 ? (
          <p className="text-center py-10 text-gray-400">{t.organizations.none}</p>
        ) : filtered.length === 0 ? (
          <NoMatches onClear={() => setList({ q: '' })} />
        ) : (
          <div className="overflow-x-auto">
            <table role="table" className="stack-table w-full text-sm">
              <thead role="rowgroup">
                <tr role="row" className="text-left text-gray-500 border-b border-gray-100">
                  <SortTh sort={sort} by="name" role="columnheader" className="py-2 pr-4">{t.organizations.name}</SortTh>
                  <th role="columnheader" className="py-2 pr-4">{t.organizations.slug}</th>
                  <SortTh sort={sort} by="plan" role="columnheader" className="py-2 pr-4">{t.organizations.plan}</SortTh>
                  {pickVertical && <th role="columnheader" className="py-2 pr-4">{t.organizations.vertical}</th>}
                  <SortTh sort={sort} by="users" role="columnheader" className="py-2 pr-4">{t.organizations.users}</SortTh>
                  <SortTh sort={sort} by="relations" role="columnheader" className="py-2 pr-4">{t.organizations.relations}</SortTh>
                  {listHas('projects') && <th role="columnheader" className="py-2 pr-4">{t.organizations.projects}</th>}
                  <SortTh sort={sort} by="companies" role="columnheader" className="py-2 pr-4">{t.organizations.companies}</SortTh>
                  {listHas('mentorship') && <th role="columnheader" className="py-2 pr-4">{t.organizations.cohorts}</th>}
                  {listHas('sourcing') && <th role="columnheader" className="py-2 pr-4">{t.organizations.sources}</th>}
                  <th role="columnheader" className="py-2 pr-4">{t.organizations.orgSettingsOpen}</th>
                  {superAdmin && <th role="columnheader" className="py-2 pr-4">{t.organizations.admins}</th>}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {ordered.map((o) => (
                  <tr role="row" key={o.id} data-testid={`org-row-${o.id}`} className="border-b border-gray-50">
                    <td role="cell" className="py-2 pr-4 font-medium text-gray-900 dark:text-gray-100">
                      {o.name}
                      {o.archivedAt && (
                        <span data-testid={`org-archived-${o.id}`} className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-600">
                          {t.orgLifecycle.archivedBadge}
                        </span>
                      )}
                    </td>
                    <td role="cell" data-label={t.organizations.slug} className="py-2 pr-4 text-gray-500"><code className="text-xs">{o.slug}</code></td>
                    <td role="cell" data-label={t.organizations.plan} className="py-2 pr-4">
                      {/* Changing the tier is a billing act and the premium gate reads it, so
                          the API refuses it for anyone but a super admin (#1742). */}
                      {superAdmin ? (
                        <select
                          aria-label={t.organizations.plan}
                          data-testid={`org-plan-${o.id}`}
                          value={o.plan}
                          disabled={saving}
                          onChange={(e) => void changePlan(o, e.target.value)}
                          className="rounded-lg border border-gray-300 px-2 py-1 text-xs disabled:opacity-60"
                        >
                          {plans.map((p) => <option key={p} value={p}>{p}</option>)}
                        </select>
                      ) : (
                        <span data-testid={`org-plan-${o.id}`}>{o.plan}</span>
                      )}
                    </td>
                    {pickVertical && <td role="cell" data-label={t.organizations.vertical} className="py-2 pr-4">
                      <select
                        aria-label={t.organizations.vertical}
                        data-testid={`org-vertical-${o.id}`}
                        value={o.vertical}
                        disabled={saving}
                        onChange={(e) => changeVertical(o.id, e.target.value)}
                        className="rounded-lg border border-gray-300 px-2 py-1 text-xs disabled:opacity-60"
                      >
                        {verticals.map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    </td>}
                    <td role="cell" data-label={t.organizations.users} className="py-2 pr-4"><Usage used={o.counts.users} limit={o.limits.maxUsers} /></td>
                    <td role="cell" data-label={t.organizations.relations} className="py-2 pr-4"><Usage used={o.counts.relations} limit={o.limits.maxActiveRelations} /></td>
                    {listHas('projects') && <td role="cell" data-label={t.organizations.projects} className="py-2 pr-4"><Usage used={o.counts.projects} limit={o.limits.maxProjects} /></td>}
                    <td role="cell" data-label={t.organizations.companies} className="py-2 pr-4">{o.counts.companies}</td>
                    {listHas('mentorship') && <td role="cell" data-label={t.organizations.cohorts} className="py-2 pr-4">{o.counts.cohorts}</td>}
                    {listHas('sourcing') && <td role="cell" data-label={t.organizations.sources} className="py-2 pr-4">{o.counts.sources}</td>}
                    <td role="cell" data-label={t.organizations.orgSettingsOpen} className="py-2 pr-4">
                      <button
                        type="button"
                        data-testid={`org-settings-open-${o.id}`}
                        onClick={() => {
                          selectSettingsOrg(o.id);
                          document.getElementById('org-settings')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
                        }}
                        className="mr-3 text-xs text-blue-600 hover:underline"
                      >
                        {t.organizations.orgSettingsOpen}
                      </button>
                      <Link href={`/admin/organizations/${o.id}/pipeline`} className="text-blue-600 hover:underline text-xs">
                        {t.organizations.editPipeline}
                      </Link>
                    </td>
                    {superAdmin && (
                      <td role="cell" data-label={t.organizations.admins} className="py-2 pr-4">
                        <button
                          type="button"
                          data-testid={`org-invite-admin-${o.id}`}
                          onClick={() => {
                            setInviteOrgId(o.id);
                            // The panel renders above the list; on a phone the
                            // row is far below it, so bring it into view.
                            requestAnimationFrame(() =>
                              document.getElementById('invite-admin-anchor')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' })
                            );
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-blue-600 hover:underline"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          {t.organizations.inviteAdmin}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Everything about ONE organization, behind one selector (#4158). */}
      {orgs.length > 0 && (
        <section id="org-settings" data-testid="org-settings" className="mt-8 scroll-mt-20">
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{t.organizations.orgSettings}</h2>
            {!onlyOrgId && (
            <select
              aria-label={t.organizations.orgSettingsFor}
              data-testid="org-settings-select"
              value={settingsOrgId}
              onChange={(e) => selectSettingsOrg(e.target.value)}
              className="w-full sm:w-72 rounded-lg border border-gray-300 dark:border-gray-700 dark:bg-gray-800 px-3 py-2 text-sm"
            >
              <option value="">{t.organizations.orgSettingsPick}</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.archivedAt ? `${o.name} (${t.orgLifecycle.archivedBadge})` : o.name}</option>)}
            </select>
            )}
          </div>
          {settingsOrg && (
            <>
              <TabStrip
                className="mb-6"
                label={t.organizations.orgSettings}
                tabs={settingsTabs.map(([key, label]) => ({ key, label }))}
                active={settingsTab}
                onSelect={setSettingsTab}
                idPrefix="org-settings-tab"
              />

              {settingsTab === 'branding' && (
                <Card className="mb-6 max-w-3xl">
                  <CardHeader><CardTitle>{t.organizations.branding}</CardTitle></CardHeader>
                  <p className="text-sm text-gray-500 mb-3">{t.organizations.brandingHint}</p>
                  <form onSubmit={saveBranding} className="space-y-3">
                    {brandLocked && <LockedNote testId="branding-locked" text={superAdmin ? t.organizations.brandingLocked : t.organizations.brandingNotInPlan} />}
                    {brandLocked && !superAdmin && <UpgradePrompt gate={{ code: 'feature_locked', feature: 'WHITE_LABEL' }} viewer="admin" />}
                    {brandLocked && brandStored && (
                      <May permission="org.settings.write"><Button type="button" variant="outline" loading={saving} onClick={clearBranding} data-testid="brand-clear">
                        {t.organizations.brandingClear}
                      </Button></May>
                    )}
                    {brandOrgId && (
                      <div className="flex flex-wrap gap-3">
                        <div className="flex-1 min-w-[160px]"><Input label={t.organizations.brandName} value={brandName} disabled={brandLocked} onChange={(e) => setBrandName(e.target.value)} placeholder="Internship CRM" /></div>
                        <div className="flex-1 min-w-[160px]"><Input label={t.organizations.brandColor} value={brandColor} disabled={brandLocked} onChange={(e) => setBrandColor(e.target.value)} placeholder="#2563eb" /></div>
                        <div className="flex-1 min-w-[220px]"><Input label={t.organizations.brandLogoUrl} hint={t.organizations.brandLogoHint} value={brandLogoUrl} disabled={brandLocked} onChange={(e) => setBrandLogoUrl(e.target.value)} placeholder="https://…/logo.svg" /></div>
                        <div className="flex-1 min-w-[200px]"><Input label={t.organizations.brandSupportEmail} type="email" value={brandSupport} disabled={brandLocked} onChange={(e) => setBrandSupport(e.target.value)} placeholder="help@acme.com" /></div>
                      </div>
                    )}
                    {brandOrgId && (
                      <div className="flex flex-wrap gap-3">
                        <div className="flex-1 min-w-[160px]">
                          <Input label={t.organizations.brandTileColor} value={brandTile} disabled={brandLocked} onChange={(e) => setBrandTile(e.target.value)} placeholder="#1e293b" data-testid="brand-tile" />
                        </div>
                        <div className="flex-1 min-w-[160px]">
                          <label className="block text-sm font-medium text-gray-700 mb-1.5" htmlFor="brand-accent">{t.organizations.brandAccent}</label>
                          <select
                            id="brand-accent"
                            data-testid="brand-accent"
                            value={brandAccent}
                            disabled={brandLocked}
                            onChange={(e) => setBrandAccent(e.target.value)}
                            className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm"
                          >
                            <option value="">{t.organizations.brandAccentDefault}</option>
                            {ACCENT_COLORS.map((c) => (
                              <option key={c} value={c}>{(t.account.accentColors as Record<string, string>)[c] ?? c}</option>
                            ))}
                            <option value={BRAND_ACCENT}>{t.organizations.brandAccentBrand}</option>
                          </select>
                        </div>
                        {superAdmin && (
                          <div className="w-full">
                            <Input
                              label={t.organizations.brandPalette}
                              value={brandPalette}
                              disabled={brandLocked}
                              onChange={(e) => setBrandPalette(e.target.value)}
                              placeholder="#eff6ff,#dbeafe,#bfdbfe,#93c5fd,#60a5fa,#3b82f6,#2563eb,#1d4ed8,#1e40af,#1e3a8a"
                              data-testid="brand-palette"
                            />
                            <p className="text-xs text-gray-500 mt-1">{t.organizations.brandPaletteHint}</p>
                          </div>
                        )}
                      </div>
                    )}
                    {brandOrgId && (
                      // The welcome page `/` shows on the org's verified domain (#1664).
                      // Plain text — the page renders it as text, never as HTML.
                      <div className="space-y-2" data-testid="welcome-section">
                        <Input
                          label={t.organizations.welcomeTitle}
                          value={welcomeTitle}
                          disabled={brandLocked}
                          maxLength={TEXT_LIMITS.orgWelcomeTitle}
                          onChange={(e) => setWelcomeTitle(e.target.value)}
                          data-testid="welcome-title"
                        />
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300" htmlFor="welcome-body">{t.organizations.welcomeBody}</label>
                        <Textarea
                          id="welcome-body"
                          showCounter
                          value={welcomeBody}
                          disabled={brandLocked}
                          maxLength={TEXT_LIMITS.orgWelcomeBody}
                          rows={5}
                          onChange={(e) => setWelcomeBody(e.target.value)}
                          data-testid="welcome-body"
                        />
                        <p className="text-xs text-gray-500">{t.organizations.welcomeHint}</p>
                      </div>
                    )}
                    {brandOrgId && (
                      <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-3" data-testid="brand-mark-section">
                        <p className="text-sm font-medium text-gray-700 mb-1">{t.organizations.brandMark}</p>
                        <p className="text-xs text-gray-500 mb-3">{t.organizations.brandMarkHint}</p>
                        <div className="flex flex-wrap items-center gap-3">
                          {isBrandVersion(markVersion) ? (
                            <span
                              className="w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
                              style={{ backgroundColor: brandTile || brandColor || undefined }}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element -- a generated, versioned PNG served by /brand/<v>/… */}
                              <img src={brandAssetPath(markVersion, 'mark-128')} alt={t.organizations.brandMark} className="h-9 w-9" data-testid="brand-mark-preview" />
                            </span>
                          ) : (
                            <span className="text-xs text-gray-500">{t.organizations.brandMarkNone}</span>
                          )}
                          <FileField
                            key={markInputKey}
                            id="brand-mark-file"
                            accept=".svg,image/svg+xml,image/png,image/webp"
                            disabled={brandLocked}
                            aria-label={t.organizations.brandMark}
                            chooseLabel={t.common.chooseFile}
                            noneLabel={t.common.noFileChosen}
                            fileName={markFile?.name ?? null}
                            data-testid="brand-mark-file"
                            onChange={(e) => setMarkFile(e.target.files?.[0] ?? null)}
                          />
                          <May permission="org.settings.write"><Button type="button" variant="outline" loading={saving} disabled={brandLocked || !markFile} onClick={uploadMark} data-testid="brand-mark-upload">
                            {t.organizations.brandMarkUpload}
                          </Button></May>
                          {isBrandVersion(markVersion) && (
                            <May permission="org.settings.write"><Button type="button" variant="outline" loading={saving} onClick={removeMark} data-testid="brand-mark-remove">
                              {t.organizations.brandMarkRemove}
                            </Button></May>
                          )}
                        </div>
                      </div>
                    )}
                    {brandOrgId && <May permission="org.settings.write"><Button type="submit" loading={saving} disabled={brandLocked} data-testid="brand-save">{t.common.save}</Button></May>}
                  </form>
                  {brandMsg && <p className="text-sm text-gray-600 mt-2">{brandMsg}</p>}
                </Card>
              )}

              {settingsTab === 'sso' && (
                <Card className="mb-6 max-w-3xl">
                  <CardHeader><CardTitle>{t.organizations.sso}</CardTitle></CardHeader>
                  <p className="text-sm text-gray-500 mb-3">{t.organizations.ssoHint}</p>
                  <form onSubmit={saveSso} className="space-y-3">
                    {ssoLocked && <LockedNote testId="sso-locked" text={superAdmin ? t.organizations.ssoLocked : t.organizations.ssoNotInPlan} />}
                    {ssoLocked && !superAdmin && <UpgradePrompt gate={{ code: 'feature_locked', feature: 'SSO_SAML' }} viewer="admin" />}
                    {!ssoLocked && !superAdmin && ssoOrgId && <LockedNote testId="sso-trust-operator-only" text={t.organizations.ssoTrustOperatorOnly} />}
                    {ssoLocked && ssoOrg?.sso.ssoEnabled && (
                      <May permission="org.settings.write"><Button type="button" variant="outline" loading={saving} onClick={disableSso} data-testid="sso-disable">
                        {t.organizations.ssoDisable}
                      </Button></May>
                    )}
                    {ssoOrgId && (
                      <>
                        {(() => {
                          const o = orgs.find((x) => x.id === ssoOrgId);
                          if (!o) return null;
                          return (
                            <div data-testid="sp-details" className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2">
                              <p className="text-sm font-medium text-gray-700">{t.organizations.spDetails}</p>
                              {ssoProvider === 'oidc' ? (
                                <>
                                  {/* What an OIDC customer registers (#1929): one redirect URI. */}
                                  <p className="text-xs text-gray-500">{t.organizations.oidcDetailsHint}</p>
                                  <SpRow label={t.organizations.oidcRedirectUri} value={o.sso.oidcRedirectUri} testId="oidc-redirect-uri" />
                                </>
                              ) : (
                                <>
                                  <p className="text-xs text-gray-500">{t.organizations.spDetailsHint}</p>
                                  <SpRow label={t.organizations.spEntityId} value={o.sso.spEntityId} testId="sp-entity-id" />
                                  <SpRow label={t.organizations.spAcsUrl} value={o.sso.acsUrl} testId="sp-acs-url" />
                                  <SpRow label={t.organizations.spMetadataUrl} value={o.sso.metadataUrl} testId="sp-metadata-url" link />
                                  <SpRow label={t.organizations.spSloUrl} value={o.sso.sloUrl} testId="sp-slo-url" />
                                </>
                              )}
                            </div>
                          );
                        })()}
                        <div className="flex flex-wrap gap-3">
                          <div className="min-w-[140px]">
                            <label htmlFor="org-sso-provider" className="block text-sm font-medium text-gray-700 mb-1.5">{t.organizations.ssoProvider}</label>
                            <select id="org-sso-provider" value={ssoProvider} disabled={ssoTrustLocked} onChange={(e) => setSsoProvider(e.target.value)} className="block w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm">
                              <option value="">—</option>
                              <option value="saml">SAML</option>
                              <option value="oidc">{t.organizations.ssoProviderOidc}</option>
                            </select>
                          </div>
                          <div className="flex-1 min-w-[200px]"><Input label={t.organizations.ssoIssuer} value={ssoIssuer} disabled={ssoTrustLocked} onChange={(e) => setSsoIssuer(e.target.value)} placeholder="https://idp.example.com/metadata" /></div>
                          {ssoProvider !== 'oidc' && (
                            <>
                              <div className="flex-1 min-w-[220px]"><Input label={t.organizations.ssoEntryPoint} value={ssoEntryPoint} disabled={ssoTrustLocked} onChange={(e) => setSsoEntryPoint(e.target.value)} placeholder="https://idp.example.com/sso" /></div>
                              <div className="flex-1 min-w-[220px]"><Input label={t.organizations.ssoLogoutUrl} value={ssoLogoutUrl} disabled={ssoTrustLocked} onChange={(e) => setSsoLogoutUrl(e.target.value)} placeholder="https://idp.example.com/slo" data-testid="sso-logout-url" /></div>
                            </>
                          )}
                        </div>
                        {ssoProvider === 'oidc' && (
                          <div className="flex flex-wrap gap-3" data-testid="sso-oidc-fields">
                            <div className="flex-1 min-w-[220px]"><Input label={t.organizations.ssoDiscoveryUrl} value={ssoDiscoveryUrl} disabled={ssoTrustLocked} onChange={(e) => setSsoDiscoveryUrl(e.target.value)} placeholder="https://login.example.com/.well-known/openid-configuration" data-testid="sso-discovery-url" /></div>
                            <div className="flex-1 min-w-[180px]"><Input label={t.organizations.ssoClientId} value={ssoClientId} disabled={ssoTrustLocked} onChange={(e) => setSsoClientId(e.target.value)} data-testid="sso-client-id" /></div>
                            <div className="flex-1 min-w-[180px]">
                              <Input
                                label={t.organizations.ssoClientSecret}
                                type="password"
                                autoComplete="off"
                                value={ssoClientSecret}
                                disabled={ssoTrustLocked}
                                onChange={(e) => setSsoClientSecret(e.target.value)}
                                placeholder={ssoOrg?.sso.ssoClientSecretSet ? t.organizations.ssoClientSecretKeep : ''}
                                data-testid="sso-client-secret"
                              />
                            </div>
                            <div className="flex-1 min-w-[180px]"><Input label={t.organizations.ssoScopes} value={ssoScopes} disabled={ssoTrustLocked} onChange={(e) => setSsoScopes(e.target.value)} placeholder={t.organizations.ssoScopesPlaceholder} /></div>
                          </div>
                        )}
                        {!ssoTrustLocked && ssoProvider !== 'oidc' && (
                          <SsoMetadataImport
                            key={`import-${ssoOrgId}`}
                            orgId={ssoOrgId}
                            onApply={(v) => {
                              setSsoProvider(v.ssoProvider);
                              setSsoIssuer(v.ssoIssuer);
                              setSsoEntryPoint(v.ssoEntryPoint);
                              if (v.ssoCertificate) setSsoCertificate(v.ssoCertificate);
                              // The IdP's SingleLogoutService, when its metadata names one (#1952).
                              if (v.sloUrl) setSsoLogoutUrl(v.sloUrl);
                            }}
                          />
                        )}
                        {ssoProvider !== 'oidc' && (
                        <div>
                          <div className="flex flex-wrap items-center gap-2 mb-1.5">
                            <label htmlFor="org-sso-certificate" className="block text-sm font-medium text-gray-700">{t.organizations.ssoCertificate}</label>
                            <SsoCertificateBadge certificate={ssoOrg?.sso.certificate ?? null} />
                          </div>
                          <textarea id="org-sso-certificate"
                            value={ssoCertificate}
                            disabled={ssoTrustLocked}
                            onChange={(e) => setSsoCertificate(e.target.value)}
                            rows={3}
                            placeholder="-----BEGIN CERTIFICATE-----"
                            className="block w-full rounded-lg border border-gray-300 px-3 py-2 text-xs font-mono"
                          />
                          <p className="text-xs text-gray-400 mt-1">{t.organizations.ssoCertHint}</p>
                        </div>
                        )}
                        {ssoProvider === 'saml' && (
                          <div className="space-y-2" data-testid="sso-saml-hardening">
                            <label className="flex items-start gap-2 text-sm">
                              <input type="checkbox" className="mt-1" data-testid="sso-sign-requests" disabled={ssoLocked} checked={ssoSignRequests} onChange={(e) => setSsoSignRequests(e.target.checked)} />
                              <span>
                                {t.organizations.ssoSignRequests}
                                <span className="block text-xs text-amber-700 dark:text-amber-300">{t.organizations.ssoSignRequestsWarn}</span>
                              </span>
                            </label>
                            <label className="flex items-start gap-2 text-sm">
                              <input type="checkbox" className="mt-1" data-testid="sso-require-in-response-to" disabled={ssoLocked} checked={ssoRequireInResponseTo} onChange={(e) => setSsoRequireInResponseTo(e.target.checked)} />
                              <span>
                                {t.organizations.ssoRequireInResponseTo}
                                <span className="block text-xs text-amber-700 dark:text-amber-300">{t.organizations.ssoRequireInResponseToWarn}</span>
                              </span>
                            </label>
                          </div>
                        )}
                        <label className="flex items-center gap-2 text-sm">
                          <input type="checkbox" data-testid="sso-enabled" disabled={ssoLocked} checked={ssoEnabled} onChange={(e) => setSsoEnabled(e.target.checked)} />
                          {t.organizations.ssoEnable}
                        </label>
                        <May permission="org.settings.write"><Button type="submit" loading={saving} disabled={ssoLocked} data-testid="sso-save">{t.common.save}</Button></May>
                        {!ssoLocked && <SsoTestConnection key={`test-${ssoOrgId}`} orgId={ssoOrgId} />}
                        {/* Enforcement is not part of the form above: it is saved on
                            its own, immediately, because it ends live sessions. */}
                        <div data-testid="sso-enforce-block" className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-1.5">
                          <label className="flex items-center gap-2 text-sm font-medium text-amber-900">
                            <input
                              type="checkbox"
                              data-testid="sso-enforced"
                              disabled={ssoLocked || saving}
                              checked={ssoOrg?.sso.ssoEnforced ?? false}
                              onChange={(e) => toggleEnforcement(e.target.checked)}
                            />
                            {t.organizations.ssoEnforce}
                          </label>
                          <p className="text-xs text-amber-800">{t.organizations.ssoEnforceHint}</p>
                          <p className="text-xs text-amber-800" data-testid="sso-enforce-readiness">
                            {t.organizations.ssoExemptAdmins.replace('{count}', String(ssoOrg?.sso.exemptAdmins ?? 0))}
                            {' · '}
                            {t.organizations.ssoEnforceSessions.replace('{count}', String(ssoOrg?.sso.sessionsToEnd ?? 0))}
                          </p>
                        </div>
                      </>
                    )}
                  </form>
                  {ssoMsg && <p className="text-sm text-gray-600 mt-2">{ssoMsg}</p>}
                  {/* Keyed by org so switching the selector reloads its own mapping (#1940). */}
                  {ssoOrgId && <SsoRoleMappings key={ssoOrgId} orgId={ssoOrgId} locked={ssoLocked} />}
                  {ssoOrgId && <SsoAttributeMappings key={`attr-${ssoOrgId}`} orgId={ssoOrgId} locked={ssoLocked} />}
                </Card>
              )}

              {/* Which video room this tenant's meetings get (#2007): an org admin
                  sets it for their own tenant, no plan gate. */}
              {settingsTab === 'conferencing' && <ConferencingPolicyCard orgId={settingsOrg.id} />}
              {settingsTab === 'impersonation' && <ImpersonationPolicyCard orgId={settingsOrg.id} />}
              {settingsTab === 'lifecycle' && (
                <OrgLifecycleCard
                  key={settingsOrg.id}
                  org={{
                    id: settingsOrg.id, name: settingsOrg.name, slug: settingsOrg.slug, ssoEnabled: settingsOrg.sso.ssoEnabled, archivedAt: settingsOrg.archivedAt,
                    deletionRequestedAt: settingsOrg.deletionRequestedAt, deletionEligibleAt: settingsOrg.deletionEligibleAt,
                  }}
                  onChanged={load}
                  superAdmin={superAdmin}
                  hardDelete={hardDelete}
                />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
