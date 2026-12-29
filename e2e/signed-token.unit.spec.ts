// The signed links and reply addresses of the app (src/lib/signedToken.ts) —
// pure, no browser, no database. Every one of these tokens is already in
// somebody's mailbox, most of them without an expiry, so the exact bytes are
// pinned: a change to a purpose, the separator or the signature length kills
// the unsubscribe and reply links in mail that was sent months ago.
import { test, expect } from '@playwright/test';
import { makeUnsubscribeToken, verifyUnsubscribeToken } from '@/lib/unsubscribeToken';
import { makeConversationReplyToken, makeReplyToken, verifyReplyToken } from '@/lib/replyToken';
import { makeEmailActionToken, verifyEmailActionToken } from '@/lib/emailActionToken';
import { makeMeetingFeedbackToken, verifyMeetingFeedbackToken } from '@/lib/meetingFeedbackToken';
import { makeConsentRenewToken, verifyConsentRenewToken } from '@/lib/consentRenew';
import { makeCrmBccToken, verifyCrmBccToken } from '@/lib/crmBccTokens';
import { makeContactPermissionToken, verifyContactPermissionToken } from '@/lib/contactPermissionTokens';
import { makeReportUnsubscribeToken, verifyReportUnsubscribeToken } from '@/lib/reportSubscriptionTokens';
import { makeUnsubscribeToken as makeNewsletterToken, verifyUnsubscribeToken as verifyNewsletterToken } from '@/lib/newsletterTokens';
import { makeLeaveToken, verifyLeaveToken } from '@/lib/reEngagement';

const DAY = 20000;
const PINNED: [name: string, mint: () => string, verify: (t: string) => unknown, token: string][] = [
  ['unsubscribe', () => makeUnsubscribeToken('user1', 'all'), verifyUnsubscribeToken, 'u~user1~all.e43bf686874e6def2f533a5e3a5716c8'],
  ['reply', () => makeReplyToken('rel1', 'user1'), verifyReplyToken, 'rel1~user1.07138bc9362f8d95448748135e947298'],
  ['reply, bare', () => makeReplyToken('rel1'), verifyReplyToken, 'rel1.5fb1ddc62f70063927e5e81821f372a6'],
  ['conversation reply', () => makeConversationReplyToken('conv1', 'user1'), verifyReplyToken, 'c=conv1~user1.17e041b61cc94a64307b0daf83515f4a'],
  ['mark as read', () => makeEmailActionToken({ kind: 'read', relationId: 'rel1', userId: 'user1' }, DAY), verifyEmailActionToken, 'k~rel1~user1~ffk.e03d887cce6c6a37641a959bdff63193'],
  ['reaction', () => makeEmailActionToken({ kind: 'react', messageId: 'msg1', userId: 'user1', emojiIndex: 2 }, DAY), verifyEmailActionToken, 'r~msg1~user1~2~ffk.3ecc6aa8c4428be54a9e9605ade3dee3'],
  ['extend', () => makeEmailActionToken({ kind: 'extend', relationId: 'rel1', userId: 'user1', fromDay: '20261231' }, DAY), verifyEmailActionToken, 'x~rel1~user1~20261231~ffk.231fd583c0dc398a2373ec52d130cff1'],
  ['meeting feedback', () => makeMeetingFeedbackToken({ meetingId: 'meet1', userId: 'user1', rating: 4 }, DAY), verifyMeetingFeedbackToken, 'f~meet1~user1~4~ffk.297f44cd426e427ae190bb97ed567af1'],
  ['consent renewal', () => makeConsentRenewToken('user1'), verifyConsentRenewToken, 'user1.ea8ce8ed8f815e58ecb904a01ee49b33'],
  ['CRM BCC', () => makeCrmBccToken('org1', '1'), verifyCrmBccToken, 'org1~1.45f53a44077aab023b282ace3e3921d2'],
  ['contact confirm', () => makeContactPermissionToken('confirm', 'inq1'), (t) => verifyContactPermissionToken('confirm', t), 'inq1.355f7ee9bee90378aeab8ffbaff01a3d'],
  ['contact opt-out', () => makeContactPermissionToken('optout', 'inq1'), (t) => verifyContactPermissionToken('optout', t), 'inq1.58acfda2201a0afcb2c8d454fd072059'],
  ['report unsubscribe', () => makeReportUnsubscribeToken('sub1'), verifyReportUnsubscribeToken, 'sub1.46ef64cc95ad15b68620267d89548b82'],
  ['newsletter unsubscribe', () => makeNewsletterToken('user1'), verifyNewsletterToken, 'user1.d1c6480a6a1edf4233c8bced54ba4928'],
  ['re-engagement leave', () => makeLeaveToken('user1'), verifyLeaveToken, 'user1.374b3261ab3f993f194c7210cc9a5bf8'],
];

test.describe('signed tokens', { tag: '@smoke' }, () => {
  let before: string | undefined;
  test.beforeAll(() => {
    before = process.env.NEXTAUTH_SECRET;
    process.env.NEXTAUTH_SECRET = 'golden-secret-for-tests';
  });
  test.afterAll(() => {
    if (before === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = before;
  });

  for (const [name, mint, verify, token] of PINNED) {
    test(`${name}: the bytes are pinned and only the whole token verifies`, () => {
      expect(mint()).toBe(token);
      // Minted on a fixed old day, the dated ones verify as 'expired' — genuine, not refused.
      expect(verify(token)).not.toBeNull();
      const dot = token.lastIndexOf('.');
      const flipped = token.slice(0, -1) + (token.endsWith('0') ? '1' : '0');
      for (const bad of ['', '.', token.slice(0, dot), token.slice(0, dot + 1), token.slice(dot), token.slice(0, -1), `${token}0`, flipped, `x${token}`, `${token.slice(0, -1)}é`]) {
        expect(verify(bad), bad).toBeNull();
      }
    });
  }

  test('one purpose never verifies as another', () => {
    const [confirm] = [makeContactPermissionToken('confirm', 'user1')];
    expect(verifyContactPermissionToken('optout', confirm)).toBeNull();
    expect(verifyNewsletterToken(makeLeaveToken('user1'))).toBeNull();
    expect(verifyConsentRenewToken(makeNewsletterToken('user1'))).toBeNull();
    expect(verifyLeaveToken(makeConsentRenewToken('user1'))).toBeNull();
    expect(verifyReportUnsubscribeToken(confirm)).toBeNull();
  });
});
