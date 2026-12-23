# 2026-12-22: acquisition, second pass (#4213, #4214)

- **Check what a conversion leaves behind, not only that it succeeds.** The enquiry became a
  lead with the right owner and source, and every test was green, yet the message was
  readable only on an admin list the sales owner may not open.
- **Prefer a read through the existing link over a copy.** `CompanyInquiry.convertedCompanyId`
  was enough: no schema change, older leads are covered, and deleting the enquiry removes the text.
- A rule file that imports `node:crypto` cannot be used from a client component. Move the pure
  part to its own file and re-export it, so existing importers stay as they are.
- `next build` and `next lint` side by side take over 10 minutes in the container; run them one after the other.
- After pages were removed on `main`, `tsc` reports errors only under `.next/types`: delete `.next`, the source is fine.

## 2026-12-23: a look at the live marketing site (#4235)

- **Read the version in the footer before you review a live site.** A public marketing host can be
  a deployment this repository's workflows do not touch, and then it shows an older build. Review
  the preview host for the current code, and report the old build as its own finding.
- A 404 page without our design on a live host comes from the proxy in front of it, not from the app.
- Overlays only cover what someone overrode: in German, a base string that says "du" shows on a
  page that otherwise says "Sie". Search the rendered text, imperatives included.
