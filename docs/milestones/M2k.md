# M2k: Brothers' points system (open scoring by participation, officer awards, monthly close, MC term totals)

**Branch:** `milestone/M2k-points`, branched from `main` **after M2j has merged** (build order: M2d, M2i, M2f, M2e, M2g, M2h, M2j, **M2k**). Worktree: `.claude/worktrees/milestone-M2k`. M2k touches:
- `apps/member`;
- `supabase/`: one migration sub-range of band 99, on **DB slot 8**, with pgTAP and no edge function;
- `scripts/`: only if band 99 is not yet in `KNOWN_BANDS`;
- `docs/`.

It never touches `apps/web`. M2k.0 re-verifies every fact it names against `main` before any item starts. This is a specification only; nothing here is built yet.

**Source.**
- **The owner's rules of 2026-12-28 (binding).** They are listed under "Owner rules" below.
- **The board document "СИСТЕМА ЗА ТОЧКУВАНЕ НА БРАТЯ".** It gives the 18 activities, their points and the official ×2 rule. It is summarised in the private intake, `old-app-review/board-docs-review-2026-12-28.md`, section B.1. No personal data from that file is used here.
- **The board document "СИСТЕМАТА BLUEPRINT".** It describes the "12-week year" method. Its 12-week cycles, the weekly execution score and the lead/lag indicators are taken here. Its full planner is a later milestone.

**Goal:**
1. **Points from real participation.** Every brother earns points automatically for being *present* at rituals, national events, rehearsals and other chapter events. The source is always approved minutes or an attendance sheet, never an RSVP.
2. **Open scoring.** Every brother sees the points of every brother of his chapter. A parent sees their own child's points.
3. **The four officers run it.** These are the Master Councilor (MC), the Senior Councilor (SC), the Scribe (Secretary) and the Junior Councilor (JC). They record the activities the app cannot see. They propose exceptional credits, which need all four to approve. The MC may also award alone, with a reason.
4. **One term, measured.** Points count within the MC's one-year term, closed month by month. The chapter's total per MC term reflects that MC's work.
5. **Execution, not only results.** The term is cut into 12-week cycles. The MC keeps a weekly list of planned tactics, and the officers see a weekly execution score (the share of tactics done) next to the results. The execution score is a lead indicator; the points are lag indicators.

## Owner rules (binding, 2026-12-28)

- **Open scoring.** Every brother sees the points of every other brother in his chapter. Parents see their own child's.
- **Automatic, from participation, with real attendance only.** Points come from approved minutes or attendance sheets, never from an RSVP. This covers rituals, national events, rehearsals and other chapter events. Rehearsal is an event kind, and each event's kind or activity type decides its category.
- **Run by** the MC, the SC, the Scribe and the JC.
- **Exceptional credits:**
  - They need the approval of **all four** of these officers.
  - Separately, the **MC may award at his own discretion, alone**, with a required reason.
  - Every award and every correction is audited and append-only. A correction is a reversal entry, never an edit.
- **Never scored:** posts, comments, read confirmations, dues and donations.
- **Period:**
  - The MC's one-year term. A chapter's scores reflect its MC's work, so the app shows a chapter total per MC term.
  - Months are closed inside the term. A change to a closed month needs all four officers, or a system administrator.
- **Categories and points** come from the board document: 18 activities. The base points include rituals 30, national events 20 and rehearsals 15. Official activities count double.
- **From the 12-week-year method:**
  - 12-week cycles inside the term;
  - a weekly execution score for the chapter plan (the percentage of planned tactics done), owned by the MC;
  - lead versus lag indicators.

  A full 12-week planner is a later milestone.
- **Safety of minors:**
  - no "worst" or bottom lists;
  - no negative points.

  The officers get an "inactive for 6 weeks" list so that someone can phone the brother. Only the officers see it.
- **Elections are parked.** The National Councilor election and the new national bylaws are not part of M2k and are not specified here.

## Owner answers to the questions (binding, 2026-12-28)

The owner answered the questions at the end of this spec on 2026-12-28. They override the defaults wherever the text below still shows a default; where a section says otherwise, this list wins.

1. **Q1, privacy notice: build it now, switched off in production.** Every points object exists, but nothing is collected or shown until a system administrator turns on the setting `points_enabled` (`app.settings`, off by default). It goes on only after the privacy notice carries a paragraph on the open scoring of minors. The draft of that paragraph (bg and en) is in the PR description for the owner and counsel; it is not a legal version.
2. **Q2, who is scored: only active members.** Senior DeMolays, advisors and parents are never scored.
3. **Q4, donations are never scored, in any form: money, time or resources.** The category `time_resources` is removed. The catalogue has 17 activities plus the hidden `exceptional` row. Posts, comments, read confirmations and dues are never scored either.
4. **Q6, exceptional credits need unanimous approval of the four** (MC, SC, Scribe, JC).
   - When the credit is for one of the four, the Chapter Chairman (Представител на Обителта) votes in that person's place.
   - When an office is vacant, a system administrator votes in its place.
   - Separately, the MC may award alone at his discretion, 1 to 30 points, with a required reason.
5. **Q10, fully open.** Every member of the chapter sees all points of all members and how they got them, **reasons included**. The narrower reason visibility of the default is overruled. Parents see their own child's.
   - The safety of minors still holds: no bottom or "worst" lists, no negative points, and the "inactive for 6 weeks" list is for the officers only.
   - Because reasons are open, the reason dialog warns, more firmly, against health or family details and against naming other minors.
6. **Q5, Q8, Q11 and the period:** exceptional credits 1 to 50; MC discretion 1 to 30; the MC closes each month; entries are kept for the term plus 2 years; the period is the MC's one-year term, with 12-week cycles and the MC's weekly plan score as below.
7. **Unchanged defaults:** Q3 (no MC term: automatic awards wait as held sources), Q7 (one of the four records a catalogue activity alone), Q9 (the MC alone writes the weekly plan), Q12 (the Chairman reads what the four read and votes only in place of a conflicted, doubled or self-concerned officer).

**Build notes (M2k.0).** Database slot 5 for this build, not 8. `SCHEMA_VERSION` 23 to 25 (main is at 23). The authz reference is regenerated after `20260101000910`. PR #106 (the event `kind`) is not on `main` at M2k.0: M2k adds `events.points_activity` and derives nothing from `kind` except, once #106 has merged, `rehearsal`.

**Superseded advice.** The intake review (B.0 and B.2) advised that a brother never sees another brother's total. The owner decided the opposite: open scoring. The document's "collected without the brothers' knowledge" is therefore not followed. Scoring is open, so each brother sees his own entries and those of his brothers, reasons included, and the privacy notice must describe it (Q1, answered: off until the notice is published).

## Shared names (binding)

- **Migrations:** sequence `20260101995NNN`, a sub-range of band 99 after M2j's `20260101990NNN` files. pgTAP prefix `99_points_*`.
  - Band 98 already holds several features in sub-ranges, so this follows precedent.
  - If M2j has not merged when M2k starts, M2k.0 adds `99` to `KNOWN_BANDS` itself.
  - If `supabase/.remote-applied` exists at the base, every M2k migration instead gets a real UTC timestamp from `supabase migration new`. Band files are refused after the first production apply.
- `portBase` 6020.
- i18n namespaces `points` and `pointsDb`.
- `SCHEMA_VERSION` +2 over the value on `main` at M2k.0 (M2k.0 records it).
- **Band-order rule.** Band 99 applies last on a fresh reset, and M2k's sub-range applies after M2j's. M2k replaces no function of another milestone. The automatic awards hook in through **new** triggers on `public.chapter_minutes` and `public.attendance` only; they never replace the existing RPCs. A replacement turns out to be unavoidable only if a trigger cannot see the approval. In that case, take the **latest body on `main`**, add only the listed lines, and put the diff in the report.

## Items

| Item | Slug | Agent | Content |
|---|---|---|---|
| M2k.0 | (orchestrator) | orchestrator | Re-verify, band, permissions and grants, routes, audit vocabulary, catalogue seed, pinned counts |
| M2k.1 | `points-db` | builder (Sonnet) | All band 99 SQL for points: catalogue, ledger, sources, proposals, closes, plans, RLS, RPCs, pgTAP |
| M2k.2 | `points-auto` | builder (Sonnet) | Automatic awards from approved minutes and attendance sheets; the event activity field |
| M2k.3 | `points-views` | builder (Sonnet) | The chapter points table, the brother's view, the parent's view, the chapter total per MC term |
| M2k.4 | `points-officers` | builder (Sonnet) | The officers' console: record, MC discretion, exceptional proposals, reversals, monthly close, inactive list |
| M2k.5 | `points-cycles` | builder (Sonnet) | 12-week cycles, the weekly tactics list and execution score, the lead/lag panel |

**Order:**
1. M2k.1 alone, because it pins the contract.
2. M2k.2.
3. M2k.3 and M2k.4 together; their files are disjoint.
4. M2k.5.

**Reviewers** (the agents in `.claude/agents/`) run on every item, as for M2h and M2j:
- **`rls-auditor`**, two lenses:
  - *permissions*: the mock re-checks what the RPC checks, in the same order and with the same error class and key;
  - *sql-quality*: band 99 files only, `security definer` with `search_path` pinned, `internal.now()`, RLS forced, no write grant to `authenticated`, and no source of points from posts, comments, acks, dues or donations.
- **`i18n-brand-reviewer`**: real Bulgarian, members addressed with ти and parents with вие, "обител" for chapter.
- **`a11y-mobile-reviewer`**: 320, 360 and 390 px; tables that become lists; totals as text, not colour alone.
- **`test-writer`**: covers missing persona cases.

Every subagent and workflow agent runs on Sonnet (`model: 'sonnet'`), as `CLAUDE.md` requires.

## M2k.0 Orchestrator (done before the workflow)

**Re-verify against `main`.** Record each answer at the top of the PR description. Where `main` differs, fix the spec before stage 1.
- **Bands.** Bands in use: `ls supabase/migrations | cut -c9-10 | sort -u`. Check that `KNOWN_BANDS` contains 99 and that no file is named `20260101995*`.
- **Governance (M2e, band 94).** Check these as built:
  - `public.chapter_minutes`, with `status` in `draft`, `submitted` or `approved`, `approved_at`, `event_id` and `meeting_date`;
  - `public.minutes_attendance`, with `grp` `member`, `advisor` or `visitor`, `status` `present`, `absent` or `excused`, and `person_id` or `user_id`;
  - `public.office_terms`, with `office_code` `mc`, `sc`, `jc` or `scribe`, `starts_on`, `ends_on` equal to start plus one year minus one day, and `closed_on`;
  - `internal.office_capacities(actor, chapter)` returning `mc`, `scribe`, `sc`, `jc` and `chairman`, from the role or from an open, started term (DECISIONS "2026-12-28: M2e owner follow-ups", point 1).
- **Events.**
  - `public.events.category` has the values `meeting`, `ceremony`, `service`, `social`, `education`, `sports`, `conference` and `fundraiser`.
  - `public.attendance`: key `(event_id, user_id)`, status `present`, `absent` or `excused`, written only by `record_attendance`.
  - The obligatory-day tag (M2b).
  - **The owner's event-kind decision of 2026-12-28** says every event is a public ceremony or a closed (secret) work, with rehearsal as an event kind. If that work is on `main`, use its column and values. If not, M2k.2 adds `events.points_activity`, below, and the later kind work maps onto it.
- **People.** `public.person_records` (`id`, `claimed_user_id`, `chapter_id`, member type) and `public.parent_child_links`.
- **Engagement (M2j).**
  - `public.post_acks` exists and is not read by any M2k object.
  - The push payload rule: a title and a link only.
- **Mock.** `SCHEMA_VERSION`, `BASELINE_SCHEMA_VERSION`, the persona list, and `signInAsCustom` with office terms.

**Shared prerequisite edits.** One commit per bullet, before stage 1:
- **(a) Permissions** (`domain/types/access.ts`, the catalogue in `auth/permissions.ts`, new group `points`):

  | Permission | Who | Scope |
  |---|---|---|
  | `points.read` | member types `active`, `senior`, `advisor` (own chapter, through `memberTypes.ts`); `ch_chairman`; the national roles that read chapters (`exec_director`, `nat_rep`, `nat_sec`, `nat_coord`) | chapter; national for the national roles (aggregates only, see M2k.3) |
  | `points.manage` | `ch_mc`, `ch_sc`, `ch_jc`, `ch_sec` | chapter |
  | `points.admin` | `sysadmin` | system |

  Parents get no `points.read`. They read their linked child's own view through the link, as `payment.pay` with `linked: true` does. The office checks are not role checks: SQL calls `internal.points_capacity(actor, chapter)`, which returns `mc`, `sc`, `jc` or `scribe` from `internal.office_capacities`. A term holder without the role therefore acts too, as M2e recorders do. The mock mirrors this in `auth/policy.ts` (`pointsCapacity(subject, chapterId)`). Regenerate with `npm run db:gen`, which writes the next band-00 reference migration. Never hand-edit it.
- **(b) Matrix.** Add rows "Read chapter points" and "Manage points" to `auth/matrix.ts`, with a pointer to the M2k DECISIONS entry. `docs/ROLES-AND-PERMISSIONS.md` is imported and is not edited.
- **(c) Audit vocabulary**, 12 codes: `points.recorded`, `points.discretion_awarded`, `points.reversed`, `points.proposal_opened`, `points.proposal_voted`, `points.proposal_approved`, `points.proposal_rejected`, `points.proposal_withdrawn`, `points.month_closed`, `points.after_close_applied`, `points.plan_updated`, `points.catalogue_changed`. Add the entity types `points_entry`, `points_proposal` and `points_plan`. Automatic awards are system operations: they write ledger rows, not audit rows. The ledger is their trace.
- **(d) Routes, route access and nav:**
  - `chapterPoints` `/chapter/points`, tabs `?tab=table|terms`, gated by `points.read`;
  - `points` `/points` (own view), with `/points/:personId` for a linked child or for any brother of the reader's chapter;
  - `chapterPointsManage` `/chapter/points/manage`, tabs `?tab=record|proposals|close|inactive|plan`, gated by `points.manage` or `points.admin`.
  - Nav: "Points" (`Точки`) under My Chapter. A parent reaches the child's view from their child list.
- **(e) Repositories.** The `points` interface, an empty-signature mock and Supabase factories, and query keys.
- **(f) DECISIONS entry** "2026-12-28: brothers' points system (owner)", carrying the owner rules above and the defaults of the questions below.

## M2k.1 Database (band 99, `points-db`)

**Files:** `supabase/migrations/20260101995010_points_tables.sql`, `…995020_points_catalogue.sql`, `…995030_points_rls.sql`, `…995040_points_helpers.sql`, `…995050_points_rpcs_write.sql`, `…995060_points_rpcs_read.sql`, `…995070_points_audit_actions.sql`, `…995080_points_grants.sql`; `supabase/tests/database/99_points_*.sql`; `supabase/contracts/points.ts`; `supabase/tests/shape-manifests/points.json`.

**Catalogue.**
- **`app.points_categories`** has the columns:
  - `code text primary key`;
  - `name_bg`, `name_en`;
  - `base_points int check (base_points between 1 and 100)`;
  - `official boolean`;
  - `source text check (source in ('auto','recorded'))`;
  - `event_activity text null`;
  - `sort_order`, `active boolean default true`.

  `version int`, together with `app.points_catalogue_versions (version, effective_from date, changed_by, reason)`, makes the catalogue versioned. A change takes effect from the start of the next 12-week cycle. Only `points.admin` (sysadmin) changes it, through `points_catalogue_set(...)`, which is audited.
- **Seed: the activities of the board document, 17 after the owner removed donations (Q4).** "О" marks official; official points count ×2.

  | Code | Activity (bg / en) | Base | О | Source | How it is scored |
  |---|---|---|---|---|---|
  | `ritual` | Присъствие на ритуал (официално събрание) / Attending a ritual (official meeting) | 30 | О | auto | Present in approved minutes, or on the sheet of a ritual event |
  | `national_event` | Присъствие на национално събитие / Attending a national event | 20 | О | auto | Present on the sheet of a national-scope event |
  | `rehearsal` | Присъствие на репетиция / Attending a rehearsal | 15 | О | auto | Present on the sheet of a rehearsal event |
  | `sports` | Присъствие на спортно събитие / Attending a sports event | 10 | | auto | Present on the sheet of a sports event |
  | `mason_meeting` | Неформална среща с масон / Informal meeting with a Mason | 12 | | auto | Present on the sheet of an event with this activity |
  | `informal_event` | Други неформални събития (празненства, Ден на образованието и др.) / Other informal events (celebrations, Education Day, etc.) | 5 | | auto | Present on the sheet of a social or other informal event |
  | `brotherly_dinner` | Братска вечеря / Brotherly dinner | 5 | | auto | Present on the sheet of an event with this activity |
  | `organise_event` | Организиране на събитие / Organising an event | 20 | | recorded | Recorded by one of the four; the app suggests the organiser of each held event |
  | `project` | Разработване на проект или инициатива / Developing a project or initiative | 25 | | recorded | |
  | `logistics` | Логистична помощ (подготовка на залата, материали) / Logistics help (preparing the hall, materials) | 10 | | recorded | |
    | `presentation` | Презентация или лекция / Giving a presentation or lecture | 15 | | recorded | |
  | `training` | Участие в обучения / Taking part in training courses or events | 10 | | auto | Present on the sheet of an event with this activity; otherwise recorded |
  | `training_material` | Подготовка на обучителни материали или символична презентация / Preparing training materials or a symbolic presentation | 15 | | recorded | The app suggests it when the brother's library item is approved (M2g) |
  | `mentoring` | Наставничество на нов брат / Mentoring a new brother | 20 | | recorded | |
  | `candidate_prep` | Помощ при подготовка на кандидат за втора степен / Helping prepare a candidate for the second degree | 15 | | recorded | |
  | `brotherly_support` | Братска подкрепа или помощ / Acts of brotherly support or help | 10 | | recorded | |
  | `positive_image` | Действия за положителния образ на обителта / Actions that promote the chapter's positive image | 15 | | recorded | |

- **Formula** (from the document): total = official points × 2 + unofficial points. Each ledger row stores the base points, a multiplier of 1 or 2, and the resulting points. The UI shows "30 × 2 = 60".
- **Never scored.** No category or source may refer to posts, comments, chat, read confirmations, dues, payments or donations. pgTAP proves it:
  - no M2k function or trigger reads `posts`, `post_comments`, `post_acks`, `messages`, any `dues_*` table or any donation table;
  - the `code` check refuses the reserved codes `post`, `comment`, `ack`, `dues` and `donation`.

**Who is scored.** Owner answer (Q2): only active members (`member_type = 'active'`) of the chapter, officers included, from the person registry. A brother is identified by `person_id` (`public.person_records.id`), so a brother who has not claimed his account still earns points. `user_id` is filled once he claims. Seniors, advisors and parents are never scored.

**Term.**
- **The period is the MC's office term:** the open `office_terms` row with `office_code = 'mc'` for the chapter. Its `starts_on` and `ends_on` define it, one year less a day.
- `internal.points_term(chapter, date)` returns the term that covers the date.
- With no MC term recorded, the chapter has no open period. Automatic awards then wait as `held` rows in `points_pending_sources` and are booked when the term is recorded (Q3).
- A term ends early when the term row closes. The next MC term starts a new period, with totals from zero.

**Ledger.**
- **`public.points_entries`** is append-only. It has the columns:
  - `id`, `chapter_id`, `term_id references office_terms`, `person_id references person_records`, `user_id null`;
  - `category_code`;
  - `activity_date date`, and `booked_month date` (the first day of the month the row counts in);
  - `cycle smallint` (1 to 4, from the term start, see M2k.5);
  - `base_points int`, `multiplier smallint check (multiplier in (1,2))`, `points int check (points > 0)`;
  - `kind text check (kind in ('award','reversal'))`, `reverses_id uuid null references points_entries unique`;
  - `source text check (source in ('minutes','attendance','recorded','discretion','exceptional','after_close','system'))`, `source_ref uuid null`;
  - `reason text null check (reason is null or char_length(reason) between 5 and 300)`;
  - `created_by uuid null` (null for automatic rows), `created_at`.
- **Checks:**
  - a reversal has `reverses_id`, the same person, category and points as the row it reverses, and a reason;
  - an award has no `reverses_id`;
  - `recorded`, `discretion`, `exceptional` and `after_close` rows need a reason.
- **No update or delete grant, and a trigger refuses both,** even to the table owner outside a migration.
- **Totals are `sum(award) − sum(reversal)` over a set of rows.** Every reversal cancels exactly one earlier award, and only once (`reverses_id unique`), so a brother's total can never fall below zero. There are no negative points and no deductions for conduct. A reversal only cancels a mistaken or duplicated entry.
- **One award per person, category and source.** The automatic sync, M2k.2, computes the net state, awards minus reversals, per `(person_id, category_code, source, source_ref)` under an advisory lock on `source_ref`. It inserts only the difference: one award if the net is 0 and the brother should have it, one reversal if the net is 1 and he should not. Re-approving reopened minutes therefore never double-counts.

**Exceptional credits (all four).**
- **`public.points_proposals`** has the columns `id`, `chapter_id`, `term_id`, `person_id`, `points int check (points between 1 and 50)` (Q5), `reason` (5 to 300), `activity_date`, `proposed_by`, `proposer_capacity`, `state text check (state in ('open','approved','rejected','withdrawn','expired'))`, `after_close boolean`, `reverses_id uuid null`, `created_at`, `decided_at`. `after_close` and `reverses_id` let the same flow carry an after-close change or reversal.
- **`public.points_proposal_votes`** has the columns `proposal_id`, `capacity text check (capacity in ('mc','sc','jc','scribe','chairman','sysadmin'))`, `user_id`, `vote text check (vote in ('approve','reject'))`, `voted_at`, and `primary key (proposal_id, capacity)`.
- **Rules:**
  - Any of the four opens a proposal. The opening is his `approve` in his capacity.
  - The proposal is approved when **each of the four capacities** (`mc`, `sc`, `jc`, `scribe`) has an `approve`. One `reject` rejects it.
  - On approval, one `exceptional` award row is written, multiplier 1, category `exceptional`. `exceptional` is a catalogue row that is not shown in the activity list.
  - **Nobody votes on his own credit.** When the beneficiary holds one of the four offices, the Chapter Chairman votes in that capacity (Q6).
  - **Vacant office.** When one of the four offices is vacant, the proposal cannot pass. A system administrator may vote in place of the vacant capacity, with a reason (Q6).
  - **One person, one vote.** A person holding two capacities (for example the Scribe acting as JC) votes once. The other capacity is filled by the Chairman.
  - An open proposal expires after 30 days, as `expired`.
  - The proposer may withdraw it while open.
  - Each vote, approval, rejection, withdrawal and expiry is audited.

**MC discretion (the MC alone).** `points_award_discretion(p_person, p_points, p_reason, p_activity_date, p_request_id)`:
- caller capacity `mc` at the brother's chapter;
- `p_points` between 1 and 30 (Q5);
- a reason is required;
- never for himself (`self_action`);
- one `discretion` row, multiplier 1;
- audited.

There is no monthly cap by default (Q5). The console shows "awards by giver" per month so that all four see how it is used.

**Recorded activities (any one of the four).** `points_record(p_person, p_category, p_activity_date, p_reason, p_request_id)`:
- for `recorded`-source catalogue rows, and for the `auto` categories when the event had no sheet;
- caller capacity `mc`, `sc`, `jc` or `scribe` at the brother's chapter;
- never for himself (`self_action`);
- writes one `recorded` row with the catalogue points and multiplier;
- at most once per person, category and activity date;
- audited.

Recording a catalogue activity is a statement of fact, like attendance, so one officer suffices (Q7). The owner's "all four" applies to exceptional credits.

**Reversal.** `points_reverse(p_entry_id, p_reason, p_request_id)`:
- for any of the four on an entry of the open months;
- never on an entry about himself;
- writes one reversal row;
- audited.

**Monthly close.**
- **`public.points_month_closes`** has the columns `chapter_id`, `term_id`, `month date` (the first day), `closed_by`, `closed_at`, and `primary key (chapter_id, month)`.
- `points_close_month(p_chapter, p_month)`:
  - the MC closes (Q8);
  - only a month that has ended, and only in order, so the previous month must be closed first;
  - it notifies the other three officers;
  - audited.
- **After a close:**
  - **Manual changes.** A `recorded`, `discretion` or reversal row whose `activity_date` falls in a closed month is refused (`PT409 pointsDb.errors.monthClosed`). It goes instead through a proposal with `after_close = true`, which needs all four as above. A system administrator applies it alone through `points_admin_apply(...)`, with a reason, audited as `points.after_close_applied`. The row is written with source `after_close` and booked in the closed month.
  - **Automatic rows** (minutes approved late, a sheet filled late) keep their real `activity_date` but are booked in the **current open month**, so a closed month's totals never change. The brother's history shows both dates.
- The last month of a term is closed by the MC, or automatically 14 days after the term ends. The term's totals are then final.

**Weekly plan (lightweight, owned by the MC).**
- **`public.points_week_plans`** has the columns:
  - `chapter_id`, `term_id`, `week_start date` (a Monday);
  - `tactics jsonb`, an array of at most 15 `{id, text (1 to 140 chars), done boolean}`;
  - `updated_by`, `updated_at`;
  - `primary key (chapter_id, week_start)`.
- **Writes:** `points_plan_set(p_chapter, p_week_start, p_tactics)`, by the MC alone (Q9).
  - Allowed until the Sunday after the week ends.
  - After that, only `done` can change, until the cycle's review week ends.
  - Audited, with the counts and no text.
- **Reads:** the four and the Chairman read it.
- **Brothers** see only the week's execution percentage, on the terms tab.
- The weekly execution score is `done / planned`, or null when nothing was planned, never 0%.

**Inactive list.** `points_inactive(p_chapter)` returns the active members of the chapter with no `present` row, in approved minutes or on any sheet, in the last 42 days.
- **Visible only to the four, the Chairman and system administrators.**
- Ordered by name, never by points. Each row shows the date last present, never the points.
- A brother is excluded when he was excused at every meeting in the window, or is new and has been a member less than 42 days.
- **Contacted marker.** `points_inactive_contacted(p_person)` sets "contacted on <date>" by the caller, with no free text.
  - It hides the brother from the list for 14 days.
  - It is audited as a read of minors' data: it writes no entry, but it is listed in the officers' activity.

**Reads.**
- **`points_chapter_table(p_chapter, p_term_id default current)`**, for `points.read` at the chapter:
  - per brother: display name, total, official and unofficial subtotals, and counts per category;
  - **ordered by name**;
  - no rank numbers, no bottom list, no sort by ascending points (the UI offers name or highest first only);
  - hidden members keep their name with the avatar withheld, as in participant lists.
- **`points_person(p_person, p_term_id default current)`**, for:
  - the brother himself;
  - a linked parent, through `parent_child_links`;
  - a brother of the same chapter with `points.read`;
  - the four, the Chairman and system administrators.

  It returns the entries: date, booked month, category, base × multiplier, source label, the giver's office (not his name) for manual rows, and **the free-text `reason`, to every reader of the page** (owner answer Q10: fully open).
- **`points_chapter_terms(p_chapter)`**, for `points.read`: per MC term, the MC's display name, the term dates, the chapter total, the number of scored brothers, the average per brother, the official attendance rate (present ÷ eligible on official events), and the cycle totals.
- **`points_national_overview()`**, for the national `points.read` roles and system administrators: per chapter, the current term's total, average per brother, official attendance rate and weekly execution average. **No brother's name.**
- **Locked accounts** (pending, suspended, expelled) read nothing (`PT403 account_inactive`). Anonymous callers get no execute privilege.

**Notifications.**
- A brother gets one in-app notification per booked award, in category `chapter`: "You received points" ("Получи точки"). It carries no reason, no giver and no amount. Push follows the M2j payload rule: a title and a link only.
- Automatic awards from one source are grouped into one notification.
- An open proposal notifies the other capacities in category `approvals`.
- A month close notifies the other three officers.

**Errors** (`pointsDb.errors.*`): `monthClosed`, `notOfficer`, `selfAction`, `termMissing`, `proposalClosed`, `alreadyVoted`, `vacantOffice`, `alreadyRecorded`, `planLocked`, `categoryNotRecorded`, `outOfRange`.

**pgTAP** (`99_points_*`, persona matrix):
- **Personas:** sysadmin, national admin, Chairman, MC, SC, JC, Scribe, a JC by open term without the role, an ordinary member who is a minor, a senior, an advisor, a parent linked and not linked, another chapter's member, locked accounts, and `anon`.
- **Cases:**
  - every RPC refuses the wrong caller with the right error;
  - `self_action` holds for each officer;
  - a proposal passes only with four approvals, and one reject kills it;
  - after a close, a manual row is refused, an after-close proposal passes with four approvals, and the sysadmin applies one alone;
  - a reversal cancels exactly one row once, and a total never goes below 0;
  - the ledger refuses update and delete;
  - reasons are shown to a brother of the same chapter, to the brother and to his parent (owner answer Q10), and never to another chapter's member or an unlinked parent;
  - the inactive list is unreadable for members and parents;
  - the chapter table has no ordering by ascending points;
  - the never-scored guarantees above;
  - two consecutive resets.

## M2k.2 Automatic awards (`points-auto`)

**Files:** `…995090_points_event_activity.sql`, `…995100_points_auto.sql`, `99_points_auto_*.sql`, and the event editor field in `apps/member/src/features/events/…`.

**The event's activity.** If the owner's event-kind work (public ceremony / closed work, rehearsal) is not on `main`, add `events.points_activity text null check (points_activity in ('ritual','rehearsal','sports','mason_meeting','informal_event','brotherly_dinner','training','none'))`.
- **Default from `category`:**
  - `ceremony` → `ritual`;
  - `sports` → `sports`;
  - `social` → `informal_event`;
  - `education` → `training`;
  - `meeting`, `service`, `conference` and `fundraiser` → `none`.
- **Set by whoever may update the event,** until its sheet has a row.
- **A national-scope event** (`chapter_id is null`) always scores `national_event`, whatever the activity.
- The event editor shows "Points for attendance: <category> (<points>)" as a select in both languages. M2k.0 maps the kind work's values onto these if that work has landed.

**Sources** (a present row only; excused and absent give 0, never minus):
1. **Approved minutes.** When `chapter_minutes.status` becomes `approved`, each `minutes_attendance` row with `grp = 'member'` and `status = 'present'` gets a `ritual` award: 30 × 2, source `minutes`, `source_ref = minutes.id`, `activity_date = meeting_date`. When approved minutes are reopened (M2e), the sync reverses those rows. Re-approval awards again from the then-current list.
2. **Attendance sheets.** When a `public.attendance` row of a published event that has started is written or changed, the brother's award for that event is synced. It uses source `attendance`, `source_ref = event_id`, the event's activity category and multiplier, and `activity_date` = the event's start date in Sofia time. Only `present` scores. A change to `absent` or `excused` reverses the award.
3. **No double count.** When approved minutes carry an `event_id` whose sheet also has the brother present, only the minutes row scores. The sheet sync skips a person already awarded `ritual` for that event's minutes.
4. **Never an RSVP.** No trigger or function reads `rsvps`, and pgTAP proves it.

**Implementation:**
- `after insert or update` triggers on `chapter_minutes` (status) and `attendance` call `internal.points_sync_minutes(id)` and `internal.points_sync_event(id)`. Both are `security definer`, `search_path` pinned, idempotent, and take an advisory lock per source.
- A cancelled event (M2b) reverses its awards.
- A brother who is not an active member on the activity date is skipped.
- Rows land in the term covering `activity_date`. With no term, the source waits in `public.points_pending_sources (source, source_ref, queued_at)` and is booked when an MC term covering it is recorded.
- The nightly job (M4b `scheduled`) re-syncs sources changed in the last 7 days, as a safety net, and expires open proposals.

**pgTAP:**
- a present member is awarded once, even after repeated sheet saves;
- `excused` gives nothing;
- a switch from present to absent reverses the award;
- reopened minutes reverse and re-approval re-awards, with one net award;
- a national event scores 20 × 2;
- a rehearsal scores 15 × 2;
- a sports event scores 10 × 1;
- a sheet plus minutes for the same event scores once;
- an RSVP of going with no sheet scores 0;
- a late sheet in a closed month books into the open month;
- no term means pending, and recording the term books it.

## M2k.3 Points views (`points-views`)

**Files:** `apps/member/src/features/points/pages/{ChapterPointsPage,PersonPointsPage}.tsx`, components, `src/i18n/fragments/points.{en,bg}.json`, the mock repository `data/mock/repositories/pointsRepository.ts`, the Supabase repository, hooks, and tests. The mock implements every rule of M2k.1 and M2k.2 with the same error class and key. A shared golden table, `supabase/fixtures/points-rules.golden.json`, is run by both pgTAP and Vitest, as the ritual rule's table is.

- **Chapter points** (`/chapter/points?tab=table`):
  - one row per brother: name, total, official/unofficial, and a "details" link;
  - sorted by name by default, or by "highest first";
  - no rank numbers and no ascending sort;
  - a header with the term ("Term of <MC name>, <dates>"), the current cycle and week, and the chapter total;
  - on phones, the table becomes a list.
- **Terms** (`?tab=terms`): one card per MC term, with the chapter total, the average per brother, the official attendance rate, the four cycle totals and the weekly execution average. This is the "reflection of the MC's work".
- **A brother's points** (`/points`, `/points/:personId`): the total and the formula ("Official 65 × 2 = 130, unofficial 45, total 175"), the cycle subtotals, and the history list with both dates. The reason is shown only where the read returns it.
- **The parent's view:** the same page for the linked child, reached from the parent's child list. Parents are addressed with вие.
- **Copy:**
  - a first-visit note says how points are earned, what is never scored and who runs it;
  - members are addressed with ти;
  - "обител" for chapter.
- **Tests:**
  - a page test with axe for each persona;
  - parents see their child only and get no chapter table;
  - a brother sees another brother's total and his reasons (owner answer Q10);
  - there is no ascending sort control.

## M2k.4 Officers' console (`points-officers`)

**Files:** `features/points/pages/PointsManagePage.tsx`, its dialogs, and the `pointsManage` keys of the fragment.

- **Record** (`?tab=record`):
  - pick a brother, a category (recorded categories, plus auto categories for events with no sheet), a date and a reason;
  - suggestions: organisers of held events, approved library items by brothers (M2g), and held events with no sheet;
  - the reason dialog warns against health or family details and against naming other minors, as the M2g reject dialog does.
- **MC discretion:** the same form with points (1 to 30), shown only to the MC.
- **Proposals** (`?tab=proposals`):
  - open an exceptional credit;
  - vote on open ones;
  - each shows the four capacities with ✓, ✗ or "waiting", in text as well;
  - history.
- **Reverse:** from any entry of an open month, with a reason. For closed months, the button opens an after-close proposal instead.
- **Close** (`?tab=close`):
  - months of the term with their state;
  - "Close <month>" for the MC, with a summary first (entries, brothers, total);
  - the system administrator's "Apply after close" action.
- **Inactive** (`?tab=inactive`):
  - the outreach list, with the copy "Check in with these brothers: no attendance in 6 weeks";
  - name, last present, and "Mark as contacted";
  - no points shown;
  - for officers only.
- **"Awards by giver"** per month, for the four and the Chairman.
- **Tests:**
  - persona coverage for each action;
  - a dialog focus test;
  - an e2e flow: the Scribe records; the MC proposes and the SC, JC and Scribe approve, so the entry appears; the MC closes the month; a later reversal of that month becomes a proposal.

## M2k.5 Cycles and execution (`points-cycles`)

**Files:** `features/points/components/{CycleBar,WeekPlan,LeadLagPanel}.tsx`, the domain rule `domain/rules/pointsCycles.ts` (pure), and tests.

- **Cycles.** The term of 52 weeks is four cycles of **12 execution weeks plus one review week** (weeks 1 to 12 and 13, 14 to 25 and 26, and so on), counted from the MC term start. Any days beyond week 52 belong to cycle 4's review. `cycle` on each ledger row comes from `activity_date`. `domain/rules/pointsCycles.ts` and `internal.points_cycle(term_start, date)` share a golden table.
- **Weekly plan** (`?tab=plan`, the MC):
  - this week's tactics (up to 15 short lines) with done boxes;
  - the next week prepared ahead;
  - the past weeks of the cycle, read only except for `done`.
- **Execution score:** per week, `done ÷ planned` as a percentage. Per cycle, the average of planned weeks. The 12-week-year guide marks 85% as the target and shows it as text.
- **Lead/lag panel** (the four and the Chairman), for the current cycle against the previous one:
  - **Lead indicators:** the weekly execution score, the official-event attendance rate, events held versus planned, and inactive brothers contacted.
  - **Lag indicators:** the chapter's points, the average per brother, brothers active in the cycle, and new initiates (from minutes ballot results, as counts only).
- **Brothers** see the cycle bar and the weekly percentage on the terms tab, nothing more.
- **Later milestone, noted only:** the full 12-week planner. That means cycle goals, tactics with owners and due weeks, the weekly ОСАМ БОРД check-in (cycle results, week score, issues, intentions) and the 13th-week review. It builds on `points_week_plans` and replaces its editor.

## Out of scope

- Badges and certificates.
- The optional top-N recognition at the end of a cycle.
- Kudos.
- Mentor pairing and "My path".
- A service log.
- Claims by brothers ("I did X").
- National recognition nominations.
- Points for seniors or advisors.
- Any link to DeMolay International awards. The app never computes or grants them. An evidence export (a brother's activity list for a date range) is a later item.
- The full 12-week planner.
- The National Councilor election and the national bylaws, which are parked by the owner.

## Checks

The milestone passes the repository's full check list:
- lint, typecheck, unit tests;
- pgTAP with two consecutive resets;
- `db:shape`, `db:gen:check`, and `check-migrations --base <M2K0_SHA> --lint`;
- functions tests;
- e2e with `--workers=1`, and e2e-db;
- the bundle scan.

It also passes the review lenses above. The `sql-quality` lens adds these checks:
- no M2k object reads `rsvps`, `posts`, `post_comments`, `post_acks`, `messages`, `dues_*` or donations;
- the ledger is append-only;
- no function returns a ranking by ascending points;
- the inactive list and reasons stay inside their audiences.

## Acceptance

1. A brother marked present in approved minutes gets 60 points, once. Marked excused, he gets 0, and his total never drops.
2. A brother present on a national event's sheet gets 40 points. Present on a rehearsal's, 30. Present on a sports event's, 10. Replying "going" alone gives nothing.
3. Every active, senior and advisor member of the chapter sees every brother's total and categories. A parent sees only the linked child's page. Nobody sees a bottom list or a negative number.
4. An exceptional credit appears only after the MC, the SC, the JC and the Scribe have all approved. The MC's own discretionary award appears at once, with his reason recorded, and never for himself.
5. After the MC closes March:
   - a March correction by an officer is refused and offered as a four-way proposal;
   - the system administrator can apply it alone with a reason;
   - minutes of a March meeting approved in April book into April.
6. The terms tab shows the chapter total of the current MC's term next to past terms, with the four cycle totals.
7. The officers see the inactive list and the lead/lag panel. A member or parent gets 403 on both, in SQL and in the mock.
8. Every award, discretionary award, vote, reversal, close and plan change has an audit row or a ledger row. No row is ever updated or deleted.

## Questions for the owner (answered 2026-12-28; see "Owner answers to the questions" above)

1. **Privacy notice.** Open scoring of minors needs one paragraph in the privacy notice: what is scored, who sees it, how long it is kept. That is a new legal version, and the owner said "keep the current texts for now". Default: M2k is built and tested, and is switched on in production only after that paragraph is published. Counsel to confirm.
2. **Who is scored.** Default: active members only, officers included. Should seniors (21+) be scored too?
3. **No MC term recorded.** Default: automatic awards wait and are booked when the term is recorded. Alternatively, use the calendar year until then.
4. **"Donating time, money or resources" (20).** The owner said donations are never scored. Default: the category stays as "giving time or resources", never money. Or drop the category altogether?
5. **Limits.** Defaults: exceptional credit 1 to 50 points; MC discretion 1 to 30 per award; no monthly cap, with "awards by giver" visible to all four.
6. **Conflicts in the four-way approval.** Defaults: when the credit is for one of the four, the Chairman votes in his place; when an office is vacant, the proposal waits, and a system administrator may vote in its place with a reason.
7. **Recording catalogue activities.** Default: one of the four records an activity alone, never for himself, as with attendance. Should recorded activities also need a second officer?
8. **Who closes the month.** Default: the MC. The term's last month closes automatically 14 days after the term ends.
9. **Weekly plan.** Default: the MC alone writes it; the four and the Chairman read it; brothers see only the weekly percentage.
10. **Reasons.** Default: the free-text reason of a manual award is visible to the brother, his parents, the four officers, the Chairman and system administrators, but not to other brothers, who see the category and points. Should reasons be fully open too?
11. **Retention.** Default: entries are kept for the term plus two years, then reduced to one yearly total per brother.
12. **The Chairman.** Default: the Chapter Chairman reads everything the four read, votes only in place of a conflicted or doubled officer, and awards nothing himself.
