# Kế hoạch refactor fork

Mục tiêu: tự quản lý codebase này về lâu dài — modular monolith, Tailwind v4, shadcn Base UI, Drizzle — trong khi vẫn lấy được bug fix từ upstream (`yannicschuller/flowplan`).

## Đã xong

| Việc | Commit |
|---|---|
| npm → pnpm, đổi owner sang `anhdd-kuro`, bỏ sponsor | `07582a06` |
| Chuyển `lib/` + `components/` (2.017 file) vào `modules/<module>/` (45 module) | `7329dd34` |
| Merge 50 commit upstream (đến `231d5488`) bằng `scripts/modules/sync-upstream.mjs`, 0 conflict | `ef7ead19` |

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
2. `node scripts/modules/sync-upstream.mjs --dry-run` — script liệt kê file mới của upstream chưa có trong `scripts/modules/modules.json`.
3. Thêm các file đó vào `modules.json`, commit.
4. `node scripts/modules/sync-upstream.mjs`, rồi `pnpm install` và chạy bộ verify.

Upstream SHA đã merge: `231d5488` (ghi trong trailer `Upstream-Reviewed` của merge commit).

## Bước 3 — Khoá ranh giới module

- [x] Thêm check import giữa các module: `scripts/modules/boundaries.mjs` (script Node riêng, không thêm dependency), bảng layer ở `scripts/modules/layers.json`. Xem `docs/architecture/modules.md`.
- [x] Ghi baseline vi phạm hiện tại: `scripts/modules/boundaries-baseline.json` (danh sách cạnh file → file, không chỉ số đếm).
- [ ] Quy tắc: feature không import feature khác qua file nội bộ; `platform`, `shared`, `ui`, `i18n` không import feature.
  - [x] Phần layer: tầng thấp không import tầng cao; module cùng tầng chỉ import nhau khi không tạo vòng.
  - [ ] Phần "file nội bộ" (mỗi module có entry công khai) chưa kiểm tra.
- [x] CI chặn vi phạm mới, không chặn vi phạm trong baseline: `tests/module-boundaries.test.ts` chạy trong `pnpm test`; baseline chỉ được giảm.

Bước này không sửa code sản phẩm nên không gây conflict với upstream.

Xong khi: check chạy trong CI và baseline được commit.

## Bước 4 — Gỡ các file trộn nhiều feature

Thứ tự từ ít rủi ro đến nhiều:

- [ ] `modules/journal/journal-extras.ts`: tách guard khoá PIN (`requireUnlocked`, `journalLocked`, `lockedPageIds`) — 135 file import chỉ để dùng guard.
- [ ] `modules/admin/instance-ops.ts`: tách quota lưu trữ (`enforceQuota`) khỏi metrics.
- [ ] `modules/platform/api.ts` (5.299 dòng): command handler về từng module, `platform` giữ dispatcher.
- [ ] `modules/shared/types.ts` (590 file import): type về module sở hữu.
- [ ] `modules/platform/db.ts` (3.778 dòng, 450 file import): query về module sở hữu.
- [ ] `modules/app-shell/ui/workspace-app.tsx` (8.831 dòng), `modules/databases/ui/database-view.tsx` (8.297 dòng).
- [ ] Đổi tên `modules/ui/ui/`.

Xong khi: `platform` và `shared` không còn import feature; baseline ở bước 3 giảm về gần 0.

## Bước 5 — Đổi công nghệ

Làm theo từng module, mỗi module một commit.

- [ ] **Radix → Base UI**: 39 file (`dropdown-menu` 37, `dialog` 2). Làm trước vì nhỏ.
- [ ] **Drizzle**: viết schema cho toàn bộ bảng trước; pilot trên `study`; sau đó từng module. Cần quyết định giữ SQLite + PostgreSQL hay chỉ PostgreSQL.
- [ ] **Tailwind v4**: `app/globals.css` 46k dòng. Cài Tailwind song song với CSS cũ, đổi theo từng `modules/<m>/ui/`, xoá rule cũ khi module xong.

## Quyết định còn mở

1. **Mô hình sync upstream** (quyết sau bước 2): tiếp tục `git merge`, hay hard fork + cherry-pick từng fix. Bước 4 và 5 sửa nội dung file nên sẽ conflict với mọi lần merge upstream ở đúng các file đó. Nếu muốn giữ `git merge` lâu dài thì dừng ở bước 3.
2. **Database cho Drizzle**: giữ cả SQLite và PostgreSQL, hay chỉ PostgreSQL.

## Cách verify mỗi bước

```bash
pnpm run typecheck
pnpm test
pnpm run i18n          # locales/ phải không đổi
pnpm run check:fast
pnpm run build && pnpm run check:standalone
```

Test fail do môi trường trên macOS/JST (không phải lỗi code): `docker-user` ×2, `sheet-numbers` ×3 (pass với `TZ=UTC`), `space-git-export` ×1; `mobile-widgets` "time this week…" fail vào đầu tuần theo UTC; `text-backlinks` thỉnh thoảng fail khi máy tải nặng.
