import { I18nScope } from '@/i18n/scope';
import { gatePage } from '@/lib/pageCapabilityGate';

// Closed at its URL for a vertical without this module (src/lib/pageCapabilityGate.ts).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await gatePage('/portal/jobs');
  return <I18nScope scope="portal/jobs">{children}</I18nScope>;
}
