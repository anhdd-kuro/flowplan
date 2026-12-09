# Drizzle ORM cho data layer: có khả thi không

Ngày đo: 2026-12-08, trên `main` (64dc2e224), upstream đến f20f2e4d7.

## Kết luận

**Khả thi**, nếu Drizzle chỉ làm **query builder** chạy qua driver hiện có (`drizzle-orm/pg-proxy` / `sqlite-proxy` gọi `db.all/run` của `modules/platform/db-driver`). Không dùng driver riêng, transaction hay migration của Drizzle. Schema và migration giữ cơ chế của upstream.

| Câu hỏi | Trả lời |
|---|---|
| Dialect | **Chỉ PostgreSQL** cho code viết bằng Drizzle. Deployment của fork đều dùng PostgreSQL. TypeScript không cho viết một query chạy được trên cả hai schema (đã thử với tsc, xem §3). |
| Drizzle phủ được bao nhiêu (6.164 câu DML trong code production) | (a) query builder thuần **83%** · (b) cần fragment `sql` **15%** · (c) giữ raw **2%** |
| Tính cả DDL/PRAGMA/transaction (6.882 câu) | a 74% · b 13% · c 13%. Phần c gần như toàn bộ nằm trong `modules/platform/db.ts` (migration). |
| Effort | Nền móng 3 unit, pilot 1 unit, phần còn lại ~52 unit. Tổng **~56 unit** (1 unit = 1 module cỡ trung bình ≈150 câu DML). 51 module có SQL. |
| Chi phí sync | Cao. Upstream có ~19 commit sửa SQL mỗi ngày (37% số commit). Mỗi hàm đã chuyển sang Drizzle thành mục `rewritten` trong `rewrites.json` (tổng 2.579 khai báo top-level chứa DML) và phải port tay khi upstream sửa. Schema thì tự động được (codegen, §4). |
| Pilot | **`study`**: 134 câu DML (110 a / 23 b / 1 c), 6 bảng riêng, upstream sửa 0 dòng SQL của module này trong đợt gần nhất, có upsert, `FOR UPDATE`, cột `version`, aggregate. Đủ để thử mọi mẫu. |
| Phiên bản | `drizzle-orm` 0.45.4 (stable). 1.0 mới ở rc.6 và các rc vẫn đổi API, ví dụ sqlite-proxy đổi ở rc.5. Chỉ dùng core query builder, chưa dùng Relational Queries v2 (chỉ có ở 1.0). |

Lợi ích thực tế: 3.012 lời gọi `one<T>/all<T>` khai báo kiểu kết quả mà không có gì kiểm tra kiểu đó khớp với SQL, và thêm 1.283 chỗ ép kiểu `as`. Drizzle suy ra kiểu từ schema, nên đổi tên cột hay đổi kiểu cột sẽ báo lỗi lúc compile. Trong 3.212 commit không có commit nào sửa lỗi gõ sai tên cột. Có ~18 commit sửa lỗi chỉ xảy ra trên PostgreSQL (ví dụ `day` chưa quote, `LIMIT -1`, `IS ?`), và query builder chặn được kiểu lỗi này.

## 1. Data layer hiện tại

- **API**: chuỗi SQL với placeholder `?`. `one/all/run/exec/tx` là async (`modules/platform/db-driver/types.ts:25-43`). Code gọi qua `db.one(...)` hoặc `one/all/run` của `modules/platform/db.ts:4049-4058`. Không có template tag.
- **Hai dialect, một chuỗi SQL**: code viết SQL kiểu SQLite. Driver PostgreSQL đổi `?` thành `$n` (`dialect.ts:166 numberPlaceholders`) và từ chối SQL chỉ chạy được trên SQLite kèm gợi ý cách sửa (`dialect.ts:226-253`). Chỗ nào hai bên khác nhau thì gọi helper trả về fragment (`dialect.ts:10-80`: `ieq`, `upsert`, `jsonText`, `nowMs`, `forUpdate`, `skipLocked`…). Đếm được 165 lời gọi helper trong 71 file, và 37 nhánh `backend === "postgres"` trong 16 file.
- **Transaction**: `tx()` dùng AsyncLocalStorage, nên mọi lời gọi bên trong (kể cả trong helper) tự vào cùng transaction. `tx()` lồng nhau thành SAVEPOINT. SQLite dùng `BEGIN IMMEDIATE` trên một connection (`sqlite.ts:57-108`). PostgreSQL dùng một PoolClient, kèm advisory lock khi có `lock` (`types.ts:12-22`). Có hook `beforeCommit` (relation sync) và `afterCommit` (dọn upload) (`context.ts`).
- **Logic dựa vào nội dung chuỗi SQL**: cache memo đọc theo tên bảng (`db.ts:3897 statementTables`, `3902 statementWrites`). Hook thông báo bắt câu `INSERT INTO notifications(...)` bằng regex (`db.ts:3938`). Driver PostgreSQL chỉ retry các câu chỉ-đọc (`postgres.ts retrySafe`). Statement cache theo text.
- **Schema**: nguồn duy nhất là migration SQLite trong `migrate()` (`db.ts:67-1888`) cộng ~90 hàm `migrateX` (`db.ts:1896-3540`), khoảng 3.470 dòng: 344 `CREATE TABLE`, 230 `ALTER TABLE`, 161 trigger, 275 index, `SCHEMA_VERSION = 189` (`db.ts:45`). `scripts/db-pg-schema.mjs` chạy migration đó trên một DB trống rồi ghi `postgres-schema.json`: 340 bảng, 2.407 cột (text 1.633, bigint 730, double 26, bytea 18), 424 FK, 52 CHECK, 272 index, 168 trigger dịch sang PL/pgSQL (`pg-triggers.ts`). `ensurePostgresSchema` chỉ thêm, không bao giờ xoá (`pg-ddl.mjs`, `pg-current.ts`).
- **Data steps**: `modules/api/data-steps.ts`, chạy một lần trên cả hai DB, đánh dấu trong `data_migrations`.
- **FTS**: SQLite dùng FTS5 `search_index`. PostgreSQL dùng bảng thường cộng trigram/BM25 (`search-store.ts`, 306 dòng). Phần này không dịch được, nằm trong `skipped` của json.
- **JSON**: lưu dạng TEXT, truy vấn qua `jsonText/jsonKey/jsonValues`. **Yjs**: BLOB/bytea, `Param` có `Uint8Array`.

## 2. Inventory SQL

**Cách đo**: parse AST bằng `@babel/parser` qua 4.119 file (`modules app scripts tests`). Lấy mọi string/template literal bắt đầu bằng keyword SQL viết hoa và có thêm một token SQL thứ hai. Template SQL lồng trong template SQL khác chỉ đếm một lần. Sau đó phân loại bằng regex (script đã xoá, mô tả ở cuối mục).

| | Số câu |
|---|---|
| Production (`modules`, `app`, `scripts`) | 6.882 (trong 694 file) |
| Test | 8.244 (giữ raw, không tính) |

**Theo loại (production)**: SELECT 3.676 · UPDATE 1.017 · INSERT 799 · DELETE 649 · WITH 22 · REPLACE 1 · ALTER 240 · CREATE 211 · DROP 17 · PRAGMA 212 · BEGIN/SAVEPOINT/RELEASE/ROLLBACK 22 · SET 7 · VACUUM/ANALYZE/REINDEX/TRUNCATE 9.

**Phân loại**

| Loại | Tiêu chí | Prod (6.882) | Chỉ DML (6.164) | DML ngoài `platform` (5.860) |
|---|---|---|---|---|
| a | CRUD, join, `IN`, `EXISTS`, `count/sum`, `GROUP BY`, `ON CONFLICT DO NOTHING`, `RETURNING` | 5.115 · 74% | 83.0% | 84.1% |
| b | cần `sql\`\``: hàm SQL (`lower`, `coalesce`) 244 · fragment động 204 · `excluded.col` · `INSERT…SELECT` 66 · helper dialect 64 · subquery trong select 46 · JSON 43 · `CASE` 38 · upsert có điều kiện 30 · `col=col+1` · `UNION` 19 · window 1 | 900 · 13% | 14.6% | 14.5% |
| c | DDL 468 · PRAGMA/tx 250 · tên bảng động 69 · catalog 38 · `WITH RECURSIVE` 22 · FTS 20 | 867 · 13% | 2.4% | 1.3% |

**Kiểm tay**: rút ngẫu nhiên hai lần, tổng 82 câu.
- Lần 1 (42 câu): 3 câu bị xếp vào a trong khi phải là b: `excluded.x` (`modules/platform/ops-events.ts:47`), subquery tương quan trong danh sách select (`modules/auth/member-name.ts:84`), `version=version+1` (`modules/auth/scim.ts:579`). Đã sửa classifier.
- Lần 2 (40 câu): 39 câu đúng. 1 câu không phải statement mà là chuỗi gợi ý trong `dialect.ts:239`.
- Sai số ước tính: **±5 điểm %**. Lỗi chủ yếu theo hướng a→b, tức là ước lượng hơi lạc quan cho a. Chỉ tìm được 2 câu SQL viết thường bị bỏ sót.

**Ví dụ**
- (a) `modules/meetings/meeting-reminders.ts:134` (join, `ORDER BY`, `LIMIT`) · `modules/ai/quota.ts:295` (`SUM` + `GROUP BY`) · `modules/forms/form-protection.ts:159` (`ON CONFLICT DO NOTHING`)
- (b) `modules/notifications/notification-retention.ts:24` (`ROW_NUMBER() OVER`) · `modules/auth/proxy-auth.ts:69` (`lower(x)=lower(?)`) · `modules/databases/row-files.ts:146` (`sql.instr`) · `modules/study/study.ts:740` (upsert có điều kiện)
- (c) `modules/page-locks/protected-pages.ts:410`, `modules/publishing/share-links.ts:83` (`WITH RECURSIVE`) · `modules/files/file-duplicates.ts:240` (`UPDATE ${table}`) · `modules/platform/db-driver/pg-ddl.mjs:71`

**Theo module** (DML, a/b/c): auth 755 (650/89/16) · workflows 349 · documents 327 (243/69/15) · admin 302 · databases 293 · calls 285 · workspaces 279 · api 246 · notifications 236 · ai 225 · publishing 219 · import-export 216 · chat 210 · platform 201 (101/42/58) · … · study 134 (110/23/1).

## 3. Dialect: giữ SQLite + PostgreSQL hay chỉ PostgreSQL

**Drizzle không có schema dùng chung cho nhiều dialect.**
- Docs chính thức không hướng dẫn cách nào. Các discussion cộng đồng (#5385, #5269, #5519) khuyên dùng hai schema riêng (`pgTable` và `sqliteTable`), hai bộ migration, và một repository factory.
- Đã thử: `const db = isPg ? pgDb : sqliteDb; db.select().from(t)` báo lỗi **TS2349 "This expression is not callable… none of those signatures are compatible"** (drizzle-orm 0.45.4, TypeScript 5.9).
- Khác biệt khi chạy: SQLite không có `.for('update')`. `pg-proxy` không có transaction, nhưng đó lại đúng ý (xem §4).

**Ai đang dùng SQLite**
- Mặc định của upstream: `Dockerfile` (`VOLUME /app/data`, `flock` một container cho mỗi DB), `deploy/install.sh`, `deploy/cloud-init.yaml` (không có `DATABASE_URL`), `deploy/helm/flowplan/values-small.yaml`.
- Deployment của fork: `deploy/compose/hetzner` (image `ghcr.io/anhdd-kuro/flowplan`, bắt buộc `DATABASE_URL`) và `deploy/compose/aws-lightsail` (RDS). **Cả hai đều PostgreSQL.**
- Test mặc định chạy trên SQLite. CI có một job PostgreSQL chỉ chạy các file test chạm DB (`scripts/db-tests.mjs`).

**Code chỉ tồn tại để hỗ trợ hai dialect**
- `dialect.ts` 254 · `pg-schema.ts` 212 · `pg-ddl.mjs` 117 · `pg-triggers.ts` 100 · `sqlite.ts` 146 · `scripts/db-migrate.mjs` 318 · `scripts/db-dialect-scan.mjs` 241 · `scripts/db-pg-schema.mjs` 38. Tổng ≈1.430 dòng, chưa tính `postgres-schema.json`.
- 165 lời gọi helper (71 file), 37 nhánh theo backend (16 file), 36 marker `sqlite-only`.
- 3.470 dòng migration SQLite vẫn cần dù chọn chỉ PostgreSQL: đó là nguồn schema mà upstream sửa liên tục.

| | Giữ cả hai | Chỉ PostgreSQL |
|---|---|---|
| Schema Drizzle | 2 bộ × 340 bảng (codegen từ json, json có sẵn cả hai phần) | 1 bộ `pgTable` |
| Query | viết 2 lần, hoặc viết theo kiểu pg rồi `as unknown as` cho SQLite: mất type safety ở một nửa, mà đó là lợi ích chính | gõ kiểu đầy đủ. Helper dialect thành SQL pg thường |
| Helper `dialect.ts` | vẫn cần, chuyển thành fragment `sql` | bỏ dần trong code đã chuyển |
| Test | giữ SQLite nhanh như hiện nay | mọi test chạm DB cần PostgreSQL (docker, hoặc PGlite: **chưa kiểm** với layer này) |
| Upstream | không lệch | module đã chuyển sẽ không chạy trên SQLite nữa. Code SQLite của upstream cứ để nguyên khi merge, không xoá (xoá đi thì sync sinh thêm conflict) |

**Khuyến nghị**: chỉ PostgreSQL, với điều kiện chủ fork xác nhận không còn instance nào của fork chạy SQLite. Nếu bắt buộc giữ SQLite thì Drizzle mất phần lớn giá trị. Khi đó nên xem Kysely, vì nó dùng một kiểu `Kysely<DB>` cho mọi dialect (**chưa kiểm docs trong lần nghiên cứu này**).

## 4. Khớp với fork

**Driver**: không cần đổi. Đã chạy thử `sqlite-proxy` bọc `node:sqlite` trong `$TMPDIR` (0.45.4): select, join, upsert, `count()` đều chạy.
- Proxy nhận SQL và params rồi gọi `db.all/run`, nên transaction ALS, statement cache, metrics, memo và retry vẫn giữ nguyên. Không gọi `db.transaction()` của Drizzle; vẫn dùng `transaction()` của platform.
- **Callback phải trả row dạng mảng giá trị.** Nếu trả object thì join bị mất cột trùng tên (Drizzle sinh `select "t"."id", … "u"."id"`). Vì vậy cần thêm `values()` vào `Db`: SQLite đã dùng `setReturnArrays` trong `db.ts:3771`, pg dùng `rowMode: 'array'`.
- `pg-proxy` sinh `$1…`. `numberPlaceholders` để nguyên vì chuỗi không có `?`.
- Cần sửa regex `NOTIFICATION_INSERT` (`db.ts:3938`): Drizzle sinh `insert into "notifications" ("id", …)` có quote, nên regex hiện tại không bắt được và hook thông báo sẽ im lặng bỏ qua. `WRITE_TARGET` (`db.ts:3851`) đã xử lý quote.
- `pg` Pool có sẵn cũng dùng được với `drizzle-orm/node-postgres` (`drizzle({ client: pool })`), nhưng cách đó đi vòng qua transaction ALS và retry. Không nên.
- `drizzle-orm/node-sqlite` chỉ có ở 1.0 (từ beta.17). Proxy thì không cần nó.

**Schema**
- Không cần drizzle-kit introspection. `postgres-schema.json` đã có đủ cột, kiểu, default, PK, unique, FK, check.
- Nên viết codegen json → `modules/<owner>/schema.ts` và chạy lại trong `sync-upstream` ngay sau `db-pg-schema.mjs`. Như vậy upstream thêm cột thì schema Drizzle tự cập nhật.
- `drizzle-kit pull` từ một PostgreSQL đã `ensurePostgresSchema` cũng được (hỗ trợ pg/sqlite, có `--init`), nhưng thêm một bước chạy DB.
- Default phải có trong schema. Nếu thiếu, Drizzle ghi `null` cho cột không truyền giá trị (đã thử: `values (?, ?, CURRENT_TIMESTAMP, null)`).
- `bytea` không có trong pg-core 0.45.4 (1.0 có) nên cần `customType` cho 18 cột Yjs/blob.
- Cột cờ đang là `bigint` 0/1 (730 cột bigint) thì dùng `bigint({ mode: "number" })`, không dùng `boolean`.

**Migration**
- Giữ nguyên `migrate()`, `ensurePostgresSchema`, `data-steps.ts`. **Không** dùng `drizzle-kit generate/migrate`: hai hệ migration song song sẽ lệch với ~21 lần tăng `SCHEMA_VERSION` mỗi 3 ngày của upstream (166 → 187 trong 2026-12-05…07).
- drizzle-kit không hỗ trợ trigger (#843 vẫn mở) và FTS5 (#2046 mở). Cả hai đều phải ở ngoài Drizzle.

**Chi phí sync**: tính trên upstream 2026-12-05…08, 200 commit thật, đã bỏ 3 root commit import.
- 75 commit (37%) sửa dòng SQL, tổng 1.141 dòng SQL (~285 dòng/ngày). 23 commit thêm bảng hoặc cột.
- Module bị sửa nhiều: calls (~400 dòng), chat 244, files 70, platform 61 (23 commit), page-locks 45. study, contacts, issues, journal gần như 0.
- Mỗi hàm đã chuyển phải ghi vào `rewrites.json`. Toàn bộ là 2.579 khai báo top-level chứa DML (study 64, calls 132, auth 300, chat 97). Khi upstream sửa SQL trong hàm đó, `port-list.mjs` báo `rewritten` và phải dịch tay sang Drizzle.
- Ước tính: nếu chuyển hết, mỗi lần sync (~50 commit) có khoảng 15–20 mục port tay chỉ riêng phần SQL.

## 5. Lợi ích và chi phí

**Lợi ích**
- Kiểu kết quả suy từ schema, thay cho 3.012 generic `<T>` không được kiểm và 1.283 cast `as`.
- Drizzle quote mọi identifier. Lỗi kiểu ae98ef437 ("PostgreSQL refuses a bare day") và 309509e2e (`LIMIT -1`) không còn xảy ra. ~18 commit trong lịch sử là lỗi chỉ xảy ra trên PostgreSQL.
- Đổi tên cột: tsc chỉ ra mọi chỗ dùng. Hiện tại phải grep chuỗi.
- Module sở hữu bảng:
  - 338 trên 340 bảng được dùng trong DML.
  - 217 bảng chỉ một module ghi, 119 bảng nhiều module ghi.
  - 157 bảng chỉ một module chạm, 68 bảng bị ≥4 module chạm. Nhiều nhất: `users` 44 module, `pages` 43, `rows` 38, `members` 35.
  - Schema theo module (import schema của module khác = một cạnh import) giúp boundary check thấy được việc dùng bảng chéo, việc mà chuỗi SQL hiện nay che mất. Với 68 bảng dùng chung, cần đặt chúng ở `platform`/`shared`, hoặc chấp nhận cạnh lên trên.
- Test: query build thành SQL được (`toSQL()`), nên có thể snapshot.

**Chi phí**
- **Hiệu năng (đo trên M-series, node 24, 50k lần)**:

  | Cách gọi | µs/query |
  |---|---|
  | `node:sqlite` `get` raw | 0.76 |
  | Drizzle build + chạy | 16.5 (build SQL chiếm 13.7) |
  | Drizzle `.prepare()` | 1.06 |

  Với PostgreSQL thì không đáng kể so với một round-trip mạng. Với các đường nóng trên SQLite thì cần `.prepare()` hoặc giữ raw.
- **Bundle**: `drizzle-orm` không có runtime dependency, ~10.5 MB unpacked ở 0.45.4 (chỉ phần import vào mới vào bundle). Không nằm trong danh sách `serverExternalPackages` mặc định của Next.js. Lưu ý `pg-schema-file.ts:1-6`: json schema 440 KB từng bị copy vào ~70 server chunk. Schema TS của 340 bảng cũng có thể bị nhân bản như vậy, nên tách schema theo module.
- **Hai cách viết query** cùng tồn tại suốt nhiều tháng. Quy tắc nên đặt: module đã chuyển thì không thêm SQL raw loại a.
- **Learning curve**: `sql\`\`` cho 15% số câu. `excluded.col` phải viết bằng `sql`.

## 6. Kế hoạch theo unit

0. **Nền móng (3 unit)**:
   - `Db.values()` (row dạng mảng) và adapter `pg-proxy` → `db.all/values/run`.
   - Codegen schema từ `postgres-schema.json`, kèm `customType` bytea.
   - Sửa regex `NOTIFICATION_INSERT`.
   - Bước codegen trong skill `sync-upstream`.
   - Quy ước ghi `rewrites.json` cho hàm đã chuyển.
   - Quyết định dialect và hạ tầng test PostgreSQL.
1. **Pilot `study` (1 unit)**: 64 khai báo, 6 bảng riêng (`study_cards`, `card_states`, `card_events`, `study_prefs`, `review_log`, `study_dirty`). Thử đủ các mẫu: upsert `excluded`, `.for('update')`, `version+1`, aggregate `CASE`, `IN (${list})` → `inArray`.
2. **Tiếp theo**: ưu tiên module nhỏ, ít upstream churn, có bảng riêng (journal, notebooks, contacts, issues, timetracking, forms). Để calls, chat, platform, auth về cuối.
3. **Giữ raw**: `migrate()`, data steps dạng bulk, FTS/`search-store.ts`, `WITH RECURSIVE` (Drizzle chưa có, #209 mở), backup/restore/`pg-backup.ts`, các tool dùng tên bảng động.

## Nguồn

- Versions: `npm view drizzle-orm dist-tags` (latest 0.45.4, 2026-10-08; rc 1.0.0-rc.6, 2026-11-20); drizzle-kit latest 0.31.11. https://github.com/drizzle-team/drizzle-orm/releases
- node:sqlite driver (v1 beta.17): https://github.com/drizzle-team/drizzle-orm/releases/tag/v1.0.0-beta.17 · https://orm.drizzle.team/docs/connect-node-sqlite
- Proxy drivers: https://orm.drizzle.team/docs/connect-drizzle-proxy · rc.5 breaking: https://github.com/drizzle-team/drizzle-orm/releases/tag/v1.0.0-rc.5
- Multi-dialect: https://github.com/drizzle-team/drizzle-orm/discussions/5385 · /5269 · /5519
- RQB v2: https://orm.drizzle.team/docs/relations-v2
- drizzle-kit pull / custom migrations / config: https://orm.drizzle.team/docs/drizzle-kit-pull · https://orm.drizzle.team/docs/kit-custom-migrations · https://orm.drizzle.team/docs/drizzle-config-file
- Triggers #843, FTS5 #2046, WITH RECURSIVE #209: https://github.com/drizzle-team/drizzle-orm/issues/843 · /issues/2046 · /issues/209
- Upsert/CTE/sql: https://orm.drizzle.team/docs/insert · https://orm.drizzle.team/docs/select · https://orm.drizzle.team/docs/sql
- Transactions: https://orm.drizzle.team/docs/transactions
- Next.js `serverExternalPackages`: https://nextjs.org/docs/app/api-reference/config/next-config-js/serverExternalPackages
- Phương pháp đo: script Babel AST trích literal (`START` = keyword SQL viết hoa + một token SQL thứ hai). Classifier regex theo §2. Mẫu ngẫu nhiên seed 20261208 và 777. Benchmark và thử proxy dùng drizzle-orm 0.45.4 trong thư mục tạm. Tất cả script đã xoá sau khi đo.
