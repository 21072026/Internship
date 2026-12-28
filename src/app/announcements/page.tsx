'use client';

import { useCallback, useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ImageLightbox, useImageLightbox } from '@/components/ui/ImageLightbox';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { useT } from '@/i18n/client';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { useLatestRequest } from '@/lib/useLatestRequest';

interface AnnouncementItem {
  id: string;
  // Already resolved into this reader's language by the API (#1163) — the
  // per-locale bodies never travel to the browser.
  text: string;
  /** Language of `text` when known or confidently detected (#3283). */
  lang?: string | null;
  // True when the announcement was written in other languages but not this
  // reader's, so what they are looking at is a fallback.
  languageFallback?: boolean;
  link: string | null;
  imageUrl: string | null;
  /** The author's description (#3388); null = decorative. */
  imageAlt?: string | null;
  createdAt: string;
}

const PAGE_SIZE = 10;

export default function AnnouncementsPage() {
  const t = useT();
  const lightbox = useImageLightbox();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const beginRequest = useLatestRequest();
  const load = useCallback(async () => {
    const isLatest = beginRequest();
    setLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/announcements?page=${page}&pageSize=${PAGE_SIZE}`);
      if (!res.ok) throw new Error('failed');
      const data = await res.json();
      if (!isLatest()) return;
      setItems(data.announcements ?? []);
      setTotal(data.total ?? 0);
    } catch {
      if (!isLatest()) return;
      setError(true);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [page, beginRequest]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.announcementFeed.pageTitle}</h1>
        <p className="text-gray-500 mt-1">{t.announcementFeed.pageSubtitle}</p>
      </div>

      <Card padding="none">
        {loading ? (
          <div className="p-6">
            <SkeletonRows rows={5} />
          </div>
        ) : error ? (
          <p className="text-sm text-red-500 text-center py-10">{t.announcementFeed.loadError}</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-gray-400 text-center py-10">{t.announcementFeed.none}</p>
        ) : (
          <div data-testid="announcements-full-list">
            {items.map((a) => (
              <div key={a.id} className="px-4 py-4 border-b border-gray-50 dark:border-gray-800 last:border-0">
                <p lang={a.lang ?? undefined} className="text-sm text-gray-900 dark:text-gray-100 whitespace-pre-wrap">{a.text}</p>
                {/* Saying so beats silently presenting a foreign-language
                    message as though it had been written for this reader. The
                    dashboard card stays clean — it is a two-line digest, and
                    the full text is one click away, here. */}
                {a.languageFallback && (
                  <p data-testid="announcement-language-fallback" className="mt-1 text-xs text-amber-600 dark:text-amber-500">
                    {t.announcements.languageFallbackNotice}
                  </p>
                )}
                {a.imageUrl && (
                  <button
                    type="button"
                    onClick={() => lightbox.open([{ src: a.imageUrl!, alt: a.imageAlt ?? undefined }])}
                    aria-label={a.imageAlt ? t.imageViewer.view.replace('{name}', a.imageAlt) : t.imageViewer.viewImage}
                    className="mt-2 block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={a.imageUrl}
                      alt={a.imageAlt ?? ''}
                      data-testid="announcement-image"
                      className="max-h-96 w-auto max-w-full rounded-lg border border-gray-200 dark:border-gray-700 object-contain"
                    />
                  </button>
                )}
                {a.link && (
                  <a href={a.link} target={a.link.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline block mt-1">
                    {a.link}
                  </a>
                )}
                <p className="text-xs text-gray-400 mt-2"><RelativeTime date={a.createdAt} /></p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {!loading && !error && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 mt-6">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            {t.common.prev}
          </Button>
          <span className="text-sm text-gray-500">{page} / {totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            {t.common.next}
          </Button>
        </div>
      )}
      <ImageLightbox {...lightbox.lightboxProps} />
    </div>
  );
}
