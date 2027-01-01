'use client';

import { useCallback, useEffect, useState } from 'react';
import { HelpCircle } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { loadJson, type LoadState } from '@/lib/loadJson';
import { LoadErrorLine } from '@/components/ui/LoadErrorCard';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Textarea } from '@/components/ui/Textarea';
import { useT } from '@/i18n/client';
import { useSave } from '@/lib/useSave';
import { recordChanged } from '@/lib/recordChange';

interface Q {
  id: string;
  question: string;
  answer: string | null;
}

// mode='ask' → mentee asks questions + reads answers.
// mode='answer' → mentor answers open questions.
// `readOnly` closes the compose form while keeping the history readable — what
// an archived mentorship needs (#1408): the mentee still reads what they asked
// and what their mentor answered, but a finished mentorship takes no new
// questions (the API agrees, see /api/questions).
export function QuestionsPanel({
  relationId,
  mode,
  readOnly = false,
}: {
  relationId: string;
  mode: 'ask' | 'answer';
  readOnly?: boolean;
}) {
  const t = useT();
  const sendSave = useSave();
  const [items, setItems] = useState<Q[]>([]);
  const [question, setQuestion] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const load = useCallback(async () => {
    const got = await loadJson<{ questions?: Q[] }>(`/api/questions?relationId=${relationId}`);
    if (got.state === 'ok') setItems(got.data.questions ?? []);
    setLoadState(got.state === 'failed' ? 'failed' : 'ready');
  }, [relationId]);
  useEffect(() => { load(); }, [load]);

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusy(true);
    try {
      const res = await sendSave('/api/questions', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ relationId, question }),
      });
      if (res.ok) { setQuestion(''); await load(); recordChanged(); }
    } finally {
      setBusy(false);
    }
  };

  const answer = async (id: string) => {
    const a = (drafts[id] ?? '').trim();
    if (!a) return;
    setBusy(true);
    try {
      const res = await sendSave(`/api/questions/${id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer: a }),
      });
      if (res.ok) { setDrafts((p) => ({ ...p, [id]: '' })); await load(); recordChanged(); }
    } finally {
      setBusy(false);
    }
  };

  const shown = mode === 'answer' ? items.filter((q) => !q.answer) : items;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><HelpCircle className="h-4 w-4 text-gray-400" />{mode === 'answer' ? t.portal.qa.titleAnswer : t.portal.qa.title}</CardTitle>
      </CardHeader>

      {mode === 'ask' && !readOnly && (
        <form onSubmit={ask} className="space-y-2 mb-4">
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={2}
            maxLength={2000}
            aria-label={t.portal.qa.placeholder}
            placeholder={t.portal.qa.placeholder}
            showCounter
          />
          <Button type="submit" size="sm" loading={busy} disabled={!question.trim()}>{t.portal.qa.ask}</Button>
        </form>
      )}

      {loadState === 'failed' && <LoadErrorLine onRetry={() => void load()} testId="questions-load-error" />}
      {shown.length === 0 ? (
        loadState === 'ready' && <p className="text-sm text-gray-400">{mode === 'answer' ? t.portal.qa.noneAnswer : t.portal.qa.none}</p>
      ) : (
        <div className="space-y-3">
          {shown.map((q) => (
            <div key={q.id} data-testid={`q-${q.id}`} className="rounded-lg border border-gray-100 p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm text-gray-900 flex-1">{q.question}</p>
                <Badge variant={q.answer ? 'success' : 'warning'}>{q.answer ? t.portal.qa.answered : t.portal.qa.open}</Badge>
              </div>
              {q.answer && <p className="text-sm text-gray-600 mt-2 pl-3 border-l-2 border-green-200 whitespace-pre-wrap">{q.answer}</p>}
              {mode === 'answer' && !readOnly && !q.answer && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <Textarea
                    value={drafts[q.id] ?? ''}
                    onChange={(e) => setDrafts((p) => ({ ...p, [q.id]: e.target.value }))}
                    rows={2}
                    maxLength={2000}
                    aria-label={t.portal.qa.answerPlaceholder}
                    placeholder={t.portal.qa.answerPlaceholder}
                    showCounter
                    className="flex-1 min-w-[200px]"
                  />
                  <Button size="sm" loading={busy} disabled={!(drafts[q.id] ?? '').trim()} onClick={() => answer(q.id)}>{t.portal.qa.answer}</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
