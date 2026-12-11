# Flowplan POC: Lightsail + RDS PostgreSQL + S3

Mô phỏng topology AWS trên một Docker host (Kiri).

| Service | Thay cho | Ghi chú |
|---|---|---|
| `flowplan` | Lightsail instance | 1 container, `ghcr.io/anhdd-kuro/flowplan:0.13.3` |
| `rds` | RDS for PostgreSQL 17 | Role `flowplan` không phải superuser, extension `pg_trgm` + `vector` |
| `s3` | S3 `ap-northeast-1` | MinIO, path-style |

## Chạy

```sh
./setup-env.sh                 # tạo .env với secret ngẫu nhiên (không ghi đè)
./np-migrate.sh ~/Downloads/client_secret_google.json  # chuyển .env vào NordPass (flowplan-poc-local-env), đọc Google OAuth client, xoá .env
./up.sh                        # chạy compose với secret từ NordPass (.env.refs)
open http://localhost:3000     # tài khoản đăng ký đầu tiên = admin
```

SSO Google Workspace: GCP project `notion-flow-plan`, consent screen Internal (chỉ `karabiner.tech`), redirect URI `http://localhost:3000/api/auth/callback`. Google không gửi `groups`, nên admin là tài khoản local (is_admin) đã liên kết Google.

| Port (127.0.0.1) | Dùng cho |
|---|---|
| 3000 | Flowplan |
| 15432 | PostgreSQL (`psql -h 127.0.0.1 -p 15432 -U flowplan flowplan`) |
| 9100 / 9101 | MinIO API / console |

Lệnh mặc định dùng image POC đã ghim ở bảng trên. Để kiểm tra đúng mã ở checkout hiện tại, chạy `./up.sh --build`.

Dừng: `docker compose down`. Xoá cả dữ liệu: `docker compose down -v`.

## Chuyển sang AWS thật

1. **RDS**: tạo PostgreSQL 17 (RDS phải ở default VPC nếu Lightsail kết nối qua VPC peering). Chạy `rds-init.sql` một lần bằng master user:
   `psql "host=<endpoint> user=postgres dbname=postgres sslmode=require" -v password='<pw>' -f rds-init.sql`
2. **S3**: tạo bucket ở `ap-northeast-1` và IAM user/policy chỉ cho bucket đó.
3. **Lightsail**: chỉ chạy service `flowplan`, đổi env:
   - `DATABASE_URL=postgres://flowplan:<pw>@<rds-endpoint>:5432/flowplan?sslmode=verify-full&sslrootcert=/app/data/rds-global-bundle.pem`
     (CA bundle: `https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem`; node-postgres coi `sslmode=require` như `verify-full`, nên cần CA của RDS. Chưa thử trên RDS thật.)
   - Bỏ `S3_ENDPOINT` (mặc định `https://s3.ap-northeast-1.amazonaws.com`), đặt `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.
   - `APP_URL=https://<domain>` và đặt reverse proxy HTTPS (Caddy) phía trước.
   - Đặt `FLOWPLAN_SETUP_TOKEN` trước lần chạy đầu nếu public.
4. Giữ `FLOWPLAN_ENCRYPTION_KEY` ngoài máy Lightsail: mất key thì không đọc được file/backup đã mã hoá trên S3.
