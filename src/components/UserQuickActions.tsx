'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn, useSession } from 'next-auth/react';
import { MessageSquare, LogIn, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { useAskText } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';
import { roleHome } from '@/lib/roleHome';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { useMay } from '@/lib/adminTierClient';

// Shortcuts on a person's profile (#51): message them, and — for an admin — view
// the app as them. Both actions existed somewhere else (the messages inbox, the
// user list), which meant leaving the profile you were reading to go find them.
export function UserQuickActions({
  userId,
  role,
  account,
  className = '',
}: {
  userId: string;
  role?: string | null;
  /** Given on an administrator's page of a person: the way to their row under Users, where access is managed. */
  account?: { email: string; isActive: boolean };
  className?: string;
}) {
  const t = useT();
  const mayImpersonate = useMay('user.impersonate');
  const router = useRouter();
  const askText = useAskText();
  const { data: session } = useSession();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const isAdmin = session?.user?.role === 'ADMIN';
  const isSelf = session?.user?.id === userId;

  const message = async () => {
    setBusy('message');
    setError('');
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.conversation?.id) throw new ShownError(res.ok ? t.common.error : apiFailure(res, data, t));
      router.push(`/messages/c/${data.conversation.id}`);
    } catch (e) {
      setError(shownMessage(e, t.common.error));
    } finally {
      setBusy('');
    }
  };

  // Same flow as the user list: a grant from /api/admin/impersonate is exchanged
  // for a session through the 'impersonate' provider.
  const loginAs = async () => {
    // Cancel means cancel (#4208); an empty reason is still allowed.
    const reason = await askText({ label: t.usersAdmin.impersonateReason, confirmLabel: t.usersAdmin.loginAs, maxLength: 300 });
    if (reason === null) return;
    setBusy('impersonate');
    setError('');
    try {
      const res = await fetch('/api/admin/impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId: userId, reason }),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, data, t, { fallback: t.usersAdmin.impersonateFailed }));
      const signed = await signIn('impersonate', { grant: data.grant, redirect: false });
      if (!signed?.ok) throw new ShownError(t.usersAdmin.impersonateFailed);
      router.push(roleHome(role));
      router.refresh();
    } catch (e) {
      setError(shownMessage(e, t.usersAdmin.impersonateFailed));
      setBusy('');
    }
  };

  if (isSelf) return null;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`} data-testid="user-quick-actions">
      <Button type="button" size="sm" variant="outline" loading={busy === 'message'} onClick={message} data-testid="quick-message">
        <MessageSquare className="mr-1 h-4 w-4" /> {t.messages.sendMessage}
      </Button>
      {isAdmin && mayImpersonate && (
        <Button type="button" size="sm" variant="outline" loading={busy === 'impersonate'} onClick={loginAs} data-testid="quick-login-as">
          <LogIn className="mr-1 h-4 w-4" /> {t.usersAdmin.loginAs}
        </Button>
      )}
      {account && (
        <ButtonLink size="sm" variant="outline" href={`/admin/users?search=${encodeURIComponent(account.email)}${account.isActive ? '' : '&view=ARCHIVED'}`} data-testid="quick-account">
          <UserCog className="mr-1 h-4 w-4" aria-hidden /> {t.usersAdmin.accountSettings}
        </ButtonLink>
      )}
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
