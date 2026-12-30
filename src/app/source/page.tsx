'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmailInput } from '@/components/ui/EmailInput';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { SkeletonRows } from '@/components/ui/Skeleton';
import { RelativeTime } from '@/components/ui/RelativeTime';
import { SkillsField } from '@/components/ui/SkillsField';
import { useLocale, useT } from '@/i18n/client';
import { apiFailure, ShownError, shownMessage } from '@/lib/apiFailure';
import { loadJson } from '@/lib/loadJson';
import { fillTemplate } from '@/components/ui/fillTemplate';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';

interface Mentee {
  id: string;
  fullName: string;
  email: string;
  university: string | null;
  department: string | null;
  skills: string[];
  assigned: boolean;
  ended: boolean;
  mentor: string | null;
  createdAt: string;
}

export default function SourcePortal() {
  const t = useT();
  const locale = useLocale();
  const [mentees, setMentees] = useState<Mentee[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ fullName: '', email: '', university: '', department: '' });
  // A list, not a comma-joined string (@/lib/skills, #2314).
  const [skills, setSkills] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [loadFailed, setLoadFailed] = useState(false);
  // A login whose source was deleted keeps the account and loses the link:
  // the list answers 403, and so would every submission.
  const [closed, setClosed] = useState(false);

  const load = useCallback(async () => {
    const got = await loadJson<{ mentees?: Mentee[] }>('/api/source/mentees');
    if (got.state === 'ok') setMentees(got.data.mentees ?? []);
    setLoadFailed(got.state === 'failed');
    setClosed(got.state === 'closed');
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim() || !form.email.trim()) return;
    setSaving(true); setError(''); setOk('');
    try {
      const res = await fetch('/api/source/mentees', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, skills }),
      });
      const data = await res.json();
      if (!res.ok) throw new ShownError(apiFailure(res, data, t));
      setForm({ fullName: '', email: '', university: '', department: '' });
      setSkills([]);
      setOk(t.sourcePortal.added);
      await load();
    } catch (err) {
      setError(shownMessage(err, t.common.error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">{t.sourcePortal.title}</h1>
        <p className="text-gray-500 mt-1">{t.sourcePortal.subtitle}</p>
        <Link href="/source/outcomes" className="mt-2 inline-block text-sm font-medium text-blue-600 hover:underline" data-testid="source-outcomes-link">
          {t.sourceOutcomes.linkFromPortal} →
        </Link>
      </div>

      {closed ? (
        <Card className="max-w-2xl">
          <p className="text-sm text-gray-700" data-testid="source-not-linked">{t.sourcePortal.notLinked}</p>
        </Card>
      ) : (
      <>
      <Card className="mb-6 max-w-2xl">
        <CardHeader><CardTitle>{t.sourcePortal.addMentee}</CardTitle></CardHeader>
        {error && <div role="alert" className="mb-3 p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">{error}</div>}
        {ok && <div role="status" className="mb-3 p-3 bg-green-50 border border-green-200 rounded-lg text-green-700 text-sm">✓ {ok}</div>}
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label={t.sourcePortal.fullName} required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            <EmailInput label={t.sourcePortal.email} autoComplete="off" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <Input label={t.sourcePortal.university} value={form.university} onChange={(e) => setForm({ ...form, university: e.target.value })} />
            <Input label={t.sourcePortal.department} value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
          </div>
          <SkillsField label={t.sourcePortal.skills} hint={t.sourcePortal.skillsHint} value={skills} onChange={setSkills} />
          <p className="text-xs text-gray-500">{t.sourcePortal.consent}</p>
          <Button type="submit" loading={saving}>{t.sourcePortal.submit}</Button>
        </form>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t.sourcePortal.myMentees} ({mentees.length})</CardTitle></CardHeader>
        {loadFailed && <LoadErrorLine onRetry={() => void load()} testId="source-mentees-load-error" />}
        {loading ? (
          <SkeletonRows rows={5} />
        ) : mentees.length === 0 ? (
          !loadFailed && <p className="text-center py-10 text-gray-400">{t.sourcePortal.none}</p>
        ) : (
          <div className="divide-y divide-gray-50">
            {mentees.map((m) => (
              <div key={m.id} data-testid={`src-mentee-${m.id}`} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{m.fullName}</p>
                  <p className="text-xs text-gray-500 truncate">{m.email}{m.university ? ` · ${m.university}` : ''}</p>
                  <p className="text-xs text-gray-400">{fillTemplate(t.sourcePortal.submittedOn, { when: <RelativeTime date={m.createdAt} locale={locale} /> })}</p>
                </div>
                {m.assigned ? (
                  <Badge variant="success">{t.sourcePortal.assignedTo} {m.mentor}</Badge>
                ) : m.ended ? (
                  <Badge>{t.sourcePortal.ended}</Badge>
                ) : (
                  <Badge variant="warning">{t.sourcePortal.pending}</Badge>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
      </>
      )}
    </div>
  );
}
