'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { signIn, useSession } from 'next-auth/react';
import { MessageSquare, LogIn, MailCheck, UserCog } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { MoreMenu } from '@/components/ui/MoreMenu';
import { ButtonLink } from '@/components/ui/ButtonLink';
import { useAskText } from '@/components/ui/ConfirmProvider';
import { useT } from '@/i18n/client';
import { roleHome } from '@/lib/roleHome';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { May, useMay } from '@/lib/adminTierClient';
import { isPlaceholderEmail } from '@/lib/menteeAccount';

// Shortcuts on a person's profile (#51): message them, and — for an admin — view
// the app as them. Both actions existed somewhere else (the messages inbox, the
// user list), which meant leaving the profile you were reading to go find them.
export function UserQuickActions({
  userId,
  role,
  account,
  className = '',
  children,
}: {
  userId: string;
  role?: string | null;
  /** Given on an administrator's page of a person: the way to their row under Users, where access is managed. */
  account?: { email: string; isActive: boolean };
  className?: string;
  /** What else an administrator does with this person, for the "More actions" menu. */
  children?: React.ReactNode;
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
    <div className={`relative flex flex-wrap items-center gap-2 ${className}`} data-testid="user-quick-actions">
      <Button type="button" size="sm" variant="outline" loading={busy === 'message'} onClick={message} data-testid="quick-message">
        <MessageSquare className="mr-1 h-4 w-4" /> {t.messages.sendMessage}
      </Button>
      {(account || (isAdmin && mayImpersonate)) && (
        <MoreMenu showLabel label={t.common.moreActions} testId="user-more-actions">
          {isAdmin && mayImpersonate && (
            <Button type="button" size="sm" variant="ghost" loading={busy === 'impersonate'} onClick={loginAs} data-testid="quick-login-as">
              <LogIn className="h-4 w-4" aria-hidden /> {t.usersAdmin.loginAs}
            </Button>
          )}
          {account && (
            <ButtonLink size="sm" variant="ghost" className="w-full !justify-start" href={`/admin/users?search=${encodeURIComponent(account.email)}${account.isActive ? '' : '&view=ARCHIVED'}`} data-testid="quick-account">
              <UserCog className="h-4 w-4" aria-hidden /> {t.usersAdmin.accountSettings}
            </ButtonLink>
          )}
          {account && !isPlaceholderEmail(account.email) && (
            <May permission="mail.read" wholeOrg>
              <ButtonLink size="sm" variant="ghost" className="w-full !justify-start" href={`/admin/mail-log?days=30&to=${encodeURIComponent(account.email)}`} data-testid="quick-mail-log">
                <MailCheck className="h-4 w-4" aria-hidden /> {t.usersAdmin.mailsToPerson}
              </ButtonLink>
            </May>
          )}
          {children}
        </MoreMenu>
      )}
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
