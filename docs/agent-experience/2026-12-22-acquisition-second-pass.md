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
