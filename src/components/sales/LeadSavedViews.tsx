'use client';

import { useRouter } from 'next/navigation';
import { SavedViews } from '@/components/SavedViews';

/**
 * Named views of the lead list. The list lives in its address, so a view is that
 * address' parameters; the page checks each one again when the view is opened.
 */
export function LeadSavedViews({ href }: { href: string }) {
  const router = useRouter();
  const [path, query] = href.split('?');
  return (
    <div className="mb-3">
      <SavedViews
        storageKey="sales-lead-views"
        surface="leads"
        current={Object.fromEntries(new URLSearchParams(query))}
        onApply={(filters) => {
          const params = new URLSearchParams(filters).toString();
          router.push(params ? `${path}?${params}` : path);
        }}
      />
    </div>
  );
}
