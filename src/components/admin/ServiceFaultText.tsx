'use client';

import { useT } from '@/i18n/client';
import { serviceFault } from '@/lib/serviceFaultRule';

/** What an outside service answered: what it means first, its own words after it. */
export function ServiceFaultText({ raw, status, testId }: { raw?: string | null; status?: number | null; testId?: string }) {
  const t = useT();
  const fault = serviceFault(raw, status);
  return (
    <>
      {fault && <span className="block" data-testid="service-fault" data-fault={fault}>{t.integrations.faults[fault]}</span>}
      {raw && <span className="block break-all font-mono text-[11px] opacity-80" data-testid={testId}>{raw}</span>}
    </>
  );
}
