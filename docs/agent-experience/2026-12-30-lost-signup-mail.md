# "We sent you a link" needs a way on

- A screen that ends in "check your inbox" shows the address, a resend and a way back to the form:
  `MailSentNote` (`src/components/MailSentNote.tsx`). Its wording never says whether an account exists.
- An endpoint that answers the same for every address can hide that it does NOTHING. The employer
  sign-up said "we have sent a link" on every repeat and sent none; check the mail log, not the answer.
- A long form replaced by a short answer leaves a phone looking at the footer. Use `OutcomePanel`
  (focus on mount) for the answer; `toBeInViewport()` catches it, `toBeVisible()` does not.
