# 2026-12-31 · Search targets and self-deletion (#4837)

- A link built by role alone (`role === 'MENTOR' ? /admin/mentors/…`) opens a closed page in a vertical
  without the module. Ask `personHref()` with the capabilities and fall back when it answers null.
- The public `/delete-account` page and the privacy policy promise deletion at any time, so a guard on
  `DELETE /api/account` may warn and ask again, but must not refuse for good.
