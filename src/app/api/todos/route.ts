import { dayText, isPlausibleDate } from '@/lib/dateInput';
import { NextResponse } from 'next/server';
import { getServerSession, type Session } from 'next-auth';
import { z } from 'zod';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { sessionCan } from '@/lib/authz';
import { withTenantScope } from '@/lib/orgContext';
import { resolveOrgId } from '@/lib/orgScope';
import { tenantWhere, withinTenant, type TenantWhere } from '@/lib/tenantFilter';
import { notify } from '@/lib/notify';
import { salesPoolGate } from '@/lib/salesPoolGate';
import { resolveTemplateTitle, serializeTaskTemplate, taskTemplateSelect } from '@/lib/goalTemplates';
import { isColleague, mayReachTodosOf, takesSharedTodo } from '@/lib/todoAccess';
import { visibleToViewer } from '@/lib/todoVisibility';
import { defaultLocale } from '@/i18n/config';
import { TEXT_LIMITS } from '@/lib/textLimits';
import { DAY_MS } from '@/lib/stageClock';
import type { Prisma } from '@prisma/client';
import { logger } from '@/lib/logger';
import { TODO_TEAM_LIMIT } from '@/lib/taskDue';
import { TODO_REPEATS, type TodoRepeat } from '@/lib/todoRepeat';
import { shellCapabilities } from '@/lib/shellCapabilities';
import { COMPANY_BATCH_MAX } from '@/lib/companyBatch';
import { RUNNING_PROJECT_WHERE } from '@/lib/runningProject';

// One person's to-do list, whole (#1113).
//
// The same row (ProjectTask) used to reach its reader through two unrelated
// pages: a to-do a mentor handed out sat on the recipient's profile, a project's
// own goals sat on the project page, and there was nowhere to write yourself a
// line at all. This is the single read/write side of all of it:
//
//   todos — everything assigned to me: what a mentor gave me, what came from a
//           project, what I wrote for myself
//   open  — the unassigned goals on my projects, which I may take
//
// A shared to-do ships its template alongside `title`, so the client renders the
// wording in the reader's own language and picks up any later rewording. That
// reference is what makes the pool dynamic instead of a one-time copy.
//
// Reading someone else's list: an ADMIN may, and a MENTOR may for their own
// mentee — but only the to-dos that came from a project or from somebody else.
// A line you wrote for yourself on your own list stays yours.
//
// ?scope=team answers the same question for everyone at once (#2440): an admin's
// whole organisation, a mentor's own mentees (plus themselves). It is the same
// authorisation rule `mayReachTodosOf` applies one person at a time, and the same
// privacy rule — a line somebody wrote for themselves is left out of it.

const listSelect = {
  id: true,
  title: true,
  done: true,
  doneAt: true,
  archivedAt: true,
  createdAt: true,
  dueDate: true,
  repeatEvery: true,
  goalId: true,
  templateId: true,
  assigneeId: true,
  createdById: true,
  // Not serialized — it is one half of the privacy rule (src/lib/todoVisibility.ts).
  projectId: true,
  template: taskTemplateSelect,
  project: { select: { id: true, name: true } },
  author: { select: { id: true, fullName: true } },
  // The sales lead it is about (#4273); named to its owner only — see serialize().
  relation: { select: { id: true, mentorId: true, mentee: { select: { fullName: true } } } },
  company: { select: { id: true, name: true } },
  // Whose to-do it is. Redundant on one person's own list and the whole point
  // of the team list, where every row belongs to somebody else.
  assignee: { select: { id: true, fullName: true, role: true } },
} as const;

// Sooner first, undated LAST (#2440). `nulls: 'last'` rather than a sort in the
// handler: most to-dos carry no date, and letting them float to the top would
// bury the ones that do. Finished ones still sink first, and equal dates keep
// the newest-written-first order the list always had.
const LIST_ORDER: Prisma.ProjectTaskOrderByWithRelationInput[] = [
  { done: 'asc' },
  { dueDate: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'desc' },
];

// How many rows a team list returns. It is a bound on the query, not a page:
// the order above already puts the ones somebody has to act on first.
const TEAM_LIMIT = TODO_TEAM_LIMIT;

type Row = {
  id: string;
  title: string;
  done: boolean;
  doneAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date;
  dueDate: Date | null;
  repeatEvery: TodoRepeat | null;
  goalId: string | null;
  templateId: string | null;
  assigneeId: string | null;
  createdById: string | null;
  projectId: string | null;
  template: { id: string; title: string; translations: unknown; archivedAt: Date | null } | null;
  project: { id: string; name: string } | null;
  author: { id: string; fullName: string } | null;
  relation: { id: string; mentorId: string; mentee: { fullName: string } } | null;
  company: { id: string; name: string } | null;
  assignee: { id: string; fullName: string; role: string } | null;
};

function serialize(row: Row, viewer: { id: string; role: string }, ownerId: string) {
  const viewerId = viewer.id;
  const shared = row.templateId !== null;
  const ownList = viewerId === ownerId;
  const author = viewerId === row.createdById;
  return {
    id: row.id,
    title: row.title,
    done: row.done,
    doneAt: row.doneAt,
    archived: row.archivedAt !== null,
    createdAt: row.createdAt,
    // The day it is meant to be finished, or null. What "late" means for it is
    // decided in one place — src/lib/taskDue.ts — never here.
    dueDate: row.dueDate,
    repeatEvery: row.repeatEvery,
    // A project's goal or a goal's step is done once.
    canRepeat: !row.projectId && !row.goalId,
    project: row.project,
    lead: row.relation && row.relation.mentorId === viewerId ? { id: row.relation.id, name: row.relation.mentee.fullName } : null,
    company: viewer.role === 'ADMIN' || row.assigneeId === viewerId ? row.company : null,
    // Who put it on the list — a mentor, an admin, or the person themselves.
    author: row.author && row.author.id !== ownerId ? row.author : null,
    // Who has to do it. Only interesting when the reader is looking at more
    // than one person's work (?scope=team); a list of one is all the same name.
    assignee: row.assignee,
    // Present = the wording lives in the shared pool: rendered from the template
    // in the reader's language, and not this row's to reword.
    template: serializeTaskTemplate(row.template),
    shared,
    // What the *viewer* may do with it, mirroring PATCH/DELETE
    // /api/project-tasks/[taskId]. A shared to-do is checkable and archivable but
    // never editable or deletable by the person who received it — it was given to
    // them, and it is the pool's to retire (#1113).
    canCheck: ownList || author || viewer.role === 'ADMIN',
    // Rewording is for personal to-dos only; a project's wording is edited on the
    // project, and a shared one in the pool.
    canEdit: !shared && row.project === null && (author || (ownList && row.createdById === null)),
    canDelete: !shared && (author || ownList),
  };
}

/**
 * Everyone whose to-dos `viewer` may read at once (?scope=team) — the set
 * version of `mayReachTodosOf`: an admin's whole organisation, a mentor's own mentees.
 * The viewer is always in it: their own work is part of the team's.
 *
 * Both queries run inside `withTenantScope`, and both models are registered in
 * TENANT_MODELS, so the ids can only ever be this organisation's. ProjectTask
 * itself is NOT tenant-anchored (it is reached through User/Project), which is
 * exactly why the task query below filters by these ids rather than by org.
 */
async function teamMemberIds(viewer: { id: string; role: string }, tenant: TenantWhere): Promise<string[]> {
  if (viewer.role === 'ADMIN') {
    // Deliberately uncapped, unlike TEAM_LIMIT below: a cap here would drop
    // *people* from the answer rather than shorten the list, and which people
    // would depend on storage order. It selects one indexed column, and
    // The caller's tenant is written in by hand (#3588): `withTenantScope`
    // narrows nothing while MT_ENFORCE_ISOLATION is off (every deployment).
    const users = await prisma.user.findMany({
      where: withinTenant({ isActive: true }, tenant),
      select: { id: true },
    });
    return users.map((u) => u.id);
  }
  const relations = await prisma.mentorshipRelation.findMany({
    where: { mentorId: viewer.id },
    select: { menteeId: true },
  });
  return [...new Set([viewer.id, ...relations.map((r) => r.menteeId)])];
}

/** Finished to-dos stay on a company's page this long. */
const COMPANY_DONE_DAYS = 14;

/** Those of the companies an administrator may read (or write to-dos about); anyone else gets none. */
async function companiesForTodos(session: Session, ids: string[], permission: 'company.read' | 'company.write'): Promise<string[]> {
  const found = await prisma.company.findMany({ where: withinTenant({ id: { in: ids } }, await tenantWhere(session)), orderBy: { name: 'asc' }, select: { id: true } });
  const allowed: string[] = [];
  for (const { id } of found) if (await sessionCan(session, permission, { companyId: id })) allowed.push(id);
  return allowed;
}

// GET — my to-dos, or (for an admin / their mentor) someone else's.
// ?archived=1 returns the ones that have been put away instead of the active list.
export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  return await withTenantScope(session, async () => {
    const viewerId = session.user.id;
    const url = new URL(request.url);
    const ownerId = url.searchParams.get('userId') || viewerId;
    const archived = url.searchParams.get('archived') === '1';
    const team = url.searchParams.get('scope') === 'team';

    // What is to be done about one company, whoever it is given to: its admin page.
    const companyId = url.searchParams.get('companyId');
    if (companyId) {
      const [company] = await companiesForTodos(session, [companyId], 'company.read');
      if (!company) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      const rows = (await prisma.projectTask.findMany({
        where: { companyId: company, archivedAt: null, OR: [{ done: false }, { doneAt: { gte: new Date(Date.now() - COMPANY_DONE_DAYS * DAY_MS) } }] },
        orderBy: LIST_ORDER,
        take: TEAM_LIMIT,
        select: listSelect,
      })) as Row[];
      return NextResponse.json({ todos: rows.map((row) => serialize(row, session.user, row.assigneeId ?? viewerId)) });
    }

    // The team view (#2440): one list across the people this person answers for,
    // on the existing page rather than a second to-dos page. Nobody else has a
    // team — a mentee's "team" is their own list, which is what they already get.
    if (team) {
      // Admin reach from the permission rule, not the role string (#1571).
      const isAdmin = await sessionCan(session, 'user.read');
      if (!isAdmin && session.user.role !== 'MENTOR') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const ids = await teamMemberIds(session.user, await tenantWhere(session));
      const rows = (await prisma.projectTask.findMany({
        where: { assigneeId: { in: ids }, archivedAt: archived ? { not: null } : null },
        orderBy: LIST_ORDER,
        // The cap is the database's, so it lands before the private-line filter
        // below: a list that reaches it can come back a few rows shorter, and
        // the rows it leaves out are the least urgent ones by construction.
        take: TEAM_LIMIT,
        select: listSelect,
      })) as Row[];
      // The same carve-out the per-person read applies: a line somebody wrote
      // for themselves is theirs, and a team view is still somebody else's
      // view. One predicate, shared with the digest (src/lib/todoVisibility.ts).
      const visible = visibleToViewer(rows, viewerId);
      return NextResponse.json({
        todos: visible.map((row) => serialize(row, session.user, row.assigneeId ?? viewerId)),
        open: [],
        ownList: false,
        scope: 'team',
        hasMore: rows.length === TEAM_LIMIT,
        // A team list is read here and written on the person it belongs to.
        canAssign: false,
      });
    }

    if (!(await mayReachTodosOf(session.user, ownerId, resolveOrgId(session)))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const ownList = ownerId === viewerId;
    const todos = await prisma.projectTask.findMany({
      where: {
        assigneeId: ownerId,
        archivedAt: archived ? { not: null } : null,
        // Somebody else's private lines are not for a visitor to read: on another
        // person's list, only what a project or another person put there shows.
        ...(ownList ? {} : { OR: [{ projectId: { not: null } }, { createdById: { not: ownerId } }] }),
      },
      orderBy: LIST_ORDER,
      select: listSelect,
    });

    // The open goals on my own projects: nobody has taken them, so they are an
    // invitation (to a project still running) rather than an obligation — listed apart from the rest. Only on
    // my own list; on someone else's page they would be noise.
    let open: Row[] = [];
    if (ownList && !archived) {
      const memberships = await prisma.projectMember.findMany({
        where: { userId: viewerId, project: { is: RUNNING_PROJECT_WHERE } },
        select: { projectId: true },
      });
      const projectIds = memberships.map((m) => m.projectId);
      if (projectIds.length) {
        open = (await prisma.projectTask.findMany({
          where: { projectId: { in: projectIds }, assigneeId: null, archivedAt: null, done: false },
          orderBy: [{ order: 'asc' }],
          select: listSelect,
        })) as Row[];
      }
    }

    return NextResponse.json({
      todos: (todos as Row[]).map((r) => serialize(r, session.user, ownerId)),
      open: open.map((r) => serialize(r, session.user, ownerId)),
      ownList,
      // Whoever may reach a list may also add to it.
      canAssign: true,
    });
  });
}

// A day, not an instant (#2440): `YYYY-MM-DD` as an <input type="date"> sends
// it, or a full ISO timestamp for a client that has one. Either way the day it
// names is read off its UTC parts — src/lib/taskDue.ts § rule 2. null clears it.
// (Local, not exported: a route file may only export its handlers — Next type-
// checks that. The PATCH side keeps its own copy, five lines and one comment.)
const dueDateSchema = z
  .union([dayText, z.iso.datetime().refine(isPlausibleDate, 'invalid date')])
  .nullable()
  .optional();

/** How many people one to-do is given to at a time. */
const TODO_PEOPLE_MAX = 200;

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(TEXT_LIMITS.todoTitle).optional(),
    // Shared-pool templates to hand over, straight from a person's list — no
    // project needed. The to-do keeps a reference, so the wording stays live.
    templateIds: z.array(z.string().min(1)).max(50).optional(),
    // Omit for your own list.
    assigneeId: z.string().min(1).optional(),
    // When it is meant to be finished. Applies to every to-do this call creates.
    dueDate: dueDateSchema,
    repeatEvery: z.enum(TODO_REPEATS).nullable().optional(),
    // One of the caller's own open sales leads (#4273): the to-do is about it.
    relationId: z.string().min(1).max(64).optional(),
    // A company the to-do is about, from its admin page; or the companies ticked in
    // the list, each of which gets a line of its own.
    companyId: z.string().min(1).max(64).optional(),
    companyIds: z.array(z.string().min(1).max(64)).min(1).max(COMPANY_BATCH_MAX).optional(),
    // The people ticked in the mentor or candidate list: the same line for each of them.
    assigneeIds: z.array(z.string().min(1).max(64)).min(1).max(TODO_PEOPLE_MAX).optional(),
  })
  .refine((d) => Boolean(d.title) || (d.templateIds?.length ?? 0) > 0, {
    error: 'title or templateIds is required',
  })
  .refine((d) => !d.companyIds || (!d.companyId && !d.templateIds?.length), { error: 'companyIds goes with a title alone' })
  .refine((d) => !d.assigneeIds || (!d.assigneeId && !d.relationId && !d.companyId && !d.companyIds && !d.templateIds?.length), { error: 'assigneeIds goes with a title alone' });

// POST — put a to-do on a list: mine (a line for myself) or my mentee's (what I
// want them to do, hand-written or from the shared pool).
export async function POST(request: Request) {
  // Everything is inside the try (#1433): an unhandled throw here left Next to
  // answer with a 500 that had NO BODY, so the client's `res.json()` failed too
  // and the add silently did nothing. A 500 now always carries JSON, which is
  // what every other create endpoint already did.
  //
  // `getServerSession` is INSIDE it on purpose, matching
  // /api/companies POST: the JWT callback hits `prisma.user.findUnique` on every
  // request for the `sessionsValidFrom` revocation check, so a pool timeout
  // (P2024) or a MySQL restart rejects *here*, before any of the work below —
  // the exact empty-bodied 500 this wrapper exists to rule out.
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    return await withTenantScope(session, async () => {
      const parsed = createSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

      const viewerId = session.user.id;
      // Somebody out of reach is skipped among several, and refused alone.
      const people: string[] = [];
      const mentorship = parsed.data.assigneeIds ? (await shellCapabilities(resolveOrgId(session))).includes('mentorship') : false;
      for (const id of new Set(parsed.data.assigneeIds ?? [parsed.data.assigneeId ?? viewerId])) {
        if (!(await mayReachTodosOf(session.user, id, resolveOrgId(session), { write: true }))) continue;
        if (parsed.data.assigneeIds && !(await takesSharedTodo(id, mentorship))) continue;
        people.push(id);
      }
      const [assigneeId] = people;
      if (!assigneeId) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      const relationId = parsed.data.relationId ?? null;
      if (relationId) {
        // The record's owner, for themselves: whoever else reads the lead sees
        // it there. Anything else is the 404 of an id that does not exist.
        const gate = await salesPoolGate(session);
        if (!gate.ok) return gate.response;
        const lead = await prisma.mentorshipRelation.findFirst({
          where: withinTenant({ id: relationId, mentorId: viewerId, status: 'ACTIVE' as const }, await tenantWhere(session)),
          select: { id: true },
        });
        if (!lead || assigneeId !== viewerId) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      const asked = parsed.data.companyIds ?? (parsed.data.companyId ? [parsed.data.companyId] : []);
      // One of another tenant is skipped like one that does not exist.
      const companies = asked.length > 0 ? await companiesForTodos(session, asked, 'company.write') : [];
      if (asked.length > 0 && companies.length === 0) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 });
      }

      if (companies.length > 0 && !(await isColleague(assigneeId))) {
        return NextResponse.json({ error: 'Not a colleague', code: 'invalid_assignee' }, { status: 400 });
      }

      const rows: { title: string; templateId: string | null }[] = [];
      if (parsed.data.templateIds?.length) {
        // Only the shared pool is reachable here — a project's own templates are
        // handed out from that project, where the assignee is a member.
        const templates = await prisma.projectTaskTemplate.findMany({
          // …and only the caller's own tenant's pool (cross-world isolation).
          where: withinTenant(
            { id: { in: parsed.data.templateIds }, projectId: null, archivedAt: null },
            await tenantWhere(session)
          ),
          select: { id: true, title: true, translations: true },
        });
        for (const tpl of templates) {
          rows.push({ title: resolveTemplateTitle(tpl, defaultLocale), templateId: tpl.id });
        }
        if (templates.length > 0) {
          await prisma.projectTaskTemplate.updateMany({
            where: { id: { in: templates.map((t) => t.id) } },
            data: { useCount: { increment: 1 } },
          });
        }
      }
      if (parsed.data.title) rows.push({ title: parsed.data.title, templateId: null });
      if (rows.length === 0) return NextResponse.json({ error: 'Nothing to create' }, { status: 400 });

      const dueDate = parsed.data.dueDate ? new Date(parsed.data.dueDate) : null;
      const lines = rows.flatMap((row) => (companies.length > 0 ? companies : [null]).map((companyId) => ({ row, companyId })));
      // All of them or none, so a second try never doubles the first half.
      const created = await prisma.$transaction(
        people.flatMap((personId) => lines.map(({ row, companyId }) =>
          prisma.projectTask.create({
            data: {
              title: row.title,
              templateId: row.templateId,
              assigneeId: personId,
              createdById: viewerId,
              projectId: null,
              relationId,
              companyId,
              dueDate,
              repeatEvery: parsed.data.repeatEvery ?? null,
            },
            select: listSelect,
          })
        ))
      );

      for (const personId of people) {
        if (personId === viewerId) continue;
        const language = (
          await prisma.user.findUnique({ where: { id: personId }, select: { preferredLanguage: true } })
        )?.preferredLanguage;
        const first = created[0] as Row;
        const firstTitle = first.template ? resolveTemplateTitle(first.template, language) : first.title;
        await notify(
          personId,
          lines.length === 1 ? 'project.newTodo' : 'project.newTodos',
          lines.length === 1 ? { title: firstTitle } : { count: lines.length },
          '/todos'
        );
      }

      return NextResponse.json(
        { todos: (created as Row[]).map((r, i) => serialize(r, session.user, people[Math.floor(i / lines.length)])) },
        { status: 201 }
      );
    });
  } catch (error) {
    logger.error('Create to-do error', { error });
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
