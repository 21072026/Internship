'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { useModalFocus } from '@/components/ui/useModalFocus';
import { REMEMBER_HINT_COOKIE } from '@/lib/rememberHint';
import { needsAccount, readSessionAnswer, type SessionAnswer } from '@/lib/sessionEndedRule';
import { signInPath } from '@/lib/signInPath';
import { isSigningOut } from '@/lib/signingOut';

const ASK_AGAIN_MS = 5_000;

async function askServer(): Promise<SessionAnswer> {
  try {
    const res = await fetch('/api/auth/session', { cache: 'no-store' });
    return readSessionAnswer(res.status, await res.json());
  } catch {
    return 'unknown';
  }
}

/**
 * Makes next-auth read the session again. It listens for the message another tab
 * leaves in the storage, and offers no call for a page it holds to be signed out.
 */
function resync() {
  window.dispatchEvent(new StorageEvent('storage', {
    key: 'nextauth.message',
    newValue: JSON.stringify({ event: 'session', data: { trigger: 'getSession' } }),
  }));
}

/**
 * A page left open overnight has no session in the morning: every panel failed
 * with "try again", and trying again never helped (#4909). This says what happened
 * and brings the reader back to the same address after signing in.
 *
 * next-auth also turns a dropped connection into "signed out", for good. So the
 * server is asked before anything is claimed, again until it answers, and a
 * session that is still there is put back.
 */
export function SessionEnded() {
  const { status, data } = useSession();
  const s = useT().sessionTimeout;
  const pathname = usePathname();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const wasSignedIn = useRef(false);
  const close = useCallback(() => setOpen(false), []);
  const dialogRef = useModalFocus<HTMLDivElement>(open, close);
  const expires = status === 'authenticated' ? data?.expires : undefined;

  // The end of the session while the tab stays in front: nothing else would notice.
  useEffect(() => {
    const end = expires ? Date.parse(expires) : NaN;
    if (!Number.isFinite(end)) return;
    const timer = setTimeout(resync, Math.max(0, end - Date.now()) + 1_000);
    return () => clearTimeout(timer);
  }, [expires]);

  useEffect(() => {
    if (status === 'authenticated') {
      wasSignedIn.current = true;
      setOpen(false);
    }
    if (status !== 'unauthenticated' || !wasSignedIn.current) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const answer = await askServer();
      if (over || isSigningOut()) return;
      if (answer === 'alive') resync();
      else if (answer === 'unknown') timer = setTimeout(ask, ASK_AGAIN_MS);
      else setOpen(true);
    };
    void ask();
    return () => { over = true; clearTimeout(timer); };
  }, [status]);

  const signIn = () => {
    setLeaving(true);
    // A remembered browser is signed in again by simply asking for the page.
    if (document.cookie.includes(`${REMEMBER_HINT_COOKIE}=1`)) window.location.reload();
    else window.location.assign(signInPath(window.location.pathname, window.location.search));
  };

  if (!open || !needsAccount(pathname ?? '')) return null;

  return (
    <div className="fixed inset-0 z-[220] flex items-center justify-center bg-black/50 p-4">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={`${ids}-title`}
        aria-describedby={`${ids}-body`}
        data-testid="session-ended"
        tabIndex={-1}
        className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
      >
        <h2 id={`${ids}-title`} className="text-base font-semibold text-gray-900">{s.endedTitle}</h2>
        <p id={`${ids}-body`} className="mt-2 text-sm text-gray-700">{s.endedBody}</p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={close} data-testid="session-ended-stay">{s.stayHere}</Button>
          <Button onClick={signIn} loading={leaving} data-testid="session-ended-sign-in">{s.signIn}</Button>
        </div>
      </div>
    </div>
  );
}
