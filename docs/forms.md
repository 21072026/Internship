# Admin-defined forms (#1800, story #1798)

Questions an admin adds to registration, onboarding, the profile or a mentorship request,
and the answers people give. The builder screen is #1802; rendering on registration and
profile, and scoring the matchable answers, is #1803.

## Model

| | |
|---|---|
| `FormDefinition` | `orgId`, `key`, `audience` (MENTEE · MENTOR · BOTH), `surface` (REGISTRATION · ONBOARDING · PROFILE · MENTORSHIP_REQUEST), `version`, `title`, `publishedAt`, `archivedAt`. `@@unique([orgId, key, version])`. In `TENANT_MODELS`. |
| `FormField` | `key`, `type`, `labels`, `helpText`, `options`, `required`, `matchable`, `sortOrder`, `archivedAt`. Reached through its definition, no `orgId` — deliberately unregistered (the `SurveyQuestion` reasoning). |
| `FormResponse` | `orgId`, `userId`, `definitionId`, `fieldKey`, `value`. `@@unique([userId, definitionId, fieldKey])`, `@@index([orgId, fieldKey])`. In `TENANT_MODELS`. |

Json columns carry no `@default` (MariaDB, `prisma/backfill-json-columns.mjs`); every writer
sets `labels` and `value`, the rest are nullable.

## Rules

One validator: `validateResponse()` in `src/lib/forms/schema.ts` (client-safe, shared with the
survey engine). The versioning rule is pure in `src/lib/forms/definitionRule.ts`; the only
writer is `src/lib/forms/definitions.ts`.

1. **Answers are keyed by `fieldKey`.** `latestFormAnswers()` reads the newest answer per key
   across every version of a form, archived fields included.
2. **A published version is never edited in place.** `saveFormDefinition()` rewrites a draft;
   on a published version it creates version N+1 (a draft). Only the newest version is edited
   (`draft_exists` / `not_latest`, 409). Fields left out of the edit are carried over archived.
3. **A key's type is fixed** once any version of the form was published (`field_type_locked`,
   409); sending an existing field's id with another key is `field_key_locked` (409).
4. **Free text is never matchable** — `canBeMatchable()`, refused at the write (`not_matchable`, 400).
5. **A question may fill one of the organisation's own fields** (`FormField.attributeKey`, the key of an
   `OrgAttribute` of people). Which question fits which field and what an answer becomes there is
   `src/lib/forms/attributeLink.ts`; `saveFormResponses()` writes it through `saveRecordAttributes()`, only
   when the answer changed, so a value corrected by hand survives the next save of the form. A question that
   names a field of another kind is `attribute_unfit` (400); a deleted field is ignored, the answer stays.
6. **One live version.** `publishFormDefinition()` archives the older published versions in the
   same transaction; publishing twice is a 409.

## API (ADMIN, own tenant; another tenant's form is 404)

`GET|POST /api/admin/forms` · `GET|PUT|DELETE /api/admin/forms/[id]` (PUT answers 201 +
`newVersion: true` when it created a version) · `POST /api/admin/forms/[id]/publish`.

## Rendering and answering (#1803)

`src/components/forms/DynamicFields.tsx` is the ONE renderer of a surface's questions inside a
host form (`useDynamicFields(surface)` + `<DynamicFields state=…>`); it renders nothing when no
form is published, so the host form is unchanged. Mounted today: `ProfileForm` (`PROFILE`).

| Route | |
|---|---|
| `GET /api/forms/active?surface=` | The live version of each form of that surface whose audience covers the caller's role (MENTEE → MENTEE+BOTH, MENTOR → MENTOR+BOTH, any other role → none), in the caller's org. Questions only: no answers, no `matchable`. |
| `GET /api/forms/responses?surface=` | The caller's OWN latest answers to those forms, keyed `formKey → fieldKey`. |
| `PUT /api/forms/responses` | `{ definitionId, answers }`, `.strict()` — a body naming a `userId` is a 400; the person is always the session. A form the caller is not asked (another org's, a draft, another audience) is 404. Validated by `saveFormResponses()` with `validateResponse()`. A key sent empty (`null`, `''`, `[]`) clears that answer across every version of the form; a key left out is untouched. |

Selection lives in `src/lib/forms/active.ts` (`activeForms`, `publicForm`, `ownAnswers`).

## Matching on answers (#1803)

A field with `matchable = true` (only SELECT, MULTI_SELECT, BOOLEAN, NUMBER, SCALE — `canBeMatchable()`)
becomes the matching dimension `customField:<fieldKey>` (`customFieldDimension()` in
`src/lib/matching/dimensions.ts`). The answer's shape picks the comparison: exact for a string or a
boolean, shared options over the mentee's list for a MULTI_SELECT, closeness for a number —
matched within `config.tolerance` (default 0), the ratio falling to 0 at `tolerance + 1` apart.
Either side unanswered is *not applicable* (the same 0 for every mentor).

- **Bulk only.** `src/lib/matching/customAnswers.ts` loads the org's matchable keys and every answer
  of the people in a pass in two queries; `loadMentorPool` / `loadMentees` / `loadPairForScoring`
  attach them as `customAnswers`. The unit test (`e2e/custom-field-matching.unit.spec.ts`) pins it:
  a 200 × 40 pass is two queries per side, and scoring the pairs touches no database.
- **Only matchable questions.** The rule editor lists them (`customFields` on
  `GET /api/admin/matching/rule-sets`), and a save naming any other key — free text, an archived
  field, another org's question — is `400 not_matchable_field`. A non-matchable key never even
  loads answers, so a simulated draft cannot read free text either.

## Every signed-in surface (#1803)

`DynamicFields` is mounted on each surface with its own `surface`: `PROFILE` (`ProfileForm`),
`ONBOARDING` (the mentee wizard's last step, the mentor wizard's capacity step) and
`MENTORSHIP_REQUEST` (`MentorshipRequestPanel`, saved before the request is posted so the matcher
reads them for it). Each host checks the questions first with `validate()` and saves nothing when a
required answer is missing.

An admin reads a person's answers on `/admin/candidates/[id]` and `/admin/mentors/[id]`
(`FormAnswersPanel`, fed by `GET /api/admin/users/[id]/form-answers` — `user.read`, the caller's
tenant only, another tenant's user is 404). Options are shown as their labels, never their stored values.
The same card stands on a mentor application (`stagedFormAnswers()`), before the decision carries the
answers onto an account.

Everybody's answers to one form are on `/admin/forms/[id]/answers` (`answersOverview()`; the counting is
pure in `src/lib/forms/answerRule.ts`): the latest answer per person and question across every version, a
bar per possible answer that filters the people, and the same list as CSV
(`/api/admin/export/form-answers`). The route asks for `user.read`, because it names people.
For a live PROFILE form the page also counts who still owes an answer (`owesAnswers()`: a required question
open, or nothing said at all) and reminds them by `form.remind`, at most once a day per person
(`src/lib/forms/answerReminder.ts`). A dormant first contact is never reminded.

## Public forms (#1803)

The per-mentor apply link (`/apply/[mentorId]`) and the become-a-mentor form (`/apply-as-mentor`) ask
the org's `REGISTRATION` questions for MENTEE resp. MENTOR. There is no session, so the org comes from
the link: `GET /api/forms/public?for=apply&mentorId=…` (the mentor's org) or `?for=mentor-application`
(the default org) — questions only, listed with its reason in `scripts/route-auth-baseline.json`. The
host posts the answers inside its own request (`formAnswers: [{ definitionId, answers }]`), and
`checkPublicAnswers()` (`src/lib/forms/publicAnswers.ts`) validates every live form — required
questions included — **before** anything is created (`400 invalid_answers`).

- `/api/apply` creates the account on the spot and writes the answers onto it (`writeStagedAnswers`).
- `/api/mentor-applications` stages them on `MentorApplication.formAnswers`; they are carried onto the
  mentor account by `carryMentorApplicationAnswers()` — when an approval promotes an existing account,
  or when the invitation it sent is registered — and then cleared from the application. The erasure
  sweep clears the column too.
