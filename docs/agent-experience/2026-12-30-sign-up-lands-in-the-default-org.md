# Links that sign people up into the wrong organization

- `/auth/register` without an invitation always creates the account in the default
  organization. Every link to it that is shown to, or by, a member of another
  organization is a bug: ask `signUpDoorForHost()` or `memberReferralUrl()`.
- A test that pins an `href` proves nothing about the page behind it: the welcome
  page's `/apply` was asserted by a spec and answered 404. Request the target too.
- The same bug sat in a shared component (`JoinHint`) used by seven pages. After the
  second sighting of a wrong link, grep for the address itself, not for the page.
