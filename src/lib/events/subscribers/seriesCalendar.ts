// The recurring-meeting mirror subscriber (#4347): a pairing that ends
// or is handed to another mentor changes who its standing 1:1 is for, and nobody
// saves the series then — so its Google event stayed in the calendar of someone
// who no longer takes part. The sync is imported lazily, like the other
// subscribers' work, so loading the registry stays cheap.
//
// Rerun-safe: the sync reads the relation's CURRENT state and reconciles the
// calendars to it, so a redelivery finds nothing left to do.
import type { SubscriberDefinition } from '../subscribers';

export const seriesCalendarSubscriber: SubscriberDefinition = {
  name: 'series-calendar',
  events: ['mentorship.lifecycle_changed', 'mentorship.transferred'],
  handle: async (event) => {
    const ids = [event.payload.relationId, event.payload.previousRelationId].filter((v): v is string => typeof v === 'string');
    if (ids.length === 0) return;
    const { syncSeriesOf } = await import('@/lib/googleCalendarSeriesSync');
    await syncSeriesOf({ relationId: { in: ids } });
  },
};
