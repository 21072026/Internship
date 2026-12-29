import { I18nScope } from '@/i18n/scope';

// Adds what this page needs beyond the section's own dictionary part, so the
// list page does not carry it: SPLIT_SECTIONS in scripts/i18n-scopes.mjs.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <I18nScope scope="admin/affiliates/applications">{children}</I18nScope>;
}
