'use client';
import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import type { ComponentProps } from 'react';
import { track, ANALYTICS_EVENTS } from '@/lib/track';
import type { EventProps } from '@/lib/analyticsEvents';

export function RoleCardLink({ role, ...props }: ComponentProps<typeof Link> & { role: NonNullable<EventProps['role']> }) {
  return <Link {...props} onClick={() => track(ANALYTICS_EVENTS.ROLE_CARD_SELECTED, { role })} />;
}
