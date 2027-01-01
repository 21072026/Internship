// An application that closes takes its unanswered offer with it, so nobody can
// accept an offer for a role they withdrew from or were turned down for.
//
// Rerun-safe: the offer is withdrawn by one guarded update.
import type { SubscriberDefinition } from '../subscribers';

export const offerWithdrawSubscriber: SubscriberDefinition = {
  name: 'offer-withdraw',
  events: ['application.stage_changed'],
  handle: async (event) => {
    const { applicationId, to } = event.payload;
    if (!event.actorId || typeof applicationId !== 'string' || (to !== 'REJECTED' && to !== 'WITHDRAWN')) return;
    const { withdrawOffersOfClosedApplication } = await import('@/lib/offerWithdraw');
    await withdrawOffersOfClosedApplication(applicationId, event.actorId);
  },
};
