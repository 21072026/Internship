// Version of the privacy notice / data-processing terms shown at registration.
// Bump this (date-based) whenever the notice materially changes so that the
// accepted version is recorded per user (GDPR Art. 7 demonstrability) and — in a
// later slice — users can be asked to re-consent. Keep in sync with the
// `privacy.lastUpdated` copy in the dictionaries.
// 2026-08-24: names tawk.to as a recipient of the visitor's IP and chat content
// on the public home page, after marketing-cookie opt-in (#1177).
// 2026-08-25: names the controller and a real contact address instead of saying
// the operator would supply them before production use (#1396). Nothing about
// the processing changed, so no existing consent is invalidated — there is no
// version comparison anywhere that could wall a signed-in user (the renew flow
// is driven by retention mail, not by this constant). New registrations simply
// record that they accepted the notice that actually names a controller.
// 2026-09-29: a section on the company enquiry / demo request forms (#2569) —
// which fields are stored, the campaign parameters and referrer (origin and
// path only), the host, no IP, that the product-news box is only a request
// until confirmed, and how long it is kept. The enquiry row stamps this version
// as `consentTextVersion`, so the text it names must describe what it stores.
// 2026-09-29.2: the same section describes the double opt-in (#2577) — the one
// confirmation mail, the one-day hash of the address that caps it, what a
// confirmation records (two times, wording version and language, no IP) and
// the withdrawal link. A second version on the same day, suffixed rather than
// post-dated: nothing parses this as a date, it is only stamped and shown.
// 2026-10-06: the purposes section names BCC-to-CRM (#2809) — a staff e-mail
// copied to the org's CRM address is logged with date, subject and recipient
// address only, never its content or attachments.
// 2026-10-07: the same sentence covers a customer reply that staff FORWARD to
// that address (#2815) — logged with its date, subject and sender address.
// 2026-10-29: the retention section says what deleting an account reaches —
// every text the person wrote or that belongs to them — and that a name quoted
// in another user's own notes is outside it and reviewed on request (#2098).
// #1406: separate interest list, double opt-in, withdrawal and bounded retention.
// 2026-12-30: the enquiry section says the employer sign-up form keeps the same
// origin record (campaign, referrer, host) and the accepted version.
// 2026-12-31: the same sentence covers a programme's own sign-up.
// 2026-12-31.2: the AI section names every kind of text that can reach the
// provider, and which consent each needs; it had stopped at the first features.
// 2026-12-31.3: the enquiry section names the page of ours the visit started on.
// 2026-12-31.4: the company enquiry form sends one automatic receipt.
export const PRIVACY_POLICY_VERSION = '2026-12-31.4';

// Version of the product-news opt-in WORDING on the marketing demo form
// (`companyInquiry.marketingOptIn` in the dictionaries, #2569). Separate from
// the privacy version: that one is the notice, this one is the sentence the
// person ticked. Bump it whenever that sentence changes in any language.
// 2026-09-29.2: the sentence says a confirmation link is mailed first (#2577).
export const MARKETING_OPT_IN_TEXT_VERSION = '2026-09-29.2';
