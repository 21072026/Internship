# The programme's sign-up link: /join/<organization slug>

An organization can hand out **one link** that anybody may use to create an own
account in it, as a participant (MENTEE). Before it, a new organization could only
invite people one by one, upload a list, or give out a single mentor's `/apply` link.
`/auth/register` without an invitation always lands in the default organization.

- **Off by default.** An admin with `org.settings.write` opens it on the card at the
  top of `/admin/invite` (setting `joinLink`, per organization). Everybody who may
  invite sees the link while it is open. The card also makes a QR code.
- **Approval.** The existing setting `selfRegistration` applies: `auto` lets a person in
  after they confirm their e-mail address, `manual` parks the account under
  `/admin/users`. The card has the same switch.
- **One rule.** `openJoinLink()` (`src/lib/joinLink.ts`) decides for the page, the
  password-policy lookup and `POST /api/register` (`join`). It answers `null` for an
  unknown slug, a closed link, an archived organization, one of the other product, one
  that enforces SSO, and one whose eligibility rules refuse an empty profile. The page
  is the same 404 for all of them; the admin's card names the last two.
- **The default organization has none**: its door is `/auth/register`.
- **Mail.** Nothing new is sent. The person gets the verification mail every open
  sign-up gets, in the organization's brand; its admins get the existing notification.
- **Rate limit.** 60 sign-ups per 15 minutes and address, in a bucket of its own,
  because a class signs up from one school network. Asking for the confirmation mail
  again has 30 per network and 5 per e-mail address for the same reason.
- An invitation token always wins over a `join` value in the same request.

## The mentor application link: /join/<slug>/mentor

The same idea for people who want to become a mentor, for an organization without a
domain of its own. It is `/apply-as-mentor` with the organization taken from the
link: its questions, its skill names, its admins decide on `/admin/mentor-applications`.

- **Off by default** (setting `mentorLink`), opened on the card at the top of that page.
- `openMentorLink()` answers for the page and its share card, `mentorProgramme()` for the
  application, its questions and the skill suggestions, all from `join=<slug>`. Single
  sign-on and eligibility rules do not shut it, because it opens no account.
- One waiting application per address **and organization**.

## Personal referral links (#51)

`/auth/register?ref=<code>` signs up into the default organization. A member of any
other organization therefore shares `/join/<slug>?ref=<code>` (`memberReferralUrl()`),
and sees no "Invite your circle" card while the link is closed. An old
`/auth/register?ref=` link of such a member is sent on by `referralDetour()`. A
referrer is credited only for a person who lands in the referrer's own organization.

## On a tenant's own domain (#52)

On an organization's verified domain, `signUpDoorForHost()` names the way in for the
welcome page's button, the sign-in page and `/auth/register`: `/join/<slug>` while the
link is open, no button and the closed-link page while it is not. An invitation link
(`?token=`) works there as everywhere. Our own hosts keep `/auth/register`.

The mentor application (`/apply-as-mentor`) on that domain is filed in the same
organization, with its questions, and its admins decide (`programmeForHost()`). It
needs no switch, because nothing happens before an approval.

## On a public record

The "create an account" link under a public project, role, mentor profile or a full
mentor's application page leads into the record's organization (`signUpDoorForOrg()`,
used by `JoinHint`). Where that takes people by invitation only, the hint says so.
