// The new-error mail's rule and text: pure node, no browser, no database.
// Run with BASE_URL=http://127.0.0.1:9 to skip the webServer.
import { test, expect } from '@playwright/test';
import { buildErrorAlert, type AlertGroup } from '../src/lib/jobs/errorAlertMessage';

const group = (over: Partial<AlertGroup> = {}): AlertGroup => ({
  id: 'a'.repeat(32),
  source: 'log',
  type: 'TypeError',
  message: 'Create user error: x is null',
  route: null,
  job: null,
  count: 4,
  firstSeenAt: new Date('2026-12-29T10:00:00Z'),
  lastVersion: '1.2.3',
  ...over,
});
const URL = 'https://app.example.test/admin/operations';

test.describe('new-error mail', { tag: '@smoke' }, () => {
  test('nothing new sends nothing', () => {
    expect(buildErrorAlert([], 0, URL)).toBeNull();
  });

  test('one error names itself, its place, count and version, and links the console', () => {
    const mail = buildErrorAlert([group({ source: 'server', route: '/api/users/[id]' })], 1, URL)!;
    expect(mail.subject).toBe('[CRM] Yeni hata: TypeError');
    for (const part of ['/api/users/[id]', 'x is null', '4 kez', '1.2.3', 'sunucu', URL]) expect(mail.html).toContain(part);
  });

  test('many errors: ten are listed, the rest are a number', () => {
    const mail = buildErrorAlert(Array.from({ length: 10 }, () => group()), 23, URL)!;
    expect(mail.subject).toBe('[CRM] 23 yeni hata');
    expect(mail.html.match(/<b>TypeError/g)).toHaveLength(10);
    expect(mail.html).toContain('ve 13 hata daha');
  });

  test('text from an error cannot become markup', () => {
    expect(buildErrorAlert([group({ message: '<img src=x onerror=alert(1)>' })], 1, URL)!.html).not.toContain('<img');
  });
});
