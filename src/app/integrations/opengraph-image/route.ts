import { renderCard } from '@/lib/ogCard';
import { getLocale } from '@/i18n/server';
import { INTEGRATION_LABELS } from '@/lib/integrationsPage';

// Share card of /integrations.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const labels = INTEGRATION_LABELS[await getLocale()];
  return renderCard({ title: labels.title, subtitle: labels.lead });
}
