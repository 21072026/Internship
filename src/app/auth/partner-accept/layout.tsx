import { I18nScope } from '@/i18n/scope';

// Ships this page's dictionary namespaces to the browser (#4069): the auth
// layout carries only its chrome, see src/i18n/scope.tsx and
// scripts/i18n-scopes.mjs.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <I18nScope scope="auth/partner-accept">{children}</I18nScope>;
}
