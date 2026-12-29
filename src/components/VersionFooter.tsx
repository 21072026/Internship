'use client';

import { useEffect, useState } from 'react';
import { PublicClientLink as Link } from '@/components/landing/PublicClientLink';
import { useT } from '@/i18n/client';
import { useVertical } from '@/lib/verticalClient';
import { DEFAULT_VERTICAL } from '@/lib/verticals';

const LAST_SEEN_KEY = 'lastSeenReleaseVersion';

// Small sidebar footer: app version + a link to /release-notes. Shows a dot
// when the current version hasn't been seen yet (per-browser, localStorage);
// visiting the page (or this footer once) marks it seen.
export function VersionFooter({ version }: { version: string }) {
  const t = useT();
  // The release feed 404s outside the default product (#2544), so there the
  // version is a fact, not a link to someone else's changelog.
  const linksReleaseFeed = useVertical() === DEFAULT_VERTICAL;
  const [isNew, setIsNew] = useState(false);

  useEffect(() => {
    try {
      const lastSeen = localStorage.getItem(LAST_SEEN_KEY);
      if (lastSeen !== version) setIsNew(true);
    } catch { /* ignore */ }
  }, [version]);

  const markSeen = () => {
    try { localStorage.setItem(LAST_SEEN_KEY, version); } catch { /* ignore */ }
    setIsNew(false);
  };

  if (!linksReleaseFeed) {
    return <span className="text-xs text-gray-600 dark:text-gray-400">v{version}</span>;
  }

  return (
    <Link
      href="/release-notes"
      onClick={markSeen}
      className="relative inline-flex items-center gap-1 text-xs text-gray-600 hover:text-blue-600 dark:text-gray-400 dark:hover:text-blue-400 transition-colors"
      title={t.releaseNotes.title}
    >
      v{version}
      {isNew && <span className="h-1.5 w-1.5 rounded-full bg-blue-500" aria-label={t.releaseNotes.title} />}
    </Link>
  );
}
