import { I18nScope } from '@/i18n/scope';
import { gatePage } from '@/lib/pageCapabilityGate';

// Closed at its URL for a vertical without this module (src/lib/pageCapabilityGate.ts).
export default async function Layout({ children }: { children: React.ReactNode }) {
  await gatePage('/mentor/events');
  return <I18nScope scope="mentor/events">{children}</I18nScope>;
}
