'use client';

import dynamic from 'next/dynamic';
import type { NotFoundScreenProps } from './NotFoundScreen';

// Every page of the app carries this reference (src/app/not-found.tsx), so it is
// the only thing they load: the screen's own code is fetched when a 404 renders.
// The server still renders it, so a 404 arrives complete.
const Screen = dynamic<NotFoundScreenProps>(() => import('./NotFoundScreen').then((m) => m.NotFoundScreen));

export function NotFoundLazy(props: NotFoundScreenProps) {
  return <Screen {...props} />;
}
