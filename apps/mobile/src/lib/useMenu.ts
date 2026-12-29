import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { apiGet, SessionLostError } from './api';
import { menuItems, type MenuItem } from './menu';
import { useSession } from './session';

// The last menu each person saw, so a tab does not start empty every time. In
// memory, and keyed by person and host: two people never share one.
const seen = new Map<string, MenuItem[]>();

/** The person's web sidebar (GET /api/app/navigation), for the home shortcuts and the More tab. */
export function useMenu(): { menu: MenuItem[] | null; failed: boolean; reload: () => void } {
  const { origin, user, sessionEnded } = useSession();
  const key = `${origin}|${user?.id}`;
  const [menu, setMenu] = useState<MenuItem[] | null>(() => seen.get(key) ?? null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    if (!origin) return;
    apiGet<{ items: MenuItem[] }>(origin, '/api/app/navigation')
      .then((r) => {
        const items = menuItems(r.items);
        seen.set(key, items);
        setMenu(items);
        setFailed(false);
      })
      .catch((e: unknown) => {
        if (e instanceof SessionLostError) sessionEnded();
        else setFailed(true);
      });
  }, [origin, key, sessionEnded]);

  useFocusEffect(reload);
  return { menu, failed, reload };
}
