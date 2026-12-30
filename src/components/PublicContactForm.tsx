'use client';

import { useState } from 'react';
import { Mail, Send, Check } from 'lucide-react';
import { OutcomePanel } from '@/components/ui/OutcomePanel';
import { Textarea } from '@/components/ui/Textarea';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { useT } from '@/i18n/client';
import { apiFailure } from '@/lib/apiFailure';
import { sendRequest } from '@/lib/sendRequest';
import { useFormTimer } from '@/lib/useFormTimer';

// Public contact form on a shared profile. Anti-spam is server-side (honeypot +
// min-time + rate limit); here we just capture the honeypot and render time.
export function PublicContactForm({ userId }: { userId: string }) {
  const t = useT();
  const c = t.publicContact;
  const timer = useFormTimer();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // honeypot
  const [error, setError] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('sending');
    setError('');
    try {
      const res = await sendRequest(`/api/public-contact/${userId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, message, website, elapsedMs: timer.elapsedMs() }),
      });
      if (!res.ok) {
        // Too many messages and no connection each say so; the rest is "try again later".
        setError(apiFailure(res, await res.json().catch(() => null), t, { fallback: c.error }));
        return setStatus('error');
      }
      setStatus('sent');
      setName(''); setEmail(''); setMessage('');
    } catch {
      setError(c.error);
      setStatus('error');
    }
  };

  if (status === 'sent') {
    return (
      <OutcomePanel testid="public-contact-sent" className="mt-4 rounded-xl border border-green-200 dark:border-green-900/50 bg-green-50 dark:bg-green-900/20 p-4 text-sm text-green-800 dark:text-green-200 flex items-center gap-2">
        <Check className="h-4 w-4" /> {c.sent}
      </OutcomePanel>
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3">
      <p className="text-sm font-medium text-gray-800 dark:text-gray-200 flex items-center gap-2">
        <Mail className="h-4 w-4 text-gray-400" /> {c.title}
      </p>
      {/* Honeypot: visually hidden, off-tab; real users never fill it. */}
      <input
        type="text" name="website" tabIndex={-1} autoComplete="off"
        value={website} onChange={(e) => setWebsite(e.target.value)}
        className="hidden" aria-hidden="true"
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <input
          required value={name} onChange={(e) => setName(e.target.value)} aria-label={c.name} autoComplete="name" placeholder={c.name}
          className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
        />
        <input
          required type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label={c.email} autoComplete="email" placeholder={c.email}
          className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm"
        />
      </div>
      <Textarea
        required value={message} onChange={(e) => setMessage(e.target.value)} aria-label={c.message} placeholder={c.message} rows={4}
        maxLength={TEXT_LIMITS.publicContactMessage} showCounter
      />
      {status === 'error' && <p role="alert" className="text-xs text-red-600">{error}</p>}
      <button
        type="submit" disabled={status === 'sending'}
        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
      >
        <Send className="h-4 w-4" /> {c.send}
      </button>
      <p className="text-xs text-gray-400">{c.notice}</p>
    </form>
  );
}
