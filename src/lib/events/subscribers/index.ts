// Every domain-event subscriber in the product, registered once (#1693).
// `emit()` reads this to decide which deliveries to enqueue, and the
// `event.deliver` job reads it to find the handler by name.
import { registerSubscriber } from '../subscribers';
import { webhookSubscriber } from './webhook';
import { configAuditSubscriber } from './configAudit';
import { automationSubscriber } from './automation';
import { nudgeSubscriber } from './nudge';
import { placementSubscriber } from './placement';
import { seriesCalendarSubscriber } from './seriesCalendar';
import { interviewCancelSubscriber } from './interviewCancel';
import { offerWithdrawSubscriber } from './offerWithdraw';

let registered = false;

export function registerAllSubscribers(): void {
  if (registered) return;
  registered = true;
  registerSubscriber(webhookSubscriber);
  registerSubscriber(configAuditSubscriber);
  registerSubscriber(automationSubscriber);
  registerSubscriber(nudgeSubscriber);
  registerSubscriber(placementSubscriber);
  registerSubscriber(seriesCalendarSubscriber);
  registerSubscriber(interviewCancelSubscriber);
  registerSubscriber(offerWithdrawSubscriber);
}
