import { NextResponse } from 'next/server';
import { requireCapability } from '@/lib/capabilityGate';
import { resolveIntegrationSource, type ResolvedIntegrationSource } from '@/lib/integrationSources';

/**
 * The checks both account-event routes (single and batch) make after the API key
 * and before the body, in this order: the source inside the key's own org, the
 * key it is bound to, the product capability. One 404 for every kind of miss.
 */
export async function openEventSource(
  key: { id: string; orgId: string },
  slug: string,
): Promise<{ source: ResolvedIntegrationSource } | { refusal: NextResponse }> {
  const source = await resolveIntegrationSource(key.orgId, slug);
  if (!source) {
    return {
      refusal: NextResponse.json(
        { code: 'unknown_source', error: 'No integration source with this name is registered for your organization.' },
        { status: 404 },
      ),
    };
  }
  if (source.apiKeyId && source.apiKeyId !== key.id) {
    return {
      refusal: NextResponse.json(
        { code: 'wrong_source_key', error: 'This integration source accepts events from a different API key.' },
        { status: 403 },
      ),
    };
  }

  const gated = await requireCapability(key.orgId, 'companies');
  return gated ? { refusal: gated } : { source };
}
