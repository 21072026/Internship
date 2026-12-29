'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { browserNotificationsEnabled } from '@/lib/browserNotifications';

/**
 * Ties this browser's push subscription to who is signed in (the rule is
 * src/lib/pushSessionRule.ts). Renders nothing, and loads nothing for the
 * visitors who never switched browser notifications on.
 */
export function PushSession() {
  const { data, status } = useSession();
  const userId = data?.user?.id ?? null;
  const impersonating = Boolean(data?.user?.impersonatorId);

  useEffect(() => {
    if (status === 'loading' || !browserNotificationsEnabled()) return;
    void import('@/lib/pushNotifications')
      .then((m) => m.syncPushSession({ signedIn: status === 'authenticated', userId, impersonating }))
      .catch(() => {});
  }, [status, userId, impersonating]);

  return null;
}
