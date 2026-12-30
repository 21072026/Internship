'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { useLocale, useT } from '@/i18n/client';
import { COMPANY_SELF_EDITABLE_FIELDS } from '@/lib/companyVerification';
import { PageLoading } from '@/components/ui/Skeleton';
import { countryCodes } from '@/lib/countryNames';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { CompanyLogoField } from '@/components/CompanyLogoField';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { TEXT_LIMITS } from '@/lib/textLimits';

// The text fields. `isPublicProfile` and `publicRoles` are booleans with their own state;
// the logo is a file and saves itself (CompanyLogoField).
type Field = Exclude<(typeof COMPANY_SELF_EDITABLE_FIELDS)[number], 'isPublicProfile' | 'publicRoles' | 'logoUrl'>;
type Form = Record<Field, string>;
const TEXT_FIELDS = COMPANY_SELF_EDITABLE_FIELDS.filter((f): f is Field => f !== 'isPublicProfile' && f !== 'publicRoles' && f !== 'logoUrl');

const EMPTY: Form = { description: '', industry: '', size: '', address: '', country: '', contactEmail: '', about: '', websiteUrl: '' };

// /company/profile (#1865) — a COMPANY user edits its own company: exactly the
// fields PUT /api/companies/[id] admits for that role, nothing else. The name,
// the quota and the verification state are the programme's. The employer page
// (#1867) is published from here: its copy, website and the opt-in.
export default function CompanyProfilePage() {
  const t = useT();
  const locale = useLocale();
  const p = t.companyProfile;
  const { data: session } = useSession();
  const companyId = session?.user?.companyId ?? null;
  const [name, setName] = useState('');
  const [form, setForm] = useState<Form>(EMPTY);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [isPublic, setIsPublic] = useState(false);
  const [slug, setSlug] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [publicRoles, setPublicRoles] = useState(false);
  const [publicPages, setPublicPages] = useState<{ origin: string | null; anywhere: boolean }>({ origin: null, anywhere: false });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Save sends every field, so the form exists only once the stored profile is in
  // it: a blank form after a failed read would empty the profile (#4200).
  const load = useCallback(async () => {
    if (!companyId) return;
    setLoadFailed(false);
    const got = await loadJson<{ company?: Partial<Form> & { name?: string; logoUrl?: string | null; isPublicProfile?: boolean; publicRoles?: boolean; slug?: string | null; verificationStatus?: string }; publicPages?: { origin: string | null; anywhere: boolean } }>(`/api/companies/${companyId}`);
    setLoading(false);
    const c = got.state === 'ok' ? got.data.company : null;
    if (!c) { setLoadFailed(true); return; }
    setName(c.name ?? '');
    setForm(Object.fromEntries(TEXT_FIELDS.map((f) => [f, c[f] ?? ''])) as Form);
    setLogoUrl(c.logoUrl ?? null);
    setIsPublic(!!c.isPublicProfile);
    setPublicRoles(!!c.publicRoles);
    setSlug(c.slug ?? null);
    setVerified(c.verificationStatus === 'VERIFIED');
    if (got.state === 'ok' && got.data.publicPages) setPublicPages(got.data.publicPages);
  }, [companyId]);
  useEffect(() => { void load(); }, [load]);

  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    const all = countryCodes().map((value) => ({ value, label: names.of(value) ?? value }));
    return [{ value: '', label: '–' }, ...all.sort((a, b) => a.label.localeCompare(b.label, locale))];
  }, [locale]);

  // `#public-page` (from the requisition list) names a part that exists only once loaded.
  const showPublicPage = useCallback((el: HTMLElement | null) => {
    if (el && window.location.hash === '#public-page') el.scrollIntoView();
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await sendRequest(`/api/companies/${companyId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, isPublicProfile: isPublic, publicRoles: isPublic && publicRoles }),
      });
      if (res.ok) {
        const d = await res.json().catch(() => null);
        setSlug(d?.company?.slug ?? slug);
      }
      setMessage(res.ok ? { ok: true, text: p.saved } : { ok: false, text: p.saveFailed });
    } finally {
      setSaving(false);
    }
  }

  const set = (field: Field) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));

  return (
    <div className="max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">{p.title}</h1>
        <p className="mt-1 text-gray-500">{name ? p.subtitleFor.replace('{company}', name) : p.subtitle}</p>
      </div>
      <Card>
        {loading ? (
          <PageLoading label={t.common.loading} />
        ) : loadFailed ? (
          <LoadErrorLine onRetry={() => void load()} testId="company-profile-load-error" />
        ) : (
          <form onSubmit={save} className="space-y-4" data-testid="company-profile-form">
            <div>
              <label htmlFor="cp-description" className="mb-1 block text-sm font-medium text-gray-700">{p.fields.description}</label>
              <Textarea id="cp-description" rows={5} maxLength={2000} showCounter value={form.description} onChange={set('description')} />
            </div>
            {companyId && <CompanyLogoField companyId={companyId} initialLogoUrl={logoUrl} />}
            <Input id="cp-industry" label={p.fields.industry} maxLength={191} value={form.industry} onChange={set('industry')} />
            <Input id="cp-size" label={p.fields.size} maxLength={TEXT_LIMITS.companySize} value={form.size} onChange={set('size')} />
            <Input id="cp-address" label={p.fields.address} maxLength={191} value={form.address} onChange={set('address')} />
            <Select id="cp-country" label={p.fields.country} value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} options={countries} />
            <Input id="cp-email" type="email" autoComplete="email" label={p.fields.contactEmail} maxLength={191} value={form.contactEmail} onChange={set('contactEmail')} />

            {/* A programme without a public address has no employer pages (#4611). */}
            {publicPages.anywhere && <fieldset id="public-page" ref={showPublicPage} className="scroll-mt-20 space-y-4 border-t border-gray-200 pt-4" data-testid="company-profile-public-page">
              <legend className="text-sm font-semibold text-gray-900">{p.publicPage.title}</legend>
              <p className="text-sm text-gray-500">{p.publicPage.intro}</p>
              <div>
                <label htmlFor="cp-about" className="mb-1 block text-sm font-medium text-gray-700">{p.fields.about}</label>
                <Textarea id="cp-about" rows={5} maxLength={2000} showCounter value={form.about} onChange={set('about')} />
              </div>
              <Input id="cp-website" type="url" label={p.fields.websiteUrl} hint={p.publicPage.websiteHint} maxLength={191} value={form.websiteUrl} onChange={set('websiteUrl')} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} data-testid="company-profile-public" />
                <span>{p.publicPage.publish}</span>
              </label>
              {isPublic && (
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={publicRoles} onChange={(e) => setPublicRoles(e.target.checked)} data-testid="company-profile-public-roles" />
                  <span>{p.publicPage.publishRoles}<span className="block text-xs text-gray-500">{p.publicPage.publishRolesHint}</span></span>
                </label>
              )}
              {isPublic && !verified && <p className="text-xs text-amber-800">{p.publicPage.notVerified}</p>}
              {publicPages.origin !== null && isPublic && verified && slug && (
                <p className="text-sm">
                  <a href={`${publicPages.origin}/employers/${slug}`} className="text-blue-600 hover:underline" data-testid="company-profile-public-link">
                    {p.publicPage.view}
                  </a>
                </p>
              )}
            </fieldset>}
            {message && (
              <p role="status" className={message.ok ? 'text-sm text-green-700' : 'text-sm text-red-600'} data-testid="company-profile-message">
                {message.text}
              </p>
            )}
            <Button type="submit" disabled={saving} data-testid="company-profile-save">{p.save}</Button>
          </form>
        )}
      </Card>
    </div>
  );
}
