import 'server-only';
import { cache } from 'react';
import { headers } from 'next/headers';
import { resolveRequestVertical } from '@/i18n/server';
import { requestHostHeader, resolvePublicInquiryTarget } from '@/lib/publicHostOrg';

/**
 * Whether this request's page may offer "Request a demo" (`/#demo`): a marketing
 * host that an organization claims (#2569). Once per request, whoever asks — the
 * header, the landing, /features and the sign-in pages. The internship host never
 * queries for it, and a failed lookup only hides a button.
 */
export const demoFormOpen = cache(async (): Promise<boolean> => {
  if ((await resolveRequestVertical()) !== 'MARKETING') return false;
  try {
    return (await resolvePublicInquiryTarget(requestHostHeader(await headers()))).open;
  } catch {
    return false;
  }
});
