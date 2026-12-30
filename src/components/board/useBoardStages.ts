'use client';

import { useMemo } from 'react';
import { boardColumnPaint } from '@/lib/boardColumnTone';
import { useResolvedStages } from '@/lib/pipelineStagesClient';

/** The stages a board draws, and what each column shows for its stage. */
export function useBoardStages() {
  const stages = useResolvedStages();
  const stageKeys = useMemo(() => [...stages].sort((a, b) => a.order - b.order).map((s) => s.key), [stages]);
  // What each stage means (#3660), for the column header's info icon.
  const descriptionOf = useMemo(() => {
    const byKey = new Map(stages.map((s) => [s.key, s.description ?? null]));
    return (key: string) => byKey.get(key) ?? null;
  }, [stages]);
  // A column wears its stage's own color when it has one (#3661), else the
  // positional tone — one rule, src/lib/boardColumnTone.ts.
  const paintFor = useMemo(() => {
    const colors = new Map(stages.map((s) => [s.key, s.color]));
    return (key: string) => boardColumnPaint(key, stageKeys, colors.get(key));
  }, [stages, stageKeys]);
  return { stages, descriptionOf, paintFor };
}
