// The first-destination instrument (#1912) as a survey. Server only: it reads the
// dictionary in every language, which must not reach a client bundle.
import { OUTCOME_TEMPLATE_KEY } from '@/lib/outcomeDestination';
import { surveyInputFromTemplate, type SurveyTexts } from '@/lib/surveyTemplateInput';

/**
 * The `createSurvey` input for the destination instrument: every label in all
 * three languages and the choice values as codes, so the stored answer is
 * `EMPLOYED_ELSEWHERE` whatever language it was given in.
 */
export function outcomeSurveyInput(texts: SurveyTexts) {
  // The generic instantiation (src/lib/surveyTemplateInput.ts), pinned to the
  // audience and the mode this report's rules depend on.
  return surveyInputFromTemplate(OUTCOME_TEMPLATE_KEY, texts, { audience: 'MENTEE', anonymity: 'IDENTIFIED' })!;
}
