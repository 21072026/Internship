// The answers to one form as a list: which people the screen and the file show,
// and the file itself. Pure.
import type { Dictionary } from '@/i18n/dictionaries';
import { csvTime } from '@/lib/csvCell';
import { answeredWith, answerText, localized, parseAnswerFilter, questionText, type AnsweredPerson } from '@/lib/forms/answerRule';
import type { AnswersOverview } from '@/lib/forms/answersOverview';
import { matchesSearch } from '@/lib/searchText';
import type { Sheet } from './render';

export function peopleAnswering(people: readonly AnsweredPerson[], { answer, search }: { answer: string; search: string }): AnsweredPerson[] {
  const wanted = parseAnswerFilter(answer);
  return people.filter((p) => (!wanted || answeredWith(p.answers[wanted.key], wanted.value)) && matchesSearch(search, [p.fullName]));
}

export function formAnswersSheet({ form, questions }: AnswersOverview, people: readonly AnsweredPerson[], t: Dictionary, locale: string): Sheet {
  const F = t.formsAdmin;
  return {
    name: localized(form.title, locale) || form.key,
    columns: [F.person, F.answeredAt, ...questions.map((q) => questionText(q, locale))],
    rows: people.map((p) => [p.fullName, csvTime(new Date(p.answeredAt)), ...questions.map((q) => (q.type === 'NUMBER' && typeof p.answers[q.key] === 'number' ? (p.answers[q.key] as number) : answerText(q, p.answers[q.key], locale, t.surveyRespond)))]),
  };
}
