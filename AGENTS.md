## This is a fork with its own layout

A fork of `yannicschuller/flowplan` whose sources moved from `lib/` and `components/` into modules with import layers: `docs/architecture/modules.md`. Words for this work: `GLOSSARY.md`. Plan and status: `docs/refactor-plan.md`.

- Code goes in `modules/<m>/`, React components and their style sheets in `modules/<m>/ui/`. `lib/` and `components/` stay empty; a file there fails `pnpm test`.
- `pnpm test` runs the boundary check (`tests/module-boundaries.test.ts`). A new violation is fixed, not added to `scripts/modules/boundaries-baseline.json`; an intended one is justified in the commit message. Outside an upstream sync the baseline should only shrink (`node scripts/modules/boundaries.mjs --write-baseline`).
- Moving or re-implementing upstream code records it in the same commit, so the next sync can find it:
  - whole file to another module → `.claude/skills/sync-upstream/modules.json`
  - exports cut into another file → `.claude/skills/sync-upstream/redirects.json`
  - declarations re-implemented → `.claude/skills/sync-upstream/rewrites.json`
  - an upstream test file changed or deleted → `.claude/skills/sync-upstream/rewrites.json` (`from` = the test file, `note` = why), then `node .claude/skills/sync-upstream/upstream-tests.mjs --accept <file>`; `tests/upstream-tests.test.ts` fails without them
- Bringing in upstream changes: the `sync-upstream` skill (`.claude/skills/sync-upstream/SKILL.md`).
- Package manager: pnpm. `package-lock.json` stays deleted.

## Code review

- OCR lists the files and rules, codegraph impact finds callers outside the diff. Name it in every review brief.
- Fix every edge case that can lose or corrupt data, expose data, leave work permanently stuck, or show a wrong result as correct, however rare. If likelihood or impact is unclear, fix it.
- Add a gotcha line instead of code only when the case is hard to reproduce, almost never seen, and small in impact.
- Gotcha line: `- YYYY-MM-DD <feature>: <trigger> → <what the user or operator sees> (`<path>`, `<symbol>`).` Place it per [Living Notes](#living-notes).
- Review the diff and the callers and tests it touches. A finding must come from this change; an existing issue is listed once as pre-existing, not fixed.
- Report only the four consequences above. No style, naming or refactor ideas.
- Each finding gives a concrete trigger sequence and consequence, marked `REPRODUCED` or `INFERRED`. No "could" or "might" without a trigger.
- Give the smallest fix: no redesign, new abstraction, dependency or feature. A risk outside the change becomes a gotcha line or follow-up note.
- Skip what the brief or an existing gotcha line already accepts. Stop after three rounds; later rounds only re-check earlier fixes.

## Living Notes

Gotcha lines from code review (format in [Code review](#code-review)), newest first. Delete a line when its case is fixed in code.

- 2026-12-11 workflow node registry: a new entry point runs workflow steps (engine `executeStep`, inline walk) without loading `modules/workflows/queue.ts`, `modules/api/data-steps.ts` or the job worker → an inline run fails with `NodeImplsNotRegisteredError` naming `@/modules/workflows/nodes/index`; a queued step throws before its `try` and is claimed again after each lease expiry, so the run stays pending; no step is silently skipped (`modules/workflows/node-registry.ts`, `registeredNodeImpls`; `modules/workflows/engine.ts`, `executeStep`).
- 2026-12-11 workflow node registry and content locale: a production build keeps separate module copies for instrumentation and route handlers, and an inline workflow node started by a request builds a text with `ct()` → the text comes out in the default language instead of the reader's, because the node code runs from the instrumentation copy of `content-locale` (module-local AsyncLocalStorage); no current inline node does this (`modules/workflows/node-registry.ts`; `modules/platform/content-locale.ts`).
- 2026-12-11 push dispatch slot: a security incident, an AI quota alert, a reactivation request or an API notification is created in a route bundle, process or job-worker thread whose imports never reach `modules/notifications/push.ts` (e.g. `app/api/ai/[...path]`, `modules/api/worker-jobs.ts`) → its push and chat-app messages go out only when the primary process's push/messenger workers next run (up to 30 s / 15 s later) instead of at once; the notification and its queued deliveries are stored either way (`modules/notifications/push-dispatch.ts`, `dispatchPushNow`; callers in `modules/auth/security-detect.ts`, `modules/ai/quota.ts`, `modules/auth/dormant-accounts.ts`, `modules/api/api.ts`).
- 2026-12-11 webhook emit leaf: new code sends a record or whiteboard mention from a process that never loads `modules/api/api.ts`, the API route or `modules/workflows/queue.ts` → the workflow mention trigger is skipped without an error; webhook deliveries still go out, but only when the webhook worker picks them up, up to 30 s later (`modules/notifications/webhook-emit.ts`, `registerWebhookDispatch`, `registerMentionEvent`).
- 2026-12-11 meeting series (upstream, pre-existing): someone cancels one occurrence of a series and then edits only the meeting's title → the edit dialog sends the rule without `exclude`, so the cancelled occurrence comes back (`modules/scheduling/ui/meeting-dialog.tsx`, `save`; `meetingRule`).
- 2026-12-11 offline record contents (upstream, pre-existing): a waiting row update names a file only inside its `cells` (`/api/files/<id>`) on a page not kept offline, and someone turns record contents off → the row is kept but its cached file is deleted, so the attachment no longer opens offline (`modules/offline/ui/offline.ts`, `lockedKeys`; only a top-level `fileId` protects a file).
- 2026-12-11 Tailwind rem breakpoints: a browser whose default font is below 16px (e.g. 12px) in a window between 37.5rem and 600px wide opens a sheet dialog that sets an `above-sheet:` width (e.g. the whiteboard's ports and cables) → the legacy sheet rule (`max-width: 600px`) and the utility both apply, the utility wins, and the sheet stops short of the screen's edge (`modules/ui/ui/tailwind.css`, `above-sheet`; `app/mobile-ux.css`, `.modal.modal-sheet`; `modules/whiteboards/ui/rack-panels.tsx`, `PortsAndCables`).
- 2026-12-10 study offline ratings (upstream, pre-existing): a server update changes or removes the `study.reviews` input while ratings wait on a device, and the device then sends them → the server answers 400 for the batch and the device deletes all of up to 500 waiting ratings; normal use cannot trigger a 400 today (`modules/study/ui/offline.ts`, `flushStudyReviews`; `modules/study/study-review.ts`, `reviewsInput`).
- 2026-12-10 meeting reminders (upstream, pre-existing): an appointment without a UID is renamed after its reminder fired, and someone picks it again in the meeting block → the event key (`ics:<title>@<day>`) changes, the upsert clears `fired_at` and the attendees get the reminder a second time (`modules/meetings/meeting-reminders.ts`, `setMeetingReminder`; `modules/meetings/meeting-core.ts`, `meetingEventKey`).
- 2026-12-10 Tailwind colour-mix tokens: a browser without `color-mix()` (iOS Safari 16.1 and older) shows a status pill using a `*-soft` background (e.g. scheduling's "live"/"running now") → Tailwind's fallback paints the full colour behind same-coloured text, so the pill reads as a solid block; the old CSS dropped the background instead (`modules/ui/ui/tailwind.css`, `--color-ok-soft`/`--color-warn-soft`; `modules/scheduling/ui`).
- 2026-12-10 account merge (upstream, pre-existing): an admin merges an account that holds e2ee space keys → deleting the source membership fires `e2ee_member_removed`, which drops those keys before `move("e2ee_space_keys")` runs, so the target has no keys for those spaces until someone seals new ones (`modules/auth/account-merge.ts`, `mergeMemberships`, `mergeSingles`).
- 2026-12-10 offline refresh (upstream, pre-existing): an app file under `/_next/static` sends its headers and then stalls its body during a refresh → the refresh never ends, holds the offline refresh lock, and every later refresh answers `busy` until the tab closes (`modules/offline/ui/offline.ts`, `refreshNow`; `public/sw.js`, background refresh; no deadline on the asset fetch).
- 2026-12-09 catalogue parts: code navigates client-side (router.push, next/link) from one route to another, e.g. from `/templates` to `/share/…` → the root layout keeps the first route's head parts and texts of the second route's page code show in English on a Japanese page until a reload; no such navigation exists today (`app/layout.tsx`, `catalogHead`; `scripts/i18n-parts.mjs`, head parts).
- 2026-12-09 workflows and Japanese default: a workflow copies a checkbox into a select whose options are `Ja`/`Nein`, run by someone whose language is not German (now the default `ja`) → the checkbox becomes `はい`/`Yes`, matches no option and the run fails (`modules/workflows/values.ts`, `coerceToField`).
- 2026-12-09 whiteboard facilitation: an account merge moves a participant's private part and signs the source session out while that participant's private sync waits for the row lock → the sync gets 409, the retry 401, and signing in again reloads the tab and drops that unsaved private edit (`modules/whiteboards/whiteboard-facilitation.ts`, `privateSync`; `modules/whiteboards/ui/facilitation.tsx`).
- 2026-12-09 scheduling reminders (upstream, pre-existing): the worker exits after committing the `sched_sent` claim and before inserting the notifications → later rounds skip that occurrence and nobody gets its reminder (`modules/scheduling/reminders.ts`, `schedulingDueRound`).
- 2026-12-09 style snapshot: another process replaces the build folder after `snap` read the build's commit but before the server copied the build → the snapshot names the old build's commit and ID (`scripts/style-snapshot.mjs`, `snap`, `buildInfo`; `scripts/production-server.mjs`, `startProductionServer`).
- 2026-12-09 file duplicates (upstream, pre-existing): a merge reads a participant's private whiteboard part, the participant's private sync commits, then the merge writes its rewritten bytes → the participant's private edit is lost (`modules/files/file-duplicates.ts`, `rewritePrivateBoards`; no row lock).
- 2026-12-09 file trash (upstream, pre-existing): a restore reads the trashed file, the retention job purges it and commits, then the restore updates no row → the person sees the file as restored, but it is gone (`modules/files/file-trash.ts`, `restoreFile`, `expireTrashedFiles`).
- 2026-12-09 search index (upstream, pre-existing, PostgreSQL): a record edit commits after the indexer read the record but before it deletes the dirty key → the key is deleted and search shows the old text until the next edit (`modules/search/search-index.ts`, `processSearchIndex`).
- 2026-12-09 home activity widget (upstream, pre-existing): a readable record with `updated_at` NULL reaches the feed → the widget request fails with HTTP 500 (`modules/home/home-widgets.ts`, activity record items, `.replace()` on the date).
- 2026-12-09 saved record views (upstream, pre-existing): two saves at the same time both count 29 views → the person ends with 31, over the cap of 30 (`modules/tasks/cross-records.ts`, count then insert without a lock).
- 2026-12-09 port list CSS: the fork deletes a rule and upstream changes the breakpoint of its `@media` → both items show as `auto`, though the merge conflicts there (`.claude/skills/sync-upstream/port-list.mjs`, `analyzeCssFile`).
- 2026-12-09 Tailwind prefix guard: a converted class written as an unquoted hex-escaped attribute value (`[class~=\68 tml-x]`) or in an `@scope` nested inside a style rule → no prefix violation is reported (`.claude/skills/sync-upstream/css-rules.mjs`, `classesOf`).
- 2026-12-09 Tailwind lint guard: an `.oxlintrc.json` override with a basename-only `files` entry (`card.tsx`), or an `ignorePatterns` entry with a trailing space or matching dot files, turns lint off (also `shadcn/no-restyle`) in a converted folder → the guard still reports agreement (`scripts/modules/tailwind-converted.mjs`, `lintFolders`, `ignoredConverted`, `restyleProblems`).
- 2026-12-09 table ownership check: SQL whose table name is built by string concatenation (`"SELECT 1 FROM " + "card_states"`) → `tests/table-owners.test.ts` passes although a lower or peer module uses the table (`scripts/modules/table-users.mjs`, `isSqlOn`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
