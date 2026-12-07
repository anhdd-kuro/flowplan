# Kế hoạch refactor fork

Mục tiêu: tự quản lý codebase này về lâu dài — modular monolith, Tailwind v4, shadcn Base UI, Drizzle — trong khi vẫn lấy được bug fix từ upstream (`yannicschuller/flowplan`).

## Đã xong

| Việc | Commit |
|---|---|
| npm → pnpm, đổi owner sang `anhdd-kuro`, bỏ sponsor | `07582a06` |
| Chuyển `lib/` + `components/` (2.017 file) vào `modules/<module>/` (45 module) | `7329dd34` |
| Merge 50 commit upstream (đến `231d5488`) bằng `scripts/modules/sync-upstream.mjs`, 0 conflict | `ef7ead19` |
| Bước 3: check ranh giới module + baseline | `06eb1bbb` |
| Bước 4a: 6 nút cắt được bằng di chuyển nguyên văn (2.935 → 2.655 import runtime vi phạm) | `3706b8dd` … `8e56738b` |
| Merge 50 commit upstream tiếp theo (đến `5967a7e5`; chat, calls, scheduling), 4 conflict | `bb114088` |
| Sync 2026-12-08: 63 commit upstream (`f306709a..8bd47cba`; my tasks, cài đặt kênh chat, đổi tên thành viên, guest link cho cuộc gọi), 1 conflict | `6cf028cb` |

Layout hiện tại: `modules/<m>/` chứa logic, `modules/<m>/ui/` chứa React component. Commit `7329dd34` chỉ di chuyển file và sửa path; phụ thuộc giữa các module chưa đổi.

Chưa verify: GitHub CI (fork chưa có run nào — cần bật workflow trong tab Actions của repo).

## Bước 1 — Kiểm chứng trên CI

- [x] Push `main` lên `origin`.
- [ ] GitHub CI xanh (`ci.yml`, `browser.yml`).
- [x] `docker build .` chạy hết, kể cả các dòng COPY vào `/app/modules/platform/db-driver/`.
- [x] Chạy thử image trên SQLite: `/api/health` và `/login` trả 200.
- [ ] Chạy thử image trên PostgreSQL.

Xong khi: CI xanh và image khởi động được.

## Bước 2 — Merge upstream

Kết quả đo với 50 commit upstream (229 file, 35 file mới trong `lib/`/`components/`):

| Cách | Conflict |
|---|---|
| `git merge upstream/main` thẳng | 112 file (77 nội dung, 35 vị trí file mới) |
| `scripts/modules/sync-upstream.mjs` | 0 |

Script chạy `move.mjs` lên merge base và lên upstream tip trong worktree tạm, rồi 3-way merge với `HEAD`. Chỉ còn conflict ở chỗ hai bên cùng sửa một nội dung.

Quy trình mỗi lần sync:

1. `git fetch upstream`
2. `node .claude/skills/sync-upstream/sync-upstream.mjs --dry-run` — script liệt kê file mới của upstream chưa có trong `.claude/skills/sync-upstream/modules.json`.
3. Thêm các file đó vào `modules.json`, commit.
4. `node .claude/skills/sync-upstream/sync-upstream.mjs`, rồi `pnpm install` và chạy bộ verify.

Upstream SHA đã merge: `8bd47cba` (ghi trong trailer `Upstream-Reviewed` của merge commit).

Lần sync thứ hai (50 commit, 214 file, +27.840 dòng, sau 6 nút của 4a): 4 conflict.

| File | Nguyên nhân | Cách giải |
|---|---|---|
| `journal/journal-extras.ts` | upstream thêm `pageShielded` vào vùng đã cắt sang `page-locks.ts` (nút 1) | chép nguyên văn sang `page-locks.ts`, thêm tên vào `redirects.json` |
| `feature-modules/feature-media.ts`, `scripts/feature-media/check.ts` | upstream sửa cạnh dòng fork đã đổi npm → pnpm | giữ cả hai |
| `package-lock.json` | fork dùng `pnpm-lock.yaml` | giữ xoá; `pnpm import` để lấy dependency mới |

Sau merge: 3 module mới (`chat`, `calls`, `scheduling`, tổng 49); import runtime vi phạm 2.655 → 2.744 (+64 từ module mới, +2 từ file `mcp` mới, +23 từ thay đổi của upstream trong file cũ).

Sync 2026-12-08 (`f306709a..8bd47cba`, 63 commit, merge `6cf028cb`): port list `rewritten 0 · moved 0 · new-in-split-file 0 · unmapped 21 · gone 0 · other 25 · auto 359`. 21 file mới map theo file cùng tên (`4968622b`), không module mới: `tasks` 11, `chat` 5 (kể cả 2 CSS), `auth` (`member-name`), `settings` (`ui/member-rename`), `settings-kit` (`ui/settings-dialog`: chỉ import `ui`, `settings-ui`, `i18n`; 7 màn hình feature dùng), `shared` (`tab-store` cạnh `tab-storage`; `my-tasks-folded`, schema zod thuần mà `shared/types.ts` dùng type). 1 conflict: `.claude/skills/issue/SKILL.md` (upstream sửa cạnh chữ Yannic → anhdd-kuro của fork; giữ cả hai). package.json không đổi, không cần lockfile. Bước data mới `call-guest-links-184` vào `api/data-steps.ts` tự động; test `data-steps-registry` của fork đếm cứng 21 bước, sửa ở `de8ebb91`. Runtime vi phạm 1.263 → 1.313 (+35 cạnh cũ `mcp` → feature thành peer-cycle vì `mcp` vào lại vòng feature, +13 từ file mới, +2 từ thay đổi upstream trong file cũ), type-only 107 → 110 (3 từ file mới). Vòng feature 30 → 31: `calls/breakout-board.ts` (mới) `import()` `board`, `changeBoard`, `setItem` từ `mcp/mcp-whiteboard.ts`, làm mất kết quả U12 cho `mcp`; không phải re-point nguyên văn (fork chưa cắt các hàm này). U12b cắt 3 hàm đó sang `whiteboards/whiteboard-change.ts`: `mcp` rời vòng feature lần nữa (31 → 30), runtime vi phạm 1.313 → 1.278; U12c chuyển `my-task-move.ts`, `my-tasks-batch.ts` sang `api`: 1.278 → 1.274. Vòng file lớn nhất 293 → 301 (8 file vào vòng giữa `api.ts` và feature: 7 file mới của upstream `member-name`, `breakout-board`, `chat-settings`, `call-guest-link`, `my-task-move`, `my-tasks-batch`, `task-badges`, và `mcp-whiteboard`, file cũ, vào qua `import()` mới của `breakout-board`); không cạnh nào của U13/U14 bị tạo lại.

## Bước 3 — Khoá ranh giới module

- [x] Thêm check import giữa các module: `scripts/modules/boundaries.mjs` (script Node riêng, không thêm dependency), bảng layer ở `scripts/modules/layers.json`. Xem `docs/architecture/modules.md`.
- [x] Ghi baseline vi phạm hiện tại: `scripts/modules/boundaries-baseline.json` (danh sách cạnh file → file, không chỉ số đếm).
- [ ] Quy tắc: feature không import feature khác qua file nội bộ; `platform`, `shared`, `ui`, `i18n` không import feature.
  - [x] Phần layer: tầng thấp không import tầng cao; module cùng tầng chỉ import nhau khi không tạo vòng.
  - [ ] Phần "file nội bộ" (mỗi module có entry công khai) chưa kiểm tra.
- [x] CI chặn vi phạm mới, không chặn vi phạm trong baseline: `tests/module-boundaries.test.ts` chạy trong `pnpm test`; baseline chỉ được giảm.

Bước này không sửa code sản phẩm nên không gây conflict với upstream.

Xong khi: check chạy trong CI và baseline được commit.

## Bước 4 — Gỡ phụ thuộc giữa các module

Trạng thái đầu bước (trước lần sync thứ hai): cả 45 module nằm trong một vòng phụ thuộc; 2.935 import runtime vi phạm (774 đi ngược tầng, 2.161 tạo vòng cùng tầng); vòng import mức file lớn nhất có 435 file. Đo bằng `node scripts/modules/boundaries.mjs`.

Không untangle cả repo một lần (2.176 file, không review được) và chưa untangle từng module (module chưa đóng: sửa một module sẽ kéo theo file ở module khác). Làm hai giai đoạn.

### 4a — Cắt nút thắt

Nút thắt là một file bị nhiều module import vì một phần nhỏ của nó. Mỗi nút một commit; sau mỗi commit chạy `boundaries.mjs --write-baseline`, baseline phải giảm.

Thứ tự từ ít rủi ro đến nhiều:

- [x] `journal/journal-extras.ts` (136 → 23 file import): guard khoá trang (`requireUnlocked`, `journalLocked`, `lockedPageIds`…) tách sang module mới `page-locks`, tầng mới `page-access` ngay trên cross-cutting (guard cần `auth` và `workspaces`, đặt chung tầng sẽ tạo vòng mới). Runtime vi phạm 2.935 → 2.824; vòng file lớn nhất vẫn 436 vì `page-locks.ts` còn import `HttpError` từ `auth/auth.ts`.
- [x] `auth/auth.ts` (73 → 10 file import vi phạm): `HttpError` cùng `upstreamError`/`isUpstreamError`/`upstreamHost` sang `platform/http-error.ts`, `appUrl` sang `platform/app-url.ts`. Runtime vi phạm 2.824 → 2.762. Thêm 1 cạnh ngược tầng mới `platform/http-error.ts → admin/ops-events.ts` (constructor của `HttpError` gọi `recordOpsEvent`), nên vòng file lớn nhất là 437.
- Còn lại trong `auth.ts`: `adminUserIds`, `adminGroup`, `cookieName`, `hash`, nhóm invite, `currentUser` (10 file import).
- [x] `databases/cell-text.ts` (66 → 0 file import vi phạm): cả file sang `shared/cell-text.ts`; `foldName` (một dòng, thuần) tách từ `documents/page-properties.ts` sang `shared/fold-name.ts`. Runtime vi phạm 2.762 → 2.690, không thêm cạnh mới.
- [x] `databases/row-access-modes.ts`, `databases/field-access-rules.ts` (thuần, không import gì) sang `shared`. Runtime vi phạm 2.690 → 2.687.
- [x] `databases/row-access.ts` (67), `databases/field-access.ts` (65 → 0 file import vi phạm): cả hai file sang module mới `record-access` (tầng `page-access`), không sửa thân hàm nào. Chặn cũ gỡ bằng di chuyển nguyên văn: `formula.ts` + `formula-catalog.ts` (thuần, chỉ cần `shared` và `i18n`) sang `shared`; `guestTagOptions` + `guestKnownTags` từ `tag-fields.ts` sang `record-access/guest-tags.ts` (`guestKnownTags` thêm `export` vì `tagCell`/`tagCells` vẫn gọi); `isTagField` (một dòng) từ `documents/page-properties.ts` sang `shared/tag-field.ts`. Runtime vi phạm 2.744 → 2.609 (upward 763 → 762, peer-cycle 1.981 → 1.847); 9 cạnh ngược tầng cũ (`workspaces`, `files`, `notifications`, `platform/api.ts`, `shared/types.ts` → row/field-access) chỉ đổi đích; vòng file lớn nhất 462 → 463 (thêm `guest-tags.ts`).
- [x] `databases/inline-markdown.ts` (36 → 0 file import vi phạm): cả file sang `shared`, cùng `document-model/text-colors.ts` (bảng màu thuần, không import gì) mà nó cần. Không sửa thân hàm nào. Runtime vi phạm 2.340 → 2.304 (upward 761 → 759: `notifications/notify-text.ts`, `platform/data-steps.ts` hết ngược tầng); không thêm cạnh mới.
- [x] `databases/row-documents.ts` (51 → 18 file import vi phạm; còn 7 khi là importer): cắt nguyên văn `requireRow` sang `record-access/require-row.ts`, `readableTemplateCells` sang `record-access/template-cells.ts`, `ensureRowDocument` + `snapshotRow` sang `document-model/row-document.ts` (type `StoredDocument` thêm `export` vì `rowDocumentRevision` vẫn dùng). Runtime vi phạm 2.304 → 2.277 (peer-cycle 1.545 → 1.516; upward 759 → 761: `platform/api.ts` giờ import thêm hai file mới bên cạnh `row-documents.ts`); 4 cạnh ngược tầng cũ (`files/*`, `notifications/page-reminders.ts`) chỉ đổi đích; vòng file lớn nhất 463 → 466 (ba file mới).
  - [x] Phần tài liệu (25 → 5 runtime vi phạm; 1 khi là importer): cắt nguyên văn `rowDocumentRevision`, `rowDocumentData`, `syncRowDocument`, `restoreRow`, `replaceRowDocument` sang `document-model/row-document.ts`. Closure đo lại là 8 file (không phải 10: `templates/record-placeholders` + `databases/field-format` chỉ do `saveRowTemplate` cần), chuyển cả file sang `document-model`: `documents/document-size`, `document-authors` + `authorship`, `page-chip-upgrade` + `document-rewrite`, `document-revision`, `document-lineage`, `publishing/shared-live` (cả file: mọi file import nó đều lợi hoặc không đổi). Không sửa thân hàm nào. Runtime vi phạm 2.257 → 2.216 (peer-cycle 1.509 → 1.468, upward 748 giữ nguyên); type-only 142 → 144: `record-template-apply.ts`, `workflows/nodes/records.ts` giờ chỉ import `type RowTemplate` từ `row-documents.ts`, cạnh cũ chuyển từ runtime sang type-only; 11 cạnh ngược tầng cũ (`platform/api.ts` ×5, `files/*` ×3, `auth/*` ×2, `workspaces/workspace-lifecycle.ts`) chỉ đổi đích; vòng file lớn nhất vẫn 466.
  - [ ] Còn lại trong `row-documents.ts`: template (`RowTemplate`, `rowTemplates`, `selectedRowTemplate`, `saveRowTemplate`, `manageRowTemplate`; cần `templates/record-placeholders`). Không có module thấp hơn hợp; để 4b.
- [x] `app-shell/workspace-live.ts` (tín hiệu live, 15 file import ngược tầng): cả file sang `workspaces/workspace-live.ts`; `watchWorkspace` (cần `noteStream` của `chat`) cắt nguyên văn sang `app-shell/watch-workspace.ts`. Hai `import()` lazy vào `chat/chat` và `chat/chat-calls` trong `deliver`/`readableCalls` đổi thành loader do `watch-workspace.ts` đăng ký (`registerChatModules`) — sửa thân hàm, ghi ở `rewrites.json`. `state`, `ensureTimer`, `Listener` thêm `export`. State (`flowplanWorkspaceLive`, `flowplanCallReaders`, `flowplanLiveChat`) chỉ ở `workspaces/workspace-live.ts`; map presence vẫn một, ở `chat/chat-presence.ts`. Sau đó `documents/document-live.ts` + `cursor-protocol.ts` sang `document-model` nguyên văn. Runtime vi phạm 2.277 → 2.257 (upward 761 → 748, peer-cycle 1.516 → 1.509); type-only 142 giữ nguyên; 7 cạnh cũ chỉ đổi đích (`platform/api.ts`, `platform/server-metrics.ts` ×2 mỗi file, `auth/e2ee-server.ts`, `admin/*` ×2 giờ là peer-cycle); vòng file lớn nhất vẫn 466.
- [x] `documents/document-server.ts` (66 → 0 file import vi phạm): chuyển đổi Yjs ↔ HTML (`htmlState`, `stateHtml`). Closure runtime của nó (67 file: `document-server`, `document-schema` cùng mọi node/mark, kể cả node của `tasks`, `drawio`, `meetings`, `study`, `home`, `marketplace`, `math`, `notebooks`, `workflows`) chuyển nguyên văn sang module mới `document-model`, tầng mới `document-model` ngay dưới feature; không sửa thân hàm nào. Chặn gỡ bằng cắt nguyên văn sang `shared`: `formatTimestamp` (từ `transcription/transcript.ts`), `MEETING_LANGUAGES`, `circled`/`citeTime`/`citeLabel` (từ `meetings/meeting-core.ts`, file này kéo theo `ai/prompts`). Runtime vi phạm 2.609 → 2.340 (upward 762 → 761, peer-cycle 1.847 → 1.579); type-only 150 → 142; 23 cạnh ngược tầng cũ (`platform`, `auth`, `files`, `notifications`, `workspaces`, `shared/types.ts` → các file đã chuyển) chỉ đổi đích; vòng file lớn nhất vẫn 463.
- [x] `settings/ui/settings-ui.tsx` (40 → 29 file import vi phạm): 13 primitive không phụ thuộc settings (`Switch`, `NumberField`, `SaveBar`, `StatusBadge`, `ResponsiveTable`…) sang `ui/ui/form-primitives.tsx`. Runtime vi phạm 2.687 → 2.676.
- [x] `SettingGroup`, `SettingRow`, `SwitchRow`, `DangerZone` (29 file import): cần `settings/ui/settings-level.tsx` → `settings/settings-level.ts` → `settings-sections` + `onboarding`. Gỡ ở U9 (4b): cả chuỗi sang `settings-kit`.
- [x] `admin/ops-events.ts` → `platform`: không bị chặn thật. `error-details.ts` chỉ cần `ai/redact`, file này không import gì trên `platform`; cả chuỗi `ops-events` + `error-details` + `error-report` + `ai/redact` chuyển nguyên văn ở U4 (4b).
- [ ] `admin/instance-ops.ts`: tách quota lưu trữ (`enforceQuota`) khỏi metrics. Đã đo, không làm: `defaultQuotaMb` đọc `admin/instance-settings.ts`, file này import `settings`, `documents`, `feature-modules`, `files`. Tách ra file riêng thì số vi phạm giữ nguyên 2.676 (3 cạnh chỉ đổi tên), vòng lớn nhất tăng lên 438, mà 42 file đổi import. Phải gỡ `instance-settings.ts` trước; để 4b. (U11b: `instance-settings.ts` giờ ở `instance/`, chỉ import `platform`, `settings-kit`, `shared` và file `instance`; chưa đo lại việc tách.)
- [ ] `shared/types.ts` (59 import type ngược tầng, từ 59 file của ~25 module): chỉ là vi phạm type-only, không tạo vòng runtime, và upstream sửa file này thường xuyên. Hoãn tới 4b, làm theo từng module khi untangle module đó.
- [x] 15 file CSS trong `app/` mà module import (21 dòng import) chuyển về `modules/<m>/ui/`; `modules.json` + `move.mjs` giờ map cả các file `app/*.css` này. Runtime vi phạm 2.676 → 2.655; không còn module nào import `app/`; CSS build ra giống hệt từng byte.
- [x] `platform/api.ts` (5.536 dòng, 272 import ngược tầng) + `platform/openapi.ts` (3.587 dòng, 45): là composition root, cả hai file chuyển nguyên văn sang module mới `api`, tầng mới `api` ngay trên `shell` (`api.ts` import file `app-shell`); không sửa thân hàm nào. Runtime vi phạm 2.216 → 1.945 (upward 748 → 477, peer-cycle 1.468 giữ nguyên); type-only 144 giữ nguyên; vòng file lớn nhất vẫn 466. Baseline thêm 46 cạnh ngược tầng: file tầng dưới (42 feature, 4 cross-cutting) vốn import `api.ts` hợp lệ, nay thành ngược tầng; module `api` vào vòng module.
  - [ ] 46 file tầng dưới gọi ngược vào `api.ts`: `command` 32 (+4 `import()` lazy), `database` 19, `rows` 5, `publicRows` 2, `pageData` 2, `editActions` 1. Seam `platform/command-port.ts` với `import()` lazy sẽ đưa 1.945 → 1.900, nhưng giấu một cạnh ngược tầng và cần cờ `"port": true` trong `redirects.json`. Chờ owner quyết.
  - Handler registry (feature tự đăng ký command handler) đã đo, không đáng làm vì vi phạm: −0 sau khi chuyển, ~3.900 dòng phải viết lại, port-list cần gán theo từng `case`.
- [ ] `platform/db.ts` (3.778 dòng, 450 file import): query về module sở hữu.

Mỗi nút giao cho một agent, chạy tuần tự (các nút sửa chung nhiều file gọi). Sau mỗi nút chạy lại `boundaries.mjs` để chọn nút tiếp theo theo số liệu mới, không theo danh sách cứng này.

Xong khi: `shared`, `i18n`, `platform`, `ui` không còn import ngược tầng (774 → gần 0) và có ít nhất vài module lá rời khỏi vòng.

### 4b — Gỡ vòng theo unit, rồi untangle từng module

Đầu 4b (sau sync 2026-12-07, `329d881a`): runtime vi phạm 1.966, type-only 146, vòng file lớn nhất 470. Số sau mỗi unit là runtime vi phạm, mô phỏng cộng dồn trên graph của `boundaries.mjs`. Mỗi unit một commit, chuyển nguyên văn trừ khi ghi "sửa thân hàm"; sau mỗi commit `boundaries.mjs --write-baseline`.

- [x] U0 tooling: `targetOf` của `move.mjs` cho một mục `modules.json` gán lại một file nằm trong folder có luật `FOLDERS` (cần cho U3, U14, và file `components/home/` của U8). Chỉ đổi đoạn module, phần còn lại theo luật folder: `lib/restarts/history.ts` → `modules/admin/restarts/history.ts`.
- [x] U1 `app-shell/keymap.ts` → `ui` (1.943).
- [x] U2 detector định dạng file của viewer (`sheet-files`, `model-formats`, `office-files`, `html-files`, `sheet-numbers`, `pages-reader`) → `files`. Runtime vi phạm 1.943 → 1.921, type-only 146 → 145; baseline bớt 23 cạnh, không thêm cạnh nào.
- [x] U3 `platform/restarts/history.ts`, `cluster/system.ts` → `admin`; `platform/facts.ts` → `api`. Hai file đầu dùng mục riêng trong `modules.json` (`modules/admin/restarts/history.ts`, `modules/admin/cluster/system.ts`). Runtime vi phạm 1.921 → 1.914, type-only 145 → 144; baseline thêm 1 cạnh cũ đổi tên (`admin/cluster/system.ts` → `files/storage.ts`).
- [x] U4 hạ tầng về `platform`: `storage`, `deleted-uploads`, `search-store`, `ai/vector-store`, `ai/secrets`, `ai/redact`, `workflows/limits`, `formatted-text`, `template-categories`, `notification-kinds`, `instance-restore-apply`, `pg-backup`, `content-locale`, chuỗi `error-details` + `ops-events` + `error-report`. 16 file, phẳng trong `modules/platform/` (`ai/`, `workflows/` không giữ tên folder); `modules.json` đổi module của 16 mục. Runtime vi phạm 1.914 → 1.853, type-only 144 → 143; baseline bớt 62 cạnh, thêm 1 cạnh cũ đổi tên (`shared/types.ts` → `platform/notification-kinds.ts`, type-only).
- [x] U5 module mới `database-model` (tầng `document-model`): 43 file thuần của `databases`; `study-schema`, `recurrence`, `durations` → `shared`. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.853 → 1.630 (upward 407 giữ nguyên, peer-cycle 1.446 → 1.223), type-only 143 → 131; baseline bớt 253 dòng, thêm 18 cạnh cũ đổi tên (7 runtime, 11 type-only từ `shared/types.ts`); `database-model` vào vòng module (file tầng dưới vốn gọi các file này); vòng file lớn nhất vẫn 470.
- [x] U6 module mới `editor-kit`, tầng mới `editor-kit` ngay trên `document-model`: 21 plugin/helper của editor (auto-link, heading-folds-plugin, ime-guard, block-gaps, slash-commands, cursor/selection của người cùng sửa, node view caption/flow diagram/Mermaid); `heading-folds`, `done-strike-pref`, `caret-popover` → `ui`. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.630 → 1.594 (upward 407 → 404, peer-cycle 1.223 → 1.190), type-only 131 giữ nguyên; baseline bớt 39 dòng, thêm 3 cạnh cũ đổi tên (`auth/ui/encrypted-editor.tsx` ×2, `shared/types.ts` → `auto-link.ts` type-only); `editor-kit` vào vòng module; vòng file lớn nhất vẫn 470.
- [x] U7 33 helper trang của `documents` → `document-model` (đường dẫn, mode, độ rộng, pref icon/link ngoài, cover, archive, presence, text links/backlinks, link targets, embed, oEmbed, library, save status, text diff, …); `page-appearance`, `cover-credit` → `ui`; `ui/page-link-icons.tsx`, `ui/page-link-icons-store.tsx` → `editor-kit/ui/`. Đủ 37 file, không file nào bị bỏ lại. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.594 → 1.519 (upward 404 → 399, peer-cycle 1.190 → 1.120), type-only 131 → 125; baseline bớt 95 dòng, thêm 14 cạnh cũ đổi tên (9 runtime: `i18n/ui/i18n.tsx`, `ui/ui/ui.tsx`, `platform/data-steps.ts` ×2, `workspaces` ×5; 5 type-only: `auth/ui/e2ee.tsx` và `auth/ui/encrypted-editor.tsx` → `save-status.ts`, `shared/types.ts` ×3); vòng module và vòng peer không đổi; vòng file lớn nhất vẫn 470. `documents/page-icon-pref-client.ts` và `documents/external-link-icon-pref-client.ts` ở lại `documents`, nửa không-client của chúng ở `document-model` (import đi xuống, không tạo vòng).
- [x] U8 helper nhỏ: `ai/quota-shared`, `ai/features`, `ai/title-shared`, `ai/flashcards-shared`, `documents/toolbar-layout` → `shared`; `ai/concurrency` → `platform`; `home/ui/format`, `app-shell/ui/use-workspace-signals`, `app-shell/ui/workspace-live` → `ui/ui/`; `app-shell/side-panel`, `sidebar-tools-pref(-client)`, `sidebar-folds`, `start-screen(-client)`, `document-model/page-location` → `ui`; 6 file comment (`comment-content`, `comment-colors`, `comment-popover-layout`, `emoji-presentation`, `comment-extras`, `comment-recipients`; hai file cuối đọc database) → `document-model`. Đủ 22 file, không file nào bị bỏ lại; đường dẫn đúng như `move.mjs` đặt (`ai/` không giữ tên folder). Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.519 → 1.454 (upward 399 → 370, peer-cycle 1.120 → 1.084), type-only 125 → 115; baseline bớt 81 dòng, thêm 6 cạnh cũ đổi tên (2 runtime: `notifications/page-reminders.ts` → `comment-recipients.ts`, `platform/data-steps.ts` → `emoji-presentation.ts`; 4 type-only từ `shared/types.ts` → `comment-content`, `side-panel`, `sidebar-tools-pref`, `start-screen`); `transcription` rời vòng peer feature (34 → 33 module); vòng module không đổi; vòng file lớn nhất vẫn 470.
- [x] U9 `settings-ui.tsx`, `settings-level.tsx/.ts`, `settings-sections.ts`, `onboarding/getting-started-items.ts` → module mới `settings-kit` ở tầng `ui` (module thứ hai của tầng, cạnh `ui`). Đủ 5 file, không file nào bị bỏ lại; đường dẫn đúng như `move.mjs` đặt; không có stylesheet. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.454 → 1.414 (upward 370 → 330, peer-cycle 1.084 giữ nguyên), type-only 115 → 112; baseline bớt 40 dòng runtime và 5 type-only, thêm 2 cạnh cũ đổi tên (type-only từ `shared/types.ts` → `settings-level.ts`, `getting-started-items.ts`); `settings-kit` vào vòng module (55 module); vòng peer không đổi; vòng file lớn nhất vẫn 470.
- [x] U10 `mobile/native-app.ts` → `ui` + cắt type. 4 lần cắt nguyên văn sang một file mới `shared/native-app-types.ts` (chỉ có type, không import gì): `InkRecognitionRequest` từ `notebooks/ink/recognition.ts`, `AppOfflineReason`/`AppOfflineResult`/`AppOfflineStatus` từ `mobile/app-offline-offer.ts`, `AppPrintRequest` từ `import-export/print-way.ts`, `DesktopHistory` từ `app-shell/history-nav.ts` (`redirects.json`, 4 mục). File gốc import lại khi cần (`print-way.ts` không dùng nên không import), không re-export; 3 file import đổi đích (`import-export/ui/print-page.ts`, `mobile/ui/app-offline-offer.tsx`, `tests/app-offline-offer.test.ts`). Sau đó `native-app.ts` chỉ còn import React và `shared`, sang `modules/ui/native-app.ts` (đường dẫn `move.mjs` đặt). `mobile/ui/native-app-zoom-lock.tsx` ở lại: nó import `mobile/app-zoom`, không phải `native-app`. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.370 → 1.342 (upward 330 → 319, peer-cycle 1.040 → 1.023; đúng ước tính −28), type-only 110 → 107; baseline bớt 28 dòng runtime và 3 dòng type-only, không thêm cạnh nào; vòng module (56), vòng peer cross-cutting (6) và vòng feature (33) không đổi; vòng file lớn nhất vẫn 470.
- [x] U11 module mới `instance`, tầng mới `instance` giữa `ui` và cross-cutting: `update-notes-pref`, `instance-read-only`, `group-keys`, `about` (từ `admin`), `upload-limit` (từ `files`). 5 trong 8 file; đường dẫn đúng như `move.mjs` đặt (`modules/instance/<tên>.ts`). Bỏ lại 3 file: `feature-modules/feature-modules.ts` import type `HomeWidgetKind` từ `home/home-layout-schema` (dòng 2, tầng feature); `feature-modules-schema.ts` import `./feature-modules` lúc chạy; `admin/instance-settings.ts` import cả hai (dòng 6–7). Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.414 → 1.392 (upward 330 giữ nguyên, peer-cycle 1.084 → 1.062), type-only 112 giữ nguyên; baseline bớt 22 dòng runtime, không thêm cạnh nào, 2 cạnh type-only cũ đổi tên (`shared/types.ts` → `about.ts`, `update-notes-pref.ts`); `instance` vào vòng module (56 module, vì import `platform`); vòng peer cross-cutting (6 module) và vòng feature (33) không đổi; vòng file lớn nhất vẫn 470. Ước tính 1.342 cần thêm 3 file bị bỏ lại: trước hết đưa `HomeWidgetKind` (hoặc `HOME_WIDGET_MODULE`) ra khỏi `feature-modules.ts`.
  - [x] U11b: `homeWidgetKinds` + `HomeWidgetKind` cắt nguyên văn từ `home/home-layout-schema.ts` sang `shared/home-widget-kinds.ts` (`redirects.json`); `home-layout-schema.ts` import lại, không re-export; 4 file import đổi đích. Sau đó 3 file bị bỏ lại cùng `admin/update-notes-client.ts` (chỉ import React và `update-notes-pref`) sang `modules/instance/` (`feature-modules.ts`, `feature-modules-schema.ts`, `instance-settings.ts`, `update-notes-client.ts`). Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.392 → 1.370 (upward 330 giữ nguyên, peer-cycle 1.062 → 1.040), type-only 112 → 110; baseline bớt 22 dòng runtime và 2 dòng type-only, không thêm cạnh nào, 1 cạnh type-only cũ đổi tên (`shared/types.ts` → `instance/feature-modules.ts`); vòng module (56), vòng peer cross-cutting (6) và vòng feature (33) không đổi; vòng file lớn nhất vẫn 470. Ước tính 1.342 cho cả U11 không đạt: còn 1.370.
- [x] U12 tách `math`, `drawio`, `mcp` khỏi vòng feature bằng cắt nguyên văn. `math`: `LATEX_PATTERN` + `hasLatexText` cắt từ `documents/chat-paste.ts` sang `shared/latex-pattern.ts` (2 file import đổi đích: `math/latex-convert.ts`, `documents/ui/text-menu.tsx`). `mcp`: `appendHtmlToPage` cùng helper `documentUpdate`, `htmlNode`, `documentRewrite`, `pageLink` cắt từ `mcp/mcp.ts` sang `documents/append-html.ts`; 4 helper thêm `export` vì `mcp.ts` vẫn gọi; 3 file import đổi đích (`capture/clipper.ts`, `import-export/importers/write.ts`, `meetings/meetings.ts`). `drawio`: `drawio-editor.tsx` chỉ cần `offlineMarker()` (qua `import()` lười); `offline-store.ts` (không import gì) sang `ui`, `offline-keep.ts` (thuần, không import gì) sang `shared` (`modules.json`), rồi `OfflineMarker`, `OfflineApp`, `offlineSupported`, `offlineMarker` cùng helper `browserSupported`, `store` cắt từ `offline/ui/offline.ts` sang `ui/offline-marker.ts` (2 helper thêm `export`); 8 file import đổi đích bằng `redirect-imports.mjs`, 2 `import()` lười sửa tay (`drawio/ui/drawio-editor.tsx`, `settings/ui/start.tsx`). `redirects.json` thêm 3 mục. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.342 → 1.284 (upward 319 giữ nguyên: bớt `ui/ui/ui.tsx` → `offline-store`, thêm `documents/append-html.ts` → `api/api.ts`; peer-cycle 1.023 → 965), type-only 107 giữ nguyên; baseline bớt 62 dòng, thêm 4 cạnh cũ đổi tên (3 file gọi `appendHtmlToPage` giờ → `documents/append-html.ts`, và `append-html.ts` → `api/api.ts` của lời gọi `command()`); vòng feature 33 → 30 module; vòng module (56) và vòng peer cross-cutting (6) không đổi; vòng file lớn nhất 470 → 471 (thêm `append-html.ts`). Ước tính 1.287 đạt (1.284). Khác hành vi cần biết: hai `import()` lười giờ không còn nạp `offline/ui/offline.ts` (side effect `installAppOffline()`); `workspace-app.tsx` vẫn import file đó tĩnh.
  - [x] U12b (sau sync 2026-12-08): `mcp` rời vòng feature lần nữa. `board`, `changeBoard`, `setItem` cắt nguyên văn (cả comment của `changeBoard`) từ `mcp/mcp-whiteboard.ts` sang file mới `whiteboards/whiteboard-change.ts`; không helper private nào đi theo, không thêm `export` (cả 3 đã export); `mcp-whiteboard.ts` import lại, không re-export, và bỏ các import chỉ 3 hàm dùng (`command`, `requirePlaintext`, `requireUnlocked`, `requirePage`, `whiteboardData`, `whiteboardItems`). `redirects.json` thêm 1 mục; `import()` lười trong `calls/breakout-board.ts` đổi đích bằng `redirect-imports.mjs`, `tests/calls-breakout-board.test.ts` (`await import(...)` vào một biến) sửa tay. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.313 → 1.278 (upward 301 giữ nguyên: bớt `mcp-whiteboard.ts` → `api/api.ts`, thêm `whiteboard-change.ts` → `api/api.ts`; peer-cycle 1.012 → 977), type-only 110 giữ nguyên; baseline bớt 37 dòng (35 cạnh `mcp` → feature hết là peer-cycle, cộng 2 cạnh cũ đổi đường dẫn) và thêm 2 (`calls/breakout-board.ts` → `whiteboards/whiteboard-change.ts`, `whiteboard-change.ts` → `api/api.ts`); vòng feature 31 → 30 module (không `mcp`, `math`, `drawio`); vòng module (56) và vòng peer cross-cutting (6) không đổi; vòng file lớn nhất vẫn 301 (`mcp-whiteboard.ts` ra, `whiteboard-change.ts` vào).
  - [x] U12c (sau sync 2026-12-08): 2 file mới của upstream `tasks/my-task-move.ts`, `tasks/my-tasks-batch.ts` chuyển cả file sang `modules/api/` (`modules.json`: `lib/my-task-move.ts`, `lib/my-tasks-batch.ts` → `api`). Code production chỉ `api/api.ts` gọi chúng (test đi qua `command()`), và cả hai gọi lại `api.ts` (`import()` lười); `my-task-move.ts` còn import `capture/capture.ts`, `documents/move-targets.ts`. Thân không đổi; chỉ đổi import tương đối `./…` → `@/modules/tasks/…` (5 dòng, 1 dòng) và `import("@/modules/api/api")` → `import("./api")`, đúng như `move.mjs` đặt trên upstream/main, cùng các comment ghi đường dẫn cũ. Runtime vi phạm 1.278 → 1.274 (upward 301 → 299, peer-cycle 977 → 975), type-only 110 giữ nguyên; baseline bớt 4 dòng, không thêm dòng nào; vòng feature (30), vòng module (56) không đổi; vòng file lớn nhất vẫn 301 (2 file vẫn trong vòng qua `api.ts`).
- [x] U13 `platform/data-steps.ts` → `modules/api/data-steps.ts` cả file (`modules.json`: `lib/data-steps.ts` → `api`), thân các bước không đổi; chỉ đổi đường import (`./db` → `@/modules/platform/db`, đúng như `move.mjs` đặt) và thêm ở cuối `registerDataSteps({ runDataSteps, failedDataSteps })`. Owner quyết: api đăng ký khi file được nạp, thiếu đăng ký thì throw. `platform` chỉ giữ registry `platform/data-steps-registry.ts` (`registerDataSteps`, `registeredDataSteps`, trên `globalThis`); không có đăng ký thì `registeredDataSteps()` throw `Data steps are not registered: import "@/modules/api/data-steps" …`, lúc mở database thì mọi query reject với lỗi đó (`DataStepsNotRegisteredError`, code `DATA_STEPS_NOT_REGISTERED`), opening báo failed nhưng không done, không bước nào chạy; đăng ký muộn cũng không mở lại, mọi query sau đó trên handle database đó vẫn reject (`closeDatabase()`/`reopenDatabase()` bỏ handle; handle sau có opening riêng) (`rewrites.json`: `opened` trong `db-driver/index.ts`). Sửa thân hàm 3 chỗ: `dbContext.hooks.open` trong `db.ts`, `checkOpening` (`cluster/health.ts`), `deferRestoreToLeader` (`cluster/duties.ts`): `import("../data-steps")` → `registeredDataSteps()` (`rewrites.json` 2 mục; `hooks.open` là câu lệnh, không ghi được). Điểm đăng ký: `instrumentation.ts` (trước `startInstance`), `tests/helpers/cleanup.mjs` (nạp file api lúc database mở, đúng thời điểm cũ), 4 helper con của test, 5 script (`docs/architecture/modules.md` "Data steps"). Runtime vi phạm 1.284 → 1.275 (upward 319 → 310, peer-cycle 965 giữ nguyên), type-only 107 giữ nguyên; baseline bớt 9 dòng, không thêm dòng nào; vòng file lớn nhất 471 → 326 (vòng file 9 → 10); vòng module (56) và vòng feature (30) không đổi. Ước tính 1.278 đạt (1.275).
- [x] U14 `platform/worker-jobs.ts` → `modules/api/worker-jobs.ts`, `platform/workers/job-worker.ts` → `modules/api/workers/job-worker.ts` cả file (`modules.json`: `lib/worker-jobs.ts`, `lib/workers/job-worker.ts` → `api`; `job-worker-globals.ts` ở lại `platform`); danh sách job và thân worker không đổi, chỉ đổi đường import (đúng như `move.mjs` đặt). Owner quyết: api đăng ký khi nạp, thiếu đăng ký thì throw. `platform` giữ registry `platform/job-worker-registry.ts` (`registerJobWorker`, `registeredJobWorker`, trên `globalThis`; interface `WorkerJobs` mà `api/worker-jobs.ts` mở rộng bằng declaration merging, nên `WorkerJobName` vẫn kiểm tra tên job mà platform không import type từ api). File mới `api/job-worker-start.ts` giữ literal `new Worker(new URL("./workers/job-worker.ts", import.meta.url), { env, workerData, name })` và đăng ký nó: Turbopack chỉ bundle worker chunk khi đọc được object options (truyền nguyên một tham số không biết thì nó chép file `.ts` thành asset, server standalone không chạy được – `check:standalone` báo 0 job), nên options ghi từng key, kiểu `JobWorkerOptions` trong registry. Sửa thân hàm 2 chỗ trong `worker-pool.ts`: `spawn` (lấy hàm khởi động từ `registeredJobWorker()`, ngoài `try`, nên thiếu đăng ký không thành "broken") và `offThread` (thiếu đăng ký thì reject `The job worker is not registered: import "@/modules/api/job-worker-start" …`, cả `ifFree`; không chạy ở request thread) (`rewrites.json` 1 mục; dòng `import type { WorkerJobName }` là câu lệnh, ghi trong note). Worker thread tự import danh sách job. Điểm đăng ký: `instrumentation.ts` (cạnh data steps), `tests/helpers/cleanup.mjs` (main thread), 4 helper con của test, 5 script (`docs/architecture/modules.md` "Worker jobs"). Runtime vi phạm 1.275 → 1.263 (upward 310 → 298, peer-cycle 965 giữ nguyên), type-only 107 giữ nguyên; baseline bớt 12 dòng, không thêm dòng nào; vòng file lớn nhất 326 → 293 (vòng file 10 → 11); vòng module (56) và vòng feature (30) không đổi. Ước tính 1.266 vượt (1.263: cả 12 cạnh `worker-jobs.ts` → feature mất, không cạnh nào mới).
- [x] U15 9 file editor mà `editor.tsx`, `text-menu.tsx`, `read-only-document.tsx`, `auth/ui/encrypted-editor.tsx` import từ feature → `editor-kit`: `ai/target`, `ai/editor-bridge`, `databases/ticket-ref-plugin`, `tasks/task-due-plugin` + `task-due-picker` → `modules/editor-kit/`; `home/ui/metric-view`, `marketplace/ui/plugin-block`, `workflows/ui/workflow-button`, `tasks/ui/task-status-menu` → `modules/editor-kit/ui/` (`modules.json` 9 mục; đường dẫn đúng như `move.mjs` đặt). Sau khi chuyển, không file nào import gì trên `editor-kit` (kể cả type); không có stylesheet đi theo (CSS ở `app/globals.css`, chỉ sửa comment đường dẫn). 6 file vừa tầng thấp hơn: `editor-bridge` (không import gì), `target` (chỉ package) vừa `shared`; `ticket-ref-plugin`, `task-due-plugin`, `task-due-picker`, `task-status-menu` chỉ import tới `document-model`/`database-model`; vẫn để ở `editor-kit` vì đều là plugin/menu của editor. 3 node view (`metric-view`, `plugin-block`, `workflow-button`) import `editor-kit/ui/editor-editable`, chỉ vừa `editor-kit`. File import đổi đích: 19 dòng import trong 8 file (`documents/ui/editor.tsx` 8, `read-only-document.tsx` 3 kể cả `import()` lười, `text-menu.tsx`, `auth/ui/encrypted-editor.tsx` 3, `ai/ui/ai-writer.tsx`, `ai/ui/ai-summary.tsx`, `tasks/ui/my-task-menu.tsx`, `tasks/ui/my-tasks.tsx`) và `tests/request-dedupe.test.ts`; còn lại là comment đường dẫn. Chuyển nguyên văn, không sửa thân hàm. Runtime vi phạm 1.274 → 1.262 (upward 299 giữ nguyên, peer-cycle 975 → 963), type-only 110 giữ nguyên; baseline bớt 15 dòng, thêm 3 cạnh cũ đổi đường dẫn (`auth/ui/encrypted-editor.tsx` → `editor-bridge`, `target`, `task-status-menu`: vẫn ngược tầng, cross-cutting → editor-kit); vòng feature (30), vòng module (56) không đổi; vòng file lớn nhất vẫn 301. Ước tính 1.262 đạt.
- [ ] Sau đó: slot UI trong `database-view.tsx`/`editor.tsx` (~69 chỗ cắt → ~1.010, vòng feature còn 6 module). Chờ owner.

Đích thực tế:

| Mốc | Runtime vi phạm | Vòng file lớn nhất | Vòng feature |
|---|---|---|---|
| Đầu 4b | 1.966 | 470 | 34 module |
| Sau U11 | 1.342 (đo: 1.370, 8/8 file + `update-notes-client`) | 470 | 33 |
| Sau U12 | 1.287 (đo: 1.284) | 471 | 30 |
| Sau U13 | 1.278 (đo: 1.275) | 326 | 30 |
| Sau U14 | 1.266 (đo: 1.263) | 293 (đo: 293) | 30 |
| Sync 2026-12-08 | (đo: 1.313) | 301 | 31 |
| Sau U12b | (đo: 1.278) | 301 | 30 |
| Sau U12c | (đo: 1.274) | 301 | 30 |
| Sau U15 | 1.262 (đo: 1.262) | 301 | 30 |
| Slot UI | ~1.010 | — | 6 |

Quyết định:

- Không làm barrel `index.ts` cho mỗi module: 1.387 file đang bị import từ ngoài module, gần như mọi import giữa module phải viết lại. Thay vào đó: danh sách `"public"` tuỳ chọn trong `layers.json` cho module đã rời vòng.
- Type `Bootstrap` trong `shared/types.ts` (42 trong 60 cạnh type-only): hoãn.
- 0 vòng module cần đổi thiết kế (callback của `api.ts`, lõi `databases`↔`documents`, nút `admin`/`auth`/`notifications`); ngoài phạm vi các unit trên.
- Cạnh upstream thêm ở sync 2026-12-07 (`329d881a`): `ui/motion.ts` → `notifications/task-done-sound.ts` (hai hằng số animation), ứng viên cắt nhỏ.
- Fail đã biết của upstream: `study-templates` "Flowplan-Tastenkürzel" (`template-shortcut-cards.ts` cũ so với keymap). Để nguyên, không chạy `pnpm run shortcut-cards` trong commit của fork.

Sau các unit: chạy `/kuro-untangled` trên một module mỗi lần, chỉ với module đã rời vòng; module lá trước, `documents`/`databases` sau cùng.

- [ ] `app-shell/ui/workspace-app.tsx` (8.831 dòng) và `databases/ui/database-view.tsx` (8.297 dòng) tách trong lượt untangle của module chứa chúng.
- [ ] Đổi tên `modules/ui/ui/`.

Xong khi: không còn vòng giữa các module; baseline ở bước 3 về gần 0.

Kết quả 4a: 6 nút cắt được bằng di chuyển nguyên văn (thêm `row-access`/`field-access` và `document-server` sau đó, cũng nguyên văn). Các nút còn lại (`instance-ops`, bốn component level của settings, `shared/types.ts`, `api.ts`, `db.ts`) đều cần sửa thân hàm hoặc đổi thiết kế. Chúng làm sau khi có tooling ở mục "Chiến lược sync" bên dưới.

### Chiến lược sync: khoanh vùng thay vì tránh conflict

Quyết định (2026-12-07): không giới hạn refactor để giữ merge sạch. Yêu cầu là mỗi thay đổi của upstream phải chỉ ra đúng chỗ cần sửa trong fork.

- [x] **Bản đồ nguồn gốc ba mức**: `modules.json` (file → module), `redirects.json` (tên export chuyển sang file khác), `rewrites.json` (declaration fork tự viết lại; mục đầu: `deliver`, `readableCalls` của `workspace-live.ts`).
- [x] **Danh sách port mỗi lần sync**: `.claude/skills/sync-upstream/port-list.mjs` (`sync-upstream.mjs` in ra trước khi merge) cắt diff upstream theo declaration, tra bản đồ. Code chỉ chuyển chỗ thì merge tự động; code `rewritten` thì giữ bản của fork và sinh một mục "upstream sửa hàm X, port sang file Y"; file/hàm mới thì báo cần map.
- [x] **Nhánh mirror** `upstream-moved` (local, tạo ở lần sync kế tiếp): cây upstream sau `move.mjs`, không có sửa đổi của fork. Diff giữa hai điểm trên nhánh này là nội dung cần port, đọc theo module.
- [ ] **Test của upstream làm thước đo**: test đi theo merge nguyên vẹn; port thiếu thì test fail.
- [x] Quy trình cho agent: skill `.claude/skills/sync-upstream/`, từ vựng ở `GLOSSARY.md`, quy tắc ghi sổ ở `AGENTS.md`.
- [ ] Sync hằng ngày (upstream ~50 commit mỗi đợt) bằng scheduled task chạy `sync-upstream.mjs --dry-run`.

### Ảnh hưởng tới sync upstream

Từ nút đầu tiên của 4a, `sync-upstream.mjs` không còn bảo đảm 0 conflict: file nào fork đã sửa nội dung mà upstream cũng sửa thì conflict.

- Nút nhỏ (guard, `HttpError`, `cellText`): chủ yếu đổi dòng import ở file gọi, conflict ít và dễ giải.
- `api.ts`, `db.ts`, `types.ts`: upstream sửa thường xuyên, conflict ở mỗi lần sync.
- Nút tách nội dung một file sang file khác (không phải chuyển cả file): khai báo export đã chuyển trong `.claude/skills/sync-upstream/redirects.json`; `sync-upstream.mjs` chạy `redirect-imports.mjs` để trỏ caller của upstream sang file mới. Upstream sửa đúng vùng đã cắt thì conflict ở file gốc, phải chép tay sang file mới.

Vì vậy sync upstream ngay trước mỗi nút lớn và ghi lại số conflict của mỗi lần sync (bảng ở Bước 2).

## Bước 5 — Đổi công nghệ

Làm theo từng module, mỗi module một commit.

- [ ] **Radix → Base UI**: 39 file (`dropdown-menu` 37, `dialog` 2). Làm trước vì nhỏ.
- [ ] **Drizzle**: viết schema cho toàn bộ bảng trước; pilot trên `study`; sau đó từng module. Cần quyết định giữ SQLite + PostgreSQL hay chỉ PostgreSQL.
- [ ] **Tailwind v4**: `app/globals.css` 46k dòng. Cài Tailwind song song với CSS cũ, đổi theo từng `modules/<m>/ui/`, xoá rule cũ khi module xong.

## Quyết định còn mở

1. ~~Mô hình sync upstream~~: đã quyết định, xem "Chiến lược sync" ở bước 4.
2. **Database cho Drizzle**: giữ cả SQLite và PostgreSQL, hay chỉ PostgreSQL.

## Cách verify mỗi bước

```bash
pnpm run typecheck
pnpm test
pnpm run i18n          # locales/ phải không đổi
pnpm run check:fast
pnpm run build && pnpm run check:standalone
```

Test fail do môi trường trên macOS/JST (không phải lỗi code): `docker-user` ×2, `sheet-numbers` ×3 (pass với `TZ=UTC`), `space-git-export` ×1; `mobile-widgets` "time this week…" fail vào đầu tuần theo UTC; `text-backlinks` và `reactions` thỉnh thoảng fail khi máy tải nặng (chạy riêng thì pass).
