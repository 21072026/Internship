'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { useT } from '@/i18n/client';
import { Button } from '@/components/ui/Button';
import { NewMarketingLeadDialog } from '@/components/admin/NewMarketingLeadDialog';

// The sales rep's "New lead" (#2958): the admin form's dialog on the rep's own
// door, POST /api/sales/leads — the lead is always placed on the rep's own book.
// The pages behind it are server components, so a created lead refreshes them.
// `?new=lead` opens it too, as on /admin/companies: an empty list and the
// first-run checklist link to the form instead of naming a button to look for.
export function NewSalesLeadButton() {
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const asked = params.get('new') === 'lead';
  const [open, setOpen] = useState(asked);
  useEffect(() => {
    if (asked) setOpen(true);
  }, [asked]);
  // The parameter goes with the dialog, or a reload would open it again.
  const close = () => {
    setOpen(false);
    if (!asked) return;
    const rest = new URLSearchParams(params);
    rest.delete('new');
    router.replace(rest.size ? `${pathname}?${rest}` : pathname, { scroll: false });
  };
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)} data-testid="new-lead-button">
        <UserPlus className="h-4 w-4" aria-hidden="true" />
        {t.sales.newLead.button}
      </Button>
      {open && (
        <NewMarketingLeadDialog surface="sales" onClose={close} onCreated={() => router.refresh()} />
      )}
    </>
  );
}
