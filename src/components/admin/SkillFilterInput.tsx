'use client';

import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { skillKey } from '@/lib/skills';
import { useT } from '@/i18n/client';

/**
 * The skill filter of the candidate list: the organisation's own skills are
 * offered for the word being typed. Several are separated by a comma, and free
 * text still filters.
 */
export function SkillFilterInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  const [names, setNames] = useState<string[]>([]);
  const at = value.lastIndexOf(',') + 1;
  const before = value.slice(0, at).trim();
  const typed = value.slice(at).trim();

  useEffect(() => {
    if (!typed) {
      setNames([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/skills/suggest?q=${encodeURIComponent(typed)}`, { signal: controller.signal });
        if (!res.ok) return;
        const { suggestions } = (await res.json()) as { suggestions?: { label: string }[] };
        setNames((suggestions ?? []).map((s) => s.label));
      } catch {
        /* aborted or offline: the field filters without suggestions */
      }
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [typed]);

  const chosen = new Set(before.split(',').map(skillKey));
  return (
    <>
      <Input
        data-testid="candidates-skill-filter"
        aria-label={t.candidates.skillsPlaceholder}
        placeholder={t.candidates.skillsPlaceholder}
        list="candidates-skill-names"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id="candidates-skill-names">
        {names.filter((name) => !chosen.has(skillKey(name))).map((name) => (
          <option key={name} value={before ? `${before} ${name}` : name} />
        ))}
      </datalist>
    </>
  );
}
