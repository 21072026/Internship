// The programme's settings: the commission plan (docs/affiliate-module.md, #3116)
// the referral base URL (#3117), the public programme page's content (#3359) and
// the customer-status thresholds (#3542).
// The ONE writer of AffiliateProgramSettings.plan / planVersion / planEffectiveAt /
// referralUrl / landing / freeMonths / passiveAfterDays / windowNoticeDays /
// priceList (#3843).
// The contract half has its own writer (src/lib/affiliateContract.ts).
//
// A plan change:
//   - is validated by the pure engine's parseCommissionPlan(), and the currency
//     must be one the programme offers — EUR only for now (a product decision;
//     the engine itself is currency-agnostic, so widening is this one list);
//   - is compared field by field in a fixed order, so an unchanged save keeps the
//     version (no needless re-evaluation, no audit noise);
//   - may not switch the currency once a payment exists: every past payment would
//     turn into "not a payment" and every ordinal would be rebuilt;
//   - bumps planVersion with a guarded update on the version it read, stamps
//     planEffectiveAt, writes an AuditLog row and a QUEUED re-evaluation state
//     in the same transaction,
//   - and then enqueues `affiliate.planResync` (#3170): the job re-evaluates every
//     partner through the payment writer, which freezes what exists and never pays
//     retroactively. The request returns once the plan is saved, whatever the
//     number of partners; the screen follows the job through `planResync`.

import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { parseCommissionPlan, type CommissionPlan, type PlanIssue } from '@/lib/affiliateCommissionRule';
import { enqueue } from '@/lib/jobs/queue';
import { PLAN_RESYNC_MAX_ATTEMPTS } from '@/lib/affiliatePlanResync';
import { parseResyncState, queuedResync, type PlanResyncState } from '@/lib/affiliatePlanResyncRule';
import { parseReferralUrl, type ReferralUrlIssue } from '@/lib/affiliateReferralRule';
import { canonicalLanding, changedLandingFields, parseLanding, readStoredLanding, type Landing, type LandingIssue } from '@/lib/affiliateLandingRule';
import { sweepLandingAssets, themeMediaIssues } from '@/lib/affiliateLandingAssets';
import {
  parseCustomerStatusSettings,
  storedCustomerStatusSettings,
  type CustomerStatusSettings,
  type SettingIssue,
} from '@/lib/affiliateCustomerStatusRule';
import { parseWindowNoticeDays, readWindowNoticeDays } from '@/lib/affiliateWindowNoticeRule';
import { canonicalPriceList, parsePriceList, readStoredPriceList, type PriceList, type PriceListIssue } from '@/lib/affiliatePriceListRule';
import { isUniqueViolation } from '@/lib/prismaErrors';

/**
 * The currencies a programme may run in. EUR only in the first release; every
 * entry must be a two-decimal currency (src/lib/money.ts prints minor units as cents).
 */
export const AFFILIATE_CURRENCIES = ['EUR'] as const;

export type AffiliateSettingsErrorCode = 'invalid_plan' | 'currency_locked' | 'conflict';

export class AffiliateSettingsError extends Error {
  readonly code: AffiliateSettingsErrorCode;
  readonly issues: PlanIssue[];
  constructor(code: AffiliateSettingsErrorCode, issues: PlanIssue[] = []) {
    super(code);
    this.name = 'AffiliateSettingsError';
    this.code = code;
    this.issues = issues;
  }
}

/** The plan as one string with a fixed key order — the shape that is compared. */
export function canonicalPlan(plan: CommissionPlan): string {
  return JSON.stringify([
    plan.currency,
    plan.tiers.map((t) => [t.upToMinor, t.commissionMinor]),
    plan.topCommissionMinor,
    plan.percentBps,
    plan.switchAtCustomer,
    plan.boundaryCustomer,
    plan.windowMonths,
    plan.payoutDays,
    plan.afterNotice,
    plan.monthAligned,
    plan.timeZone,
  ]);
}

export interface PlanSaveResult {
  changed: boolean;
  planVersion: number;
  /** The re-evaluation the change queued (null for an unchanged save). */
  resync: PlanResyncState | null;
}

export async function savePlan(orgId: string, raw: unknown, actorId: string): Promise<PlanSaveResult> {
  const parsed = parseCommissionPlan(raw);
  if (!parsed.ok) throw new AffiliateSettingsError('invalid_plan', parsed.issues);
  const plan = parsed.plan;
  if (!(AFFILIATE_CURRENCIES as readonly string[]).includes(plan.currency)) {
    throw new AffiliateSettingsError('invalid_plan', [{ field: 'currency', code: 'range' }]);
  }

  let version: number;
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({
        where: { orgId },
        select: { plan: true, planVersion: true },
      });
      const stored = current?.plan ? parseCommissionPlan(current.plan) : null;
      if (stored?.ok && canonicalPlan(stored.plan) === canonicalPlan(plan)) {
        return { changed: false, version: current!.planVersion };
      }
      if (stored?.ok && stored.plan.currency !== plan.currency) {
        const payments = await tx.affiliatePayment.count({ where: { orgId } });
        if (payments > 0) throw new AffiliateSettingsError('currency_locked');
      }

      const value = plan as unknown as Prisma.InputJsonValue;
      const now = new Date();
      let next: number;
      if (!current) {
        const planResync = queuedResync(1, now) as unknown as Prisma.InputJsonValue;
        await tx.affiliateProgramSettings.create({ data: { orgId, plan: value, planVersion: 1, planEffectiveAt: now, planResync } });
        next = 1;
      } else {
        next = current.planVersion + 1;
        const planResync = queuedResync(next, now) as unknown as Prisma.InputJsonValue;
        const { count } = await tx.affiliateProgramSettings.updateMany({
          where: { orgId, planVersion: current.planVersion },
          data: { plan: value, planVersion: next, planEffectiveAt: now, planResync },
        });
        if (count !== 1) throw new AffiliateSettingsError('conflict');
      }
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.plan.update', detail: JSON.stringify({ planVersion: next, currency: plan.currency }) },
      });
      return { changed: true, version: next };
    });
    if (!outcome.changed) return { changed: false, planVersion: outcome.version, resync: null };
    version = outcome.version;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }

  // The plan is committed; the re-evaluation runs on the queue, keyed on the org
  // and the version, so a retried request enqueues it once. If the enqueue itself
  // fails, the state says INCOMPLETE: each partner is then re-evaluated by its next
  // payment write, as the writer always does — the save is not turned into an error.
  try {
    await enqueue('affiliate.planResync', { planVersion: version, actorId }, {
      orgId,
      idempotencyKey: `affiliate.planResync:${orgId}:${version}`,
      maxAttempts: PLAN_RESYNC_MAX_ATTEMPTS,
      trigger: 'manual',
    });
  } catch {
    const now = new Date();
    const failed: PlanResyncState = { ...queuedResync(version, now), status: 'INCOMPLETE', finishedAt: now.toISOString() };
    await prisma.affiliateProgramSettings.updateMany({ where: { orgId, planVersion: version }, data: { planResync: failed as unknown as Prisma.InputJsonValue } });
    return { changed: true, planVersion: version, resync: failed };
  }
  const stored = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { planResync: true } });
  return { changed: true, planVersion: version, resync: parseResyncState(stored?.planResync) };
}

/**
 * Sets the base URL partners' referral links are built on (null clears it). An
 * unchanged value writes nothing; a change is audited with the old and new value
 * (a URL of the organisation's own site, not a person's data).
 */
export async function saveReferralUrl(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; referralUrl: string | null; changed: boolean } | { ok: false; issue: ReferralUrlIssue }> {
  const parsed = parseReferralUrl(raw);
  if (!parsed.ok) return parsed;
  const referralUrl = parsed.url;
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { referralUrl: true } });
      if ((current?.referralUrl ?? null) === referralUrl) return { ok: true as const, referralUrl, changed: false };
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { referralUrl } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, referralUrl } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.referral_url.update', detail: JSON.stringify({ from: current?.referralUrl ?? null, to: referralUrl }) },
      });
      return { ok: true as const, referralUrl, changed: true };
    });
  } catch (e) {
    // Two first saves of one organisation: the loser hits the unique orgId; the value is the winner's.
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Replaces the public programme page's content (src/lib/affiliateLandingRule.ts).
 * An unchanged save writes nothing; a change is audited with the locales that
 * carry copy and whether each contact field is set — not the texts themselves,
 * which are the organisation's own marketing copy and live on the row.
 */
export async function saveLanding(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; landing: Landing; changed: boolean } | { ok: false; issues: LandingIssue[] }> {
  const parsed = parseLanding(raw);
  if (!parsed.ok) return parsed;
  const landing = parsed.landing;
  const value = landing as unknown as Prisma.InputJsonValue;
  try {
    return await prisma.$transaction(async (tx) => {
      // The theme's media (#3535) must be this org's own uploads, of a kind the slot takes.
      const mediaIssues = await themeMediaIssues(orgId, landing.theme, tx);
      if (mediaIssues.length > 0) return { ok: false as const, issues: mediaIssues };
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { landing: true } });
      const before = readStoredLanding(current?.landing);
      if (current && canonicalLanding(before) === canonicalLanding(landing)) {
        return { ok: true as const, landing, changed: false };
      }
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { landing: value } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, landing: value } });
      await sweepLandingAssets(tx, orgId, landing.theme);
      await tx.auditLog.create({
        data: {
          orgId,
          actorId,
          action: 'affiliate.landing.update',
          // Which parts changed, never their values (copy, phone, e-mail and links are the org's; colours and ids say nothing).
          detail: JSON.stringify({ changed: changedLandingFields(before, landing) }),
        },
      });
      return { ok: true as const, landing, changed: true };
    });
  } catch (e) {
    // Two first saves of one organisation: the loser hits the unique orgId.
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Sets the customer-status thresholds (src/lib/affiliateCustomerStatusRule.ts):
 * the free period and the days without a payment before a customer is passive.
 * They are not part of the commission plan — planVersion is never touched and no
 * commission is re-evaluated. An unchanged save writes nothing; a change is
 * audited with the old and new values.
 */
export async function saveCustomerStatusSettings(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<
  | { ok: true; settings: CustomerStatusSettings; changed: boolean }
  | { ok: false; issues: { field: keyof CustomerStatusSettings; code: SettingIssue }[] }
> {
  const parsed = parseCustomerStatusSettings(raw);
  if (!parsed.ok) return parsed;
  const next = parsed.settings;
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { freeMonths: true, passiveAfterDays: true } });
      const from = storedCustomerStatusSettings(current);
      if (current && from.freeMonths === next.freeMonths && from.passiveAfterDays === next.passiveAfterDays) {
        return { ok: true as const, settings: next, changed: false };
      }
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: next });
      else await tx.affiliateProgramSettings.create({ data: { orgId, ...next } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.customer_status.update', detail: JSON.stringify({ from, to: next }) },
      });
      return { ok: true as const, settings: next, changed: true };
    });
  } catch (e) {
    // Two first saves of one organisation: the loser hits the unique orgId.
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Sets how many days before a customer's commission window ends its partner is
 * told (#3556, src/lib/affiliateWindowNoticeRule.ts); 0 turns the notice off.
 * Not part of the plan: it changes no commission, so it bumps no plan version
 * and queues no re-evaluation. An unchanged value writes nothing; a change is
 * audited with the old and new number.
 */
export async function saveWindowNoticeDays(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; windowNoticeDays: number; changed: boolean } | { ok: false }> {
  const days = parseWindowNoticeDays(raw);
  if (days === null) return { ok: false };
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { windowNoticeDays: true } });
      const before = current ? readWindowNoticeDays(current.windowNoticeDays) : null;
      if (before === days) return { ok: true as const, windowNoticeDays: days, changed: false };
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { windowNoticeDays: days } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, windowNoticeDays: days } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.window_notice.update', detail: JSON.stringify({ from: before, to: days }) },
      });
      return { ok: true as const, windowNoticeDays: days, changed: true };
    });
  } catch (e) {
    // Two first saves of one organisation: the loser hits the unique orgId.
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Turns the auto-approval of partner applications on or off (#4077). Audited;
 * an unchanged save writes nothing. Only a boolean is accepted.
 */
export async function saveAutoApprovePartners(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; autoApprovePartners: boolean; changed: boolean } | { ok: false }> {
  if (typeof raw !== 'boolean') return { ok: false };
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { autoApprovePartners: true } });
      const before = current?.autoApprovePartners ?? false;
      if (current && before === raw) return { ok: true as const, autoApprovePartners: raw, changed: false };
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { autoApprovePartners: raw } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, autoApprovePartners: raw } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.auto_approve.update', detail: JSON.stringify({ from: before, to: raw }) },
      });
      return { ok: true as const, autoApprovePartners: raw, changed: true };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Whether the tracked link hands its campaign tag on to the referral URL (#3735). Audited;
 * an unchanged save writes nothing. Only a boolean is accepted.
 */
export async function saveForwardCampaign(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; forwardCampaign: boolean; changed: boolean } | { ok: false }> {
  if (typeof raw !== 'boolean') return { ok: false };
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { forwardCampaign: true } });
      const before = current?.forwardCampaign ?? false;
      if (current && before === raw) return { ok: true as const, forwardCampaign: raw, changed: false };
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { forwardCampaign: raw } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, forwardCampaign: raw } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.forward_campaign.update', detail: JSON.stringify({ from: before, to: raw }) },
      });
      return { ok: true as const, forwardCampaign: raw, changed: true };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/**
 * Sets the transaction price list (#3843, src/lib/affiliatePriceListRule.ts);
 * null removes it. Not part of the plan: it prices payments entered from now on
 * and never re-evaluates a stored one, so no plan version moves. An unchanged
 * save writes nothing; a change is audited with the old and new list (prices of
 * the organisation's own product, not a person's data).
 */
export async function savePriceList(
  orgId: string,
  raw: unknown,
  actorId: string,
): Promise<{ ok: true; priceList: PriceList | null; changed: boolean } | { ok: false; issues: PriceListIssue[] }> {
  let next: PriceList | null = null;
  if (raw !== null) {
    const parsed = parsePriceList(raw);
    if (!parsed.ok) return parsed;
    next = parsed.priceList;
  }
  const value = next === null ? Prisma.DbNull : (next as unknown as Prisma.InputJsonValue);
  try {
    return await prisma.$transaction(async (tx) => {
      const current = await tx.affiliateProgramSettings.findUnique({ where: { orgId }, select: { priceList: true } });
      const before = readStoredPriceList(current?.priceList);
      if (canonicalPriceList(before) === canonicalPriceList(next)) return { ok: true as const, priceList: next, changed: false };
      if (current) await tx.affiliateProgramSettings.update({ where: { orgId }, data: { priceList: value } });
      else await tx.affiliateProgramSettings.create({ data: { orgId, priceList: value } });
      await tx.auditLog.create({
        data: { orgId, actorId, action: 'affiliate.price_list.update', detail: JSON.stringify({ from: before, to: next }) },
      });
      return { ok: true as const, priceList: next, changed: true };
    });
  } catch (e) {
    // Two first saves of one organisation: the loser hits the unique orgId.
    if (isUniqueViolation(e)) throw new AffiliateSettingsError('conflict');
    throw e;
  }
}

/** The organisation's price list, or null when none is configured. */
export async function priceListFor(orgId: string): Promise<PriceList | null> {
  const row = await prisma.affiliateProgramSettings.findUnique({ where: { orgId }, select: { priceList: true } });
  return readStoredPriceList(row?.priceList);
}

export async function programSettings(orgId: string) {
  const [settings, payments] = await Promise.all([
    prisma.affiliateProgramSettings.findUnique({
      where: { orgId },
      select: { plan: true, planVersion: true, planEffectiveAt: true, planResync: true, referralUrl: true, forwardCampaign: true, landing: true, contract: true, contractVersion: true, freeMonths: true, passiveAfterDays: true, windowNoticeDays: true, priceList: true, updatedAt: true },
    }),
    prisma.affiliatePayment.count({ where: { orgId } }),
  ]);
  const parsed = settings?.plan ? parseCommissionPlan(settings.plan) : null;
  return {
    plan: parsed?.ok ? parsed.plan : null,
    planVersion: settings?.planVersion ?? 0,
    planEffectiveAt: settings?.planEffectiveAt ?? null,
    planResync: parseResyncState(settings?.planResync),
    referralUrl: settings?.referralUrl ?? null,
    forwardCampaign: settings?.forwardCampaign ?? false,
    landing: readStoredLanding(settings?.landing),
    contract: settings?.contract ?? null,
    contractVersion: settings?.contractVersion ?? 0,
    customerStatus: storedCustomerStatusSettings(settings),
    windowNoticeDays: readWindowNoticeDays(settings?.windowNoticeDays),
    priceList: readStoredPriceList(settings?.priceList),
    currencyLocked: payments > 0,
    currencies: AFFILIATE_CURRENCIES,
  };
}
