import { I18nScope } from '@/i18n/scope';

// Ships this directory's dictionary namespaces to the browser (#2987).
export default function Layout({ children }: { children: React.ReactNode }) {
  return <I18nScope scope="join">{children}</I18nScope>;
}
