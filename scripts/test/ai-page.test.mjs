import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register(new URL('./ts-extensionless-resolve.mjs', import.meta.url));

const { AI_TASKS, AI_TASK_IDS } = await import('../../src/lib/ai/tasks.ts');
const { getDictionary } = await import('../../src/i18n/dictionaries.ts');
const { applyVerticalOverlay } = await import('../../src/i18n/verticalOverlays.ts');
const { verticalCapabilities } = await import('../../src/lib/verticals.ts');

// /ai promises to name EVERY feature that sends text to a provider. It said
// "seven" while the registry had grown to 22 tasks. A new task goes into one of
// the entries below, or gets an entry of its own in all three languages.
// The order is the order of `ai.tasks` on the page.
const PAGE = [
  ['cv_extract'],
  ['cv_feedback'],
  ['interaction_summary'],
  ['next_step_suggest'],
  ['agenda_personalize'],
  ['thread_summary', 'suggested_reply'],
  ['outreach_draft'],
  ['profile_enrich'],
  ['interview_prep'],
  ['practice_interview'],
  ['mentor_match'],
  ['profile_digest'],
  ['requisition_fit'],
  ['survey_summary', 'evaluation_insights', 'weekly_report_digest'],
  ['analytics_narrative'],
  ['content_translate', 'content_draft', 'bulk_draft'],
  ['company_enrich'],
];
const MARKETING_PAGE = [
  ['thread_summary', 'suggested_reply'],
  ['survey_summary'],
  ['analytics_narrative'],
  ['content_translate', 'content_draft', 'bulk_draft'],
  ['company_enrich'],
];
// Tasks with no capability gate whose only screens are the internship product's.
const INTERNSHIP_SCREENS = ['cv_extract', 'cv_feedback', 'interaction_summary', 'next_step_suggest', 'outreach_draft', 'profile_enrich'];

const FIELDS = ['name', 'audience', 'sent', 'withheld', 'consent'];
const pages = (locale) => {
  const dict = getDictionary(locale);
  return [[dict, PAGE], [applyVerticalOverlay(dict, locale, 'MARKETING'), MARKETING_PAGE]];
};

test('the AI page covers every task of the registry exactly once', () => {
  assert.deepEqual(PAGE.flat().sort(), [...AI_TASK_IDS].sort());
});

test('the marketing AI page covers exactly the tasks that product can reach', () => {
  const caps = verticalCapabilities('MARKETING');
  const reachable = AI_TASK_IDS.filter((id) => {
    const { capability } = AI_TASKS[id];
    return !(capability && !caps[capability]) && !INTERNSHIP_SCREENS.includes(id);
  });
  assert.deepEqual(MARKETING_PAGE.flat().sort(), reachable.sort());
});

test('every language lists the same entries, each complete', () => {
  for (const locale of ['en', 'tr', 'de']) {
    for (const [dict, ids] of pages(locale)) {
      assert.equal(dict.ai.tasks.length, ids.length, locale);
      for (const task of dict.ai.tasks) for (const f of FIELDS) assert.ok(task[f]?.trim(), `${locale} ${task.name}.${f}`);
    }
  }
});

test('docs/ai.md has a row for every task', () => {
  const doc = readFileSync(new URL('../../docs/ai.md', import.meta.url), 'utf8');
  const missing = AI_TASK_IDS.filter((id) => !new RegExp(`^\\| .*\`${id}\`.* \\| `, 'm').test(doc));
  assert.deepEqual(missing, []);
});
