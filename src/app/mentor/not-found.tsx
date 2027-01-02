import { ShellNotFound } from '@/components/ShellNotFound';

/** Inside the menu: a page this organization's product does not have, or a record that is gone. */
export default function NotFound() {
  return <ShellNotFound home="/mentor" />;
}
