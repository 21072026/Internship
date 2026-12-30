'use client';

import Link from 'next/link';
import { ArrowRight, Check, Clock, Compass, Trophy } from 'lucide-react';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { pipelineGuidance, onPathKeys, outcomeStageKeysFrom } from '@/lib/pipeline';
import { OUTCOME_ACTIONS, isCelebratory, outcomeForStage } from '@/lib/outcomeComms';
import { useResolvedStages, useStageLabel } from '@/lib/pipelineStagesClient';
import { useT, useLocale } from '@/i18n/client';
import { startOfUtcDay } from '@/lib/calendarDay';
import { formatDate } from '@/lib/relativeTime';
import { useNumberFormat } from '@/lib/useNumberFormat';

// Key achievement stages that warrant a milestone banner
// (EPIC: achievements / milestone recognition, roadmap #370): the internship
// milestones on the default path, plus the tenant's own OUTCOME stages (#1884 —
// read from the #1882 rule, not the two default keys a renamed pipeline does
// not have) and any tenant stage flagged terminal (handled below).
const MILESTONE_STAGES = new Set([
  'INTERNSHIP_STARTING_300',
  'INTERNSHIP_IN_PROGRESS_450',
  'INTERNSHIP_COMPLETED_490',
]);

export function JourneyTracker({
  status,
  daysInStage,
  stageDeadline,
  summary = false,
}: {
  status: string;
  /** The dashboard's short form (#4145): where I am and what comes next; the full stage list is one link away on /portal/journey. */
  summary?: boolean;
  /**
   * The stage clock (#1724), mentee side. Deliberately a different feature
   * from the mentor board's chip even though the number is the same one: a
   * mentee is told how long they have been here and what comes next, and is
   * NEVER shown a breach state. A red "overdue" badge about your own
   * application is a support ticket, not a feature — so there is no tone
   * classification here at all, and a deadline that has already passed is
   * simply not mentioned.
   */
  daysInStage?: number | null;
  stageDeadline?: string | null;
}) {
  const t = useT();
  const nf = useNumberFormat();
  const locale = useLocale();
  const stages = useResolvedStages();
  const label = useStageLabel();
  // The happy-path milestones (excludes off-path); derived from the tenant's
  // resolved stages so custom pipelines render correctly (defaults unchanged).
  const PATH = onPathKeys(stages);
  const offPath = stages.find((s) => s.key === status)?.isOffPath ?? false;
  const idx = PATH.indexOf(status);
  const pct = idx >= 0 ? Math.round(((idx + 1) / PATH.length) * 100) : 0;
  const next = idx >= 0 && idx < PATH.length - 1 ? PATH[idx + 1] : null;
  const guidance = !offPath ? pipelineGuidance(status, locale) : null;
  // The end of the road used to render as a bare amber label — the stage
  // changed and nothing was said, which is the one place the product's "no
  // black hole" promise broke (#830). An outcome now says where the person
  // stands and what they can do about it, and finding a place elsewhere reads
  // as the success it is rather than as a rejection.
  const outcome = outcomeForStage(status, { isOffPath: offPath });
  const outcomeText = outcome ? t.portal.journeyOutcome[outcome] : null;
  // Milestone: a canonical milestone key, or any tenant stage marked terminal.
  // Dropped/off-path stages are terminal too, which put a "🎉 Milestone
  // reached!" banner directly above a rejection — the trophy only belongs over
  // an outcome that is actually good news (#830).
  const isMilestone =
    (MILESTONE_STAGES.has(status) ||
      outcomeStageKeysFrom(stages).finished.includes(status) ||
      (stages.find((s) => s.key === status)?.isTerminal ?? false)) &&
    (!outcome || isCelebratory(outcome));

  return (
    <Card data-testid="journey-tracker">
      <CardHeader><CardTitle>{t.portal.journey.title}</CardTitle></CardHeader>

      {/* Milestone achievement banner for key stages */}
      {isMilestone && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-yellow-200 dark:border-yellow-700 bg-yellow-50 dark:bg-yellow-950/30 px-3 py-2.5">
          <Trophy className="h-4 w-4 text-yellow-600 dark:text-yellow-400 flex-shrink-0" />
          <div>
            <p className="text-xs font-semibold text-yellow-800 dark:text-yellow-200">{t.portal.journey.milestoneReached}</p>
            <p className="text-sm text-yellow-900 dark:text-yellow-100 mt-0.5">{label(status)}</p>
          </div>
        </div>
      )}

      {offPath ? (
        <div data-testid="journey-outcome">
          <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            {label(status)}
          </div>
          {outcomeText && outcome && (
            <>
              <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">{outcomeText.title}</p>
              <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{outcomeText.body}</p>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                {t.portal.journeyOutcome.whatYouCanDo}
              </p>
              <ul className="mt-1 space-y-1">
                {OUTCOME_ACTIONS[outcome].map((a) => (
                  <li key={a.key}>
                    <Link
                      href={a.href}
                      className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 hover:underline dark:text-blue-400"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                      {(t.portal.journeyOutcome.actions as Record<string, string>)[a.key]}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between text-sm mb-1">
            <span className="font-semibold text-gray-900 dark:text-gray-100">{label(status)}</span>
            <span className="text-gray-500 dark:!text-gray-400">{nf.rate(pct)}</span>
          </div>
          <div className="h-2 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden mb-4">
            <div className="h-full bg-blue-500 transition-all" style={{ width: `${pct}%` }} />
          </div>

          {guidance && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 px-3 py-2.5">
              <Compass className="h-4 w-4 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-semibold text-blue-800 dark:text-blue-200">{t.portal.journey.whatNow}</p>
                <p className="text-sm text-blue-900 dark:text-blue-100 mt-0.5">{guidance}</p>
              </div>
            </div>
          )}

          {/* The clock below names the next stage too; say it once. */}
          {next && daysInStage == null && <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{t.portal.journey.next}: {label(next)}</p>}

          {daysInStage != null && (
            <div
              data-testid="portal-stage-clock"
              className="mb-4 flex items-start gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 px-3 py-2.5"
            >
              <Clock className="h-4 w-4 text-gray-500 flex-shrink-0 mt-0.5" aria-hidden />
              <div>
                <p className="text-xs font-semibold text-gray-700">{t.stageClock.mentee.title}</p>
                <p className="text-sm text-gray-700 mt-0.5" data-testid="portal-stage-clock-days">
                  {daysInStage === 0
                    ? t.stageClock.mentee.today
                    : daysInStage === 1
                      ? t.stageClock.mentee.oneDay
                      : t.stageClock.mentee.days.replace('{n}', String(daysInStage))}
                </p>
                {next && (
                  <p className="text-sm text-gray-600 mt-0.5">
                    {t.stageClock.mentee.nextUp.replace('{stage}', label(next))}
                  </p>
                )}
                {/* Only a deadline still ahead of us is worth saying out loud.
                    A date that has already gone by would read as "your mentor
                    missed it", which is exactly the message this half of the
                    feature exists not to send. */}
                {stageDeadline && new Date(stageDeadline) >= startOfUtcDay(Date.now()) && (
                  <p className="text-sm text-gray-600 mt-0.5">
                    {t.stageClock.mentee.expectedBy.replace('{date}', formatDate(stageDeadline, locale))}
                  </p>
                )}
                <p className="text-xs text-gray-500 mt-1">{t.stageClock.mentee.reassure}</p>
              </div>
            </div>
          )}

          {summary ? (
            <Link
              href="/portal/journey"
              data-testid="journey-all-stages"
              className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 hover:underline dark:text-blue-400"
            >
              {t.portal.journey.allStages}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          ) : (
          <ol className="space-y-1.5">
            {PATH.map((s, i) => {
              const done = idx >= 0 && i < idx;
              const current = i === idx;
              return (
                <li key={s} className="flex items-center gap-2 text-sm">
                  {/* `dark:!` throughout, not a plain `dark:` variant (#1415).
                      globals.css remaps these base classes with flat
                      `html.dark .text-gray-500` rules whose specificity (0,2,1)
                      beats the variant's `.dark .dark\:text-gray-400` (0,2,0),
                      so the unforced version is silently inert — it looks
                      applied in the source and changes nothing in the browser.
                      Measured, not assumed; the e2e asserts the composited
                      contrast in both themes.

                      The future badge deliberately drops `dark:bg-gray-800`:
                      globals.css already remaps `bg-gray-100` to #374151 under
                      html.dark, and that flat rule wins anyway. Keeping the
                      variant only implied a control that did not exist.

                      The done badge is green-700, not green-500 (#1299): its
                      white check mark on green-500 measured 2.28:1, under the
                      3:1 that WCAG 1.4.11 asks of a meaningful glyph. axe's
                      color-contrast rule never saw it because the mark is an
                      SVG, not text — the same shade the free-core CTA and the
                      meeting-join button now use. */}
                  <span
                    data-testid="journey-stage-badge"
                    data-stage-state={done ? 'done' : current ? 'current' : 'future'}
                    className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[10px] ${
                      done ? 'bg-green-700 text-white' : current ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 dark:!text-gray-200'
                    }`}
                  >
                    {done ? <Check className="h-3 w-3" /> : i + 1}
                  </span>
                  <span
                    data-testid="journey-stage-label"
                    data-stage-state={done ? 'done' : current ? 'current' : 'future'}
                    className={current ? 'font-medium text-gray-900 dark:text-gray-100' : done ? 'text-gray-600 dark:!text-gray-300' : 'text-gray-500 dark:!text-gray-400'}
                  >
                    {label(s)}
                  </span>
                </li>
              );
            })}
          </ol>
          )}
        </>
      )}
    </Card>
  );
}
