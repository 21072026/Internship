import { test, expect, type Page } from '@playwright/test';

// #4230: a link opened from a mail is only "invalid" when the server says so, and
// answers that were not recorded say that they were not. The API is answered
// here, so no token has to exist.

const json = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** Drops every request to `url` until `restore()`, which answers with `then`. */
async function drop(page: Page, url: RegExp, then: { status: number; body: unknown }) {
  let down = true;
  await page.route(url, (route) => (down ? route.abort() : route.fulfill(json(then.status, then.body))));
  return { restore: () => { down = false; } };
}

test('a survey that could not be read is not an invalid link, and unsent answers say so', async ({ page }) => {
  let get: 'limited' | 'open' = 'limited';
  let post: 'offline' | 'refused' | 'ok' = 'offline';
  await page.route(/\/api\/surveys\/respond/, (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill(get === 'limited' ? json(429, { error: 'Too many requests' }) : json(200, {
        state: 'open',
        survey: { title: 'Synthetic survey', anonymity: 'IDENTIFIED', questions: [{ key: 'best', type: 'SHORT_TEXT', required: true, label: 'What worked?', helpText: null, options: null }] },
      }));
    }
    if (post === 'offline') return route.abort();
    return route.fulfill(post === 'refused' ? json(400, { state: 'invalid_answers', errors: { best: 'too_long' } }) : json(200, { state: 'answered' }));
  });
  await page.goto('/s/any-token');
  await expect(page.getByTestId('survey-load-error')).toBeVisible();
  await expect(page.getByTestId('survey-state-invalid')).toHaveCount(0);
  get = 'open';
  await page.getByTestId('survey-load-error-retry').click();

  await page.getByRole('textbox', { name: 'What worked?' }).fill('The check-ins');
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-send-error')).toContainText('No connection');
  await expect(page.getByRole('textbox', { name: 'What worked?' })).toHaveValue('The check-ins');

  post = 'refused';
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-q-best').getByRole('alert')).toHaveText('This answer is too long.');
  await expect(page.getByTestId('survey-send-error')).toHaveCount(0);

  post = 'ok';
  await page.getByTestId('survey-submit').click();
  await expect(page.getByTestId('survey-thanks')).toBeVisible();
});

test('a meeting rating that was not recorded is offered again', async ({ page }) => {
  const api = await drop(page, /\/api\/meeting-feedback\//, { status: 200, body: { feedback: { happened: true, helpfulness: 4, note: null } } });
  await page.goto('/meeting-feedback/any-token');
  await expect(page.getByTestId('meeting-feedback-failed')).toBeVisible();
  await expect(page.getByTestId('meeting-feedback-invalid')).toHaveCount(0);
  api.restore();
  await page.getByTestId('meeting-feedback-failed-retry').click();
  await expect(page.getByTestId('meeting-feedback-saved')).toContainText('4/5');
});

test('an unsubscribe that did not get through is offered again, and an unknown link is still invalid', async ({ page }) => {
  const api = await drop(page, /\/api\/unsubscribe$/, { status: 400, body: { error: 'Invalid link' } });
  await page.goto('/u/any-token');
  await expect(page.getByTestId('unsubscribe-failed')).toBeVisible();
  await expect(page.getByTestId('unsubscribe-invalid')).toHaveCount(0);
  api.restore();
  await page.getByTestId('unsubscribe-failed-retry').click();
  await expect(page.getByTestId('unsubscribe-invalid')).toBeVisible();
});

// A link that is really dead says what to do next, also to a reader without an
// account; before, it was one grey sentence, and /m/ spoke of form fields.
test('a dead mailed link says what to do next', async ({ page }) => {
  await page.goto('/rsvp/not-a-token');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This invitation could not be found.');
  await expect(page.getByTestId('dead-link-help')).toContainText('Open it again from the e-mail');
  await expect(page.getByTestId('dead-link-help').getByRole('link')).toHaveAttribute('href', '/');

  await page.goto('/s/not-a-token');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('This survey link is not valid.');
  await expect(page.getByTestId('dead-link-help')).toBeVisible();

  await page.goto('/meeting-feedback/not-a-token');
  await expect(page.getByTestId('meeting-feedback-invalid')).toBeVisible();
  await expect(page.getByTestId('dead-link-help')).toBeVisible();

  await page.goto('/document-review/not-a-token');
  await expect(page.getByTestId('document-review-gone')).toBeVisible();
  await expect(page.getByTestId('dead-link-help')).toBeVisible();

  await page.goto('/m/not-a-token');
  await expect(page.getByTestId('email-action-error')).toContainText('Part of the link may be missing');

  await page.goto('/consent/renew');
  await expect(page.getByRole('alert').filter({ hasText: 'This link is not valid.' })).toBeVisible();
  await expect(page.getByTestId('dead-link-help')).toBeVisible();
});

test('a consent that did not get through is not a dead link: the button stays', async ({ page }) => {
  const api = await drop(page, /\/api\/consent\/renew$/, { status: 200, body: { ok: true } });
  await page.goto('/consent/renew?token=any-token');
  const button = page.getByRole('button', { name: 'Yes, keep my data' });
  await button.click();
  await expect(page.getByTestId('consent-renew-failed')).toContainText('No connection');
  await expect(page.getByTestId('dead-link-help')).toHaveCount(0);
  api.restore();
  await button.click();
  await expect(page.getByText('your consent has been renewed')).toBeVisible();
});

test('a product-news answer that did not get through names the reason, not the link', async ({ page }) => {
  let status = 429;
  await page.route(/\/api\/contact-permission\/confirm$/, (route) => route.fulfill(json(status, {})));
  await page.goto('/contact-permission/confirm?token=any-token');
  await page.getByTestId('contact-permission-button').click();
  await expect(page.getByTestId('contact-permission-failed')).toContainText(/too many|wait/i);
  status = 400;
  await page.getByTestId('contact-permission-button').click();
  await expect(page.getByTestId('contact-permission-failed')).toContainText('The link may be incomplete');
});

test('an opt-out page names a lost connection, and keeps the link for a refused token', async ({ page }) => {
  const pages = [
    { url: '/re-engage?token=any-token', api: /\/api\/re-engagement\/leave$/, button: 're-engage-leave', failed: 're-engage-failed', dead: 'not valid any more' },
    { url: '/reports/unsubscribe?token=any-token', api: /\/api\/report-subscriptions\/unsubscribe$/, button: 'report-unsub', failed: 'report-unsub-failed', dead: 'This link did not work' },
    { url: '/newsletter/unsubscribe?token=any-token', api: /\/api\/newsletter\/unsubscribe$/, button: 'newsletter-unsub', failed: 'newsletter-unsub-failed', dead: 'This link is not valid' },
  ];
  for (const p of pages) {
    const api = await drop(page, p.api, { status: 400, body: { error: 'Invalid link' } });
    await page.goto(p.url);
    await page.getByTestId(p.button).click();
    await expect(page.getByTestId(p.failed)).toContainText('No connection');
    api.restore();
    await page.getByTestId(p.button).click();
    await expect(page.getByTestId(p.failed)).toContainText(p.dead);
  }
});

test('a way back that did not get through leaves the reader on "unsubscribed"', async ({ page }) => {
  await page.route(/\/api\/newsletter\/unsubscribe$/, (route) =>
    route.request().postDataJSON().resubscribe ? route.abort() : route.fulfill(json(200, { ok: true })));
  await page.goto('/newsletter/unsubscribe?token=any-token');
  await page.getByTestId('newsletter-unsub').click();
  await page.getByTestId('newsletter-unsub-undo').click();
  await expect(page.getByTestId('newsletter-unsub-undo-failed')).toContainText('No connection');
  await expect(page.getByTestId('newsletter-unsub-done')).toBeVisible();
  await expect(page.getByTestId('newsletter-unsub')).toHaveCount(0);
});

test('a product-news confirmation and sign-up name a lost connection', async ({ page }) => {
  await page.route(/\/api\/subscribe(\/confirm)?$/, (route) => route.abort());
  await page.goto('/interest/confirm?t=any-token');
  await page.getByRole('button', { name: 'Confirm my subscription' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'No connection' })).toBeVisible();

  await page.goto('/');
  const signup = page.getByTestId('interest-signup');
  await signup.locator('summary').click();
  await signup.locator('input[type="email"]').fill('reader@example.test');
  await signup.locator('input[name="consent"]').check();
  await signup.getByRole('button', { name: 'Keep me posted' }).click();
  await expect(signup.getByText('No connection')).toBeVisible();
});
