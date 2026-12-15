import { test, expect } from '@playwright/test';
import { notificationTypeLabel } from '../src/lib/notificationTypeLabel';
import { NOTIFICATION_EVENTS } from '../src/lib/notifications/catalog';
import { getDictionary } from '../src/i18n/dictionaries';

// #4070: the /notifications type filter printed raw event keys
// ("security.newDevice") for every type its dictionary had no label for.
test('every catalog event gets a human label in the type filter, in every locale', { tag: '@smoke' }, () => {
  for (const locale of ['en', 'tr', 'de'] as const) {
    const t = getDictionary(locale);
    for (const def of NOTIFICATION_EVENTS) {
      const label = notificationTypeLabel(def.key, t);
      expect(label, `${locale} ${def.key}`).not.toBe(def.key);
      expect(label.length, `${locale} ${def.key}`).toBeGreaterThan(0);
    }
  }
});

test('a type label prefers the exact key, then the first segment, then the category', { tag: '@smoke' }, () => {
  const t = {
    notifications: { types: { 'message.new': 'Exact', security: 'Security' } },
    account: { notifCategories: { announcements: 'Announcements' } },
  };
  expect(notificationTypeLabel('message.new', t)).toBe('Exact');
  expect(notificationTypeLabel('security.newDevice', t)).toBe('Security');
  expect(notificationTypeLabel('role_changed.toMentor', t)).toBe('Announcements');
  expect(notificationTypeLabel('legacy_unknown', t)).toBe('legacy_unknown');
});
