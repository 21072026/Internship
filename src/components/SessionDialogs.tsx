'use client';

import { SessionEnded } from '@/components/SessionEnded';
import { SessionTimeoutWarning } from '@/components/SessionTimeoutWarning';

/** One chunk, loaded by SessionWatch once somebody is signed in. */
export default function SessionDialogs() {
  return (
    <>
      <SessionTimeoutWarning />
      <SessionEnded />
    </>
  );
}
