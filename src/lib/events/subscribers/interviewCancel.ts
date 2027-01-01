// An application that is rejected or withdrawn takes its interview with it. The
// move can come from the applicant, the hiring screens, a bulk action, a company's
// shortlist or a panel's decision, so this listens to the move itself. Loaded
// lazily, like the other subscribers' work.
//
// Rerun-safe: every request is cancelled by one guarded update, so a redelivery
// finds nothing left to call off.
import type { SubscriberDefinition } from '../subscribers';

export const interviewCancelSubscriber: SubscriberDefinition = {
  name: 'interview-cancel',
  events: ['application.stage_changed'],
  handle: async (event) => {
    const { applicationId, to } = event.payload;
    // Nobody rejects or withdraws without a person: the system only moves forward.
    if (!event.actorId || typeof applicationId !== 'string' || (to !== 'REJECTED' && to !== 'WITHDRAWN')) return;
    const { callOffInterviewsOfClosedApplication } = await import('@/lib/interviewCancel');
    await callOffInterviewsOfClosedApplication(applicationId, event.actorId);
  },
};
