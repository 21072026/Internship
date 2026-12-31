import { test, expect } from '@playwright/test';
import { freshIp } from './helpers/rateLimit';

// A body that is no JSON (a bot, a request cut off on the way) is the sender's mistake: 400, not a
// server error that lands in the error ledger and mails the operator.
test('the public routes answer a malformed body with 400', async ({ request }) => {
  for (const path of ['auth/forgot', 'auth/magic-link', 'auth/reset', 'auth/verify-email', 'auth/verify-email/resend', 'rsvp', 'apply', 're-engagement/leave']) {
    for (const body of ['{"email":', 'null']) {
      const res = await request.post(`/api/${path}`, { data: Buffer.from(body), headers: { ...freshIp('malformed-body'), 'content-type': 'application/json' } });
      expect(res.status(), `${path} ${body}`).toBe(400);
    }
  }
});
