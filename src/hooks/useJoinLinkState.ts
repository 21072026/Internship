'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { useAdminWrite } from '@/hooks/useAdminWrite';
import { useT } from '@/i18n/client';
import { loadJson } from '@/lib/loadJson';

export type JoinLinkState = {
  link: { slug: string; on: boolean; approval: boolean; blocked: 'sso' | 'eligibility' | null; mentorOn: boolean } | null;
  canEdit: boolean;
};

/** The programme's own links (docs/join-link.md) as /api/admin/join-link tells them, and the switch behind them. */
export function useJoinLinkState() {
  const saved = useT().joinLink.saved;
  const toast = useToast();
  const write = useAdminWrite();
  const [state, setState] = useState<JoinLinkState | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<JoinLinkState>('/api/admin/join-link');
    setFailed(got.state === 'failed');
    if (got.state === 'ok') setState(got.data);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const save = async (settings: Record<string, string>) => {
    setBusy(true);
    try {
      const res = await write('/api/admin/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(settings) });
      if (res.ok) {
        await load();
        toast(saved, 'success');
      }
    } finally {
      setBusy(false);
    }
  };

  return { state, failed, busy, load, save };
}
