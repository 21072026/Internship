'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { useT } from '@/i18n/client';
import { adminFailure } from '@/lib/adminFailure';
import { interpolate } from '@/lib/interpolate';
import { sendRequest } from '@/lib/sendRequest';
import { MAX_TAG_NAME_LENGTH, isValidTagName } from '@/lib/tags';
import { useOptions } from '@/lib/useOptions';

// The bulk route takes 200 people at a time.
const PART = 200;

/** Everyone the import created gets one tag, new or known, so the list can show exactly them later. */
export function TagImported({ ids }: { ids: string[] }) {
  const t = useT();
  const s = t.peopleImport;
  const known = useOptions<{ id: string; name: string }>('/api/tags', 'tags');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ id: string; name: string; n: number } | null>(null);

  const post = (url: string, body: unknown) =>
    sendRequest(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  async function apply() {
    setBusy(true);
    setError('');
    setDone(null);
    try {
      // An existing name answers with that tag.
      const made = await post('/api/tags', { name });
      const data = await made.json().catch(() => ({}));
      if (!made.ok || !data.tag) {
        setError(data.code === 'org_limit' ? t.tags.limitOrg : adminFailure(made, data, t));
        return;
      }
      let n = 0;
      for (let at = 0; at < ids.length; at += PART) {
        const res = await post('/api/admin/candidates/bulk', { action: 'addTag', tagId: data.tag.id, candidateIds: ids.slice(at, at + PART) });
        const got = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(adminFailure(res, got, t));
          break;
        }
        n += got.updated ?? 0;
      }
      if (n > 0) setDone({ id: data.tag.id, name: data.tag.name, n });
      setName('');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="mt-3 border-t border-gray-200 pt-3 dark:border-gray-700"
      data-testid="import-tag"
      onSubmit={(e) => {
        e.preventDefault();
        void apply();
      }}
    >
      <label htmlFor="import-tag-name" className="block text-sm text-gray-600 dark:text-gray-400">{s.tagHint}</label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          id="import-tag-name"
          data-testid="import-tag-name"
          list="import-tag-known"
          value={name}
          maxLength={MAX_TAG_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          className="min-h-11 w-56 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-base sm:text-sm dark:border-gray-700 dark:bg-gray-900"
        />
        <datalist id="import-tag-known">{known.items.map((tag) => <option key={tag.id} value={tag.name} />)}</datalist>
        <Button type="submit" size="sm" variant="outline" loading={busy} disabled={!isValidTagName(name)} data-testid="import-tag-add">
          {interpolate(s.tagAdd, { n: String(ids.length) })}
        </Button>
      </div>
      <p role="status" className="mt-2 text-sm text-gray-700 empty:hidden dark:text-gray-300">
        {done && (
          <>
            {interpolate(s.tagDone, { name: done.name, n: String(done.n) })}{' '}
            <Link href={`/admin/candidates?tags=${done.id}`} className="text-blue-600 hover:underline dark:text-blue-400" data-testid="import-tag-list">{s.tagList}</Link>
          </>
        )}
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
    </form>
  );
}
