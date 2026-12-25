import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { I18nScope } from '@/i18n/scope';

// The register page is a client component, so its title lives here (#1376).
// `robots` is inherited from src/app/auth/layout.tsx.
export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata((t) => ({ title: t.seo.registerTitle, description: t.seo.registerDescription }));
}

// Ships this page's dictionary namespaces to the browser (#4069, scripts/i18n-scopes.mjs).
export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return <I18nScope scope="auth/register">{children}</I18nScope>;
}
