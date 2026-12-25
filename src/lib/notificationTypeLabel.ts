// The label of one notification type in the /notifications type filter (#4070).
//
// The filter used to look the label up in `notifications.types` by the full
// key and then by its first segment, and print the raw key when neither was
// there — so most event keys of the catalog ("security.newDevice",
// "lead.assigned", "trial.expiring"…) reached the screen as storage keys. The
// catalog already files every event under one of the preference categories
// whose labels people see on /account; that label is the honest last resort.
//
// Pure and dependency-light: the API route calls it with the reader's
// overlay-resolved dictionary (so the MARKETING vertical gets its own words),
// and a unit test pins the order.
import { eventDef } from '@/lib/notifications/catalog';

export interface NotificationTypeLabelDict {
  notifications: { types: Record<string, string> };
  account: { notifCategories: Record<string, string> };
}

export function notificationTypeLabel(type: string, t: NotificationTypeLabelDict): string {
  const types = t.notifications.types;
  const direct = types[type] ?? types[type.split('.')[0]];
  if (direct) return direct;
  const category = eventDef(type)?.category;
  const byCategory = category ? t.account.notifCategories[category] : undefined;
  return byCategory ?? type;
}
