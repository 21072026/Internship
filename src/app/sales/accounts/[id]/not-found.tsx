import { MissingRecord } from '@/components/MissingRecord';

/** Inside the sales shell, and still a real 404. */
export default function RecordNotFound() {
  return <MissingRecord backHref="/sales/accounts" />;
}
