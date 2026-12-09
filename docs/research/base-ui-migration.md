# Radix UI → Base UI: nghiên cứu thiết kế

Ngày 2026-12-08. Chỉ nghiên cứu, chưa đổi code. Số liệu đo trên `main` (`9c5c88075`) và `upstream/main` (`f20f2e4d7`, đã merge vào `main`).

## Kết luận

**Chọn D = B không alias + redirect import lúc sync**: một facade fork-owned `modules/ui/ui/dropdown-menu.tsx` (và `dialog.tsx`) dựng trên Base UI, **giữ đúng API Radix** (`Dropdown.Root/Trigger/Portal/Content/Item/…`, `asChild`, `onSelect` + `preventDefault`, `onCloseAutoFocus`, `modal`, `side/align/sideOffset/collisionPadding`) và **giữ đúng DOM Radix mà CSS và code đang đọc** (`data-state`, `data-highlighted`, `data-side`, `--radix-dropdown-menu-content-*`, `[data-radix-popper-content-wrapper]`). 43 file menu chỉ đổi **một dòng import**; `sync-upstream` tự đổi dòng đó trong code upstream (redirect package), nên mỗi lần sync gần như không có conflict.

Lý do chính:

1. Upstream sửa JSX menu liên tục: trong 300 commit upstream gần nhất (2,3 ngày) có **13 commit đổi 148 dòng JSX menu/dialog**, số file Radix tăng **39 → 45**, số `Dropdown.*` tăng **870 → 990**. Phương án A (viết lại JSX theo API shadcn) biến mỗi commit đó thành port bằng tay.
2. `Dialog` đã có wrapper (`Modal` trong `modules/ui/ui/ui.tsx`, 235 chỗ gọi trong 152 file) và `confirm-dialog.tsx` → chỉ 2 file đổi, chỗ gọi giữ nguyên.
3. Shadcn Base UI (phương án C) cần Tailwind; Tailwind là bước cuối và theo module. Tên kiểu shadcn để dành cho bước Tailwind.
4. Cái giá: Base UI nặng hơn (gzip Menu 56,3 kB vs Radix 31,0 kB; Dialog 20,9 vs 14,2 kB, bundlephobia) và có 4 mặc định khác Radix mà facade phải bù (`loopFocus`, `collisionPadding`, `closeOnClick` của Checkbox/RadioItem, `data-state`). Lợi ích thực tế cho fork là cùng base với shadcn mặc định (cho bước Tailwind), không phải bundle nhỏ hơn.
5. Trạng thái nửa Radix nửa Base UI nguy hiểm (Radix modal khoá `pointer-events` ngoài layer của nó; "outside click" giữa hai thư viện không biết nhau) → facade cho phép **chuyển cả 45 file trong một commit**, không có giai đoạn trộn.

## 1. Inventory

### Chỗ import

| Package | Fork (`modules/`) | Upstream tip | Ghi chú |
|---|---|---|---|
| `@radix-ui/react-dropdown-menu` ^2.2.1 | 43 file | 43 file | `import * as Dropdown from …` ở cả 43 |
| `@radix-ui/react-dialog` ^1.3.1 | 2 file: `modules/ui/ui/ui.tsx:27` (`Modal`), `modules/ui/ui/confirm-dialog.tsx:17` | 2 | `Modal` là wrapper sẵn có |

`docs/refactor-plan.md:286` ghi "39 file (dropdown-menu 37)" — đã cũ: nay là 43 + 2.

File nặng nhất (số `Dropdown.*`): `app-shell/ui/workspace-app.tsx` 149, `app-shell/ui/frame-tabs.tsx` 92, `tasks/ui/my-task-menu.tsx` 48, `import-export/ui/record-export.tsx` 46, `workspaces/ui/subspace-menu.tsx` 39. Tổng 990 lần.

Không có wrapper menu nào; `Dropdown.*` dùng thẳng ở mọi nơi. Class chung: `className="dropdown"` trên Content, `"dropdown-item"` trên Item (165 lần).

### Part của DropdownMenu

| Part | Số lần | Số file | Base UI tương ứng (xem §2) |
|---|---|---|---|
| Item | 386 | 38 | `Menu.Item` |
| Portal | 114 | 40 | `Menu.Portal` |
| Content | 101 | 41 | `Menu.Positioner` + `Menu.Popup` |
| Root / Trigger | 96 / 96 | 39 / 39 | `Menu.Root` / `Menu.Trigger` |
| Separator | 45 | 18 | `Menu.Separator` |
| Label | 28 | 11 | `Menu.GroupLabel` (cần `Group`) hoặc `<div>` |
| CheckboxItem | 22 | 9 | `Menu.CheckboxItem` |
| RadioGroup / RadioItem | 18 / 18 | 9 | `Menu.RadioGroup` / `Menu.RadioItem` |
| ItemIndicator | 16 | 6 | `CheckboxItemIndicator` / `RadioItemIndicator` |
| Sub / SubTrigger / SubContent | 14 / 14 / 14 | 3 (`my-task-menu`, `frame-tabs`, `page-menu`) | `Menu.SubmenuRoot` / `SubmenuTrigger` / Portal+Positioner+Popup |
| Group | 8 | 3 | `Menu.Group` |
| Arrow | 0 | 0 | — |

### Prop

| Prop | Dòng / file | Ghi chú |
|---|---|---|
| `onSelect` (Item) | 240 | 8 chỗ `preventDefault()` để giữ menu mở (4 file, vd. `study/ui/card-list.tsx:296`) |
| `align` | 49 / 39 | `end` 28, `start` 21 |
| `collisionPadding` | 52 / 35 | thường `safeCollisionPadding()` |
| `sideOffset` | 48 / 33 | |
| `asChild` | Trigger 32, Item 7 | Item `asChild` bọc `<a>` |
| `onCloseAutoFocus` | 26 / 15 | 25 có `preventDefault()`, 18 tự `focus()` chỗ khác |
| `modal={false}` | 20 / 19 | |
| `onOpenChange` / `open` (Root) | 13 / 5 trên Root | menu điều khiển từ state (vd. `my-task-menu.tsx:163` với trigger là `<span>` neo tại toạ độ) |
| `side` | 4 (`top` 3, `bottom` 1) | |
| `alignOffset` | 7 / 3 | |
| `onEscapeKeyDown` | 2 (`database-view.tsx:8044` là của `Modal`, `workspace-app.tsx:7824`) | |
| `onInteractOutside` | 1 (`my-task-menu.tsx:175`) | bỏ qua cú nhấc ngón tay sau long press |
| `loop` | 1 (`notifications/ui/inbox.tsx:310`) | |
| `forceMount`, `avoidCollisions`, `onPointerDownOutside`, `textValue`, `dir`, `Portal container` | 0 | |

### Dialog

- `Modal` (`modules/ui/ui/ui.tsx:151-302`): `Dialog.Root open onOpenChange`, `Overlay.modal-overlay` (ref cho sheet drag), `Content` với `aria-label`, `aria-modal`, `onOpenAutoFocus` (focus vào chính dialog khi mở bằng chuột, `#346`), `onEscapeKeyDown` (nhường Escape cho menu bên trong qua `keepDialogForLayer`, `modules/ui/ui/layer-host.ts:19`), `onCloseAutoFocus`, `Dialog.Title`, `Dialog.Close`. Props công khai `onCloseAutoFocus/onOpenAutoFocus/onEscapeKeyDown` nhận **Event kiểu Radix** (`preventDefault`) — caller dùng, vd. `screens/ui/database-view.tsx:8044-8056`.
- `confirm-dialog.tsx:131-199`: `role` đổi `dialog`/`alertdialog`, `onOpenAutoFocus` + `onCloseAutoFocus` tự đặt focus, `Dialog.Title asChild`.

### Phụ thuộc vào DOM của Radix

| Nơi | Đọc gì | File:dòng |
|---|---|---|
| CSS biến | `--radix-dropdown-menu-content-available-height` ×4, `--radix-dropdown-menu-content-transform-origin` ×1 | `app/globals.css:5217, 15169, 21611, 29823`; `app/subspaces.css:320` |
| CSS `[data-highlighted]` | item đang chọn | `globals.css:5236` (`.dropdown-item`), `:6442` (`.color-swatch`), `app/mobile-ux.css:1144` |
| CSS `[data-state="open"]` trên trigger | nút đang mở menu | `globals.css:5254, 12038, 23826, 24301, 24862, 30968`; `app/page-properties.css:151`; `app/collections.css:43`; `app/admin-users.css:370`; `modules/chat/ui/chat.css:444, 937` |
| CSS `[data-state="checked"]` | checkbox/radio item | `globals.css:2206, 23839, 23852`; `mobile-ux.css:1148, 1151` |
| CSS `role` + `aria-checked` | | `app/option-colors.css:117,122`; `globals.css:202, 221-225, 23848-23849` |
| Animation | chỉ vào (`menu-in` trên `.dropdown`, `globals.css:15168-15171`); **không có animation thoát** (không selector `data-state="closed"` nào cho menu/dialog) | |
| JS đọc `data-state` | Escape/back trên Android: `[role=dialog\|menu\|alertdialog][data-state="open"]`, `data-state !== "closed"` | `modules/settings-kit/app-back.ts:101, 111` |
| JS đọc `data-state` | sheet kéo đóng | `modules/ui/ui/sheet-gesture.ts:170` |
| JS đọc `[data-radix-popper-content-wrapper]` | popover khác không đóng khi bấm vào menu | `modules/ui/ui/meeting-popover.tsx:80`, `app-shell/ui/side-panel.tsx:43`, `documents/ui/focus-bar.tsx:20` |
| JS đọc `role` | `[role=menu]`, `[role^=menuitem]` | `confirm-dialog.tsx:43`, `my-task-menu.tsx:150`, `tasks/ui/my-tasks.tsx:406,518`, `math/ui/math-editor.tsx:202`, `screens/ui/database-view.tsx:1192`, `app-shell/ui/workspace-app.tsx:619`, `ui/touch-press.ts:18,22` |
| Unit test | `tests/css-tokens.test.ts:75` cho phép tiền tố `--radix-`; `tests/app-back.test.ts:92` dựng `[role=dialog][data-state=open]` | |
| Browser spec | 177 / 626 spec dùng `getByRole("menu"\|"menuitem*")` (107 menu, 468 menuitem, 21 checkbox, 75 radio); 348 spec dùng `getByRole("dialog"\|"alertdialog")`; `inbox.spec.ts:133-166` kiểm `aria-haspopup="menu"`, `aria-expanded` | |

### Churn upstream

Clone là shallow: `upstream/main` chỉ có 390 commit (2026-12-04 → 12-08). 300 commit gần nhất = 2026-12-05 → 12-08, 225 commit không phải merge.

| Đo | Kết quả |
|---|---|
| Commit (không merge) chạm 45 file | 59 |
| … trong đó đổi dòng JSX menu/dialog | 13, 148 dòng (+/-) |
| File chạm nhiều nhất | `workspace-app` 34, `database-view` 16, `editor` 13, `chat-conversation` 12, `chat-nav` 7, `chat-message` 6 |
| File Radix: đầu khoảng → tip | 39 → 45 |
| `Dropdown.*`: đầu khoảng → tip | 870 → 990 |
| 21 / 45 file không bị chạm | `page-menu`, `format-menus`, `text-menu`, `history-buttons`, … |

Commit lớn: `e04be4a92` Chat in sidebar (51 dòng), `bc985d343` Split view (28), `7801d29e3` reminder bell (20), `427915dd2` databases on phones (15).

## 2. Base UI (docs chính thức)

Kiểm ngày 2026-12-08.

| Mục | Sự thật | Nguồn |
|---|---|---|
| Package | `@base-ui/react` **1.9.0** (2026-10-09). `@base-ui-components/react` đã đổi tên ở 1.0.0 (2025-12-11), bản cũ dừng ở `1.0.0-rc.0`, deprecated | https://base-ui.com/react/overview/releases/v1-0-0.md, https://registry.npmjs.org/@base-ui/react |
| React | peer `react`/`react-dom` `^17 \|\| ^18 \|\| ^19`; file build có `'use client'` | npm, https://unpkg.com/@base-ui/react@1.9.0/menu/trigger/MenuTrigger.mjs |
| Setup | wrapper gốc `isolation: isolate` để popup portal nằm trên trang | https://base-ui.com/react/overview/quick-start.md |
| Import | subpath `@base-ui/react/menu`, `@base-ui/react/dialog`; `sideEffects: false` | package `exports` |
| Bundle (bundlephobia, gzip) | Base UI Menu **56.3 kB** vs Radix dropdown-menu 2.2.4 **31.0 kB**; Base UI Dialog **20.9 kB** vs Radix dialog 1.3.4 **14.2 kB**. Mỗi số gồm cả floating-ui và internals dùng chung, nên tổng thực tế nhỏ hơn tổng hai số | https://bundlephobia.com/package/@base-ui/react@1.9.0 |
| Hướng dẫn Radix → Base UI | **Không có** trên base-ui.com; shadcn có skill migrate (`npx skills add shadcn/ui`) | https://base-ui.com/llms.txt, https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default |

### Menu ↔ Radix DropdownMenu (https://base-ui.com/react/components/menu.md)

| Radix | Base UI | Khác biệt facade phải bù |
|---|---|---|
| `Root open/defaultOpen/onOpenChange(open)/modal` | `Menu.Root` cùng tên; `onOpenChange(open, eventDetails)` với `reason` (`item-press`, `outside-press`, `escape-key`, `focus-out`, `trigger-press`…), `eventDetails.cancel()`, `eventDetails.event` | Huỷ đóng = `cancel()` |
| `Content loop` (mặc định **false**) | `Root loopFocus` (mặc định **true**) | facade đặt `loopFocus={loop ?? false}` |
| `Trigger asChild` | `Trigger render={…}`; render `<button>`, `nativeButton={false}` nếu không phải button; mở ở `mousedown` + press-drag-release (chọn khi nhả chuột, chặn 200 ms) | Trigger `asChild` trên `<span>` (`my-task-menu`) cần `nativeButton={false}` |
| `Content side/align/sideOffset/alignOffset/collisionPadding` | `Menu.Positioner` cùng tên; `collisionPadding` mặc định **5** (Radix 0); `collisionAvoidance`, `sticky` | facade mặc định `collisionPadding=0` |
| `Content onCloseAutoFocus(e)` | `Popup finalFocus` (`false` \| `true` \| ref \| `(closeType) => el \| boolean`) | gọi handler với event giả, prevent → `false` |
| `Content onEscapeKeyDown / onInteractOutside` | `onOpenChange` reason `escape-key` / `outside-press` + `cancel()` | |
| `Item onSelect(e)` + `e.preventDefault()` | `Item onClick`, `closeOnClick` (mặc định true) | event giả có `preventDefault`; prevent → `cancel()` |
| `CheckboxItem` / `RadioItem` đóng menu khi chọn (Radix) | `closeOnClick` mặc định **false** | facade đặt `closeOnClick` = true trừ khi `onSelect` prevent |
| `ItemIndicator` | `CheckboxItemIndicator`, `RadioItemIndicator` | chọn theo context |
| `Sub/SubTrigger/SubContent` | `SubmenuRoot/SubmenuTrigger` (`openOnHover` mặc định true) + Portal/Positioner/Popup | |
| `forceMount` | `Portal keepMounted` | không ai dùng |
| `textValue` | `Item label` | không ai dùng |
| `data-state="open\|closed"` (Trigger, Content) | Trigger `data-popup-open`; Positioner/Popup `data-open`/`data-closed` | facade phát thêm `data-state` |
| `data-state="checked\|unchecked"` | `data-checked`/`data-unchecked` | facade phát thêm `data-state` |
| `data-highlighted`, `data-disabled`, `data-side`, `data-align` | cùng tên | không cần bù |
| `--radix-dropdown-menu-content-available-height/-transform-origin/-trigger-width` | `--available-height`, `--transform-origin`, `--anchor-width` (trên Positioner) | facade đặt biến Radix = `var(--…)` |
| wrapper `[data-radix-popper-content-wrapper]` giữ z-index của Content | `Positioner` | facade thêm attribute + z-index |

### Dialog ↔ Radix Dialog (https://base-ui.com/react/components/dialog)

| Radix | Base UI |
|---|---|
| `Root open onOpenChange` | cùng tên + `eventDetails` (`escape-key`, `outside-press`, `close-press`…) |
| `modal` | `true` / `false` / `'trap-focus'` |
| `Overlay` | `Backdrop` |
| `Content onOpenAutoFocus / onCloseAutoFocus` | `Popup initialFocus / finalFocus` (bool, ref hoặc hàm) |
| `Content onEscapeKeyDown / onPointerDownOutside` | `onOpenChange` reason + `cancel()`; `disablePointerDismissal` |
| `Title` (h2), `Close`, `Description` | cùng tên, cùng thẻ |
| `data-state` | `data-open`/`data-closed`, `data-nested`, `data-nested-dialog-open`, `--nested-dialogs` |

### Composition và animation

- `asChild` → `render={<El />}` (merge props, class, handler, ref; component con phải nhận `ref` và spread props) hoặc `render={(props, state) => …}`. `className`/`style` nhận hàm theo `state`. https://base-ui.com/react/handbook/composition
- Animation: transition dùng `[data-starting-style]`/`[data-ending-style]`, keyframes dùng `[data-open]`/`[data-closed]`. Khi đóng, Base UI chờ `element.getAnimations()` xong rồi mới unmount (giống Radix Presence). Fork không có animation thoát nên đóng ngay. https://base-ui.com/react/handbook/animation.md

### shadcn với Base UI

- Từ 2026-07-02 Base UI là base mặc định của shadcn (`npx shadcn init -b radix|base|aria`); style `base-<tên>` (vd. `https://ui.shadcn.com/r/styles/base-nova/dropdown-menu.json`). https://ui.shadcn.com/docs/cli
- Component (`apps/v4/registry/bases/base/ui/dropdown-menu.tsx`) toàn class Tailwind (`max-h-(--available-height)`, `origin-(--transform-origin)`, `z-50`), dùng `cn`. Export: `DropdownMenu, DropdownMenuPortal, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent`. `DropdownMenuContent` gộp Portal + Positioner + Popup, nhận `side/align/sideOffset/alignOffset`.
- **Cần Tailwind**: docs cài tay ghi "You need to install Tailwind CSS"; `shadcn init` dừng khi không có cấu hình Tailwind (`packages/shadcn/src/preflights/preflight-init.ts`). `shadcn add` chỉ kiểm `components.json` — có thể cài được nhưng không có style (chưa chạy thử).

Chưa kiểm chứng: Base UI chờ cả CSS transition (suy từ source `getAnimations()`); `shadcn add` không Tailwind; so sánh bundle từng component (có phần chung).

## 3. Các phương án

| | A. Wrapper API shadcn | B/D. Facade API Radix | C. shadcn Base UI nguyên bản | Giữ Radix |
|---|---|---|---|---|
| Thay đổi ở 45 file | viết lại JSX: ~990 `Dropdown.*` + prop | 1 dòng import mỗi file (0 nếu alias) | như A + class Tailwind | 0 |
| Chi phí mỗi lần sync | mỗi commit upstream đổi JSX menu → conflict, port tay (≈5/ngày theo §1) | gần 0: `redirect-imports.mjs` đổi dòng import upstream | như A, tệ hơn (class) | 0 |
| Effort ban đầu | lớn (L) | vừa (M): facade ~400-500 dòng + test | rất lớn: Tailwind sớm | 0 |
| Rủi ro hành vi | cao (đổi từng call site) | tập trung ở facade, test một chỗ | cao | 0 |
| CSS | giữ class, phải thêm selector mới hoặc phát attribute cũ | phát attribute/biến cũ → CSS không đổi | viết lại style | — |
| Kết quả | code fork khác upstream mãi mãi | code gọi giống upstream; runtime Base UI | giống shadcn | không đạt mục tiêu |

Ghi chú:

- **Alias (B 0 dòng)**: `tsconfig.paths`/`turbopack.resolveAlias` map `@radix-ui/react-dropdown-menu` → facade. Không khuyên: code ghi "radix" nhưng chạy Base UI (người đọc tra docs Radix, sai), phụ thuộc resolver của Next/tsx/Playwright đều hiểu alias, và `package.json` vẫn phải xoá Radix. Redirect lúc sync đạt cùng mức conflict mà import vẫn thật.
- **C** không làm được trước bước Tailwind: component shadcn dựa vào class Tailwind và token CSS của shadcn (xem §2).
- **Tên shadcn** (`DropdownMenu`, `DropdownMenuItem`…): để dành cho bước Tailwind, khi module nào chuyển Tailwind thì có thể thay facade bằng component shadcn của module đó. Không thêm tên thứ hai cho cùng component bây giờ.

## 4. Khuyến nghị: facade Radix-compatible + redirect lúc sync

### Facade

`modules/ui/ui/dropdown-menu.tsx` (layer `ui`, mọi feature import được), export đúng tên Radix để `import * as Dropdown from "@/modules/ui/ui/dropdown-menu"` chạy nguyên JSX:

| Radix (call site giữ nguyên) | Facade làm gì |
|---|---|
| `Root open/defaultOpen/onOpenChange/modal` | `Menu.Root`; `onOpenChange(open)` bỏ `eventDetails`; giữ cờ "cancel" do Item/Content đặt |
| `Trigger asChild` | `Menu.Trigger render={child}`; phát `data-state="open\|closed"` |
| `Portal` | `Menu.Portal` |
| `Content side/align/sideOffset/alignOffset/collisionPadding/loop/className/onCloseAutoFocus/onEscapeKeyDown/onInteractOutside` | `Menu.Positioner` (vị trí, `data-radix-popper-content-wrapper`, z-index lấy từ popup) + `Menu.Popup` (class, `data-state`, `data-side`, `data-align`, `style` đặt `--radix-dropdown-menu-content-available-height: var(--available-height)` và `…-transform-origin: var(--transform-origin)`). `onCloseAutoFocus(e)` → `finalFocus`; `onEscapeKeyDown`/`onInteractOutside(e)` → huỷ đóng theo `reason` của `onOpenChange` |
| `Item onSelect asChild disabled` | `Menu.Item onClick`; tạo event có `preventDefault()`; bị prevent → không đóng; `asChild` → `render` |
| `CheckboxItem checked onCheckedChange`, `RadioGroup value onValueChange`, `RadioItem value` | part cùng tên; phát `data-state="checked\|unchecked"` |
| `ItemIndicator` | chọn `CheckboxItemIndicator` hay `RadioItemIndicator` theo context |
| `Label` | `<div>` thường (Radix Label không có role) |
| `Sub/SubTrigger/SubContent` | `SubmenuRoot`/`SubmenuTrigger` (`data-state="open"` cho `.page-menu-sub-trigger`)/Portal+Positioner+Popup |
| `Separator`, `Group` | part cùng tên |

`modules/ui/ui/dialog.tsx`: không cần facade đầy đủ; chỉ `ui.tsx` và `confirm-dialog.tsx` dùng. Đổi thẳng hai file này sang Base UI `Dialog`, giữ props công khai của `Modal` (`onCloseAutoFocus/onOpenAutoFocus/onEscapeKeyDown` nhận object có `preventDefault()`), phát `data-state` trên popup cho `app-back.ts` và `sheet-gesture.ts`.

Hai file này là file upstream (`components/ui.tsx`, `components/confirm-dialog.tsx`) → ghi `rewrites.json` (`modules/ui/ui/ui.tsx`: `Modal`; `modules/ui/ui/confirm-dialog.tsx`: `ConfirmHost`, `confirm-dialog.tsx:111`).

### Các commit (mỗi dòng một commit)

1. `chore: add @base-ui/react` (1.9.0) + lockfile. Không đổi code.
2. `feat(ui): dropdown-menu facade on Base UI with the Radix API` — `modules/ui/ui/dropdown-menu.tsx` + unit test (render từng part, `onSelect` + `preventDefault` giữ mở, `onCloseAutoFocus` prevent, attribute `data-state`/`data-highlighted`/`data-side`, biến `--radix-*`). Chưa ai dùng.
3. `feat(sync): redirect package imports` — `redirect-imports.mjs` thêm `packages` (`"@radix-ui/react-dropdown-menu": "modules/ui/ui/dropdown-menu"`) trong `redirects.json`, đổi namespace import; test cho script. Ghi vào `SKILL.md` "When the fork changes code" một dòng mới cho loại này.
4. `refactor: menus run on Base UI` — 43 file đổi một dòng import (chạy chính `redirect-imports.mjs` trên HEAD). Một commit để không có trạng thái trộn.
5. `refactor(ui): Modal and confirm dialog on Base UI` — `ui.tsx`, `confirm-dialog.tsx`; `rewrites.json`.
6. `chore: drop @radix-ui` — xoá hai package; thêm kiểm tra (test boundaries hoặc test riêng) fail khi có file import `@radix-ui/*`, để sync nào lọt Radix mới sẽ đỏ.
7. (Sau, tuỳ chọn) dọn tên: CSS đọc `data-open`/`--available-height` trực tiếp và facade thôi phát attribute Radix — **chỉ làm khi upstream cũng bỏ Radix**; nếu không, giữ attribute Radix vì code upstream mới sẽ tiếp tục viết selector Radix.

Thứ tự 4 trước 5 hay 5 trước 4: menu nằm trong `Modal` rất nhiều (`record-dialog-menus.spec.ts`). Nên làm 4 và 5 liền nhau, verify chung trước khi push; không push trạng thái chỉ một nửa.

### Giữ CSS y hệt

- Facade phát đủ: `data-state` (open/closed trên Trigger, Popup, SubTrigger; checked/unchecked trên Checkbox/RadioItem), `data-highlighted` (Base UI đã có), `data-side`/`data-align`, `data-disabled`, `role`/`aria-checked` (Base UI đã có), `data-radix-popper-content-wrapper` trên Positioner.
- Biến: đặt `--radix-dropdown-menu-content-available-height` và `--radix-dropdown-menu-content-transform-origin` trỏ tới biến Base UI trên popup. `tests/css-tokens.test.ts:75` không phải đổi.
- z-index: Radix copy z-index của Content (`.dropdown { z-index: 60 }`, `globals.css:5213`) lên wrapper; Base UI định vị bằng Positioner → facade phải đặt z-index cho Positioner (đọc `getComputedStyle(popup).zIndex` hoặc class `dropdown-positioner` z-index 60).
- Animation: `menu-in` là CSS animation khi mount → chạy y như cũ. Không có animation thoát nên không có vấn đề unmount trễ.
- Visual: `pnpm run test:visual` (`tests/visual/screens.spec.ts`) trước/sau commit 4 và 5.

### Verify

| Kiểm | Lệnh / spec |
|---|---|
| Type, unit, boundaries, i18n | `pnpm run typecheck`, `pnpm test`, `pnpm run i18n`, `pnpm run check:fast` (`docs/refactor-plan.md:297-302`) |
| Bundle | `pnpm run build && pnpm run quality` — ngân sách JS +2 % (`scripts/quality-check.mjs`); cũng chạy axe-core, focus trong `aria-hidden`. Base UI lớn hơn Radix (§2: Menu 56 vs 31 kB, Dialog 21 vs 14 kB gzip, trước khi trừ phần chung) → có thể vượt ngân sách; đo, rồi nâng `measuredKb` có lý do trong commit, không bỏ qua |
| Menu | `record-dialog-menus`, `record-floating-menus`, `my-tasks-menu`, `workspace-menu`, `language-menu`, `column-header-menu`, `block-menu-placement`, `toolbar-touch-menus`, `text-menu-*`, `inbox` (`aria-haspopup`/`aria-expanded`), `task-status`, `key-sequences` |
| Dialog | `confirm-dialog`, `database-confirmations`, `settings-confirmations`, `viewer-dialogs`, `sheet-drag`, `settings-back-from-elsewhere`, `unconfirmed-deletion`; unit `tests/app-back.test.ts` |
| A11y | `a11y-state-names`, `sidebar-a11y`, `pnpm run quality` (axe) |
| Bằng tay | bàn phím: mở bằng Enter/Space/↓, ↑↓ Home End, typeahead, Escape trả focus, Tab; submenu → ←; menu trong `Modal`: Escape đóng menu trước (`#232`); long press trên điện thoại (`my-task-menu`); menu `modal={false}` không khoá cuộn |

Cả bộ browser: 177 spec có menu, 348 spec có dialog → chạy `pnpm run test:browser` đầy đủ một lần ở commit 4+5.

### Ghi cho sync tooling

| Thay đổi | Ghi ở |
|---|---|
| 43 file chỉ đổi dòng import | `redirects.json` mục `packages` mới; `redirect-imports.mjs` áp vào merge base và tip → upstream merge sạch, file Radix mới của upstream tự dùng facade |
| `components/ui.tsx` `Modal`, `components/confirm-dialog.tsx` | `rewrites.json` (`from` = đường dẫn fork, `names`, `to`, `note: "Base UI Dialog instead of Radix"`) → mọi sửa đổi upstream ở đó hiện `rewritten` kèm diff |
| `package.json` không còn `@radix-ui/*` | conflict `package.json` khi upstream đổi version Radix: giữ bản fork (xoá) — thêm một dòng vào `reference.md § Conflict recipes` |
| File facade | fork-only, không ghi gì |
| Prop Radix mới upstream dùng mà facade chưa có | type check đỏ khi sync (facade export type giống Radix) → thêm vào facade |
