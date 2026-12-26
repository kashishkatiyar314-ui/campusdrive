# CampusDrive

Multi-tenant SaaS file vault for ABES clubs and departments. Each club or department (tenant) gets its own private space, a storage quota, file versions and share links that expire. Files are stored in cloud object storage, never on the app server's disk.

> **Before you submit:** add the demo video link in section 7. Everything else is filled.

## 1. Project overview

| Field | Value |
| --- | --- |
| Project name | **CampusDrive** |
| Student name | **Kashish Katiyar** |
| University roll number | **2500320100619** |
| Section | **CSE 2** |
| Problem chosen | **3 — CampusDrive** |
| Summary (15 words or fewer) | Multi-tenant cloud file vault for ABES clubs: quotas, versions and expiring share links. |

**Must-have features (all built):** tenant signup with owner role, invite-code join with member role, upload to object storage, tenant isolation on every request, quota meter with exact rejection numbers, expiring share links (HTTP 410 after expiry), versioning (latest 3 kept, restore old versions, quota counts every stored version), per-tenant activity log, and the required REST API.

**Bonus features (built):**

- **Deduplication:** files are addressed by their SHA-256 content hash. Identical content is stored once in object storage (`blobs/<sha256>`) and counted once in the tenant's quota.
- **Usage chart per tenant over time:** a snapshot is saved after every upload, restore and delete, and drawn as an SVG line chart in the dashboard.
- **In-browser previews** of PDFs and images (latest or any old version).

## 2. System parameters

All system parameters are in one file: **`server/src/config.js`**. The defaults are the page 1 values.

| Parameter | Value | Where it is set |
| --- | --- | --- |
| Quota per tenant | **15 MB** (`15 * 1024 * 1024` bytes) | `config.quotaBytes` in `server/src/config.js` |
| Share-link expiry | **10 minutes** | `config.shareTtlMinutes` in `server/src/config.js` |
| Versions kept | **3** (older versions are deleted automatically) | `config.maxVersions` in `server/src/config.js` |
| Allowed file types | **PDF, PNG, JPG, DOCX** (anything else is rejected) | `config.allowedTypes` and `config.mimeByExt` in `server/src/config.js` |

Each value can also be overridden with an environment variable (`QUOTA_BYTES`, `SHARE_TTL_MINUTES`, `MAX_VERSIONS`) for the viva live-change. The file type check looks at the extension **and** the first bytes of the content, so a renamed `.exe` is still rejected.

## 3. Technical architecture

Architecture diagram: [`docs/architecture.svg`](docs/architecture.svg) (open it in a browser and export as PNG or PDF for the submission form).

![CampusDrive architecture](docs/architecture.svg)

| Layer | Service and what runs there | Service model | Why |
| --- | --- | --- | --- |
| Frontend | **Vercel (Hobby)** — static React + Vite build served from a CDN | **PaaS** | Vercel builds the repo and serves the static UI from its global CDN. No server to patch, and the free tier needs no card. |
| Backend API | **Render (Free web service)** — Node.js + Express | **PaaS** | I push code and Render runs it; Render handles the operating system, HTTPS and process restart. The app is **stateless**: sessions are signed JWTs, and nothing important is kept in memory or on disk. Render's free disk is wiped on restart, which is safe here because every file goes to object storage and every record goes to Postgres. |
| Database | **Supabase Postgres** — tables `users`, `tenants`, `memberships`, `files`, `file_versions`, `blobs`, `shares`, `activity`, `usage_snapshots` | **PaaS** (managed database) | A managed Postgres with automatic backups. Row level security is on with no policies, so the browser keys cannot read any row. Only the backend's `service_role` key is used, from an environment variable. |
| Object storage | **Supabase Storage** — one private bucket, `campusdrive` | **PaaS** (object storage, S3-like) | The problem requires object storage, not the app server's disk. Objects are stored as `blobs/<sha256>`; the bucket is private and no public URL exists. The backend reads the bytes and sends them to the browser only after the tenant and expiry checks pass. |

**Request flow**

1. Browser (React on Vercel) calls the API on Render over HTTPS with an `Authorization: Bearer <JWT>` header.
2. Express checks the JWT, loads the user's membership, and limits every query to that tenant (`tenant_id`). A file ID from another tenant returns **404**, as if it did not exist.
3. Upload: Multer reads the file into a memory buffer, the vault checks the type, hashes the content, checks the quota, then writes the bytes to Supabase Storage and the metadata to Supabase Postgres.
4. Download and preview: the backend checks the tenant, reads the object from Storage and streams it. Share links (`GET /s/{token}`) need no login, work until `expires_at`, and return **410** after that.
5. Activity log, usage snapshots and share links are all database rows, so a restart or redeploy loses nothing.

**Security and secrets**

- No secrets in the repo. `.env` is git-ignored; `server/.env.example` lists the variable names only.
- `GET /health` reports `roll_no`, `problem`, `commit`, `status` and `storage` mode, so evaluators can check that the live app matches the repo.

## 4. Proof of zero cost

No student paid anything. **No card was entered and no paid plan was started.**

| Service | Free plan used | Limit that matters |
| --- | --- | --- |
| Vercel Hobby | Static React UI on the CDN | 100 GB bandwidth a month. Over the limit the project pauses; it is never billed. |
| Render Free | Node.js web service for the API | 750 instance hours a month. Sleeps after 15 minutes idle (first request wakes it in about a minute). Disk is wiped on restart, which is fine because the app is stateless. |
| Supabase Free | Postgres database | 500 MB database, 2 projects. |
| Supabase Free | Storage bucket `campusdrive` | 1 GB storage, 5 GB egress a month. |
| GitHub Free | Public repository | — |

## 5. Scaling to 800 users

**If all 800 students use the app at once:**

- **What fails first:** the Render free instance. It is one small container, and an upload passes through it as a memory buffer of up to 15 MB. A burst of 40+ at the same time would queue or hit memory/CPU limits. Render's free instance also sleeps after 15 minutes idle, so the first request after a quiet period is slow (about a minute).
- **Second limit:** Supabase Free. The database is 500 MB (enough for metadata for many thousands of files; files are not in the database) and Storage is 1 GB with 5 GB egress a month. With 800 tenants, 1 GB of file content fills quickly.
- **Third limit:** Postgres connections. Each API instance opens a small connection pool; many instances would exhaust the free connection limit without a pooler.
- **What does not fail:** tenant isolation and share links. They are database checks per request, and share links do not depend on any server memory. A restart loses no data.

**How elasticity would handle it:**

- **Horizontal scale:** the API is stateless (JWT + Postgres + Storage), so any number of instances can serve any request with no sticky sessions. On a paid plan this is "add more instances behind Render's load balancer"; the same code runs unchanged. On serverless (Vercel serverless functions or Cloud Run) instances scale out per request and back to zero.
- **Offload uploads:** issue short-lived signed upload URLs so the browser writes straight to Supabase Storage; the API then only records metadata. This removes the 15 MB memory buffer per request from the API.
- **Connection pooling:** route SQL through Supabase's connection pooler so many API instances share a small number of Postgres connections.
- **Caching and limiting:** cache `GET /health` and `/api/tenants/{id}/usage` briefly, add a per-user rate limit on uploads and share-link creation, and serve the UI from Vercel's CDN (already done).
- **Storage growth:** indexes on `file_versions(tenant_id)`, `files(tenant_id)` and `shares(token)` keep queries fast at 800 tenants. A paid Supabase plan or an S3-compatible bucket raises the storage and egress limits.

## 6. Setup and API

### 6.1 Prerequisites

- Node.js 20 or newer (tested on Node 24) and npm.
- A free Supabase account with your college email (no card).

### 6.2 Supabase setup (one time)

1. Create a new project on supabase.com (free plan).
2. Open **SQL Editor**, paste the contents of [`server/sql/schema.sql`](server/sql/schema.sql), and run it. It creates all tables, indexes and row level security.
3. Open **Project Settings → API** and copy the **Project URL** and the **`service_role`** key (keep the key secret).
4. The bucket `campusdrive` is created automatically on the first API start (private). You can also create it by hand in **Storage**: name `campusdrive`, **Public: off**.

### 6.3 Run locally

```bash
# Terminal 1: API
cd server
npm install
cp .env.example .env      # then fill ROLL_NO, JWT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
npm run dev               # http://127.0.0.1:4000

# Terminal 2: frontend
cd web
npm install
npm run dev               # http://127.0.0.1:5173 (proxies /api and /s to the API)
```

**Smoke test (no account needed):**

```bash
cd server
npm run smoke
```

The smoke test starts the API with the in-memory demo drivers and checks every must-have feature with the page 1 values: signup, invite join, login, type rejection, versioning and the 3-version limit, deduplication, the 15 MB quota with exact numbers, freeing space on delete, restore, downloads, share link before and after expiry (HTTP 410), tenant isolation, activity log, usage meter, chart history and members.

> **Demo mode:** if `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is missing, the API warns and keeps data in memory. This is only for local use. The deployed app sets both variables and uses Supabase Postgres + Storage (`GET /health` shows `"storage": "supabase"`).

### 6.4 Environment variables

`server/.env.example`:

| Variable | Purpose |
| --- | --- |
| `ROLL_NO` | Your university roll number, returned by `GET /health` |
| `GIT_COMMIT` | Optional commit hash for `/health` (Render provides `RENDER_GIT_COMMIT` itself) |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase `service_role` key (server only, never in the frontend) |
| `SUPABASE_BUCKET` | Storage bucket name (default `campusdrive`) |
| `PORT` | API port (default `4000`; Render sets it) |
| `JWT_SECRET` | Secret for signing login tokens |
| `PUBLIC_BASE_URL` | Public URL of the API, used to build share links |
| `CORS_ORIGINS` | Comma-separated frontend origins allowed to call the API |
| `QUOTA_BYTES`, `SHARE_TTL_MINUTES`, `MAX_VERSIONS` | Optional overrides for the system parameters |

`web/.env.example`:

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | URL of the API, e.g. `https://campusdrive-api.onrender.com`. Empty for the local Vite proxy. |

### 6.5 Deploy (free plan)

- **Render:** New → Web Service (or Blueprint, which reads `render.yaml`) → root directory `server` → build `npm install` → start `npm start` → health check path `/health`. Add the environment variables above (`ROLL_NO`, `JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET`, `PUBLIC_BASE_URL`, `CORS_ORIGINS`).
- **Vercel:** import the repo → root directory `web` → framework Vite → build `npm run build` → output `dist`. Add `VITE_API_URL` with the Render URL. Copy the Vercel URL into the API's `CORS_ORIGINS`.

### 6.6 API endpoints

All `/api/*` endpoints need `Authorization: Bearer <token>` and return JSON. Errors have the shape `{ "error": "message", "code": "CODE", "details": { ... } }`.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | none | Liveness check: `{ roll_no, problem: 3, commit, status, storage, time }` |
| `POST` | `/api/auth/signup` | none | Create a tenant and its owner. Body: `{ name, email, password, tenantName }`. Returns `{ token, user, role, tenant }` |
| `POST` | `/api/auth/join` | none | Join a tenant with an invite code as a member. Body: `{ name, email, password, inviteCode }` |
| `POST` | `/api/auth/login` | none | Log in. Body: `{ email, password }`. Returns `{ token, user, role, tenant }` |
| `GET` | `/api/auth/me` | Bearer | Current user, role and tenant (includes the invite code) |
| `POST` | `/api/files` | Bearer | **Upload a file** as `multipart/form-data` with field `file`. Same name in the same tenant creates a new version. Rejects disallowed types (415), crossing the quota (413, with exact numbers) and empty files (400). Returns `{ created, file, version, deduplicated, removedVersions, usage }` |
| `GET` | `/api/files` | Bearer | **List the tenant's files** (latest version of each) with usage |
| `GET` | `/api/files/{id}` | Bearer | One file with all its versions (`isLatest` flag) |
| `GET` | `/api/files/{id}/download` | Bearer | Download the latest version, or `?version=N` for an old version; `?inline=1` for browser preview |
| `POST` | `/api/files/{id}/share` | Bearer | **Create an expiring share link** (latest version, or body `{ "version": N }`). Returns `{ token, path, url, expiresAt, ttlMinutes }` |
| `POST` | `/api/files/{id}/versions/{version}/restore` | Bearer | Restore an old version: its content becomes the new latest version (vN+1) |
| `DELETE` | `/api/files/{id}` | Bearer | Delete a file and all its versions; space is freed at once |
| `GET` | `/api/tenants/{id}/usage` | Bearer | **Quota meter:** `{ quotaBytes, usedBytes, remainingBytes, usedPercent, fileCount, versionCount }` |
| `GET` | `/api/tenants/{id}/activity` | Bearer | Activity log, newest first (`?limit=100`) |
| `GET` | `/api/tenants/{id}/usage-history` | Bearer | Usage snapshots for the chart, oldest first (`?limit=60`) |
| `GET` | `/api/tenants/{id}/members` | Bearer | Members of the tenant with roles |
| `GET` | `/s/{token}` | none | **Open a share link.** Serves the file until it expires; then returns **HTTP 410** `SHARE_EXPIRED`. Unknown token: 404 |

Tenant isolation: every `/api/files/*` and `/api/tenants/*` route checks the caller's membership. A file ID from another tenant returns **404 FILE_NOT_FOUND**. Another tenant's id in `/api/tenants/{id}/...` returns **403 NOT_YOUR_TENANT**.

**Examples**

```bash
BASE=https://campusdrive-api.onrender.com

# Health
curl $BASE/health

# Signup (returns a token)
curl -X POST $BASE/api/auth/signup -H "Content-Type: application/json" \
  -d '{"name":"Aarav Sharma","email":"aarav@abes.ac.in","password":"secret123","tenantName":"Coding Club"}'

# Upload (same name = new version)
curl -X POST $BASE/api/files -H "Authorization: Bearer $TOKEN" -F "file=@poster.pdf"

# List, share, usage
curl $BASE/api/files -H "Authorization: Bearer $TOKEN"
curl -X POST $BASE/api/files/$FILE_ID/share -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d '{}'
curl $BASE/api/tenants/$TENANT_ID/usage -H "Authorization: Bearer $TOKEN"

# Open a share link (works before expiry, 410 after)
curl -i $BASE/s/$SHARE_TOKEN
```

Typical quota rejection (HTTP 413):

```json
{
  "error": "Upload needs 4.00 MB, but the tenant has only 2.99 MB free of 15.00 MB (used 12.01 MB). Delete a file or an old version to free space.",
  "code": "QUOTA_EXCEEDED",
  "details": {
    "quotaBytes": 15728640,
    "usedBytes": 12595200,
    "remainingBytes": 3133440,
    "fileBytes": 4194304,
    "neededBytes": 4194304
  }
}
```

> **Deployed layout:** the Render service also serves the built React app at `/` (`web/dist` is copied to `server/public`). The same UI can run on Vercel from `web/` with `VITE_API_URL=https://campusdrive-api-b9k3.onrender.com`; `CORS_ORIGINS=*` on the API allows that origin.

## 7. Important links

| Item | Link |
| --- | --- |
| Live demo (frontend) | <https://campusdrive-api-b9k3.onrender.com/> |
| Backend `/health` | <https://campusdrive-api-b9k3.onrender.com/health> |
| GitHub repository | <https://github.com/kashishkatiyar314-ui/campusdrive> |
| Demo video (2 to 3 minutes) | `<UNLISTED YOUTUBE OR DRIVE LINK WITH VIEW ACCESS>` |
| Architecture diagram | `docs/architecture.svg` (upload as PNG or PDF in the form) |
| Cloud services used | Frontend: Vercel (PaaS). Backend: Render (PaaS). Database: Supabase Postgres (PaaS). Storage: Supabase Storage (PaaS). Code: GitHub Free. |
| Test login for evaluators | Owner: `demo@campusdrive.test` / `CampusDrive#2026` (tenant "Coding Club"). The invite code for the member role is shown in the app under Members. |

## 8. Declaration

I declare that this work is my own individual work, done inside the 48 hours, and I can explain every part of the code.

**AI tools used and what for:** Freebuff AI coding assistant — helped write and review the initial code for the backend, frontend, SQL schema and README. I read, ran, tested and understand the whole project.
