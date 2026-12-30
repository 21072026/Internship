import { I18nScope } from '@/i18n/scope';
import { gatePage } from '@/lib/pageCapabilityGate';

// Ships this section's dictionary namespaces to the browser (#3599): the admin
// layout carries only its chrome, see src/i18n/scope.tsx and
// scripts/i18n-scopes.mjs. Not found in a vertical without mentorship (#4554).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await gatePage('/admin/roster-feeds');
  return <I18nScope scope="admin/roster-feeds">{children}</I18nScope>;
}
