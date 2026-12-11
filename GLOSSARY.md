# Fork restructuring and upstream sync

The words for how this fork reorganises upstream's code into modules and keeps taking upstream's changes. One word per thing; the Vietnamese word used in `docs/refactor-plan.md` is in parentheses. Terms of the app itself (pages, databases, journal …) and general programming terms are not here.

## Repositories

**Upstream**:
The original project `yannicschuller/flowplan`, git remote `upstream`; its sources still live in `lib/` and `components/`.
_Avoid_: origin (that is the fork's own remote)

**Fork**:
This repository (`anhdd-kuro/flowplan`), which keeps upstream's product but owns its own layout, tooling and pnpm.

**Sync** (lần sync):
One pass of bringing an upstream range into the fork: mapping, port list, merge, ports, lockfile, verify suite, baseline. Procedure: `.claude/skills/sync-upstream/SKILL.md`.
_Avoid_: update, rebase; "merge" is only the merge commit inside a sync

**Upstream-Reviewed**:
The trailer in a sync's merge commit holding the full upstream sha it merged; the start of the next port list.

## Layout

**Module**:
A folder `modules/<m>/` that owns one area of the code; the unit of layers and boundaries. Every upstream file is assigned to one (`.claude/skills/sync-upstream/modules.json`).

**`ui/` folder**:
`modules/<m>/ui/`, where a module's React components and their style sheets live (what upstream keeps in `components/`).
_Avoid_: "the ui module" for this; see the flag below

**Layer**:
A rank of modules; a module may import lower layers and same-layer peers without a cycle, never a higher layer (`scripts/modules/layers.json`). Low to high:
- **base**: `shared`, `i18n`
- **platform**: `platform`
- **ui**: the `ui` module (design-system components and the client-safe code they and the frame share: page image types with their validation schemas and helpers, keymap, client prefs and their browser stores, the workspace live signal in the browser, page locations, date formatting, the bridge to the native apps, the phone-width check and the anchored popover that is a bottom sheet on phones), `settings-kit` (the building blocks of settings screens that features use for their own panels and that know no feature: level-aware cards and rows, the settings dialog layout, the settings level, the section list, the onboarding goals, sources and the getting-started checklist data)
- **instance**: `instance` (the instance's own configuration that auth, workspaces and every feature read, knowing none of them: the instance settings, the list of features that can be switched off, the read-only state of a moving instance, version and licence, upload size limits, the group keys of limits, the update-notes level)
- **cross-cutting**: `auth`, `workspaces`, `admin`, `feature-modules`, `appearance`, `notifications`
- **page-access**: `page-locks`, `record-access`, `files`
- **document-model**: `document-model` (the editor schema, the Yjs ↔ HTML conversion, a record's stored document with its writes and versions, document size, revision, lineage and authorship, server-side rewrites, the share-link projections, the document's live channel and the page helpers features share: page path, mode and width, covers, archive, presence, text links, embeds, library, and a comment's stored content with what reads it on the server, the attachment cleanup of comments, where a text comment sits in the document and a page's inline comments in an archive, and which block extensions a published page shows), `database-model` (the model of a database, pure except six files that read the database – related-data, relation-sync, repeat-records, ticket-refs, synced-attendees, issue-sync-queue – and page-open-pref-client, a browser store with state of its own, and in ui/ the database picker that lists databases by the model's own grouping: schema and settings types, filters, rollups, field formats, the data of each view, what a new database starts with)
- **editor-kit**: `editor-kit` (the editor's plugins and helpers that features build on and that know no feature, the link icons among them, and the dialogs of the Flowplan Marketplace that features open)
- **feature**: every module not listed elsewhere (the default)
- **screens**: `screens` (the two host screens, which show the UI of most features and take what they need from above through slots, and the parts only the database view shows: its tools menu and panels, the calendar view; and the time report, which the settings show as well)
- **settings**: `settings`
- **shell**: `app-shell`
- **api**: `api` (the command API `api.ts` and the OpenAPI document `openapi.ts`, which compose every feature, the data steps of the migrations `data-steps.ts`, and the worker jobs `worker-jobs.ts` with the worker entry `workers/job-worker.ts`)
`app/` sits above all layers and nothing imports it.

**Feature module**:
A module in the feature layer.
_Avoid_: confusing it with the module named `feature-modules`, which is cross-cutting and decides which features are switched on; the list of features itself is `modules/instance/feature-modules.ts`

## Boundaries

**Boundary violation**:
An import from one module into another that breaks the layer rules, counted per file-to-file edge (`scripts/modules/boundaries.mjs`). A file under `lib/` or `components/` also fails the check, as a violation of its own.

**Upward** (đi ngược tầng):
A violation where the imported module is in a higher layer.

**Peer-cycle** (tạo vòng cùng tầng):
A violation where the two modules share a layer and sit in one cycle of that layer's import graph.

**Type-only**:
A violation that exists only in type positions (`import type` and the like); counted in its own list, and still a violation. Every other violation is a runtime one.

**Baseline**:
The committed list of violations that exist today (`scripts/modules/boundaries-baseline.json`); `pnpm test` fails on any edge not in it and on any entry that no longer violates. It only shrinks, except in a sync, where new upstream code may add entries.
_Avoid_: allowlist

## Restructuring

**Knot** (nút thắt, nút):
A file that many modules import for a small part of it, so that cutting that part out removes many violations at once (step 4a).

**Knot cut** (cắt nút):
The commit that moves a knot's widely-used part into a lower module, verbatim, and records it.

**Whole-file move**:
Moving an upstream file unchanged to its module; recorded as the file's module in `modules.json` and performed by `.claude/skills/sync-upstream/move.mjs`.

**Redirect**:
A record that some exported names left one fork file for another (`.claude/skills/sync-upstream/redirects.json`); `.claude/skills/sync-upstream/redirect-imports.mjs` uses it to re-point upstream's import lines.

**Split file**:
A fork file that some exports left, the `from` of a redirect (`modules/journal/journal-extras.ts`, `modules/auth/auth.ts`, …).

**Rewrite**:
A record that the fork re-implemented upstream declarations instead of moving them (`.claude/skills/sync-upstream/rewrites.json`), so upstream's edits to them must be ported by hand.

**Data-steps provider**:
What `modules/api/data-steps.ts` registers with `platform` when it loads (`registerDataSteps` in `modules/platform/data-steps-registry.ts`: `runDataSteps`, `failedDataSteps`), so the database's opening runs the data steps without `platform` importing the features they read. An entry point that opens the database without loading that file gets "Data steps are not registered" from every query on that database handle, also if it loads the file later (`closeDatabase()` and `reopenDatabase()` drop the handle; a new one with an opening of its own follows: on SQLite inside `reopenDatabase()`, whose upload cleanup queries the file it opens at once, on PostgreSQL and after `closeDatabase()` with the next query); the entry points: `docs/architecture/modules.md` "Data steps".

**Job worker start**:
How a worker thread of `modules/platform/worker-pool.ts` starts, which `modules/api/job-worker-start.ts` registers with `platform` when it loads (`registerJobWorker` in `modules/platform/job-worker-registry.ts`): it holds the `new Worker(new URL("./workers/job-worker.ts", import.meta.url))` the bundler needs, so `platform` names neither the worker entry nor the job list (`modules/api/worker-jobs.ts`) with its features. A process that sends a job without loading that file gets "The job worker is not registered"; the entry points: `docs/architecture/modules.md` "Worker jobs".

**Host** (host screen):
One of the two screens that show the UI of most features: the editor (`modules/screens/ui/editor.tsx`) and the database view (`modules/screens/ui/database-view.tsx`), in a layer of their own, `screens`, between `feature` and `settings`. A feature file that shows one inside itself calls `loadHost("editor" | "databaseView")` (`modules/ui/host-slots.ts`) instead of importing it; `modules/app-shell/ui/host-registration.ts` registers the loaders. No file of the feature layer or below loads a file of the screens layer (`tests/host-loads.test.ts`); a type such a file needs from a host lives in a lower module (`DatabaseData` in `modules/database-model/database-data.ts`). Rules and entry points: `docs/architecture/modules.md` "Hosts and slots".
_Avoid_: "host" for the page that holds a synced block or a linked database (the app's own sense, `syncedUsage.hosts`)

**Slot**:
A value a host takes from a layer above its own with `slot(name)` (`modules/ui/host-slots.ts`), registered as one object by `modules/app-shell/ui/host-registration.ts` (today `SidePanel`, the shell's docked side panel, and `useSoftKeyboard`, the shell's keyboard hook, which the editor calls as its own hook). A missing host or slot registration throws at once, naming the registration file.
_Avoid_: the concurrency slots of `modules/platform/concurrency.ts`, which are an app term

**Provenance** (bản đồ nguồn gốc):
Where each piece of upstream code lives in the fork, at three levels: file → module (`modules.json`), exported name → file (`redirects.json`), re-implemented declaration → fork files (`rewrites.json`).

**Untangle** (step 4b, untangle từng module):
Restructuring one module at a time, after it has left the module cycle, with the `/kuro-untangled` skill; unlike a knot cut it may change function bodies.

## Porting

**Port**:
To carry an upstream change by hand into the fork file where that code now lives.
_Avoid_: cherry-pick

**Port list** (danh sách port):
The per-declaration report of what the fork must do with an upstream range (`.claude/skills/sync-upstream/port-list.mjs`). Each declaration has one category:
- **auto**: the merge carries it.
- **moved**: the declaration lives in another fork file (a redirect, or a private helper found there); apply the change there.
- **new-in-split-file**: added next to or using moved code in a split file; the hint names where it probably belongs.
- **rewritten**: the fork has its own version; port by hand.
- **unmapped**: the file has no fork path yet; map it first.
- **gone**: the fork deleted it and no record says where it went; decide.
- **other**: a non-code file.

**Moved base / moved tip**:
The merge base and the upstream tip after `move.mjs` and `redirect-imports.mjs` have rewritten them into the fork's layout; a sync three-way-merges HEAD against these two.

**Mirror branch** (nhánh mirror):
The local branch `upstream-moved`, one commit per sync whose tree is the moved tip, so `git diff upstream-moved~1 upstream-moved -- modules/<m>` shows upstream's change in fork paths.

**Verify suite** (bộ verify):
The checks run after a sync or a knot cut: typecheck, tests, i18n with `locales/` unchanged, `check:fast`, build with `check:standalone`.

## Flagged ambiguities

- **"ui"** names three things: the `ui` layer, the `ui` module (`modules/ui/`) and every module's `ui/` folder; hence `modules/ui/ui/`, which the plan wants renamed. Say "the ui module" or "the `ui/` folder".
- **"moved"** names three things: a whole-file move (`modules.json`), the port-list category `moved` (a redirect), and the moved base/tip (trees after `move.mjs`). Say which.
- **"rewrite"**: a `rewrites.json` record, but `move.mjs` and `redirect-imports.mjs` also "rewrite" import specifiers. Use "rewrite" for the record only; for specifiers say "re-point".
- **"nút"** in the plan is both the knot (a file) and its cut (a commit: "6 nút cắt được", "mỗi nút một commit").
- **"cycle"**: a peer-cycle is between modules of one layer; the plan's "vòng import mức file lớn nhất" (largest file-level cycle, 435 files) is between files across all modules.
- **Provenance level three**: the plan describes one new map holding both `moved` and `rewritten` statuses; the tools put moved names in `redirects.json` and only re-implementations in `rewrites.json`.
- **"host"** names the host screens (this glossary) and, in the app's code, the page that holds a synced block or a linked database. Say "host screen" where it is unclear.
- **"screens"** is the layer and module of the two host screens and the parts only the database view shows (its tools menu and panels, the time report, the calendar view); the settings screen, lock screens and the app's other screens are not in it.
- **"slot"** names a host's slot (this glossary) and the concurrency slots of `modules/platform/concurrency.ts`.
- **"khoanh vùng"** (the sync strategy, 2026-12-07) means locating each upstream change in the fork, not avoiding conflicts; there is no English term for it yet besides "every upstream change points at its fork location".
