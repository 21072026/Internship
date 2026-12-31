'use client';

import { createContext, useContext, useMemo } from 'react';
import { defaultPipelineStages, stageLabel, onPathKeys, type ResolvedStage } from '@/lib/pipeline';
import { localizeResolvedStageLabels } from '@/lib/programTemplates';
import { useLocale } from '@/i18n/client';

// Client access to the viewer's tenant pipeline stages (#747, Slice B). The
// server layout resolves the org's CUSTOM stages (or null when it uses the
// built-in defaults) and provides them here; client components read them via the
// hooks below. When null, we compute the canonical defaults in the *client*
// locale, so default-stage labels stay localized while custom labels (a single
// tenant-set string) render as-is. A tenant that customized only SOME stages
// gets the same treatment per row: the ones it never renamed are localized
// here, the ones it did are rendered verbatim (#2268).

const Ctx = createContext<ResolvedStage[] | null>(null);

export function PipelineStagesProvider({
  stages,
  children,
}: {
  stages: ResolvedStage[] | null;
  children: React.ReactNode;
}) {
  return <Ctx.Provider value={stages}>{children}</Ctx.Provider>;
}

// The viewer's resolved stages (custom if set, else localized defaults).
export function useResolvedStages(): ResolvedStage[] {
  const locale = useLocale();
  const ctx = useContext(Ctx);
  return useMemo(
    () => (ctx && ctx.length > 0 ? localizeResolvedStageLabels(ctx, locale) : defaultPipelineStages(locale)),
    [ctx, locale],
  );
}

// A label(key) resolver bound to the viewer's stages + locale.
export function useStageLabel(): (key: string) => string {
  const locale = useLocale();
  const stages = useResolvedStages();
  return (key: string) => stageLabel(stages, key, locale);
}

/**
 * Options of a stage picker, with the stored key added when its stage was
 * removed (#4845). A select without it shows its first option, "all stages" say,
 * for a value that means nobody.
 */
export function withStoredStage<O extends { value: string; label: string }>(options: O[], stored: string, removedLabel: string): { value: string; label: string }[] {
  if (!stored || options.some((o) => o.value === stored)) return options;
  return [...options, { value: stored, label: `${removedLabel}: ${stored}` }];
}

export { onPathKeys, type ResolvedStage };
