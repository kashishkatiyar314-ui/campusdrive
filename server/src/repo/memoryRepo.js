// Local demo repository. It keeps all data in memory so the project can run
// and be tested without a Supabase account. Data is lost on restart, so the
// deployed app must use supabaseRepo.js (set SUPABASE_URL and the service key).

import crypto from 'node:crypto';

const uid = () => crypto.randomUUID();
const iso = () => new Date().toISOString();

export function createMemoryRepo() {
  const users = new Map();
  const userIdByEmail = new Map();
  const tenants = new Map();
  const memberships = new Map(); // key: `${tenantId}:${userId}`
  const files = new Map();
  const versions = new Map();
  const blobs = new Map();
  const activity = [];
  const snapshots = [];
  const shares = new Map();
  let activitySeq = 0;
  let snapshotSeq = 0;

  const copy = (row) => (row ? { ...row } : null);

  return {
    // ----- users -----
    async findUserByEmail(email) {
      const id = userIdByEmail.get(String(email).toLowerCase());
      return id ? copy(users.get(id)) : null;
    },
    async getUserById(id) {
      return copy(users.get(id));
    },
    async createUser({ name, email, passwordHash }) {
      const user = {
        id: uid(),
        name,
        email: String(email).toLowerCase(),
        passwordHash,
        createdAt: iso(),
      };
      users.set(user.id, user);
      userIdByEmail.set(user.email, user.id);
      return copy(user);
    },

    // ----- tenants and memberships -----
    async createTenant({ name, inviteCode }) {
      const tenant = { id: uid(), name, inviteCode, createdAt: iso() };
      tenants.set(tenant.id, tenant);
      return copy(tenant);
    },
    async getTenant(id) {
      return copy(tenants.get(id));
    },
    async getTenantByInvite(code) {
      for (const tenant of tenants.values()) {
        if (tenant.inviteCode === code) return copy(tenant);
      }
      return null;
    },
    async addMembership({ tenantId, userId, role }) {
      const membership = { tenantId, userId, role, createdAt: iso() };
      memberships.set(`${tenantId}:${userId}`, membership);
      return copy(membership);
    },
    async getMembership(tenantId, userId) {
      return copy(memberships.get(`${tenantId}:${userId}`));
    },
    async getMembershipByUser(userId) {
      const membership = [...memberships.values()].find((m) => m.userId === userId);
      if (!membership) return null;
      const tenant = tenants.get(membership.tenantId);
      return {
        ...membership,
        tenant: {
          id: tenant.id,
          name: tenant.name,
          inviteCode: tenant.inviteCode,
          createdAt: tenant.createdAt,
        },
      };
    },
    async listMembers(tenantId) {
      return [...memberships.values()]
        .filter((m) => m.tenantId === tenantId)
        .map((m) => {
          const user = users.get(m.userId);
          return {
            name: user?.name || '',
            email: user?.email || '',
            role: m.role,
            joinedAt: m.createdAt,
          };
        });
    },

    // ----- files and versions -----
    async getFileByName(tenantId, name) {
      for (const file of files.values()) {
        if (file.tenantId === tenantId && file.name === name) return copy(file);
      }
      return null;
    },
    async getFile(id) {
      return copy(files.get(id));
    },
    async createFile({ tenantId, name, createdBy }) {
      const file = {
        id: uid(),
        tenantId,
        name,
        latestVersion: 0,
        createdBy,
        createdAt: iso(),
      };
      files.set(file.id, file);
      return copy(file);
    },
    async listFiles(tenantId) {
      return [...files.values()].filter((f) => f.tenantId === tenantId).map(copy);
    },
    async listVersions(fileId) {
      return [...versions.values()]
        .filter((v) => v.fileId === fileId)
        .sort((a, b) => b.version - a.version)
        .map(copy);
    },
    async listVersionsByTenant(tenantId) {
      return [...versions.values()].filter((v) => v.tenantId === tenantId).map(copy);
    },
    async getVersion(fileId, version) {
      for (const v of versions.values()) {
        if (v.fileId === fileId && v.version === version) return copy(v);
      }
      return null;
    },
    async getVersionById(id) {
      return copy(versions.get(id));
    },
    async addVersion(input) {
      const version = { id: uid(), createdAt: iso(), ...input };
      versions.set(version.id, version);
      return copy(version);
    },
    async deleteVersion(id) {
      versions.delete(id);
    },
    async setLatestVersion(fileId, version) {
      const file = files.get(fileId);
      if (file) file.latestVersion = version;
    },
    async deleteFile(id) {
      for (const [versionId, v] of versions) {
        if (v.fileId === id) versions.delete(versionId);
      }
      files.delete(id);
    },

    // ----- content-addressed blobs (deduplication) -----
    async getBlobById(id) {
      return copy(blobs.get(id));
    },
    async getBlobByHash(sha256) {
      for (const blob of blobs.values()) {
        if (blob.sha256 === sha256) return copy(blob);
      }
      return null;
    },
    async createBlob({ sha256, sizeBytes, storagePath }) {
      for (const blob of blobs.values()) {
        if (blob.sha256 === sha256) return copy(blob);
      }
      const blob = { id: uid(), sha256, sizeBytes, storagePath, createdAt: iso() };
      blobs.set(blob.id, blob);
      return copy(blob);
    },
    async deleteBlob(id) {
      blobs.delete(id);
    },
    async countBlobRefs(blobId) {
      let count = 0;
      for (const v of versions.values()) if (v.blobId === blobId) count += 1;
      return count;
    },
    async tenantHasBlob(tenantId, blobId) {
      for (const v of versions.values()) {
        if (v.tenantId === tenantId && v.blobId === blobId) return true;
      }
      return false;
    },
    // Quota: every stored version counts. Identical content is counted once.
    async tenantUsedBytes(tenantId) {
      const seen = new Set();
      let total = 0;
      for (const v of versions.values()) {
        if (v.tenantId !== tenantId || seen.has(v.blobId)) continue;
        const blob = blobs.get(v.blobId);
        if (!blob) continue;
        seen.add(v.blobId);
        total += blob.sizeBytes;
      }
      return total;
    },

    // ----- activity log and usage snapshots -----
    async logActivity({ tenantId, userId, userName, action, detail }) {
      activity.push({
        id: ++activitySeq,
        tenantId,
        userId: userId || null,
        userName,
        action,
        detail,
        createdAt: iso(),
      });
    },
    async listActivity(tenantId, limit = 100) {
      return activity
        .filter((a) => a.tenantId === tenantId)
        .sort((a, b) => b.id - a.id)
        .slice(0, limit)
        .map((a) => ({ ...a }));
    },
    async addUsageSnapshot(tenantId, usedBytes) {
      snapshots.push({ id: ++snapshotSeq, tenantId, usedBytes, createdAt: iso() });
    },
    async listUsageSnapshots(tenantId, limit = 60) {
      return snapshots
        .filter((s) => s.tenantId === tenantId)
        .sort((a, b) => a.id - b.id)
        .slice(-limit)
        .map((s) => ({ usedBytes: s.usedBytes, createdAt: s.createdAt }));
    },

    // ----- expiring share links -----
    async createShare({ token, tenantId, fileId, versionId, createdBy, expiresAt }) {
      const share = {
        token,
        tenantId,
        fileId,
        versionId,
        createdBy,
        expiresAt,
        createdAt: iso(),
      };
      shares.set(token, share);
      return copy(share);
    },
    async getShareByToken(token) {
      const share = shares.get(token);
      if (!share) return null;
      const file = files.get(share.fileId);
      const version = versions.get(share.versionId);
      if (!file || !version) return null;
      return {
        ...share,
        fileName: file.name,
        version: version.version,
        mime: version.mime,
        sizeBytes: version.sizeBytes,
        blobId: version.blobId,
      };
    },
  };
}
