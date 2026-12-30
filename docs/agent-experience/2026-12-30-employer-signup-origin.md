# 2026-12-30: the employer sign-up record

- A public form that asks for consent must store when and which text version. The employer
  sign-up asked and stored neither; look for this in any new public route.
- `CompanyInquiry` is the record of where a company came from. Writing one closed row beats new
  columns on `Company`: retention, erasure, the company page and the go-live metric already read it.
- A new kind of data on a form needs its sentence in the privacy notice and a new
  `PRIVACY_POLICY_VERSION` in the same change.
- `rev` in this container loops forever on some UTF-8 lines. Use Python to cut the end of a line.
- An account opened by somebody else had no `consentAt`, and `getRetentionReview()` skips a null
  one. Consent is asked with the first password (`consentDueFor()`), not at `/apply`: the
  orphan-applicant sweep depends on `consentAt: null` for a person who never came back.
