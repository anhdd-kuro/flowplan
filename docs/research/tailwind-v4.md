# Tailwind v4: nghiên cứu thiết kế

Ngày 2026-12-09. Chỉ nghiên cứu, chưa đổi code. Đo trên `main` (`0017f88dd`) và `upstream/main` (`c3d05772`, đã merge). Thử nghiệm chạy trong scratchpad với `tailwindcss` / `@tailwindcss/postcss` **4.3.5**, `lightningcss`, `cn` 0.5.2, `@shadcn/lint` 0.2.5, `oxlint` 1.97.0.

## Kết luận

**Chọn D = C + A có công cụ khoanh vùng.** Làm theo thứ tự:

1. **Hạ tầng, không đổi pixel nào**: Tailwind v4 qua `@tailwindcss/postcss`, **không dùng preflight**, CSS cũ được một PostCSS plugin của fork tự bọc vào `@layer legacy` lúc build (không sửa file CSS nào của upstream). Thứ tự layer: `properties, vendor, theme, base, legacy, components, utilities`. Như vậy utility luôn thắng CSS cũ, bất kể specificity.
2. **Token trước (C)**: `@theme inline` trỏ thẳng tới biến sẵn có (`--bg`, `--text`, `--text-md`, `--font-ui`, `--radius`…). Không định nghĩa lại biến nào, nên dark mode, workspace theme, font riêng và text size đi theo mà không cần `dark:`.
3. **Đổi từng module (A)**, chỉ các module ít bị upstream sửa. Mỗi module xong thì xoá rule cũ của nó. Mọi thay đổi CSS sau đó của upstream được chỉ ra đúng chỗ nhờ ba lưới: port-list hiểu rule CSS, test chặn class đã đổi xuất hiện lại trong CSS, và lint `no-unknown-classes` trong code đã đổi.
4. **B cho phần còn lại**: module upstream sửa hằng ngày (calls, chat, databases, app-shell, tasks, scheduling, screens) giữ CSS cũ. Chỉ UI mới của fork và facade dùng Tailwind.

Pilot: **`viewers`** (12 file TSX, 6 file CSS riêng, 793 declaration, 93–100 % thuộc module, 1 commit upstream trong 4 ngày, 6 browser spec). Chứng minh không đổi gì trên màn hình bằng **diff computed style** chạy trên cùng một máy, giữa commit gốc và commit đổi, cộng với `test:visual` trên CI (baseline Linux).

Lý do:

- Upstream sửa CSS rất dày: **96/328 commit (29 %) trong 4 ngày**, +10.467/−1.504 dòng; riêng `globals.css` 47 commit. Viết lại toàn bộ (A thuần) nghĩa là port tay mỗi ngày.
- 74 % declaration của `globals.css` gán được cho đúng một module, nên xoá theo module là khả thi.
- Không có layer thì utility (specificity 0,1,0, nằm trong layer) **thua mọi rule cũ không layer**, kể cả `button { padding: 6px }`. Đây là quyết định kỹ thuật lớn nhất.

## 1. Inventory CSS

### File và kích thước

| Nhóm | File | Dòng | Rule | Selector | Declaration | Nạp ở đâu |
|---|---|---|---|---|---|---|
| `app/globals.css` | 1 | 47.022 | 8.166 | 9.092 | 26.078 | `app/layout.tsx:2`, mọi trang |
| `app/*.css` còn lại | 60 | 27.272 | 4.766 | 5.225 | 15.211 | 59 file import trong `app/layout.tsx:3-63` (mọi trang) |
| `modules/*/ui/*.css` | 26 | 8.325 | 1.404 | 1.569 | 4.875 | component import (code-split), 26 mục `app/*.css` trong `modules.json` |
| Tổng | 87 | 82.619 | 14.336 | 15.886 | 46.164 | |
| Khác | 4 | | | | | `public/fonts.css` (`<link>`, layout:173), `extensions/browser/popup.css`, `examples/plugin-hello/hello.css`, `scripts/gallery/assets/gallery.css`: ngoài phạm vi |
| Vendor | 2 | | | | | `katex/dist/katex.min.css` (layout:26), `@xyflow/react/dist/base.css` (`workflows/ui/canvas.tsx:9`) |

Kích thước sau minify (Lightning CSS) và gzip: CSS ở root (61 file) **1,19 MB / 217 KB gzip**, nạp và chặn render trên mọi trang; riêng `globals.css` 752 KB / 140 KB; cả 87 file 1,31 MB / 238 KB.

### Đặc điểm

| Mục | Số | Ghi chú |
|---|---|---|
| Tên class khác nhau | 6.483 | |
| Custom property: định nghĩa / tên / lượt `var()` | 820 / 287 / 8.749 | |
| `@media` | 502 | width 250 (`max-width: 600px` 86, `767.98px` 44, `700px` 20, `640px` 16, `760px` 14, `min-width: 768px` 11); `prefers-reduced-motion` 81; `hover` 55; `pointer: coarse` 44; **print 40**; `prefers-color-scheme` 2 |
| `@container` | 82 | 66 trong globals |
| `:has()` | 206 | 143 trong globals |
| `@keyframes` / `animation` / `transition` | 68 / 194 / 227 | |
| `!important` | 177 | |
| Selector `[data-theme="dark"]` | 194 | dark ghi đè theo từng component |
| Selector `data-state` | 41 | DOM Radix mà facade Base UI giữ lại |
| `@layer`, `@import`, `@font-face` | 0 | toàn bộ CSS cũ **không có layer** |
| `font-size: Npx` cứng | 1.680 | so với ~650 lượt `var(--text-*)` |

### Theme

| Cơ chế | Ở đâu | Cách hoạt động |
|---|---|---|
| Token sáng | `globals.css:1-120` `:root` | ~90 biến: màu (`--bg`, `--surface`, `--text`, `--muted`, `--secondary`, `--blue`, `--accent-strong`, `--danger*`, `--chip-*`), thang chữ 9 bậc (`--text-2xs` … `--text-lg`, gồm `-plus`), 4 font (`--font-ui/display/mono/page-serif`), `--radius: 10px`, `--shadow`, `--z-*` |
| Phone | `globals.css:~120-137` | media query nâng `--text-*` |
| Dark | `globals.css:8245` `[data-theme="dark"] {…}` (~50 biến) | đặt bởi `modules/appearance/theme.ts:50` trên `<html>`; selector không gắn `:root` nên một cây con cũng có thể tối |
| Workspace look | `modules/appearance/workspace-theme.ts:433-440` | `<style>` với `html:root{…}` và `html:root[data-theme="dark"]{…}`: màu nền, accent (`--blue`, `--accent`…), `--font-ui/display/mono` |
| Text size của từng người | `modules/appearance/ui/text-size-style.tsx` | `<style data-text-size>` đặt `--text-scale` (18 lượt `calc(… * var(--text-scale, 1))`) |
| Attribute trên root | | `data-theme`, `data-modality`, `data-motion`, `data-keyboard-hints`, `data-app-bars`, `data-route-pending`, class `native-app`, `printing-copy`, `*-dragging` |
| Biến đặt từ JS | `tests/css-tokens.test.ts:17-60` | ~40 file đặt biến lúc chạy (vị trí, kích thước) |

### CSS thuộc module nào

Cách đo: rule được gán cho module chứa **tất cả** class của selector đầu tiên của nó trong source TS/TSX; đếm theo declaration (script trong scratchpad, `css-owner.cjs`).

`app/globals.css` (25.974 declaration):

| Chủ | % | Chủ | % |
|---|---|---|---|
| (dùng chung nhiều module) | 19,1 | ai | 4,2 |
| documents | 7,5 | home | 3,6 |
| settings | 6,5 | ui | 3,1 |
| notebooks | 5,9 | tasks | 2,9 |
| screens | 5,2 | forms | 2,9 |
| databases | 5,1 | journal | 2,7 |
| app-shell | 4,7 | auth | 2,3 |
| whiteboards | 4,6 | không khớp source (class ghép động) | 4,4 |
| | | chỉ element/attribute | 2,1 |

→ **~74 % thuộc đúng một module.** Các file khác gần như mỗi file một module: `study.css` 90 % study, `workflow.css` 91 %, `settings-screen.css` 98 %, `whiteboard-board.css` 97 %, `chat.css` 95 %, `viewers/*` 93–100 %. Ngoại lệ: `mobile-ux.css` (32 % dùng chung), `comment-margin.css`, `page-properties.css`, `side-panel.css`, `timeline.css`.

### Test đọc CSS

| Loại | Số | Hệ quả khi xoá rule |
|---|---|---|
| Unit test đọc nội dung CSS | 38 file (26 đọc `globals.css`) | test của upstream kiểm rule của module sẽ đỏ → viết lại, ghi `rewrites.json` |
| Test quét cả `app/*.css` | 5: `css-tokens`, `colour-tokens`, `accent-literals`, `hover-cursor`, `move-target` | class Tailwind lách được các test này (vd. `bg-[#3b3fd8]` lọt `accent-literals`) → cần lint `no-raw-colors` / `no-arbitrary-values` |
| `stylesheet.test.ts` | 5 file | kiểm ngoặc và dấu merge conflict |
| Browser spec dùng `toHaveCSS`/`getComputedStyle` | 124 spec, 278 lượt | kiểm hành vi theo style; phải giữ xanh |
| Visual (`tests/visual/screens.spec.ts`) | 17 PNG, Linux, `maxDiffPixelRatio 0.005` | home (+dark, tab bar), command palette, settings ×3 (+phone), drawer dark, sign-in, document ×3 (de, en, phone), database table ×2, board ×2. **Không có màn hình nào của viewers, chat, calls, whiteboard.** Chạy ở `visual.yml` (owner push lên main hoặc chạy tay) |

## 2. Upstream thay đổi CSS thế nào

**Giới hạn đo**: clone shallow. `upstream/main` chỉ có từ 2026-12-05 tới 2026-12-08 23:13 UTC (437 commit, 3 shallow root). Không đo được 3 tháng nếu không `git fetch --unshallow`, mà brief cấm fetch. Số dưới đây là **4 ngày**, đã bỏ 3 commit root (chúng mang toàn bộ file dưới dạng "thêm mới").

| Đo | Kết quả |
|---|---|
| Commit không merge | 328 |
| Commit chạm `*.css` | **96 (29 %)**; riêng 2026-12-07: 60 |
| Dòng CSS | **+10.467 / −1.504** |
| `app/globals.css` | **47 commit, +1.602 / −411** (≈12 commit/ngày) |
| File CSS mới | **19** (`chat`, `calls`, `call-view`, `scheduling`, `database-phone`, `settings-dialog`, `inbox-sort`, `move-target-picker`, …) |
| File chạm nhiều nhất | `chat.css` 14 commit (+1.742/−530), `calls.css` 7, `mobile-ux.css` 6, `scheduling.css` 6, `database-phone.css` 3 (+1.465) |

Dòng `globals.css` đổi trong 4 ngày, theo chủ (1.574 dòng): tasks 239, dùng chung 188, app-shell 184, ngoài rule 178, home 119, whiteboards 116, databases 100, screens 78, documents 78, settings 48, editor-kit 41, workflows 40, import-export 40, calendar 25.

Commit upstream chạm TSX `components/` theo module (cùng 4 ngày): app-shell 39, screens 37, calls 25 (8.114 dòng), settings 22, databases 21, chat 21 (6.034), documents 20, whiteboards 17, ui 16, tasks 12, scheduling 10, files 8, workspaces 7 … **viewers 1 (6 dòng)**, forms 1, math 1, templates 1, offline 1, timetracking 1.

### `sync-upstream` xử lý CSS hiện nay

- **26 mục `app/*.css` trong `modules.json`** (CSS mà component import) → `move.mjs` chuyển sang `modules/<m>/ui/<x>.css` trước khi merge 3-way. Preflight của `sync-upstream.mjs:55-61` báo `app/*.css` mới mà `lib/`/`components/` import nhưng chưa có trong map.
- **61 file `app/*.css` nạp từ layout** giữ đúng đường dẫn và merge 3-way tại chỗ. Fork mới sửa 2 file, 10 dòng (`globals.css` 8, `option-colors.css` 2).
- `port-list.mjs` coi CSS là **`other`** (không phải code): không tách theo rule, không có `rewritten`/`moved` cho CSS (`port-list.mjs:34, 307`). Vì vậy **chưa có cách nào chỉ ra "upstream sửa rule X của module đã đổi sang Tailwind"**. Cần bổ sung (§6, U0e).

## 3. Các phương án

| | A. Song song, đổi từng module | B. Chỉ UI mới + facade | C. Token trước | **D. C + A có khoanh vùng, B cho module nóng** |
|---|---|---|---|---|
| Chi phí ban đầu | M (hạ tầng) + mỗi module S–XL | S | S | M (hạ tầng + tooling CSS) |
| Chi phí tổng | toàn bộ 46k declaration, 12,5k `className` | rất thấp | thấp | khoảng ½ CSS (module ít churn) |
| Rủi ro | trung bình mỗi module; cao ở module nóng | thấp | rất thấp | thấp → trung bình, tập trung ở U0 (layer) |
| Sync | mỗi module đã đổi: mọi commit CSS/JSX upstream của nó → port tay. Module nóng (tasks, app-shell, chat, calls, databases): **hằng ngày** | không đổi | không đổi | port tay chỉ ở module ít churn (≈1 commit/4 ngày), được tool chỉ chỗ |
| Bundle | CSS root giảm dần (tối đa −217 KB gzip); Tailwind +~5–30 KB gzip; `cn` +1,5–14 KB gzip JS | +Tailwind nhỏ; CSS cũ giữ nguyên | +0 (`@theme inline` không phát biến) | giảm theo phần module đã đổi |
| Kiểm tra visual | computed-style diff + A/B screenshot từng module | chỉ component mới | không cần (0 utility) | như A, cộng U0 kiểm toàn app |
| Đạt mục tiêu "shadcn-style" | có, sau nhiều tháng | một phần | không, nhưng là điều kiện cần | có cho phần fork sở hữu; module nóng giữ CSS upstream |

Phương án đã cân nhắc và **loại**:

- **E. Tách `globals.css` theo module bằng máy lúc sync** (giống `move.mjs`, áp lên base và tip rồi merge 3-way từng file): sync sạch hơn, nhưng đổi thứ tự cascade giữa các rule của các module khác nhau (đang dựa vào vị trí trong file) → rủi ro visual khắp app. Có thể xem lại khi đã có công cụ computed-style diff.
- **Utility không layer** (bỏ `@layer` khỏi output Tailwind): thắng `button {}` nhưng thua selector ghép (`.sd-row .x`), và thứ tự phụ thuộc cách Next chia chunk CSS. Không dự đoán được.
- **`@import "tailwindcss" important`**: mọi utility `!important`; shadcn và variant khó ghi đè lại. Không cần nếu có layer.
- **Gom 60 `import` CSS của layout vào một entry có `@import … layer(legacy)`**: phải sửa `app/layout.tsx` ở 60 dòng; mỗi file CSS mới của upstream (19 trong 4 ngày) sẽ conflict ở đó. Plugin PostCSS đạt cùng kết quả mà không đụng file upstream.

## 4. Setup kỹ thuật trên Next 16.4.6

### Tích hợp

- Docs Next (`node_modules/next/dist/docs/01-app/01-getting-started/11-css.md:22-60`): `pnpm add -D tailwindcss @tailwindcss/postcss`, `postcss.config.mjs` với `'@tailwindcss/postcss': {}`. Build dùng **Turbopack**, mà Turbopack **luôn dùng Lightning CSS** (`useLightningcss.md`). PostCSS chạy trong một Node worker pool cho **mọi** file CSS khi có `postcss.config.*` (`08-turbopack.md:99`).
- Plugin viết dạng chuỗi, không `require()` (`02-pages/02-guides/post-css.md:144`). Có config riêng thì Next tắt bộ PostCSS mặc định (autoprefixer…). Turbopack vẫn để Lightning CSS lo prefix → kiểm bằng diff CSS build (U0a).
- Đo trong scratchpad: chạy PostCSS (Tailwind + plugin layer) trên `globals.css` mất **569 ms** mỗi lần build. Lightning CSS minify **giữ nguyên `@layer`**.
- Plugin local: docs không nói rõ Turbopack có resolve plugin theo đường dẫn tương đối hay không. Phương án dự phòng: biến plugin thành package `link:` trong `devDependencies`. **Phải kiểm ở U0a.**

### Preflight: không dùng

CSS cũ đã có reset riêng (`globals.css:139-200`: `* { box-sizing }`, `button { background: none; border: 0; display: inline-flex; gap: 7px; padding: 6px; border-radius: 5px }`, `h1-h3`, `input`). Preflight của Tailwind (`ul { list-style: none }`, `img { display: block }`, `h1 { font-size: inherit }`, `* { margin: 0; border: 0 solid }`) sẽ đổi những property mà CSS cũ không đặt, trên toàn app. Vì vậy entry import `tailwindcss/theme.css` và `tailwindcss/utilities.css`, **không** import `preflight.css`. Border vẫn đúng: utility `border` của v4 tự đặt `border-style` qua `--tw-border-style`.

Hệ quả cho component shadcn: reset `button` cũ (padding 6px, gap 7px, hover `var(--hover)`) vẫn áp dụng ở dưới. Utility thắng ở property nó đặt. Property nó không đặt thì lấy reset cũ: component shadcn phải tự đặt `p-*`, `gap-*`, `hover:bg-*`. Ghi rõ trong hướng dẫn.

### Cascade layer

```css
/* modules/ui/ui/tailwind.css (fork-owned, layer ui) */
@layer properties, vendor, theme, base, legacy, components, utilities;
@import "tailwindcss/theme.css" layer(theme);
@import "tailwindcss/utilities.css" layer(utilities) source(none);
@source "../../viewers/ui";            /* chỉ thư mục đã đổi */
```

- Plugin `scripts/postcss/legacy-layer.cjs` (package `flowplan-legacy-layer`, đã thử): bọc mọi stylesheet trong `app/` và `modules/` vào `@layer legacy { … }`, CSS từ `node_modules` vào `@layer vendor`, và chèn câu khai báo thứ tự layer lên đầu mỗi file. Thứ tự và specificity giữa các rule cũ giữ nguyên, vì tất cả cùng một layer.
- `properties` phải đứng **đầu**: Tailwind phát `@layer properties` (fallback `--tw-*` cho trình duyệt không có `@property`). Nếu nó xuất hiện sau cùng, nó thành layer mạnh nhất và đè `--tw-border-style` của utility. Đã thấy trong output thử.
- **Thay đổi khi bọc legacy vào layer** (U0 phải kiểm):
  1. CSS không layer bây giờ thắng CSS cũ: các `<style>` runtime (workspace look `html:root`, `data-text-size`, content labels) vốn đã thắng nhờ specificity/thứ tự, nên không đổi. Style mà thư viện chèn lúc chạy (Mermaid SVG, xyflow, pdf.js) sẽ thắng các override cũ cùng property. Có 68 selector Mermaid/ProseMirror/pdf trong `globals.css`.
  2. Vendor: trước đây `katex.min.css` nằm sau phần lớn CSS app, nên khi bằng specificity thì katex thắng; nay `legacy` > `vendor`, CSS cũ thắng. Chỉ có 3 rule `.katex-display` cũ (`globals.css:9552, 11571, 36871`). `workflow.css` ghi đè `.react-flow` 17 lần, vẫn thắng như cũ.
  3. `!important`: trong layer thì đảo chiều (`!important` có layer thắng `!important` không layer). Có 177 chỗ; chỉ đáng ngại khi đụng `style="…!important"` inline.

### Trùng tên class

Kiểm tất cả 6.483 class cũ bằng design system của Tailwind 4.3.5 (`candidatesToCss`): **8 tên trùng utility**: `fixed`, `font-mono`, `font-serif`, `grid`, `inline`, `size-full`, `sr-only`, `sticky`.

| Tên | Rủi ro |
|---|---|
| `inline` | `.sd-row.inline` (`settings-dialog.css:473`, `print-options.css:156`, `qr-labels.css:25`): nếu code đã đổi dùng utility `inline` thì `.inline{display:inline}` phát ra và phá hàng settings. **Thật.** |
| `font-serif`, `font-mono` | class trên khung trang (`globals.css:1702-1706, 19183`): utility đặt `font-family` lên chính khung. **Thật.** |
| `sr-only` | 118 lượt dùng; utility gần như giống hệt |
| `fixed`, `sticky`, `grid`, `size-full` | dùng làm modifier ở 1–3 chỗ |

Chỉ thành vấn đề khi **cả hai** điều xảy ra: CSS hay TSX cũ dùng tên đó, **và** một file nằm trong `@source` sinh ra utility cùng tên. Cách chặn: `@source not inline("inline fixed sticky grid size-full font-serif font-mono")` cộng một test so danh sách class cũ với danh sách utility đã sinh. **Không dùng prefix `tw:`**, để giữ class shadcn nguyên bản (owner quyết định, §8).

### Dark mode và theme

```css
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
@custom-variant motion-off (&:where([data-motion=off], [data-motion=off] *));
@custom-variant pointer-mod (&:where([data-modality=pointer], [data-modality=pointer] *));
@theme {
  --color-*: initial; --text-*: initial; --font-*: initial; --radius-*: initial; --shadow-*: initial;
  --breakpoint-phone: 768px;            /* max-phone: = < 768 (khớp 767.98px) */
}
@theme inline {
  --color-background: var(--bg);   --color-foreground: var(--text);
  --color-surface: var(--surface); --color-muted-foreground: var(--muted);
  --color-primary: var(--blue);    --color-primary-foreground: var(--on-accent);
  --color-border: var(--border);   --color-destructive: var(--danger-solid);
  --color-ring: var(--focus-border);
  --text-xs: var(--text-xs); --text-xs-plus: var(--text-xs-plus); /* … 9 bậc */
  --font-ui: var(--font-ui); --font-display: var(--font-display); --font-mono: var(--font-mono);
  --radius-md: var(--radius);
}
```

Đã thử: `@theme inline` với tên tự tham chiếu sinh `font-size: var(--text-xs)`, `background-color: var(--surface)` và **không phát biến nào**, nên không có vòng tham chiếu. `--color-*: initial` bỏ bảng màu Tailwind (`bg-red-500` không còn sinh). Vì utility đọc biến lúc chạy:

- dark (`[data-theme=dark]`), workspace look, font riêng và phone type scale đều đi theo **mà không cần variant**; `dark:` chỉ dùng cho 194 chỗ đổi khác ngoài token.
- **Không bao giờ để `shadcn init`/`add` ghi block `:root { --muted; --secondary; --accent; --border; --radius }`**: fork đã dùng các tên này với nghĩa khác (`--muted`, `--secondary` là **màu chữ**, shadcn coi là màu nền; `--accent` do workspace look đặt). Chỉ map qua `--color-*`.
- Spacing để mặc định (`--spacing: 0.25rem`, root 16px): mọi giá trị px nguyên đều có tên trên thang (7px = `p-1.75`, 13px = `p-3.25`; lint tự gợi ý).

### Giá trị cố định của CSS cũ (quyết định của owner, 2026-12-09)

Thay cho token đặt tên theo giá trị (`text-13px`, `rounded-8px`… của bản U1 đầu, đã bỏ):

1. Lấy giá trị **gần nhất trên thang**; bằng nhau thì lấy giá trị **nhỏ hơn**. Thang là của app khi theme của fork có thang riêng: cỡ chữ = 9 bậc `--text-*` (13px → `text-md`, 14px → `text-base`), radius = `rounded-md` (`--radius`, 10px). Không có thì là thang của Tailwind: spacing (`--spacing: 0.25rem`, 52px → `13`), breakpoint (`sm` 40rem), độ dày border (`border-3`), `rounded-full`.
2. **Ngưỡng "gần"**: lệch tối đa **10 %** so với giá trị cũ. Xa hơn thì viết arbitrary value bằng **rem**, không bao giờ px (`rounded-[0.5rem]`, `min-h-[calc(3.25rem+var(--safe-top,0rem))]`). Lint: `shadcn/no-arbitrary-values` cho phép `*-[*rem]`/`*-[*rem*]`; `scripts/modules/tailwind-converted.mjs` (`pxValues`) chặn mọi arbitrary value có px trong code đã đổi.
3. Hệ quả chấp nhận: rem đi theo cỡ chữ gốc của người dùng (không đặt `--spacing: 4px`); cỡ chữ theo thang của app đổi theo điện thoại (`pointer: coarse`, 15px) và cỡ chữ của người dùng, như phần còn lại của app.
3a. **Làm rõ của owner (2026-12-09, U2)**: quy tắc rem chỉ áp cho giá trị px cố định. Giá trị tương đối hay tính ra (`%`, `em`, `var()`, `calc()` trên `var()`, `deg`, keyword như `inherit`/`none`) giữ đúng giá trị dưới dạng arbitrary value, để diff style-snapshot không đổi. `.oxlintrc.json` liệt kê từng mẫu `allow` hẹp kèm lý do (`*-[*em]`, `*-[*%]`, `*-[calc(var(--*]`, `[transform:*]`, `[scrollbar-width:*]`, `[font-family:inherit]`, `[--viewcube-size:*rem]`); px vẫn bị chặn ở mọi chỗ, cả trong `calc()` và fallback của `var()` (`pxValues`, kể cả dạng `top-(--y,0px)`). `color-mix(in srgb …)` thành token trong `modules/ui/ui/tailwind.css` với đúng phép trộn srgb (modifier `/n` của Tailwind trộn trong oklab, ra màu khác).
4. Nghiệm thu: diff style-snapshot chỉ được chứa thay đổi do (1)–(3), liệt kê từng property (state, selector, cũ → mới), tách "làm tròn" và "thang của app", kèm ảnh A/B của mọi state đổi. Khác biệt nào khác vẫn là bug.
5. `@utility` chỉ khi Tailwind không viết được như CSS cũ: `position-fixed` (`fixed` là class cũ), `shadow-sheet`/`shadow-off` (một shadow, không phải bốn shadow rỗng của `shadow-*`), `animate-*` trên keyframes cũ (`fade-in`, `spin`) viết bằng longhand – shorthand `animation` làm Tailwind phát `@keyframes` cùng tên ngoài `@layer legacy`. `--animate-*: initial` bỏ animation của Tailwind. `cn` biết các utility này (`modules/ui/cn-theme.mjs`, `UTILITY_GROUPS`).

## 5. `cn` (quyết định của owner)

| Câu hỏi | Trả lời |
|---|---|
| Đặt ở đâu | **`modules/ui/cn.ts`** (layer `ui`): nó mang kiến thức về design system (bảng merge sinh từ theme của fork). Module feature nào cũng import được `ui`. `shared` (base) thì không: `platform`/`i18n` không bao giờ cần, và bảng phụ thuộc theme. File thuần, không React, chạy được cả server lẫn client. |
| Component shadcn import `@/lib/utils` | `components.json` (fork-owned, ở root) đặt `aliases.utils = "@/modules/ui/cn"`, `ui = "@/modules/ui/ui/shadcn"`, `lib = "@/modules/ui"`, `hooks = "@/modules/ui/ui"`, `tailwind.css = "modules/ui/ui/tailwind.css"`. CLI của shadcn tự viết lại import theo alias khi `add`. `lib/` vẫn rỗng; test layout hiện có đã đỏ nếu có file trong `lib/`. Copy tay từ registry thì sửa dòng import; `pnpm typecheck` đỏ nếu quên (`@/lib/utils` không tồn tại). |
| Parity với Tailwind 4.3.5 | Đã kiểm 1.699 gốc utility của 4.3.5 (`getClassList`): **1.645 merge đúng**; 54 cặp không merge đều là nhóm khác nhau thật (`border-0`/`border-y`, `flex-1`/`flex-wrap`, `ring-0`/`ring-white`…). Utility mới của 4.2/4.3 (`pbs-*`, `mbs-*`, `inset-bs-*`, `border-bs-*`, `font-features-*`, `inline-*`/`block-*` size) merge đúng. README: bảng sinh từ config mặc định của tailwind-merge v3, 356k test so sánh. |
| **Lỗi gặp với token của fork** | `cn("text-xs-plus text-muted-foreground")` → `"text-muted-foreground"`: mất cỡ chữ, vì `xs-plus` không phải t-shirt size nên bị coi là màu. `--text-sm-plus` và `--text-md-plus` bị tương tự. Sửa bằng `cn build` (đọc `@theme`, đã thử: giữ đúng `text-xs-plus text-fg`) hoặc `createCn({ extend: { theme: { text: ["xs-plus","sm-plus","md-plus"] } } })`. |
| Class cũ qua `cn` | `cn("inline flex")` → `"flex"`: `cn` coi class cũ trùng tên (`inline`, `grid`, `fixed`…) là utility. Quy tắc: không trộn class cũ với utility trong cùng một lệnh `cn`. Lint `no-unknown-classes` trong vùng đã đổi bắt class cũ. |
| `cn build` | **Có, ngay từ đầu.** Không phải vì kích thước (import mặc định ≈14 KB gzip trước minify: `engine` 8,7 + `tables` 5,1; `cn/config` +7,9; bảng `cn build` trong bản thử 1,5 KB gzip; trang hiện đã 1,1–1,4 MB JS gzip), mà để `text-*-plus` merge đúng mà không ship `cn/config`. Không dùng `withCn` (phải sửa `next.config.ts` của upstream). Thay vào đó: script `pnpm run cn` = `cn build --full --css modules/ui/ui/tailwind.css --out modules/ui/cn-tables.ts` (5,4 KB gzip). Không thu theo `--content`: bảng thu gọn coi class của nhóm bị bỏ là class của nhóm còn giữ cùng tiền tố và làm mất nó (`cn("text-left text-foreground")` → `"text-foreground"`, `bg-cover`, `font-medium` cũng vậy). **Commit file sinh ra**; một unit test chạy lại build (output tất định) và đỏ khi file cũ, giống cách `db-drizzle-schema` kiểm. Cần Node ≥ 22. |

```ts
// modules/ui/cn.ts
import { createCn } from "cn/engine";
import tables from "@/modules/ui/cn-tables";
export const cn = createCn(tables);
```

## 6. `@shadcn/lint` (quyết định của owner)

Đã đọc README, SETUP.md, `docs/rules.md`, `docs/rules/no-unknown-classes.md`, `docs/how-it-works.md`, `docs/adoption.md`, và chạy thử.

| Câu hỏi | Trả lời |
|---|---|
| Host | **Oxlint** (≥ 1.80; thử 1.97.0). Repo chưa có linter nào; SETUP.md khuyên Oxlint khi không có sẵn. Plugin qua `jsPlugins`. ESLint (≥ 9.30) cần thêm `@typescript-eslint/parser` và chậm hơn; chỉ cần cho Vue/Svelte. |
| Chi phí CI | Đo trên repo: Oxlint với rule có sẵn, `modules/`+`app/`: **0,4 s**. Thêm 3 rule của `@shadcn/lint` trên toàn bộ: **~10 s**, ra 14.282 `no-unknown-classes` (class cũ) và 29 `no-raw-colors`. Chỉ trên vùng đã đổi: vài giây. Thêm `pnpm run lint` vào `check:fast`/`ci.yml`. |
| Tìm theme | Không có `components.json` thì nó tìm "một stylesheet import Tailwind" (`how-it-works.md`). Đã thử với entry có layer (`@import "tailwindcss/theme.css" layer(theme)`): **tìm thấy**, gợi ý đúng token (`Use one of the theme colors: bg, fg, surface`). Có `components.json` (§5) thì nó đọc `tailwind.css` từ đó. |
| Giới hạn vào module đã đổi | Rule chỉ bật trong `overrides[].files` (danh sách glob của module đã đổi). Gốc không bật rule nào. Danh sách glob có ở hai nơi (`.oxlintrc.json` và `@source` của `tailwind.css`) → một test kiểm hai nơi khớp nhau và khớp `rewrites.json`. |
| **Lỗ "class không tồn tại bị bỏ qua im lặng"** | **Lấp được trong vùng đã đổi**: `no-unknown-classes` báo `"sd-row" is not a class this project's Tailwind knows, so no CSS is generated for it` (đã thử). Class cũ cố ý giữ (primitive dùng chung như `icon-button`, hook JS) liệt kê trong `allow` theo tên, không theo category. Ngoài vùng đã đổi thì không lấp (14k báo động). Phía CSS: test chặn (§7, U0e). |
| Rule theo phase | **U0d**: cài, chưa bật rule. **Module đầu tiên (U1)**: trong vùng đã đổi bật `error` cho `no-unknown-classes`, `no-raw-colors`, `no-arbitrary-values` (cho phép rem, §4), `require-static-classes` (cũng bảo vệ `cn build`, vốn không thấy class ghép chuỗi); `tailwind-converted.mjs` đỏ khi một đường dẫn đã đổi thiếu rule nào ở `error`. Thay cho `accent-literals`/`colour-tokens` ở phía class. **Facade (U3)**: `no-restyle` với contract cho `modules/ui/ui/shadcn/**` và facade (vd. `Button` chỉ cho `layout` + `mt-*`/`w-full`); thư mục component tắt `no-restyle` như hướng dẫn. **Sau cùng**: `no-inline-styles` dạng `warn` (app đặt ~40 nhóm biến qua `style`, xem `css-tokens.test.ts`), allow `--*`. |
| Lưu ý | `@shadcn/lint` 0.2.5 kéo `cn` **0.4.0** riêng (chỉ dev, không vào bundle). Worker Tailwind timeout 60/30 s (`SHADCN_LINT_TAILWIND_TIMEOUT`). Package còn 0.x, 4 bản trong một tháng → pin đúng version. |

## 7. Pilot: `viewers`

### Vì sao

| Tiêu chí | viewers | Ứng viên khác |
|---|---|---|
| Churn TSX upstream (4 ngày) | 1 commit, 6 dòng | contacts 2 (11), auth 5, settings 22, documents 20 |
| CSS | 6 file riêng trong `modules/viewers/ui/` (viewer3d 459 dòng, office-viewer 323, sheet-viewer 252, viewer2d 160, viewer-state, html-viewer), 793 declaration, 93–100 % của module, **không có rule nào trong `globals.css`** | contacts: `contacts.css` 81 %, nằm ở root, **không có browser spec** |
| Test | 6 browser spec: `html-viewer`, `office-viewer`, `sheet-viewer`, `model-viewer`, `drawing-viewer`, `viewer-dialogs` | |
| Sync | toàn bộ file CSS là mục `modules.json` → xoá file thì mọi sửa đổi upstream thành modify/delete conflict, đúng chỗ | |
| Tách nhỏ | U1: `viewer-state` + `html-viewer` (91 declaration); U2: các viewer còn lại | |

Phần dùng chung còn giữ CSS cũ: `.icon-button` và nút của dialog → `allow` trong `no-unknown-classes` cho tới khi `ui` được đổi.

### Cách chứng minh không đổi gì trên màn hình

`test:visual` không có màn hình viewer, và baseline là Linux; Mac render khác. Bước Base UI đã xử lý bằng cách so với commit gốc **trên cùng máy** (`docs/refactor-plan.md`, Bước 5: "mọi spec còn fail trên Mac cũng fail trên `b84ac2b8` cùng máy"). Ở đây làm chặt hơn:

1. **Computed-style diff** (`scripts/style-snapshot.mjs`, fork-owned, Playwright trên build `build:e2e`): với từng state (mở dialog qua chính các bước của browser spec), duyệt cây con của module, ghi `getComputedStyle` của mỗi element cùng `::before`/`::after` theo đường dẫn DOM (không theo class). Bỏ `--tw-*` và các custom property. Chạy ở commit gốc và commit đổi trên cùng máy → **diff phải rỗng**. Không phụ thuộc font hay anti-aliasing, nên Mac dùng được.
2. **A/B screenshot** cùng máy, cùng state, giữa hai commit, `maxDiffPixelRatio 0`.
3. **CI**: `test:visual` (17 baseline Linux) không đổi; 6 browser spec của viewers xanh.

### Các bước của U1

1. Chạy snapshot các state của `html-viewer` và `viewer-state` trên commit gốc.
2. Đổi `className` trong `html-viewer*.tsx` và `viewer-state.tsx` sang utility (token; số px nằm trên thang), dùng `cn` khi có điều kiện. Thêm `modules/viewers/ui` vào `@source` và overrides của lint.
3. Xoá `html-viewer.css`, `viewer-state.css` và dòng import của chúng.
4. Ghi `rewrites.json` (CSS: `from` = `modules/viewers/ui/html-viewer.css`, `names: ["*"]`, `to` = các TSX, `note: "Tailwind"`), cùng tiền tố class đã đổi (`html-viewer-*`, `viewer-state-*`) cho test chặn.
5. Snapshot lại → diff chỉ gồm các thay đổi do làm tròn và thang của app (§4, "Giá trị cố định"); A/B screenshot các state đổi; `pnpm lint`, `pnpm test`, typecheck, spec của viewers.

## 8. Khuyến nghị và plan theo unit

Mỗi unit là một commit (hoặc một chuỗi ngắn), verify trước khi sang unit sau. Bộ verify chung: `pnpm run typecheck`, `pnpm test`, `pnpm run i18n`, `pnpm run check:fast`, `pnpm run build && pnpm run check:standalone`.

| Unit | Việc | Verify |
|---|---|---|
| **U0a** Hạ tầng + layer | `tailwindcss`, `@tailwindcss/postcss` 4.3.5; `postcss.config.mjs`; plugin `legacy-layer`; `modules/ui/ui/tailwind.css` (thứ tự layer, theme, utilities, `source(none)`, `@source` rỗng); 1 dòng import đầu `app/layout.tsx` (ghi trong commit; `rewrites.json` không cần vì chỉ thêm dòng) | (1) CSS build trước/sau: bỏ wrapper `@layer` rồi so → giống từng byte (bắt cả việc mất autoprefix); (2) computed-style diff **toàn app** trên ~30 state (17 màn hình visual + dialog, menu, viewer, whiteboard, Mermaid, KaTeX, workflow canvas) = rỗng; (3) `test:visual` CI; (4) cả bộ browser spec như Bước 5 |
| **U0b** Token | `@theme` reset + `@theme inline` map (màu kiểu shadcn → biến fork, 9 bậc chữ, font, radius, shadow, breakpoint `phone`), custom variant (`dark`, `motion-off`, `pointer-mod`), `@source not inline(8 tên trùng)` | CSS build không đổi (không có utility nào được dùng); test so class cũ với utility sinh ra |
| **U0c** `cn` + shadcn config | `cn` 0.5.2; `modules/ui/cn.ts`; `pnpm run cn` → `modules/ui/cn-tables.ts` (commit); test kiểm bảng mới; `components.json` với alias | test `cn("text-xs-plus text-foreground")` giữ cả hai; test bảng mới |
| **U0d** Lint | `oxlint`, `@shadcn/lint` 0.2.5 (pin), `.oxlintrc.json`, `pnpm run lint` vào `check:fast` + `ci.yml`; chưa bật rule `shadcn/*` | lint xanh, < 2 s |
| **U0e** Sync tooling cho CSS | `port-list.mjs`: parse CSS theo rule (postcss); `rewrites.json` nhận mục CSS (`from` file CSS, `selectors`/tiền tố class hoặc `"*"`, `to` TSX) → sửa của upstream hiện là `rewritten` kèm diff. Test `tailwind-converted.test.ts`: không file CSS nào có selector dùng tiền tố class đã đổi (bắt rule upstream merge sạch quay lại); glob của `@source`, `.oxlintrc` và `rewrites.json` khớp nhau. `SKILL.md`, bảng "When the fork changes code": thêm dòng "converts a module's styles to Tailwind" | test của `port-list` (`tests/port-list.test.ts`) có ca CSS; thử trên một diff upstream có thật (vd. `content-manager.css` trong khoảng đo) |
| **U0f** Công cụ snapshot | `scripts/style-snapshot.mjs` + tài liệu cách chạy A/B | tự kiểm: hai lần chạy cùng commit cho diff rỗng |
| **U1** Pilot `viewers` (1) | `viewer-state`, `html-viewer` (§7) | snapshot diff chỉ gồm thay đổi do làm tròn/thang của app (§4), A/B screenshot, spec `html-viewer`, `viewer-dialogs`; lint `error` trong vùng |
| **U2** `viewers` (2) | `sheet-viewer`, `office-viewer`, `viewer2d`, `viewer3d` | như U1, thêm `sheet-viewer`, `office-viewer`, `model-viewer*`, `drawing-viewer` |
| **U3** Facade + shadcn (xong) | component shadcn trong `modules/ui/ui/shadcn/` (Base UI), dùng cho **UI mới của fork**; facade `dropdown-menu`/`Modal`: chuyển rule `.dropdown*`/`.modal*` từ `globals.css` sang `modules/ui/ui/facade.css`, entry import nó vào `@layer legacy` (không phải `components`, xem dưới bảng), viết bằng token, **giữ tên class** (43 file upstream không đổi; sửa của upstream ở các rule đó → port-list `rewritten`); bật `no-restyle` với contract | computed-style diff trên menu/dialog toàn app; spec menu/dialog của Bước 5 |
| **U4+** Module ít churn | thứ tự gợi ý (declaration lớn, churn ≤ 3 commit/4 ngày): `forms`, `ai`, `notifications`, `editor-kit`, `comments`, `admin`, `issues`, `contacts`, `offline`, `math`, `templates`, `meetings`, `pdf`, `study`, `workflows`. Mỗi module như U1 | như U1; ghi số conflict CSS mỗi lần sync vào bảng ở Bước 2 |
| **Dừng/xem lại** | module nóng: calls, chat, scheduling, databases, app-shell, tasks, screens, settings, documents, whiteboards. Giữ CSS cũ (B) cho tới khi churn upstream giảm | đo lại churn sau mỗi 5 lần sync (cần unshallow) |

**U3, lệch khỏi plan (owner quyết 2026-12-09):** facade ở `@layer legacy`, không ở `components`. ~240 rule CSS cũ của các module (vd. `.record-menu .dropdown-item`, `.task-status-menu`, `.block-menu`) ghi đè class của facade; ở `components` facade sẽ thắng hết chúng, ở một layer dưới `legacy` nó lại thua reset `button`/`button:hover` của CSS cũ. Nên `tailwind.css` import `facade.css` bằng `@import "./facade.css" layer(legacy)`, trước `globals.css` trong cùng layer: mọi override giữ kết quả. Vì facade nay đứng đầu layer, rule cũ cùng specificity khớp cùng phần tử mà trước đây thua (đứng trước) thì nay thắng; phân tích tĩnh (class cùng xuất hiện trên một phần tử JSX) tìm ra 2 chỗ, bù ở cuối `facade.css`: `min-width` của `.dropdown` so với `.task-status-menu` (trừ `.my-task-menu`), `max-height` safe-area so với `.block-menu`, `.readers-menu`, `.text-menu-sub`. Facade chỉ sang `components` khi CSS module ghi đè nó đã đổi sang Tailwind (U4+). `rewrites.json` có mục CSS theo key rule (`names`, gồm cả ngữ cảnh `@media`) cho 35 rule đã chuyển; `tailwind-converted.mjs` đỏ khi một key đó quay lại `globals.css`. Kết quả: style-snapshot 76 state (thêm 14 state menu/dialog: block menu, menu trạng thái task, menu trang và submenu, menu trợ giúp, dialog phím tắt, record dialog/side panel/điện thoại, share, confirm, dark và điện thoại) diff rỗng, nên không cần ảnh A/B; port list mô phỏng một sửa của upstream: `rewritten 4` (→ `facade.css`), rule không chuyển `auto 2`.

**U4 `forms`, các điểm khác U1–U3 (2026-12-10):** (1) Class dùng chung của CSS cũ vẫn có tác dụng trên code đã đổi, nên code đổi giữ chúng: `no-select` (rule chrome của `globals.css` đặt `user-select`/`cursor` theo `[class*="-actions"]`, `[class*="-tabs"]`; container đổi tên mất tác dụng đó nếu không thêm `no-select`) và `selected` (`.selected:not(.segmented > *)` với `!important`). (2) Biến thể mới trong `tailwind.css`: `survey-narrow` (≤ 40rem), `builder-narrow` (≤ 51.25rem), `hover-none`, `above-sheet` (> 37.5rem, nơi bottom sheet của `mobile-ux.css` chưa áp dụng). (3) Màu `survey*`, `star`, `nps-high`, `success`, `heat` và `@utility survey-accent-*` (giá trị sáng/tối như CSS cũ). (4) Những chỗ utility cho computed style khác CSS cũ, nên dùng arbitrary property (lint cho phép, lý do trong `.oxlintrc.json`): `items-end`/`justify-self-start` → `[align-items:end]`/`[justify-self:start]`; `rounded-full` ≠ 50 % → `rounded-[50%]`; shorthand `font` reset `font-feature-settings`; `border-bottom` một cạnh → `border-b border-b-border` (không `border-border`), dashed một cạnh → `[--tw-border-style:dashed]`; shorthand `background: var(--x)` cho `background-position` 0% 0% → `[background:var(--x)]`. (5) State style-snapshot của forms/survey tìm phần tử theo nhãn tiếng Nhật (`ja()` đọc `locales/ja.json`), vì app chạy tiếng Nhật; một số state cũ còn tìm theo nhãn tiếng Đức. Kết quả: 42 state, 30 giống hệt; 12 khác chỉ vì thang chữ (§4 điểm 3): 9 state điện thoại (cỡ chữ theo thang điện thoại cùng line-height, kích thước suy ra, một `li` hover khác do layout dịch) và `survey-questions` (sáng, tối, lỗi): legend câu hỏi 16px → `text-lg` 15px.

**U4+ `notifications`, các điểm khác (2026-12-10):** (1) CSS cũ của inbox dùng `:hover` không giới hạn, nên trên màn hình cảm ứng một hàng vừa chạm vẫn `:hover` (viền badge đổi màu, nền bị reset): `hover:` của Tailwind nằm trong `@media (hover: hover)`, nên giữ bằng biến thể `group-hover-any` và `touch-hover`. (2) Rule cũ `@media (max-width: 860px) .settings-shell .settings-body .button { min-height: 44px }` thắng rule nút của push test nhờ specificity; utility thì luôn thắng, nên thêm `settings-touch:[&>.button]:min-h-11`. (3) Cỡ cố định của badge/avatar trong inbox (#639, không đổi theo điện thoại) giữ bằng rem (`text-[0.75rem]`, `text-[0.6875rem]`, `text-[0.59375rem]`), không theo thang. (4) `font-mono` là class cũ trùng tên nên viết `[font-family:var(--font-mono)]`; `border: 0` cũ → `border-none` (`border-0` để `border-style: solid`). (5) `Dropdown.Trigger` của inbox nhận `icon-button` và hook `inbox-more` qua contract `^Trigger$` trong `.oxlintrc.json`. Kết quả: 23 state, 19 giống hệt, 4 khác chỉ do thang chữ.

**U4+ `comments`, các điểm khác (2026-12-10):** (1) Rule nào khớp cả phần tử của module khác thì giữ nguyên cùng class móc của nó (vd. `.comment p`, `.inline-comment-message p`, `.comment-composer`, `.comment-hub-replies p`); chỉ rule mà mọi phần tử khớp đều do `modules/comments/ui` render mới đổi. Rule đánh dấu trong nội dung editor (decoration, dùng cả ở trang chỉ đọc/đã xuất bản) không đổi. (2) Bẫy rule chrome: `[class*="-actions"]` khớp cả chuỗi class của arbitrary variant (`[&>.inline-comment-actions:first-of-type]:pr-7` chứa `-actions`) → cả thẻ mất chọn chữ, cursor `default`. Selector của variant không được chứa `-actions`/`-tabs`/`-chip`; ở đây dùng `[&>div:first-of-type]`. (3) `cn` (tailwind-merge) bỏ `leading-*` đứng trước khi thêm `text-*` sau → class nối thêm `text-*` phải lặp lại `leading-*`. (4) `bg-<màu>` không đặt `background-position`; nơi CSS cũ viết shorthand `background: var(--x)` dùng `[background:var(--x)]` như U4 forms. (5) Biến thể `phone-sheet` (≤ 37.5rem, nơi popover thành bottom sheet), token `comment-line`, `@utility animate-sheet-in` (keyframes `sheet-in` của CSS cũ).

**U4+ `issues`, các điểm khác (2026-12-10):** (1) Rule cũ của module khác thắng rule của module nhờ specificity: `.row-detail .settings-section form { display: flex }` thắng `.ticket-reply { display: grid }` trong record, nên form trả lời trong record viết `[.row-detail_&]:flex`. (2) Selector `+` giữa hai phần tử cùng loại (`.issue-sync-connection + .issue-sync-connection`) giữ class làm dấu và viết `[.issue-sync-connection+&]:…`. (3) `border-top: 0` → `[border-top:0]` (`border-t-0` giữ style và màu). (4) Chip giữ `no-select` vì rule chrome `[class*="-chip"]`. Kết quả: 18 state, 7 giống hệt, 11 khác chỉ do thang chữ và `rounded-full`.
**U4+ `math`, các điểm khác (2026-12-10):** (1) `:hover` cũ của khối dựng và kết quả không giới hạn (áp cả khi chạm) → `hover:` cộng `touch-hover:` như notifications. (2) Nền khối dựng viết shorthand `background: var(--bg)` → `[background:var(--bg)]` (`bg-background` cho `background-position` 0px 0px). (3) Nút chính và `.modal-actions` dùng chung: lề và cỡ chữ riêng của popover (`.math-popover .modal-actions`, `p.muted`) thành class điều kiện theo `anchored`. (4) Viền phím tắt trộn `currentColor`: token `kbd-on-button`. Công thức trong nội dung (`.math-inline`, `.math-block`, cả trong export và trang xuất bản) giữ CSS cũ.

**U4+ `study` (phần 1: `screen.tsx`, `stats.tsx`), các điểm khác (2026-12-10):** (1) Module lớn (`app/study.css` ~2.500 dòng, 27 file UI): đổi từng phần, theo file như editor-kit; phần 1 là màn hình `#study` và thống kê. (2) Rule cũ dùng chung với file study chưa đổi giữ nguyên, phần tử đã đổi vẫn mang class đó (`study-today`, `study-actions`, `study-error`, `study-empty`, `study-streak`, `study-stats-table`), nên các rule như `@container main (max-width: 767.98px) .study-today .study-actions > .primary` vẫn áp như trước. (3) Ô heatmap dùng shorthand `background` như `.journal-heatmap` → `[background:color-mix(in_srgb,…)]`; tên deck (`font: inherit` + 550) và ô giờ nhắc (`font: inherit` + tabular-nums) thành `@utility font-deck-name`, `font-time`. (4) State style-snapshot tạo hai deck trong `prepare` của state đầu và xoá hẳn (cả rating, learning state trong SQLite) trong `prepare` của state cuối (`#study` rỗng), để các state sau thấy seed như cũ.

**U4+ `study` (phần 2: chế độ tập trung, trang học công khai), các điểm khác (2026-12-10):** (1) Cỡ chữ của `study-text` (component `Side` của `card-parts.tsx`) do khung chứa đặt bằng `[&>.study-text]:` (mặt trước, mặt sau, ví dụ trong mặt sau) thay cho các selector con cháu cũ; vì `.study-back .study-text` cũ trong `@media (max-width: 600px)` đứng sau `.study-extra .study-text`, câu ví dụ trên điện thoại là 18px, giữ nguyên. (2) Shorthand cũ đặt cả longhand utility không đặt: `background: none` → `background-position` 0px 0px, `align-self: start` khác `self-start` (flex-start) → `[background:none]`, `[align-self:start]`. (3) Thứ tự cũ theo specificity: `.study-rate.suggested` thắng `.study-rate:hover`, `.study-card.with-scratchpad` thắng `min-height` của điện thoại và `cursor` của thẻ đã lật, `[data-motion] .study-card` thắng transition lúc vuốt → class điều kiện, không để hai utility cùng property. (4) State style-snapshot cố định `crypto.randomUUID` trong trang cho thẻ trắc nghiệm (thứ tự lựa chọn theo id lượt ôn). (5) `.study-back hr` cũ khớp `<hr>` ở mọi cấp (tài liệu bọc trong `div`), nên `[&_hr]:` chứ không `[&>hr]:`; cloze đã lộ (div `.study-back` riêng) mang cùng các class. (6) Dòng ngữ cảnh của cloze (`.study-context .study-text`, 16px) lấy `text-lg`: 15px trên desktop, 16px trên màn chạm (§4).
**U4+ `study` (phần 3: view "Lernen", danh sách thẻ, dialog thẻ và deck), các điểm khác (2026-12-10):** (1) `border-top: 1px solid var(--border)` một cạnh → `border-t border-t-border`, không phải `border-border` (đặt màu cả bốn cạnh, diff thấy màu cạnh khác đổi). (2) Rule cũ của nhóm khác thắng nhờ specificity: trong "Karten einrichten" `.sd-embed > .sd-block > fieldset` bỏ khung của tuỳ chọn deck và legend → variant `[.sd-embed>.sd-block>&]:`; `.sd-block > .muted` bỏ `margin-top` của ghi chú occlusion → không đặt; `.study-list-table td` thắng `text-align: right` của ô menu → không đặt; `button:hover` của reset thắng `background: none` của tiêu đề sắp xếp → `hover:[background:var(--hover)]`. (3) Bảng thẻ trên điện thoại: rule đặt trên từng ô, không dùng variant con trên bảng (`[&_td]:` có specificity (0,1,1) sẽ thắng `w-auto` của chính ô checkbox). (4) `no-select` cho ô menu và pill (chrome `[class*="-actions"]`, `[class*="badge"]`); Modal nhận class `study-*` (`no-restyle` allow `study-*`). (5) State optimizer: wertung tổng hợp tính từ đầu ngày UTC nên hai lần chạy cùng ngày có cùng log; kết quả mô phỏng workload vẫn khác giữa hai lần chạy.

**U4+ `study` (phần 4: import, Anki, thẻ AI, image occlusion; cả thư mục đã đổi), các điểm khác (2026-12-10):** (1) Khi file cuối của thư mục đã đổi, các rule mà phần trước giữ lại cho nhau cũng đổi luôn; ba block `@source` theo file và ba override lint gộp thành thư mục `modules/study/ui` (`@source "../../study/ui"`, `files: ["modules/study/ui/**"]`, allow là hợp của bốn phần). (2) Paint SVG (`stroke-width`, `stroke-dasharray`, `fill-opacity`, `paint-order`) không có utility → arbitrary property; `stroke-width` px → rem. (3) Class do JS bật (`is-zoomed`, `is-settling` của `occlusion-zoom.ts`) giữ làm hook, style viết `[&.is-zoomed]:`, `[[data-motion=off]_&.is-settling]:` (specificity cao hơn như CSS cũ). (4) Rule trên phần tử của module khác bên trong (`.sd-group-title`, `.sd-footer`, `.sd-row-control > .fp-select` của settings-kit) → arbitrary variant trên container của study. (5) State style-snapshot: mock AI trả thẻ cho prompt flashcards; state cuối xoá hẳn hai deck.

**U4+ `admin`, các điểm khác U4 (2026-12-10):** (1) Màn hình admin nằm trong khung settings và trên trang chính; rule cũ chung (vd. `.main > .instance-banners:first-child .instance-banner:first-child`, `.setting-group > :last-child`) được giữ kết quả bằng arbitrary variant trên phần tử đã đổi (`[.main>.instance-banners:first-child_&:first-child]:`, `[.setting-group_&:last-child]:`), không bằng biến thể mới. (2) Danh sách selector dùng chung với module khác trong `globals.css` giữ nguyên; chỉ xoá rule chỉ thuộc `modules/admin/ui`. (3) Màu `--wn-*` của "Neu in Flowplan" là `@utility whats-new-tints` (sáng/tối) trên danh sách phiên bản; `@utility font-tab`, `font-setup-field`, `font-setup-code` thay shorthand `font: inherit` + cỡ chữ; `shadow-tab` cho bóng một giá trị. (4) Tab của màn hình khôi phục: shorthand `background` cũ đặt `background-position` 0% 0% → `[background:transparent]`/`[background:var(--bg)]`. (5) `:hover` cũ không nằm trong `@media (hover: hover)` → `[&:hover]:`; `list-none` của summary cần thêm `list-outside`. (6) Một số state style-snapshot chuẩn bị dữ liệu thẳng trong SQLite (`instance_settings`, `users.demo_until`) và qua `/api/admin/operations`; `prepare` của state nhận `{ api, origin, data }`. `plain-http-note.tsx` không có state (cần `APP_URL` không phải loopback).
**U4+ `templates`, các điểm khác (2026-12-10):** (1) Hàng nút của template đã lưu (`.saved-template-actions` cũ khớp rule chrome `[class*="-actions"]`) thêm `no-select`. (2) `.template-filters :is(select, .fp-select)` cũng khớp `<select>` ẩn bên trong `Select` → giữ bằng variant trên container `[&_:is(select,.fp-select)]:w-auto`. (3) `placeholder-menu-button` (hook của spec) bị `no-raw-colors` đọc như màu `placeholder-*` → `allow` trong `.oxlintrc.json`. (4) State style-snapshot tìm theo nhãn tiếng Nhật (`ja()`); trên điện thoại gallery mở từ sheet "More" của drawer. Kết quả: 19 state, 18 giống hệt, 1 khác chỉ do thang chữ.
**U4+ `offline`, các điểm khác (2026-12-10):** (1) Đổi một phần folder: `offline-refresh.tsx` giữ class cũ (`.offline-copy-age`, `.offline-refresh-status` còn được app shell, `mobile/ui/app-offline-offer.tsx`, print và `mobile-ux.css` dùng), nên `@source` và `.oxlintrc.json` liệt kê 5 file. (2) Selector có specificity bằng nhau nhưng đứng sau thắng trong CSS cũ: `:is(.offline-sync, .offline-sync-float > span)` (0,1,1) thắng `.offline-state > span`, nên dòng trạng thái là `flex` cả trong khối "Offline copy"; `block` chỉ đặt trên các span khác. (3) Một rule cũ cụ thể hơn đặt lề trái cho ghi chú trên trang và thắng `margin: 0 0 14px` của nó: utility không đặt `mx-0`. (4) `:hover` cũ không giới hạn → `hover-any:`; nền nút offline viết bằng shorthand `[background:var(--offline-bg)]` để giữ `background-position`. (5) State style-snapshot đặt hàng đợi offline trong `localStorage` trước khi app chạy (không seed server); ghi chú bị từ chối là `alert` nên state khai báo `alert`; thẻ mời offline cần `gettingStarted` trong bootstrap (route trả list ẩn). Kết quả: 20 state, 14 giống hệt, 6 khác chỉ vì thang chữ trên điện thoại (13px → `text-md`, 13.5px → `text-md-plus`, 15px).

**U4+ `contacts`, các điểm khác (2026-12-10):** (1) `app/contacts.css` nạp từ `app/layout.tsx` và có rule của module khác (avatar của `ui`, hover card và marker LDAP của `documents`), nên file ở lại, chỉ xoá 57 rule của contacts; `contacts.tsx` giữ class `ldap-marker`/`missing` của rule dùng chung và thêm utility cho marker nhỏ; cỡ chữ của marker nhỏ cố định 10px (`text-[0.625rem]`), như marker dùng chung cố định 11px và badge của inbox (notifications, điểm 3), không theo thang (trên điện thoại `text-2xs` là 14px, to hơn cả marker "aus LDAP"). (2) Breakpoint 600px và 700px giữ đúng bằng biến thể `at-sheet` (≤ 37.5rem, ngược với `above-sheet`) và `ldap-narrow` (≤ 43.75rem), không làm tròn về `sm` 40rem: 700 → 640 đổi bố cục dialog import ở cửa sổ 640–700px (state `contacts-ldap-import-680` thấy rõ). (3) `border: 0` của ô tìm kiếm → `[border:0]` (`border-none` để lại màu viền, computed khác); `align-items` và `margin-top` của checkbox trong dòng người không đặt, vì rule cũ thua `.checkbox-label:has(> span > small)` (box căn giữa dòng đầu). (4) Mã QR dùng `fill-white`/`fill-black` (màu `black` mới trong `tailwind.css`) thay cho `fill="#fff"`/`"#000"`, vì `no-raw-colors` chặn màu cứng. (5) Style-snapshot khởi động dịch vụ của state trước server (`startServices`: thư mục LDAP giả của `tests/helpers/fake-ldap.ts`, chỉ `LDAP_URL` và base của contacts, nên đăng nhập không đổi); thời điểm sync cuối và link profile CardDAV được trả lời cố định. Kết quả: 15 state, 9 giống hệt; 6 khác chỉ do thang: pill 999px → `rounded-full` (card ×5) và thang chữ điện thoại (card điện thoại ×2, dialog import điện thoại).

**U4+ `ai`, các điểm khác (2026-12-10):** (1) Chrome rule của `globals.css` (`[class*="-chip"]`, `[class*="-actions"]`, `[class$="-error"]`) khớp cả tên utility: `animate-ai-chip-in` và `[.ai-source-chip:hover_&]` làm mất con trỏ, nên đổi thành `animate-ai-pop-in`, `group-hover:`; class kết thúc bằng `-error` phải đứng cuối danh sách. (2) Lightning CSS rút `background-position: 0% 0%` thành `0 0` (= 0px), và reset `button { background: none }` thành `0 0`: phần tử mà CSS cũ đặt `background: var(--x)` (0% 0%) dùng `[background:var(--x)]` hoặc một `@utility` có shorthand (`bg-ask-chip-on`), không dùng `bg-position-[0%_0%]`. (3) `border-0` của Tailwind đặt `border-style: solid`: `border: 0` của CSS cũ là `border-0 border-none`. (4) Ô câu hỏi của Ask trên điện thoại giữ đúng 16px (`max-phone:text-[1rem]`): nhỏ hơn thì iOS phóng to. (5) Rule của phần module khác cũng render (`.ai-md*` của chat, `.ai-preview*` của journal/capture, `.ai-quota-bar*` của settings) và khung `.ask-panel` (app shell đặt vị trí) ở lại CSS cũ. (6) A/B chỉ chạy được trên 101 state: 52 state cũ tìm nhãn tiếng Đức và fail cả trước thay đổi.
**U4+ `meetings`, các điểm khác (2026-12-10):** (1) Block nằm trong editor, nên `.document-editor p { margin: 0 0 12px }` và rule lồng nhau (`li p`, `blockquote p`, callout, toggle, ô bảng) thắng margin của các `p` cũ trong block (gợi ý trống, ghi chú, chi tiết lỗi) nhờ specificity; các `p` này không có utility margin, để rule cũ quyết định như trước. Khung `.meeting-block` (và padding ≤ 640px) giữ CSS cũ: trang publish/share vẽ block bằng `renderHTML` (`div.meeting-block`, không có node view). `.modal textarea` (16px dưới 768px) thắng `.meeting-menu-field` → `max-phone:[.modal_&]:text-[1rem]`; `.modal p.muted` (13px) thắng dòng trống/đang tải của picker → `[.modal_&]:text-md`. Cũng vậy: `input:focus`/`textarea:focus` đổi màu viền của ô tìm người và ô chỉ dẫn → `focus:border-ring`; `button:hover` đổi nền của nút sự kiện → `hover:[background:var(--hover)]`; `button:disabled` đặt cursor → `disabled:cursor-not-allowed`. (2) Shorthand `font` cũ reset `font-variant-ligatures` (app đặt `none` ở trên): `[font-variant-ligatures:normal]` cạnh `[font-feature-settings:normal]`; `border: 0` trên input → `[border:0]` (`border-none` giữ màu viền). (3) Ô tìm trên sheet điện thoại giữ `text-[1rem]` (16px: iOS không zoom). (4) Chip trích dẫn là DOM tạo lúc chạy (`sup.meeting-cite`), nên rule chung với `.meeting-cite-button` giữ nguyên; `BlockMenu` chuyển `className` tới `Modal` trên điện thoại, nên contract `^Modal$` cho phép hook `meeting-menu`. Kết quả: 42 state (cả trang share), 34 giống hệt; 8 state điện thoại khác chỉ do thang chữ: cỡ cố định 11.5/12/12.5/13px → thang điện thoại 14/14/14/15px, tuỳ chọn của picker trên sheet 15 → `text-lg` 16px, line-height và chiều cao suy ra (dòng trạng thái xuống hai dòng). Không phủ: lúc đang ghi âm trong tab (timer, mức âm, pause/stop cần micro).

Ghi chép theo `AGENTS.md`: mỗi module đổi thì ghi `rewrites.json` trong cùng commit; test upstream nào kiểm rule đã xoá thì viết lại trong cùng commit, cũng ghi vào `rewrites.json`.

**U4+ `scheduling`, các điểm khác (2026-12-10):** (1) Module nóng, chuyển toàn bộ (owner, scope A): mỗi rule xoá ghi đúng key kèm ngữ cảnh `@media`, để sửa của upstream ở CSS/JSX được port tay qua `rewrites.json`. (2) Ô nhập 16px trên điện thoại (iOS zoom) là một rule cho cả màn hình/dialog/wizard; rule riêng cụ thể hơn thắng nó trong CSS cũ (`.mp-title.input`, `.mv-link-field.input`), nên variant loại các phần tử đó (`[&>:not(:first-child)_…]`, `:not(.mv-link-field)`). (3) Reset `button:hover` của CSS cũ (`@media (hover: hover)`) thắng `background: none` của nút trong danh sách nhờ specificity; utility `[background:none]` luôn thắng, nên nút thêm `hover:[background:var(--hover)]`. (4) Keyframes `meet-breathe` ở lại `scheduling.css`; `@utility animate-meet-breathe(-2/-3)` mang delay và `prefers-reduced-motion`. (5) State style-snapshot dời meeting sang ngày cố định của trình duyệt bằng SQLite và để `ends_at` NULL: housekeeping (`purgeEnded`, mỗi vòng nhắc) xoá địa chỉ được mời của meeting đã kết thúc 30 ngày trước ngày thật của server, giữa lúc chạy. Token lời mời ký với `secrets.key` của server snapshot. Kết quả: 46 state, 24 giống hệt, 22 khác chỉ do `rounded-full`.

**U4+ `chat`, các điểm khác (2026-12-10):** (1) Module nóng, chuyển toàn bộ; `chat.css` chỉ giữ rule mà module khác render hoặc sở hữu: `.chat-mention`, `.chat-page-link` (`ChatText`, cả trong chat của cuộc gọi `modules/calls/ui`), `.chat-message-text .ai-md` (`ai` giữ `.ai-md` trong CSS), `.chat-pane .split-pane-scroll` (app shell), `.chat-check` (`slack-import.tsx`); `people-picker.css` và `presence.css` xoá hẳn. (2) Hover/focus của một tin nhắn cho giờ và thanh công cụ là biến thể `message-hover:`/`message-focus:` trên `[data-chat-message]`, không dùng `group` (hover của `group` khác trên trang cũng khớp). (3) Màu chip (`--chip-green-fg`, `--chip-yellow-*`) đặt tên không có `-chip` (`text-voice-on`, `bg-locked-note`): `text-chip-green-fg` khớp chrome rule `[class*="-chip"]` của `globals.css`, đổi con trỏ của dòng phòng thoại thành mũi tên — A/B bắt được. (4) Rule cũ thắng nhờ thứ tự cùng specificity cần giữ tay: `.chat-call-announce .chat-composer { border: 0 }` đặt lại màu viền nên ô của thẻ cuộc gọi không có `focus-within:border-ring`; `border-left: 0` (shorthand, style `none`) là `[border-left:0]`, không phải `border-l-0`; vòng trang của chấm presence trên avatar thắng đỏ "không làm phiền" (một nhóm `cn`). (5) `ChatComposer` thêm prop tuỳ chọn `place` (`conversation`/`message`/`call`) thay cho rule theo ngữ cảnh `.chat-message .chat-composer`, `.chat-call-announce .chat-composer*`; `PresenceDot` thêm `className`. (6) State style-snapshot: tin nhắn hẹn giờ đặt năm 2099 (worker của server gửi theo giờ thật); `chatChannel` chờ thanh tin nhắn hẹn giờ rồi cuộn danh sách tới cuối (nếu không, chiều cao 24px của thanh còn hay mất tuỳ thời điểm); `chatOff` xoá thông báo trước người dùng (khoá ngoại).
**U4+ `tasks`, các điểm khác (2026-12-10):** (1) Nhiều khai báo của rule cũ đã chết vì một rule dùng chung đứng sau (cùng specificity) hoặc cụ thể hơn thắng; utility luôn thắng, nên không chuyển các khai báo đó: `.chip-popover` (`min-width: 300px`, `width: max-content`, `max-width`) thắng `min-width`/`max-width` của panel đích và `width` của panel bộ lọc; `.segmented label` thắng padding/cỡ chữ của `.my-tasks-filter label`; `.toolbar-chip` đặt cùng `max-width`/`gap` với chip bộ lọc đang bật; `.dropdown .dropdown-item.danger` cho sẵn màu. Rule cho class không code nào render (`chip-group`, `my-task-new`, `my-task-clear`, `record-filters-label`, `my-task-workspace-icon`, `my-record-where`, `my-tasks-reset`) xoá luôn. (2) Ngược lại, rule dùng chung còn thắng thì utility phải nhường bằng variant: `[&_.tag:not(.tag-choice)]:text-xs` (`.card-properties .tag.tag-choice` 11.5px của `option-colors.css`), `[.modal_&]:text-md` cho ghi chú trong sheet điện thoại (`.modal p.muted`). (3) Extractor của Tailwind không tách class dính liền `${…}` trong template literal: `phone-sheet:snap-start${…}` không sinh CSS (cột board trên điện thoại mất `scroll-snap-align`); luôn để một dấu cách trước `${`. (4) Chrome rule `[class*="-chip"]`: hàng chip dưới ô thêm (trước là `.my-tasks-add-chips`) thêm `no-select`; nền một phần tử có `background: var(--x)` cũ dùng `[background:…]` (chip view đang nhấn, gợi ý ngày). (5) Ô radio trong panel đích từng nhận `font-size: 14.5px` của `.my-tasks-add input` (rule áp lên mọi input trong form); nay theo thang (14px), không thấy được (16×16). (6) State `task-date-suggest`: vị trí nút gợi ý (đặt bằng JS theo caret) đổi giữa các lần chụp cùng build (610/619/633px); `my-tasks-everywhere`: chip đang hover tuỳ vị trí chuột sau khi đóng panel (một lần chụp hover chip khác, chụp lại thì giống). Kết quả: 58 state, 2 giống hệt, 56 khác chỉ do §4 (thang chữ, `rounded-full`, vị trí suy ra).

**U4+ `settings` (phần 1: lưới của màn hình, sidebar), các điểm khác (2026-12-11):** (1) Module nóng và lớn (~1.300 rule trên `settings-screen.css`, `admin-users.css`, `admin-monitoring.css`, `globals.css`… cho ~100 file), nên đổi theo phần và theo file như `study`/`offline` (`@source` và override lint liệt kê từng file). (2) Rule có điều kiện theo cấu trúc (`.sv-layout[data-home="false"] > .sv-side`, `.sv-side-group:has(> .sv-side-scope)`, `.sv-side-home:not(:has(.sv-side-fold-all))`) thành điều kiện trong JSX trên chính giá trị React đã quyết định cấu trúc đó (prop `home`, `showInstance`, số nhóm), không thành arbitrary variant. (3) Biến CSS do rule đã đổi đặt mà rule giữ lại đọc (`--sv-readable` trên `.sv`): rule đặt biến ở lại CSS (`css-tokens.test.ts` đòi mọi `var()` của style sheet được định nghĩa trong style sheet). (4) Màu cố định không có biến (`#c99a2e`, `#c2474a` của chấm trạng thái) thành token `dot-warn`/`dot-alarm` (tên không kết thúc bằng `-error`).

**U4+ `settings` (phần 2: trang đầu `start.tsx`, preview `previews.tsx`), các điểm khác (2026-12-11):** (1) Rule mà test đọc trong CSS (`.sv-ring-value`, `.sv-stack-a` của `chart-accent.test.ts`) hoặc spec vẽ lại bằng class (`.sv-ring.high .sv-ring-value` trong probe của `hints-errors-focus.spec.ts`) ở lại CSS cùng class của nó, thay vì viết lại test; cũng vậy cho class mà file chưa đổi vẽ (`.sv-hbar*`, `.sv-start-icon`, `.sv-start-caret` của `admin/live-panels.tsx`). (2) Selector theo thuộc tính/class trạng thái trên khung preview (`.sv-preview-window.small …`, `[data-icon="inline"]`, `[data-full]`, `[data-strike]`, `.sv-notify-stage.muted`) thành điều kiện trong JSX trên giá trị React đã đặt chúng; thứ tự cũ cùng specificity giữ tay (thumbnail thắng `inline` ở `gap`, `[data-full]` thắng `max-width` điện thoại, viền đỏ của tile cảnh báo thắng viền hover). (3) `.sv-start-tile .status-badge` → `[&>[class^=status-]]:`: variant chứa `badge` sẽ khớp chrome rule `[class*="badge"]`. (4) `filter: grayscale(1)` → `[filter:grayscale(1)]` (`grayscale` cho `grayscale(100%)`); `@container main (min-width: 1300px)` → biến thể `settings-wide`. (5) State style-snapshot đặt tuỳ chọn trang (biểu tượng cạnh tiêu đề, toàn chiều rộng, không gạch việc xong) và tắt push của "Erwähnung" bằng API trong `prepare`, và đặt lại trong `prepare` của state sau. Kết quả: 43 state (28 mới), 23 giống hệt; 20 khác chỉ do thang §4: pill 999px → `rounded-full` (pill trạng thái/fact của preview, thanh lưu trữ; 8 longhand radius, 999px → 3,35544e+07px); 4 state instance còn dữ liệu biểu đồ live (`live-panels.tsx`, chưa đổi) khác giữa hai lần chạy. A/B bắt 4 lỗi, đã sửa: `cn` bỏ `leading-none` đứng trước `text-*` (biểu tượng preview cao hơn), `gap` của thẻ trạng thái instance (`.sv-start-card` đứng sau thắng `.sv-start-state`), class toàn cục `.small` (cỡ chữ thanh kênh) và `.muted` (màu sân khấu khi tắt) mà phần tử cũ mang.

**U4+ `whiteboards` (phần 1: facilitation), các điểm khác (2026-12-11):** (1) Module lớn nhất (6 sheet `app/whiteboard-*.css` ~3.500 dòng và ~330 rule `.wb-*` trong `globals.css`), đổi theo phần và theo file như `study`/`settings`; phần 1 là `facilitation.tsx`, thứ tự phần sau ghi ở `docs/refactor-plan.md`. (2) Bố cục dock của board (`.whiteboard.wb-layout-dock`, class do `whiteboard.tsx` đặt, `whiteboard-style-bar.spec` kiểm bằng regex) là `@custom-variant wb-dock (&:where(.whiteboard.wb-layout-dock *))`, không viết tên class vào biến thể arbitrary trên phần tử. (3) Reset `button:hover` (`@media (hover: hover)`, 0,1,1) thắng `.wb-poker-card` (0,1,0) ở nền: thẻ chưa chọn có nền hover kể cả khi disabled, thẻ đã chọn (0,2,0) giữ xanh → `hover:not-aria-pressed:bg-hover`. Nút đóng của thông báo (`button[aria-label]`, đứng sau rule hover cùng specificity) không có nền hover. (4) Nền shorthand cũ (`background: var(--bg)` của thẻ, `var(--blue-light)` của nút banner, `transparent` của nút đóng) → `bg-position-[initial]` cùng màu, như `pdf`. (5) Phần tử SVG của lớp vẽ nhận `fill-*`/`stroke-*` (`*:` trên nhóm placeholder mà spec đếm `rect`); keyframes `wb-estimate-pulse` ở lại sheet. (6) State style-snapshot dùng board riêng "Moderation" (prepare đặt chế độ riêng tư với một ghi chú riêng qua `private.sync`, ước lượng có phiếu "M"; timer và nhạc trong meta tại giờ cố định); state "notice" tiết lộ nên đứng cuối nhóm.

**U4+ `whiteboards` (phần 2: các panel sơ đồ), các điểm khác (2026-12-11):** (1) Rule descendant cũ khớp nhiều hơn tên của nó: `.wb-import-row label > span` khớp cả span `fp-select` của `Select` (chữ nhỏ, đậm 500, màu phụ) → `[&>span]:` trên label; trên màn ≤ 767.98px `.modal :is(select, .fp-select)` (0,2,0, 16px) thắng nó → `max-phone:[&>.fp-select]:text-[1rem]`; cũng vậy `.modal textarea` thắng cỡ của `.wb-import-text` → `max-phone:text-[1rem]`. `.wb-timeline-row button` khớp cả ô màu (`wb-swatch`) → ô màu nhận cùng `inline-flex`/màu chữ. (2) Rule cũ có specificity cao hơn reset `input:focus` giữ viền `var(--border)` khi focus (trường của timeline: `border-border` cho cùng kết quả); `.wb-import-text` (0,1,0) thì thua `textarea:focus` → `focus:border-ring`. (3) `.muted` trên `p` trong `Modal` còn đặt `text-wrap: pretty` (`.modal p.muted` của `mobile-ux.css`) → `text-pretty` khi thay `.muted` bằng utility. (4) File chỉ đổi một phần (`timeline-item.tsx`: trình sửa đổi, SVG trên board chưa) vẫn nằm trọn trong vùng lint: `fill="#e03131"` của bản vẽ giữ bằng một dòng `oxlint-disable-next-line shadcn/no-raw-colors` (contract `allow` của rule chỉ nhận class). (5) `cursor: url("http://127.0.0.1:<port>/cursors/rotate.svg")` của tay cầm xoay trên board đổi theo cổng của server mỗi lần chụp: không phải khác biệt.

**U4+ `whiteboards` (phần 3: các panel rack), các điểm khác (2026-12-11):** (1) Khung thư viện (`.wb-library` …) dùng ở hai file đã đổi và ở panel chi tiết chưa đổi: hằng xuất từ `shape-library.tsx`, `rack-panels.tsx` import (không import ngược `diagram-panels.tsx`, vì nó đã import `rack-panels.tsx`). (2) `rack-panels.tsx` chỉ đổi một phần (panel chi tiết là phần 4) nhưng nằm trọn trong vùng lint: danh sách `no-unknown-classes` dùng mẫu `wb-rack-*` (glob được `@shadcn/lint` nhận) thay vì liệt kê ~40 class của rule giữ lại; Modal của sheet chi tiết giữ `wb-rack-sheet`. (3) `.wb-rack-table-dialog` (0,1,0) thắng `.modal-wide`/`.modal` (cùng specificity, đứng sau) trên màn rộng và thua `html .modal.modal-sheet` (≤ 600px) → `above-sheet:w-[…]` trên `Modal`. (4) Reset `button:hover` (`@media (hover: hover)`, 0,1,1) thắng `.wb-rack-lib-delete` (0,1,0) ở nền → `hover:bg-hover` (biến thể `hover:` của Tailwind cũng nằm trong `(hover: hover)`). (5) A/B bắt và đã sửa: `shadow-md` (theme `--shadow-md`) cho bốn shadow rỗng thay vì `var(--shadow)` → `shadow-raised`; `border-0` để `border-style` là `solid` qua `--tw-border-style` và giữ màu của rule `input` → `border-0 border-none border-current` (như `border: 0`); viền một cạnh `border-b border-border` tô màu cả bốn cạnh → `border-b-border`; `background: transparent` cũ build thành `0 0` (position 0px 0px), `background: var(--x)` thì 0% 0%; class cũ khớp rule chrome (`-actions`, `-chip`) → `no-select`; `text-primary` của tab đang chọn thua `text-secondary-text` cùng phần tử → chỉ đặt một trong hai.

**U4+ `whiteboards` (phần 4: panel chi tiết rack), các điểm khác (2026-12-11):** (1) Rule cũ của trường văn bản (`.wb-rack-form input[type="text"]`, 0,2,1) đặt lại `border` nên thắng viền đỏ `[aria-invalid]` (0,2,0) ở theme sáng, còn bản tối (`[data-theme=dark] …`, 0,3,0) thì thắng nó: trường văn bản chỉ nhận `dark:aria-invalid:`, trường của port (không có `type`) và textarea nhận cả hai. (2) Trong sheet điện thoại, `.modal :is(select, .fp-select)` (0,2,0, 16px) thắng `.wb-rack-port-main select` (0,1,1, 12px) và `.modal p.muted` cho link rack 13px: `max-phone:[&_select]:text-[1rem]` trên form của sheet, `[.modal_&]:text-md` trên đoạn văn. (3) Rule của sheet (`.wb-rack-sheet .wb-rack-form …` trong `@media (max-width: 700px)`) thành biến thể `wb-narrow:[&>fieldset]:`/`[&_input]:`/`[&_textarea]:` trên form, chỉ khi là sheet; Modal bỏ `wb-rack-sheet`. (4) `.wb-field-error` nằm trong `draft-field.tsx` (cũng dùng ở trình sửa timeline) → file đó vào vùng đã đổi; cỡ 11px của lỗi địa chỉ port là `[&>small]:text-xs` trên ô bao. (5) `@shadcn/lint` chỉ đọc chuỗi trong `className`/`cn(...)`: hằng class (`INPUT`, `FIELD`, …) không được lint, nên các mẫu `allow` mới vẫn ghi đủ trong `.oxlintrc.json` để người đọc thấy ngoại lệ.

**U4+ `whiteboards` (phần 5, SVG rack/thiết bị/cáp trên board):** `rackItemClass` đặt trạng thái chọn/hover trên wrapper của board. SVG sinh bởi `rackSvg`/`deviceSvg` vẫn dùng chung cho bản xuất và thư viện. `RackCable` dùng cả ở bản xem trước tĩnh, nên chỉ `wb-cable-live:` đổi hit testing và transition, còn `wb-cable-highlight:` tô cả hai đầu khi hover/chọn. Nhãn có chữ nhận 13px từ rule dùng chung `.wb-connector-label:not(:empty)`. Màu nhãn bám theo canvas riêng qua `wb-light-canvas:`; rule canvas tối vẫn ở `whiteboard-board.css`. A/B trên một dev server, mỗi state 69 phần tử của board và bản xem trước: 7 state khớp toàn bộ computed style và box. Với root 20px, padding ngang và radius nhãn 4 → 5px, shadow 1 → 1,25px, nhãn rộng thêm 2px theo §4.

**U4+ `whiteboards` (phần 6, các menu của thanh công cụ):** `whiteboard-diagrams.css` được nạp sau `globals.css`, nên menu là cột flex, rộng tối thiểu 180px với padding 4px; các nút ở cả hàng căn chỉnh và menu con nhận cỡ 13px. `arrange-styles.ts` dùng chung cho sáu menu; form link/tag giữ nút primary, link tới frame giữ padding 6px × 8px và swatch màu gần đây giữ radius 50%. A/B trên cùng dev server: 8 state desktop (kể cả dark, hover, focus bàn phím và nút AI bị vô hiệu hóa) khớp computed style và box. Ở dock điện thoại, theo §4, trigger 12 → 14px, heading 10,5 → 14px, action 13 → 15px; line-height và tracking của heading tăng theo font, chiều cao menu 417,5 → 428px. Các nút vẫn cao 40px.

**U4+ `whiteboards` (phần 7, trình phát):** Hai rule `.wb-player` cùng khớp cả trình phát prototype và khung video trong dialog. Sheet board đứng sau nên cả hai có nền đen, bo góc, tỷ lệ 16:9 và bố cục cố định của sheet diagrams. Hotspot thiếu đích vẫn dùng màu accent khi chỉ focus bằng bàn phím; hover hoặc bật gợi ý mới chuyển đỏ, nét đứt. A/B trên một dev server: sáu state desktop và dialog video trên điện thoại khớp toàn bộ. Ở prototype điện thoại, tiêu đề 14 → 15px (line-height 21 → 22,5px), hướng dẫn 12 → 14px (18 → 21px); khối hướng dẫn cao 38 → 41px nên stage thấp đi 3px và các đối tượng SVG thu theo tỷ lệ (§4).

**U4+ `editor-kit`, các điểm khác U4 (2026-12-10):** (1) Chỉ một phần thư mục được đổi (UI React và chrome của node view); file còn lại vẫn dùng class cũ, nên `@source` trong `tailwind.css` và `files` của override `.oxlintrc.json` liệt kê từng file thay vì cả thư mục. Lint của shadcn chỉ đọc `className` trong JSX và lời gọi `cn(...)`, nên 4 file node view (`.ts`, gán `className` trên DOM) để chuỗi class trong `cn(...)`; class ngoài của block (`flow-diagram`, `metric-block`, `plugin-block`, `workflow-button-block`) và `fp-select` nằm ngoài `cn` nên lint không kiểm. (2) Token mới `--font-code` (`font-mono` bị chặn bởi `@source not inline`), màu `marketplace-error` sáng/tối, utility `shadow-menu-pop`, `shadow-inset-border`, `animate-menu-in` (keyframe `menu-in` có sẵn). (3) Ngoài các trường hợp của U4: shorthand `font` còn reset `font-variant-ligatures` (phần tử trong `.ProseMirror` thừa kế `none`), nên label/value giữ `[font-variant-ligatures:normal] [font-feature-settings:normal]`; `bg-transparent` cũng đổi `background-position` → `[background:transparent]`; rule cũ của module thua `.document-editor ul/p` ở margin và padding-left, nên utility không đặt các thuộc tính đó (lỗi và trợ giúp của flow diagram). (4) Giữ ở CSS cũ, không thuộc UI React của module: class ngoài của block (viết bởi `renderHTML`/export), mermaid, math, caption, page link, `issue-links.css`, comment composer/body (module `comments` ghi đè), `task-status-menu` (dùng chung với `tasks`), và rule nhóm `.slash-menu-list > button[aria-disabled="true"]` (chung với text menu). (5) State `slash-menu` cũ đổi sang nhãn tiếng Nhật; 51 state cũ khác vẫn tìm theo nhãn tiếng Đức và lỗi trên build hiện tại (không do unit này).

**U4+ `pdf`, các điểm khác (2026-12-10):** (1) Lightning CSS (build) viết `0% 0%` thành `0 0`, nên `bg-position-[0%_0%]` cho computed `0px 0px`; nơi shorthand `background` cũ đặt `background-position` về `0% 0%` trên nút có nền (nút "Anmerken", nút mục lục đang bật, mode đang nhấn của side panel), dùng `bg-position-[initial]`. (2) `leading-normal` của Tailwind là 1.5, không phải `normal` → `leading-[normal]`; `line-height: 0` → `leading-[0]` (`leading-0` là `0px`). (3) Phần tử dùng chung giữa viewer và side panel (trang, thông báo) nhận rule riêng của panel qua `[.pdf-panel_&]:`. (4) `ViewerPage` chỉ vẽ trang khi trang đã vào vùng nhìn (IntersectionObserver bị scroller cắt), nên state style-snapshot cuộn qua mọi trang trước khi chụp; nếu không, trang 3 trên điện thoại lúc có lúc không. (5) CSP của app chặn `waitForFunction` dạng chuỗi: `reached()` nhận tham số cho hàm. Kết quả: 20 state, 16 giống hệt; 4 khác chỉ do thang chữ điện thoại (§4): `phone-pdf-planer`, `phone-pdf-planer-contents`, `phone-pdf-planer-annotating`, `phone-pdf-panel` (cỡ 12/12.5/13/14px cố định → 14/14/15/15px, line-height và kích thước suy ra).
**U4+ `whiteboards` (phần 11, thẻ xem trước trang):** Ba rule cho phần tử con của `.wb-pagecard-doc` ở lại sheet để giữ thứ tự ưu tiên với CSS của editor (phần tử đầu, kích thước media và cuộn ngang code/toán). `WhiteboardStatic` không truyền `fullCards` nên vẫn dùng thẻ gọn. Bản xuất SVG dùng các hook `wb-pagecard*` trên DOM đã sao chép. Tám crop desktop khớp mọi pixel và computed style. Trên điện thoại, `text-md` đổi thân tài liệu từ 13 lên 15px theo §4, line-height 20,8 → 24px; kích thước vùng cuộn giữ nguyên.

**U4+ `whiteboards` (phần 12: video nhúng):** `.wb-embed` áp dụng cả lên nhóm SVG của board, frame thumbnail và prototype; `.wb-embed-bar` cũng định kiểu thanh PDF (kể cả chiều cao 32px với con trỏ coarse). Hai rule chung ở lại sheet. Export SVG dùng các hook `wb-embed`, `wb-embed-bar`, `wb-embed-note` và thuộc tính màu của hình chữ nhật. Ở điện thoại, nhãn và ghi chú từ 11px lên 14px, tiêu đề từ 15px lên 16px theo §4; khung giữ nguyên kích thước. Nút tải dùng `rounded-full`.

**U4+ `whiteboards` (phần 13, link và tag):** Trong tài liệu nhúng bảng, CSS của editor định kiểu link ngoài và chip tham chiếu trang theo `href`. Các biến thể `wb-own-link`, `wb-own-page`, `wb-own-offset` nhường đúng thuộc tính cho editor; link mail và link tới phần tử vẫn dùng kiểu của board. Badge HTML và hình tròn của prototype dùng chung màu fill/stroke. SVG xuất từ board vẫn dùng `EXPORT_CSS`, còn SVG trong Markdown dùng kiểu inline riêng. Tag trên canvas theo cỡ chữ của app (điện thoại 11px → 14px); nút tag trong menu giữ cascade cũ.

**U4+ `workflows`, các điểm khác U4 (2026-12-10):** (1) Biến CSS theo phạm vi có bản tối (`--wf-ok`, `--wf-error`, … trên `.workflow-page`/`.wf-dialog`) thành một `@utility wf-tints` có lồng `@media (prefers-color-scheme: dark)` và `[data-theme="dark"] &`; màu `wf-*` của `@theme inline reference` đọc các biến đó, nên rule giữ lại `[aria-invalid="true"]` (đọc `--wf-error`) vẫn đúng. (2) Class toàn cục `selected` (`.selected:not(.segmented > *)` với `!important`) tô thẻ node và bước trong danh sách; code đổi giữ class đó như forms. (3) Rule con cháu giữa hai class cũ (`.wf-block .wf-inline`) được giữ bằng class móc `wf-inline` trên hàng và biến thể `[&_.wf-inline]:` trên khối; `.modal p.muted` (0,1,2) thắng `.automation-create p`, nên khối rule viết thêm `[.modal_&_p.muted]:text-md`. (4) `items-start`/`self-start` là `flex-start`, CSS cũ viết `start` → `[align-items:start]`/`[align-self:start]`; `border: 0` của fieldset → `[border:0]`. (5) Tên class xyflow trong arbitrary variant cần `\_` (gạch dưới thành dấu cách), chỉ giữ được trong `String.raw`. (6) Ngày giữ lịch sử chạy (`runDays`, mặc định 30) xoá các lần chạy seed ở thời điểm cố định, nên seed đặt `workflowLimits.runDays` 365.

**U4+ `calls`, các điểm khác U4 (2026-12-10):** (1) Rule của một phần phụ thuộc khung chứa nó (`.call-frame.small .call-tile-name`, `.call-full .call-view-strip`, `.call-tile.has-video .call-quality`) thành arbitrary variant trên chính phần đó (`[.call-frame.small_&]:`, `[.call-full_&]:`, `[.call-tile.has-video_&]:`); tên class của khung (`call-frame` + `stage`/`small`/`grid`/`pinned`/`spotlit`, `call-full`, `call-tile`, `has-video`) giữ làm hook. Thứ tự hai variant cùng độ ưu tiên đã kiểm trong CSS build (landscape sau full, fullscreen sau stage); chỗ cũ thắng nhờ specificity được viết thêm `data-[count]:` cho cùng độ ưu tiên. (2) `border: 0` rồi `border-bottom` của tab → `border-none [border-bottom:…]` (`border-0`/`border-b-2` để lại style solid ở các cạnh khác); khung fullscreen `border-none`. (3) Class toàn cục `.small` (text-sm) tô nút tròn nhỏ của thanh nhỏ: utility viết `text-sm`. (4) Chuỗi class ghép bằng template (`${…}`) không được Tailwind quét: mọi variant viết nguyên văn. (5) Tên class `me` (hook của spec `.call-tile.me`) bị lint đọc là nhóm margin `me`, nên allow không khớp; tên được ghép trong `call-stage.tsx` (`OWN_TILE`). (6) Rule mà phần tử thuộc module khác giữ trong sheet: thân side panel và chế độ full view (`.side-panel-call…`), avatar trên ô, hàng `.sd-row-control` của settings kit, nút `call-running` (chat cũng vẽ), keyframes. Tailwind không có variant `fullscreen:` → `[&:fullscreen]:`. (7) Style-snapshot chạy Chromium với camera/mic giả; mic phát file WAV im lặng để thanh mức âm đứng yên (A/A không khác).

## 9. Owner cần quyết định

1. **Bọc toàn bộ CSS cũ vào `@layer legacy` bằng plugin PostCSS lúc build** (U0a): đổi cascade toàn app một lần (vendor, style chèn lúc chạy, `!important`), kiểm bằng computed-style diff toàn app. Không có bước này thì utility thua CSS cũ.
2. **Phạm vi**: D (đổi module ít churn, giữ CSS upstream cho ~10 module nóng) hay A đầy đủ (chấp nhận port tay CSS/JSX hằng ngày cho module nóng).
3. **Không prefix** (giữ class shadcn nguyên bản; chặn 8 tên trùng bằng `@source not inline` + test) hay **prefix `tw:`** (an toàn tuyệt đối, dễ grep, nhưng khác bản shadcn).
4. **Pilot = `viewers`**, chia hai unit.
5. **`cn build` với bảng được commit + test kiểm bảng mới** (khuyên dùng) hay `createCn({ extend })` lúc chạy (+~8 KB gzip, không cần bước sinh file).
6. **Thêm Oxlint** (dependency mới, bước CI ~vài giây) làm host cho `@shadcn/lint`.
7. **Test upstream kiểm rule CSS đã xoá**: viết lại theo fork (test của fork khác upstream) hay xoá.
8. **Cho phép `git fetch --unshallow upstream`** để đo churn CSS 3 tháng; số trong báo cáo này chỉ là 4 ngày.

## Chưa kiểm chứng

- Turbopack nhận plugin PostCSS theo đường dẫn local (dự phòng: package `link:`).
- Turbopack bỏ autoprefix khi có `postcss.config` (cần diff CSS build ở U0a).
- Ảnh hưởng của layer lên style chèn lúc chạy (Mermaid, pdf.js, xyflow): cần computed-style diff toàn app.
- Kích thước Tailwind utilities thực tế trong build (bản thử: vài trăm byte cho một component).
- Script thử nghiệm: `/private/tmp/claude-501/-Users-anhdd-kuro-Documents-kuro-krb-flowplan/d3aae132-b21b-4e00-82c2-ef6e3580f8d8/scratchpad/` (`css-stats.cjs`, `css-owner.cjs`, `hunk-owner.cjs`, `up-churn.mjs`, `tw/`, `pkgs/`, `lintproj/`).
