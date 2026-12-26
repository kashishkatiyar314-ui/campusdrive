-- CampusDrive database schema for Supabase Postgres.
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- The backend uses the service_role key only. Row level security is on for every
-- table with no policies, so browser (anon) keys cannot read or write any row.

create extension if not exists "pgcrypto";

-- ---------- users and tenants ----------
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists memberships (
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, user_id)
);

-- ---------- content-addressed blobs (deduplication) ----------
-- One row per unique file content (SHA-256). storage_path is the object key
-- in the private Storage bucket, for example "blobs/<sha256>".
create table if not exists blobs (
  id uuid primary key default gen_random_uuid(),
  sha256 text not null unique,
  size_bytes bigint not null check (size_bytes >= 0),
  storage_path text not null,
  created_at timestamptz not null default now()
);

-- ---------- files and versions ----------
create table if not exists files (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  latest_version integer not null default 0,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists file_versions (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references files(id) on delete cascade,
  tenant_id uuid not null references tenants(id) on delete cascade,
  version integer not null,
  blob_id uuid not null references blobs(id),
  size_bytes bigint not null check (size_bytes >= 0),
  mime text not null,
  uploaded_by uuid references users(id) on delete set null,
  uploader_name text not null default '',
  created_at timestamptz not null default now(),
  unique (file_id, version)
);

create index if not exists file_versions_tenant_idx on file_versions (tenant_id);
create index if not exists file_versions_blob_idx on file_versions (blob_id);
create index if not exists files_tenant_idx on files (tenant_id);

-- ---------- activity log ----------
create table if not exists activity (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  user_name text not null default '',
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists activity_tenant_idx on activity (tenant_id, created_at desc);

-- ---------- usage over time (bonus chart) ----------
create table if not exists usage_snapshots (
  id bigserial primary key,
  tenant_id uuid not null references tenants(id) on delete cascade,
  used_bytes bigint not null check (used_bytes >= 0),
  created_at timestamptz not null default now()
);

create index if not exists usage_snapshots_tenant_idx on usage_snapshots (tenant_id, created_at desc);

-- ---------- expiring share links ----------
create table if not exists shares (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  tenant_id uuid not null references tenants(id) on delete cascade,
  file_id uuid not null references files(id) on delete cascade,
  version_id uuid not null references file_versions(id) on delete cascade,
  created_by uuid references users(id) on delete set null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists shares_token_idx on shares (token);

-- ---------- row level security ----------
-- RLS on, no policies: anon and authenticated keys get nothing.
-- The backend's service_role key bypasses RLS.
alter table users enable row level security;
alter table tenants enable row level security;
alter table memberships enable row level security;
alter table blobs enable row level security;
alter table files enable row level security;
alter table file_versions enable row level security;
alter table activity enable row level security;
alter table usage_snapshots enable row level security;
alter table shares enable row level security;

-- ---------- grants for the backend key ----------
-- The backend connects as service_role (the secret key). RLS still blocks
-- anon and authenticated keys, because those have no policies.
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
