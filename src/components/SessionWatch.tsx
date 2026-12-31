'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSession } from 'next-auth/react';

const Dialogs = dynamic(() => import('@/components/SessionDialogs'), { ssr: false });

/**
 * The two dialogs about the session itself: it is about to end (#2864), and it
 * has ended (#4909). They are fetched once somebody is signed in, so a public
 * page does not pay for them, and they stay when the session goes.
 */
export function SessionWatch() {
  const { status } = useSession();
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (status === 'authenticated') setSeen(true);
  }, [status]);
  return seen ? <Dialogs /> : null;
}
