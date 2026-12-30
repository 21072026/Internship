// The account-event envelope, as the CRM validates it (#2450, generic since
// #2914) — field for field docs/integrations/account-events.md § Envelope.
// Unknown keys are dropped (`strip`), so a sender adding a field never breaks
// the feed; a schema_version other than 1 is refused, so a CHANGED meaning
// never slips in. No field of the envelope is ever a marketing permission
// (#2577): a new account gets the machine NONE row and nothing else.
import { z } from 'zod';
import { parseCampaignTag } from '@/lib/affiliateCampaignTag';
import { PARTNER_CODE_MAX } from '@/lib/affiliateAttributionRule';
import { normalizePlanKey } from '@/lib/usageRule';
import { MAX_REF_LENGTH } from '@/lib/affiliateCommissionSync';
import { MAX_AMOUNT_MINOR } from '@/lib/affiliateCommissionRule';
import {
  ACCOUNT_ACQUISITION_SOURCES,
  ACCOUNT_EVENT_SCHEMA_VERSION,
  ACCOUNT_EVENT_TYPES,
  EVENT_ID_PATTERN,
  EXTERNAL_ID_MAX,
  normalizeExternalId,
} from '@/lib/accountEventRule';

const isoDate = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
const nullableIsoDate = isoDate.nullable().optional().transform((v) => v ?? null);
const shortText = (max: number) => z.string().trim().max(max).nullable().optional();

export const accountEventSchema = z
  .object({
    event_id: z
      .string()
      .regex(EVENT_ID_PATTERN, 'event_id: 1–64 characters of A–Z a–z 0–9 . _ : -')
      .transform((v) => v.toLowerCase()),
    schema_version: z.literal(ACCOUNT_EVENT_SCHEMA_VERSION),
    event_type: z.enum(ACCOUNT_EVENT_TYPES),
    occurred_at: isoDate,
    // Historic mode (docs/integrations/account-events.md § Historic mode): the
    // sender marks a replay of its own past. Optional and additive — an event
    // older than HISTORIC_EVENT_AGE_DAYS is historic without it.
    replay: z.boolean().nullable().optional(),
    external_id: z
      .string()
      .transform((v, ctx) => {
        const id = normalizeExternalId(v);
        if (id === null) {
          ctx.addIssue({
            code: 'custom',
            message: `external_id: 1–${EXTERNAL_ID_MAX} characters of printable ASCII after trimming`,
          });
          return z.NEVER;
        }
        return id;
      }),
    trial_started_at: nullableIsoDate,
    trial_ends_at: nullableIsoDate,
    // Accepted and validated, not stored: nothing reads a decision window yet.
    decision_ends_at: nullableIsoDate,
    acquisition_source: z.enum(ACCOUNT_ACQUISITION_SOURCES).nullable().optional(),
    referral_code: shortText(PARTNER_CODE_MAX),
    // The partner's campaign tag, as the redirect handed it over (#3735). The
    // visitor's address bar chose it, so a malformed one is dropped, never a refusal.
    campaign: z
      .unknown()
      .optional()
      .transform((v) => (typeof v === 'string' ? parseCampaignTag(v) : null)),
    // The account's plan in the source product (#2846): stored on the account as
    // `productPlan`, `free` feeds the free-quota upsell signal. Any key the
    // source uses is accepted; a malformed one is refused, never guessed at.
    plan: z
      .string()
      .nullable()
      .optional()
      .transform((v, ctx) => {
        if (v === null || v === undefined || v.trim() === '') return null;
        const key = normalizePlanKey(v);
        if (key === null) {
          ctx.addIssue({ code: 'custom', message: 'plan: 1–40 characters of A–Z a–z 0–9 . _ -' });
          return z.NEVER;
        }
        return key;
      }),
    contact: z
      .object({
        first_name: shortText(191),
        last_name: shortText(191),
        email: z.string().trim().email().max(191).nullable().optional(),
        company_name: shortText(191),
      })
      .nullable()
      .optional(),
    // A customer's payment (#3355), on `payment_received` only. `id` is the
    // billing side's payment reference (unique per organisation: a repeat writes
    // nothing); `received_at` defaults to `occurred_at`. The commission base
    // (#3553) is `amount_minor`, or `transaction_count` × `unit_price_minor`
    // (undiscounted gross price per transaction), or both when they agree —
    // integer minor units; the writer's resolvePaymentBase() decides.
    payment: z
      .object({
        id: z.string().trim().min(1).max(MAX_REF_LENGTH),
        // The invoice the payment settles (#4081). When given it IS the payment's
        // reference — the key of the unified data import (#4080), so an invoice sent
        // here and delivered again in a workbook is recorded once.
        invoice_no: z.string().trim().min(1).max(MAX_REF_LENGTH).nullable().optional(),
        amount_minor: z.number().int().positive().max(MAX_AMOUNT_MINOR).nullable().optional(),
        transaction_count: z.number().int().positive().max(MAX_AMOUNT_MINOR).nullable().optional(),
        unit_price_minor: z.number().int().nonnegative().max(MAX_AMOUNT_MINOR).nullable().optional(),
        currency: z.string().regex(/^[A-Z]{3}$/, 'payment.currency: an ISO 4217 code in capitals'),
        received_at: nullableIsoDate,
      })
      .nullable()
      .optional(),
    // Money the customer got back (#3475), on `payment_refunded` only. `payment_ref` is
    // the reference the payment was sent with (`payment.invoice_no`, else `payment.id`);
    // `id` the refund's own. Without `amount_minor` all that is left was refunded.
    refund: z
      .object({
        id: z.string().trim().min(1).max(MAX_REF_LENGTH),
        payment_ref: z.string().trim().min(1).max(MAX_REF_LENGTH),
        amount_minor: z.number().int().positive().max(MAX_AMOUNT_MINOR).nullable().optional(),
        currency: z.string().regex(/^[A-Z]{3}$/, 'refund.currency: an ISO 4217 code in capitals'),
        refunded_at: nullableIsoDate,
      })
      .nullable()
      .optional(),
  })
  .check(z.superRefine((event, ctx) => {
    if (event.event_type === 'payment_received' && !event.payment) {
      ctx.addIssue({ code: 'custom', path: ['payment'], message: 'payment: required on payment_received' });
    }
    if (event.event_type === 'payment_refunded' && !event.refund) {
      ctx.addIssue({ code: 'custom', path: ['refund'], message: 'refund: required on payment_refunded' });
    }
  }));

export type AccountEvent = z.output<typeof accountEventSchema>;
