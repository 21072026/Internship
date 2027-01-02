'use client';

import { useCallback, useEffect, useState } from 'react';
import { Quote, Check, X } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PageLoading } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { useToast } from '@/components/ui/Toast';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { loadJson } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

// The author's approval screen (#1098): the exact excerpt an admin wants to
// publish, approve or decline. Reached from the in-app notification; works
// for any signed-in role since any participant can author an evaluation.
export default function TestimonialApprovePage() {
  const t = useT();
  const toast = useToast();
  const [pending, setPending] = useState<{ id: string; publicExcerpt: string }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    void loadJson<{ pending?: { id: string; publicExcerpt: string }[] }>('/api/testimonials/approve').then((got) => {
      if (got.state === 'failed') setLoadFailed(true);
      else setPending(got.state === 'ok' ? got.data.pending ?? [] : []);
    });
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async ({ id, publicExcerpt }: { id: string; publicExcerpt: string }, approve: boolean) => {
    setBusy(id);
    try {
      const res = await sendRequest('/api/testimonials/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ evaluationId: id, approve, excerpt: publicExcerpt }),
      });
      if (res.ok) {
        setPending((prev) => (prev ?? []).filter((p) => p.id !== id));
        return;
      }
      const body = await res.json().catch(() => null);
      // Redrafted while this page was open: show the new wording to decide on.
      if (body?.code === 'excerpt_changed') load();
      toast(apiFailure(res, body, t, { codes: { excerpt_changed: t.testimonials.approveChanged } }), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.testimonials.approveTitle}</h1>
        <p className="text-gray-500 mt-1">{t.testimonials.approveSubtitle}</p>
      </div>
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <Quote className="h-5 w-5 text-blue-600" />
            <CardTitle>{t.testimonials.approvePending}</CardTitle>
          </div>
        </CardHeader>
        {loadFailed && <LoadErrorLine onRetry={load} />}
        {pending === null ? (
          !loadFailed && <PageLoading label={t.common.loading} />
        ) : pending.length === 0 ? (
          <p className="py-4 text-sm text-gray-500" data-testid="testimonial-approve-empty">{t.testimonials.approveEmpty}</p>
        ) : (
          <ul className="space-y-4">
            {pending.map((p) => (
              <li key={p.id} className="rounded-xl border border-gray-100 dark:border-gray-800 p-4" data-testid={`testimonial-approve-${p.id}`}>
                <blockquote className="text-sm text-gray-800 dark:text-gray-200 italic leading-relaxed">
                  “{p.publicExcerpt}”
                </blockquote>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" loading={busy === p.id} onClick={() => decide(p, true)} data-testid={`testimonial-approve-yes-${p.id}`}>
                    <Check className="h-4 w-4" />
                    {t.testimonials.approveYes}
                  </Button>
                  <Button size="sm" variant="outline" loading={busy === p.id} onClick={() => decide(p, false)} data-testid={`testimonial-approve-no-${p.id}`}>
                    <X className="h-4 w-4" />
                    {t.testimonials.approveNo}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
