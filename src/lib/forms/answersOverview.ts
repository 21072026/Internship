// Everybody's answers to one form (the admin's overview and its file). Server-only.

import { prisma } from '@/lib/prisma';
import { latestAnswersByKey } from '@/lib/forms/definitionRule';
import type { AnsweredPerson, AnswerField } from '@/lib/forms/answerRule';
import type { FormFieldType, LocalizedText } from '@/lib/forms/schema';

export interface AnswersOverview {
  form: { id: string; key: string; title: LocalizedText | null };
  /** `retired`: no longer asked by the version opened, but somebody answered it. */
  questions: (AnswerField & { retired: boolean })[];
  people: AnsweredPerson[];
}

/**
 * The questions of `definitionId`'s version and the latest answer of every
 * person, across every version of the form: an answer given to v1 counts
 * under v2. The caller has checked that the form is its own organisation's.
 */
export async function answersOverview(definitionId: string): Promise<AnswersOverview> {
  const form = await prisma.formDefinition.findUniqueOrThrow({ where: { id: definitionId }, select: { id: true, orgId: true, key: true, title: true } });
  const [versions, rows] = await Promise.all([
    prisma.formDefinition.findMany({
      where: { orgId: form.orgId, key: form.key },
      orderBy: { version: 'desc' },
      select: { id: true, fields: { orderBy: { sortOrder: 'asc' }, select: { key: true, type: true, labels: true, options: true, archivedAt: true } } },
    }),
    prisma.formResponse.findMany({
      where: { orgId: form.orgId, definition: { orgId: form.orgId, key: form.key } },
      select: { userId: true, fieldKey: true, value: true, updatedAt: true, user: { select: { fullName: true, role: true } } },
    }),
  ]);

  const answered = new Set(rows.map((r) => r.fieldKey));
  const questions = new Map<string, AnswersOverview['questions'][number]>();
  for (const version of [...versions.filter((v) => v.id === form.id), ...versions.filter((v) => v.id !== form.id)]) {
    for (const f of version.fields) {
      const asked = version.id === form.id && !f.archivedAt;
      if (questions.has(f.key) || (!asked && !answered.has(f.key))) continue;
      questions.set(f.key, {
        key: f.key,
        type: f.type as FormFieldType,
        labels: f.labels as LocalizedText,
        options: Array.isArray(f.options) ? (f.options as unknown as AnswerField['options']) : null,
        retired: !asked,
      });
    }
  }

  const byPerson = new Map<string, typeof rows>();
  for (const r of rows) byPerson.set(r.userId, [...(byPerson.get(r.userId) ?? []), r]);
  const people = [...byPerson].map(([id, own]): AnsweredPerson => ({
    id,
    fullName: own[0].user.fullName,
    role: own[0].user.role,
    answeredAt: new Date(Math.max(...own.map((r) => r.updatedAt.getTime()))).toISOString(),
    answers: Object.fromEntries([...latestAnswersByKey(own)].map(([key, r]) => [key, r.value])),
  }));
  people.sort((a, b) => b.answeredAt.localeCompare(a.answeredAt) || a.id.localeCompare(b.id));
  return { form: { id: form.id, key: form.key, title: (form.title ?? null) as LocalizedText | null }, questions: [...questions.values()], people };
}
