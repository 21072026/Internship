# 2026-12-30: the first day of a referral partner

- A SOURCE login is not an invitation: an admin creates it on `/admin/sources` (set-password mail). A walk script has to create the user, not a token.
- A route that only calls `logActivity()` tells nobody. When walking a flow, follow the record to the person who has to act on it next.
