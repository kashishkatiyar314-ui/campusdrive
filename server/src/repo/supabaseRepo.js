// Supabase Postgres repository. All statements use the service_role key on the
// server only. Every table has row level security enabled with no policies, so
// anon and logged-in browser keys cannot read or write any row.

import { HttpError } from '../errors.js';

function fail(what, error) {
  throw new HttpError(502, 'DATABASE_ERROR', `Database error while trying to ${what}: ${error.message}`);
}

const mapUser = (r) =>
  r && { id: r.id, name: r.name, email: r.email, passwordHash: r.password_hash, createdAt: r.created_at };

const mapTenant = (r) =>
  r && { id: r.id, name: r.name, inviteCode: r.invite_code, createdAt: r.created_at };

const mapFile = (r) =>
  r && {
    id: r.id,
    tenantId: r.tenant_id,
    name: r.name,
    latestVersion: r.latest_version,
    createdBy: r.created_by,
    createdAt: r.created_at,
  };

const mapVersion = (r) =>
  r && {
    id: r.id,
    fileId: r.file_id,
    tenantId: r.tenant_id,
    version: r.version,
    blobId: r.blob_id,
    sizeBytes: r.size_bytes,
    mime: r.mime,
    uploadedBy: r.uploaded_by,
    uploaderName: r.uploader_name,
    createdAt: r.created_at,
  };

const mapBlob = (r) =>
  r && { id: r.id, sha256: r.sha256, sizeBytes: r.size_bytes, storagePath: r.storage_path, createdAt: r.created_at };

export function createSupabaseRepo(sb) {
  return {
    // ----- users -----
    async findUserByEmail(email) {
      const { data, error } = await sb.from('users').select('*').eq('email', email.toLowerCase()).maybeSingle();
      if (error) fail('read the user', error);
      return mapUser(data);
    },
    async getUserById(id) {
      const { data, error } = await sb.from('users').select('*').eq('id', id).maybeSingle();
      if (error) fail('read the user', error);
      return mapUser(data);
    },
    async createUser({ name, email, passwordHash }) {
      const { data, error } = await sb
        .from('users')
        .insert({ name, email: email.toLowerCase(), password_hash: passwordHash })
        .select()
        .single();
      if (error) {
        if (error.code === '23505') {
          throw new HttpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
        }
        fail('create the user', error);
      }
      return mapUser(data);
    },

    // ----- tenants and memberships -----
    async createTenant({ name, inviteCode }) {
      const { data, error } = await sb.from('tenants').insert({ name, invite_code: inviteCode }).select().single();
      if (error) {
        if (error.code === '23505') {
          throw new HttpError(409, 'CODE_TAKEN', 'Invite code collision. Try again.');
        }
        fail('create the tenant', error);
      }
      return mapTenant(data);
    },
    async getTenant(id) {
      const { data, error } = await sb.from('tenants').select('*').eq('id', id).maybeSingle();
      if (error) fail('read the tenant', error);
      return mapTenant(data);
    },
    async getTenantByInvite(code) {
      const { data, error } = await sb.from('tenants').select('*').eq('invite_code', code).maybeSingle();
      if (error) fail('read the tenant', error);
      return mapTenant(data);
    },
    async addMembership({ tenantId, userId, role }) {
      const { data, error } = await sb
        .from('memberships')
        .insert({ tenant_id: tenantId, user_id: userId, role })
        .select()
        .single();
      if (error) fail('add the member', error);
      return { tenantId: data.tenant_id, userId: data.user_id, role: data.role, createdAt: data.created_at };
    },
    async getMembership(tenantId, userId) {
      const { data, error } = await sb
        .from('memberships')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('user_id', userId)
        .maybeSingle();
      if (error) fail('read the membership', error);
      if (!data) return null;
      return { tenantId: data.tenant_id, userId: data.user_id, role: data.role, createdAt: data.created_at };
    },
    async getMembershipByUser(userId) {
      const { data, error } = await sb
        .from('memberships')
        .select('tenant_id, user_id, role, created_at, tenants(id, name, invite_code, created_at)')
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle();
      if (error) fail('read the membership', error);
      if (!data) return null;
      const t = data.tenants;
      return {
        tenantId: data.tenant_id,
        userId: data.user_id,
        role: data.role,
        createdAt: data.created_at,
        tenant: { id: t.id, name: t.name, inviteCode: t.invite_code, createdAt: t.created_at },
      };
    },
    async listMembers(tenantId) {
      const { data, error } = await sb
        .from('memberships')
        .select('role, created_at, users(name, email)')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: true });
      if (error) fail('read the members', error);
      return data.map((row) => ({
        name: row.users?.name || '',
        email: row.users?.email || '',
        role: row.role,
        joinedAt: row.created_at,
      }));
    },

    // ----- files and versions -----
    async getFileByName(tenantId, name) {
      const { data, error } = await sb
        .from('files')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('name', name)
        .maybeSingle();
      if (error) fail('read the file', error);
      return mapFile(data);
    },
    async getFile(id) {
      const { data, error } = await sb.from('files').select('*').eq('id', id).maybeSingle();
      if (error) fail('read the file', error);
      return mapFile(data);
    },
    async createFile({ tenantId, name, createdBy }) {
      const { data, error } = await sb
        .from('files')
        .insert({ tenant_id: tenantId, name, latest_version: 0, created_by: createdBy })
        .select()
        .single();
      if (error) {
        if (error.code === '23505') {
          throw new HttpError(409, 'NAME_CONFLICT', 'A file with this name was just created. Upload again.');
        }
        fail('create the file', error);
      }
      return mapFile(data);
    },
    async listFiles(tenantId) {
      const { data, error } = await sb
        .from('files')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: true });
      if (error) fail('list the files', error);
      return data.map(mapFile);
    },
    async listVersions(fileId) {
      const { data, error } = await sb
        .from('file_versions')
        .select('*')
        .eq('file_id', fileId)
        .order('version', { ascending: false });
      if (error) fail('list the versions', error);
      return data.map(mapVersion);
    },
    async listVersionsByTenant(tenantId) {
      const { data, error } = await sb.from('file_versions').select('*').eq('tenant_id', tenantId);
      if (error) fail('list the versions', error);
      return data.map(mapVersion);
    },
    async getVersion(fileId, version) {
      const { data, error } = await sb
        .from('file_versions')
        .select('*')
        .eq('file_id', fileId)
        .eq('version', version)
        .maybeSingle();
      if (error) fail('read the version', error);
      return mapVersion(data);
    },
    async getVersionById(id) {
      const { data, error } = await sb.from('file_versions').select('*').eq('id', id).maybeSingle();
      if (error) fail('read the version', error);
      return mapVersion(data);
    },
    async addVersion(input) {
      const { data, error } = await sb
        .from('file_versions')
        .insert({
          file_id: input.fileId,
          tenant_id: input.tenantId,
          version: input.version,
          blob_id: input.blobId,
          size_bytes: input.sizeBytes,
          mime: input.mime,
          uploaded_by: input.uploadedBy,
          uploader_name: input.uploaderName,
        })
        .select()
        .single();
      if (error) fail('save the version', error);
      return mapVersion(data);
    },
    async deleteVersion(id) {
      const { error } = await sb.from('file_versions').delete().eq('id', id);
      if (error) fail('delete the version', error);
    },
    async setLatestVersion(fileId, version) {
      const { error } = await sb.from('files').update({ latest_version: version }).eq('id', fileId);
      if (error) fail('update the file', error);
    },
    async deleteFile(id) {
      const { error: versionError } = await sb.from('file_versions').delete().eq('file_id', id);
      if (versionError) fail('delete the versions', versionError);
      const { error } = await sb.from('files').delete().eq('id', id);
      if (error) fail('delete the file', error);
    },

    // ----- content-addressed blobs (deduplication) -----
    async getBlobById(id) {
      const { data, error } = await sb.from('blobs').select('*').eq('id', id).maybeSingle();
      if (error) fail('read the stored blob', error);
      return mapBlob(data);
    },
    async getBlobByHash(sha256) {
      const { data, error } = await sb.from('blobs').select('*').eq('sha256', sha256).maybeSingle();
      if (error) fail('read the stored blob', error);
      return mapBlob(data);
    },
    async createBlob({ sha256, sizeBytes, storagePath }) {
      const { data, error } = await sb
        .from('blobs')
        .insert({ sha256, size_bytes: sizeBytes, storage_path: storagePath })
        .select()
        .single();
      if (error) {
        // Another upload stored the same content first. Use that row.
        if (error.code === '23505') return this.getBlobByHash(sha256);
        fail('save the blob record', error);
      }
      return mapBlob(data);
    },
    async deleteBlob(id) {
      const { error } = await sb.from('blobs').delete().eq('id', id);
      if (error) fail('delete the blob record', error);
    },
    async countBlobRefs(blobId) {
      const { count, error } = await sb
        .from('file_versions')
        .select('id', { count: 'exact', head: true })
        .eq('blob_id', blobId);
      if (error) fail('count blob references', error);
      return count || 0;
    },
    async tenantHasBlob(tenantId, blobId) {
      const { count, error } = await sb
        .from('file_versions')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('blob_id', blobId);
      if (error) fail('check the tenant blobs', error);
      return (count || 0) > 0;
    },
    // Quota: every stored version counts. Identical content is counted once.
    async tenantUsedBytes(tenantId) {
      const { data, error } = await sb
        .from('file_versions')
        .select('blob_id, blobs(size_bytes)')
        .eq('tenant_id', tenantId);
      if (error) fail('calculate usage', error);
      const seen = new Map();
      for (const row of data) {
        if (seen.has(row.blob_id)) continue;
        seen.set(row.blob_id, row.blobs?.size_bytes ?? 0);
      }
      let total = 0;
      for (const size of seen.values()) total += size;
      return total;
    },

    // ----- activity log and usage snapshots -----
    async logActivity({ tenantId, userId, userName, action, detail }) {
      const { error } = await sb.from('activity').insert({
        tenant_id: tenantId,
        user_id: userId || null,
        user_name: userName,
        action,
        detail,
      });
      if (error) fail('write the activity log', error);
    },
    async listActivity(tenantId, limit = 100) {
      const { data, error } = await sb
        .from('activity')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit);
      if (error) fail('read the activity log', error);
      return data.map((row) => ({
        id: row.id,
        action: row.action,
        detail: row.detail,
        userId: row.user_id,
        userName: row.user_name,
        createdAt: row.created_at,
      }));
    },
    async addUsageSnapshot(tenantId, usedBytes) {
      const { error } = await sb.from('usage_snapshots').insert({ tenant_id: tenantId, used_bytes: usedBytes });
      if (error) fail('save the usage snapshot', error);
    },
    async listUsageSnapshots(tenantId, limit = 60) {
      const { data, error } = await sb
        .from('usage_snapshots')
        .select('used_bytes, created_at')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) fail('read the usage history', error);
      return data.reverse().map((row) => ({ usedBytes: row.used_bytes, createdAt: row.created_at }));
    },

    // ----- expiring share links -----
    async createShare({ token, tenantId, fileId, versionId, createdBy, expiresAt }) {
      const { data, error } = await sb
        .from('shares')
        .insert({
          token,
          tenant_id: tenantId,
          file_id: fileId,
          version_id: versionId,
          created_by: createdBy,
          expires_at: expiresAt,
        })
        .select()
        .single();
      if (error) fail('create the share link', error);
      return {
        token: data.token,
        tenantId: data.tenant_id,
        fileId: data.file_id,
        versionId: data.version_id,
        createdBy: data.created_by,
        expiresAt: data.expires_at,
        createdAt: data.created_at,
      };
    },
    async getShareByToken(token) {
      const { data, error } = await sb
        .from('shares')
        .select('*, files(name), file_versions(version, mime, size_bytes, blob_id)')
        .eq('token', token)
        .maybeSingle();
      if (error) fail('read the share link', error);
      if (!data) return null;
      return {
        token: data.token,
        tenantId: data.tenant_id,
        fileId: data.file_id,
        versionId: data.version_id,
        createdBy: data.created_by,
        expiresAt: data.expires_at,
        createdAt: data.created_at,
        fileName: data.files?.name,
        version: data.file_versions?.version,
        mime: data.file_versions?.mime,
        sizeBytes: data.file_versions?.size_bytes,
        blobId: data.file_versions?.blob_id,
      };
    },
  };
}
