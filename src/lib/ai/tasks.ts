// The AI task registry (#2022) — the one list of what this product asks a
// language model to do. Dependency-free and client-safe on purpose: a route,
// a component, a script and a unit test can all read it.
//
// WHY A REGISTRY
//   `runAiGated` used to take a free-string `scope`, so a typo silently opened
//   a new metering bucket; each feature module constructed its own SDK client
//   and read its own model env var; and nothing in the repo could answer "which
//   tasks exist, who are they for, what do they cost". Every entry here is the
//   contract one task has with the gate (src/lib/aiGate.ts), the provider
//   module (src/lib/ai/provider.ts) and the meter (`AiUsage`):
//     • `id` — the key. It IS the historic `AiUsage.scope` / `AiArtifact.taskId`
//       string, so metering history keeps its meaning. Never rename one.
//     • `audience` — who the output is for. `participant` is the free core and
//       is never paywalled (CLAUDE.md, docs/ai.md § The two boundaries): the
//       mentee's own tools and the mentor's own view of their own mentee.
//       `operator` is an admin or company tool, and the gate asks for the
//       AI_PACKAGE add-on before running it (#1738, the table in aiGate.ts).
//     • `consent` — the ConsentType the subject must have granted, or null when
//       no personal identifier is in the payload (docs/ai.md § The task table
//       says why that is not a loophole).
//     • `tier` — the default model class. `resolveModel()` turns it into a model
//       id: AI_MODEL_<TASK_ID> → AI_MODEL_TIER_<TIER> → the task's legacy env var
//       → ANTHROPIC_CV_MODEL → the global default. Out of the box every tier
//       resolves to the same default model, so adding this field changed nothing;
//       an operator routes summaries to a cheaper model by setting one variable.
//     • `maxInputChars` / `maxOutputTokens` — applied centrally by `callModel()`.
//       The 24 000-char cap is the one every text task carried before; it is
//       here so it cannot be weakened one module at a time.
//
// ADDING A TASK: one entry here, a `src/lib/ai<Task>.ts` module that calls
// `callModel({ task: '<id>', … })`, and the row in docs/ai.md. A task missing
// here does not compile at the gate.

import type { ConsentType } from '@prisma/client';
import type { VerticalCapability } from '@/lib/verticals';

export type AiAudience = 'participant' | 'operator';
export type AiModelTier = 'fast' | 'balanced' | 'strong';

export interface AiTaskSpec {
  /** Short human label for consoles and reports. */
  label: string;
  audience: AiAudience;
  consent: ConsentType | null;
  tier: AiModelTier;
  /** Longest user message `callModel()` sends; anything past it is cut. */
  maxInputChars: number;
  /** `max_tokens` of the reply unless the call lowers it. */
  maxOutputTokens: number;
  /**
   * An env var an operator may already have set for this task before per-task
   * routing existed. Read after the per-task and per-tier overrides so an
   * existing deployment keeps its model; new tasks leave it out.
   */
  legacyModelEnv?: 'ANTHROPIC_SUMMARY_MODEL';
  /**
   * The task genuinely needs contact details from the user text (#2026). Left
   * out — the default — `callModel()` masks e-mail addresses, phone numbers,
   * links, IBANs, ID numbers and street addresses in the untrusted blocks
   * before they leave (src/lib/ai/redact.ts).
   */
  needsContactDetails?: true;
  /**
   * The module every route of this task asks for (`requireCapability()`). An
   * organisation without it can never run the task, so /admin/ai does not list
   * its switch. Left out when any route of the task is open to every product.
   */
  capability?: VerticalCapability;
}

/** The default cap on text sent in one call — bounded regardless of CV or log size. */
export const DEFAULT_MAX_INPUT_CHARS = 24_000;

export const AI_TASKS = {
  // CV text → structured profile suggestions (EPIC B3). The mentee applies them
  // field by field; the file itself never leaves.
  cv_extract: { label: 'CV field extraction', audience: 'participant', consent: 'AI_CV_PARSING', tier: 'balanced', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 1024, needsContactDetails: true },
  // Constructive feedback on the mentee's own CV text (#535).
  // Scored since #2050: six sections + a checklist as JSON, hence the larger reply.
  cv_feedback: { label: 'CV feedback', audience: 'participant', consent: 'AI_CV_PARSING', tier: 'balanced', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 1600 },
  // A digest of one relation's interaction log (#534) for the mentor's own
  // view of their own mentee; the mentee whose log it is consents. Participant
  // (#1738): the pair's own screen, not an admin tool — never behind the pack.
  interaction_summary: { label: 'Interaction summary', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 700, legacyModelEnv: 'ANTHROPIC_SUMMARY_MODEL' },
  // Interview questions and tips from the target position and skills (#536):
  // no identifier is sent, so no consent type.
  interview_prep: { label: 'Interview preparation', capability: 'placements', audience: 'participant', consent: null, tier: 'balanced', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 900 },
  // Re-ranking of anonymous mentor labels for one mentee (#533). The payload is
  // JSON, which must never be cut mid-structure: the field limits bound it well
  // under this cap (five candidates × capped skills and interests), so the cap
  // is a backstop, not a budget.
  mentor_match: { label: 'Mentor match ranking', capability: 'mentorship', audience: 'operator', consent: null, tier: 'strong', maxInputChars: 32_000, maxOutputTokens: 600 },
  // The three open-text engines (#2046, #1910): many masked rows in, verified
  // themes out. They share one prompt in src/lib/ai/summarizeOpenText.ts. The
  // rows are bounded upstream by `prepareOpenText` (MAX_SUMMARY_INPUT_CHARS of
  // text, whole rows only); the cap here sits above that so it can never cut a
  // row in half — a half row would fail the verbatim quote check.
  survey_summary: { label: 'Survey answer themes', audience: 'operator', consent: null, tier: 'balanced', maxInputChars: 32_000, maxOutputTokens: 1500, legacyModelEnv: 'ANTHROPIC_SUMMARY_MODEL' },
  evaluation_insights: { label: 'Evaluation comment themes', capability: 'mentorship', audience: 'operator', consent: null, tier: 'balanced', maxInputChars: 32_000, maxOutputTokens: 1500, legacyModelEnv: 'ANTHROPIC_SUMMARY_MODEL' },
  weekly_report_digest: { label: 'Weekly report blockers digest', capability: 'mentorship', audience: 'operator', consent: null, tier: 'balanced', maxInputChars: 32_000, maxOutputTokens: 1500, legacyModelEnv: 'ANTHROPIC_SUMMARY_MODEL' },
  // The "what changed" paragraph on /admin/analytics (#2046): totals only.
  analytics_narrative: { label: 'Analytics narrative', audience: 'operator', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 500, legacyModelEnv: 'ANTHROPIC_SUMMARY_MODEL' },
  // Conversation catch-up and suggested replies (#2048). Participant-facing
  // and free; the consent is checked for everyone quoted (threadAiContext.ts),
  // and the transcript is already cut to 16k by threadAiRules.buildTranscript.
  thread_summary: { label: 'Conversation catch-up', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 600 },
  suggested_reply: { label: 'Suggested reply', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 400 },
  // Grounded outreach drafts (#2048, part 2): a draft for the mentor to edit,
  // never sent by any code path. The relation's facts are the mentee's data.
  outreach_draft: { label: 'Outreach draft', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 600 },
  // One draft for a bulk e-mail, personalised by {name}: the sender's own
  // purpose text is all it reads, so no one's consent is involved.
  bulk_draft: { label: 'Bulk e-mail draft', audience: 'participant', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 700 },
  // Machine translation of tenant-authored text into the empty locales
  // (#2055). Operator-side: an admin authoring announcements and templates.
  // No personal data is the point of the text, so no consent type.
  content_translate: { label: 'Content translation', audience: 'operator', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 2000 },
  // Authoring assist and paste-in enrichment (#2055, part 2) — proposals only,
  // nothing saved or sent. A draft from an admin's brief and a company record
  // from pasted text are operator-side; a mentor improving their OWN profile
  // from their own pasted summary is participant-side and free, under the
  // same consent as CV processing (it is the same kind of personal text).
  content_draft: { label: 'Content draft from a brief', audience: 'operator', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 1500 },
  profile_enrich: { label: 'Mentor profile suggestions', audience: 'participant', consent: 'AI_CV_PARSING', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 800 },
  // One written sentence per top-ranked candidate for a requisition (#2042).
  // Operator: the company's own hiring tool, billed to the AI pack. The payload
  // is ANONYMOUS by construction (src/lib/matching/fitReason.ts builds it from
  // the deterministic breakdown only) — no consent type, because no personal
  // identifier is sent. The AI writes the sentence, never the order.
  requisition_fit: { label: 'Requisition fit reasons', capability: 'placements', audience: 'operator', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 700 },
  company_enrich: { label: 'Company profile suggestions', audience: 'operator', consent: null, tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 600 },
  // Three next-step lines for the follow-up field of one record (#2875), read
  // from the mentee's interaction log — so the same consent as the summary of
  // that log — and a proposal only, never saved. Participant (#1738) like the
  // summary: the owning mentor's own record is the free core; the route
  // escalates an ADMIN on a record that is not theirs to operator use.
  next_step_suggest: { label: 'Next-step suggestions', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 400 },
  // The text-only practice interview and its after-action report (#2051):
  // participant-side and free, its own id so its cost is visible on /admin/ai
  // and it can be switched off alone. No identifier is needed in the payload;
  // the typed answers are fenced and contact-masked like every other text.
  practice_interview: { label: 'Practice interview', capability: 'placements', audience: 'participant', consent: null, tier: 'balanced', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 1500 },
  // A session agenda adapted to one pair (#1845): the guide's prompts, the
  // pair's open goals, the last session's lines and the newest log entries
  // in, 4-7 ordered prompts out — a DRAFT until a seat adds it. Participant
  // and free; the mentee's log consent, because the log is what it reads.
  agenda_personalize: { label: 'Personalised session agenda', capability: 'mentorship', audience: 'participant', consent: 'AI_INTERACTION_SUMMARY', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 700 },
  // A person's profile in themes for the semantic match rule (#2038): their
  // own free text (bio, interests, target position, skills, goal titles) in,
  // a short paragraph and ≤ 12 English theme tokens out, cached on
  // ProfileDigest so a matching query never calls a provider. Operator: it
  // serves the org's matching, not the person's own screen — but it is their
  // personal text, so the CV-processing consent gates it (profile_enrich's
  // precedent). No name, e-mail or id is sent.
  profile_digest: { label: 'Profile themes for matching', capability: 'mentorship', audience: 'operator', consent: 'AI_CV_PARSING', tier: 'fast', maxInputChars: DEFAULT_MAX_INPUT_CHARS, maxOutputTokens: 500 },
} as const satisfies Record<string, AiTaskSpec>;

export type AiTaskId = keyof typeof AI_TASKS;

export const AI_TASK_IDS = Object.keys(AI_TASKS) as AiTaskId[];

/** The tasks a consent covers: what `setConsent()` deletes when it is withdrawn (#4575). */
export function aiTasksUnderConsent(type: ConsentType): AiTaskId[] {
  return AI_TASK_IDS.filter((id) => AI_TASKS[id].consent === type);
}

export function isAiTaskId(value: unknown): value is AiTaskId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(AI_TASKS, value);
}
