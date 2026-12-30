import { I18nScope } from '@/i18n/scope';

// Ships this section's dictionary namespaces to the browser (#3599, src/i18n/scope.tsx).
export default function Layout({ children }: { children: React.ReactNode }) {
  return <I18nScope scope="admin/import">{children}</I18nScope>;
}
