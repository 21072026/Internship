import { test, expect } from '@playwright/test';
import { needsAccount, readSessionAnswer } from '../src/lib/sessionEndedRule';

// #4909: when an open page says that its session is over.
test.describe('session ended rule', { tag: '@smoke' }, () => {
  test('only the server answering "nobody is signed in" is an end', () => {
    expect(readSessionAnswer(200, {})).toBe('ended');
    expect(readSessionAnswer(200, { user: { email: 'a@example.test' } })).toBe('alive');
    expect(readSessionAnswer(500, {})).toBe('unknown');
    expect(readSessionAnswer(200, null)).toBe('unknown');
    expect(readSessionAnswer(null, undefined)).toBe('unknown');
  });

  test('a public page and the sign-in pages go on without an account', () => {
    for (const path of ['/admin', '/admin/users', '/portal/goals', '/messages', '/sales/leads']) expect(needsAccount(path), path).toBe(true);
    for (const path of ['/', '/features', '/auth/signin', '/partner', '/administration', '/salesforce']) expect(needsAccount(path), path).toBe(false);
  });
});
