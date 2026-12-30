'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BrandTile } from '@/components/BrandMark';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { LanguageSwitcher } from '@/components/LanguageSwitcher';
import { useT, useLocale } from '@/i18n/client';

// Enterprise SSO entry (#545). A user whose organization uses SSO enters their
// org's short code (slug); we hand off to the SP-initiated login route, which
// redirects to the tenant's IdP. Password sign-in stays the default at
// /auth/signin — this is only reached by SSO-enabled tenants.
export function SsoStartClient() {
  const t = useT();
  const locale = useLocale();
  const [slug, setSlug] = useState('');

  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const s = slug.trim().toLowerCase();
    if (s) window.location.href = `/api/auth/sso/${encodeURIComponent(s)}/login`;
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="flex justify-center mb-3">
            <BrandTile />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{t.auth.ssoTitle}</h1>
          <p className="text-gray-500 mt-2">{t.auth.ssoSubtitle}</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
          <form onSubmit={go} className="space-y-4">
            <Input
              label={t.auth.ssoCode}
              data-testid="sso-slug-input"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
              autoFocus
              hint={t.auth.ssoCodeHint}
            />
            <Button type="submit" className="w-full" size="lg" data-testid="sso-continue" disabled={!slug.trim()}>
              {t.auth.ssoContinue}
            </Button>
          </form>

          <div className="flex items-center justify-center gap-4 mt-6">
            <Link href="/auth/signin" className="text-sm text-blue-600 hover:underline font-medium">
              {t.auth.ssoBackToPassword}
            </Link>
            <LanguageSwitcher current={locale} />
          </div>
        </div>
      </div>
    </div>
  );
}
