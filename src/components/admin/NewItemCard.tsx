'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Plus, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { useT } from '@/i18n/client';

/**
 * Whether the "new …" form above a list is open. The list is what people come
 * back for, so the form waits behind a button; while there is nothing to list
 * yet (`empty`, known only once the list is read) it is the page, and open. It then
 * stays open after the first entry, so a second one can follow, and can be closed.
 */
export function useNewItem(empty: boolean) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const [wasEmpty, setWasEmpty] = useState(empty);
  if (empty && !wasEmpty) setWasEmpty(true);
  return { open: choice ?? wasEmpty, byHand: choice === true, closable: choice === true || !empty, setOpen: setChoice };
}

export function NewItemCard({
  item,
  title,
  description,
  className = '',
  name = 'new-item',
  plain = false,
  quiet = plain,
  icon: Icon = Plus,
  children,
}: {
  item: ReturnType<typeof useNewItem>;
  title: string;
  description?: string;
  className?: string;
  /** Test id prefix, for a page with more than one of these. */
  name?: string;
  /** Inside a card that is already there: the form without a card of its own. */
  plain?: boolean;
  /** An outlined button: not the page's main action. */
  quiet?: boolean;
  icon?: LucideIcon;
  children: ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const { open, byHand, closable, setOpen } = item;
  // Asked for: the first field takes the focus. A form that opened by itself leaves it alone.
  useEffect(() => {
    if (byHand) ref.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([type="file"]), textarea, select')?.focus();
  }, [byHand]);

  if (!open) {
    return (
      <Button type="button" size={plain ? 'sm' : undefined} variant={quiet ? 'outline' : undefined} className={className} onClick={() => setOpen(true)} data-testid={`${name}-open`}>
        <Icon className="h-4 w-4" aria-hidden /> {title}
      </Button>
    );
  }
  const cancel = closable && (
    <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)} data-testid={`${name}-cancel`}>{t.common.cancel}</Button>
  );
  if (plain) {
    return (
      <div ref={ref} className={className} data-testid={`${name}-form`}>
        {closable && (
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</h3>
            {cancel}
          </div>
        )}
        {children}
      </div>
    );
  }
  return (
    <div ref={ref} className={className} data-testid={`${name}-form`}>
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-2">
            <CardTitle>{title}</CardTitle>
            {cancel}
          </div>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children}
      </Card>
    </div>
  );
}
