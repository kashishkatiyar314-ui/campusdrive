// Vault: the core logic of CampusDrive.
// Upload, versions, quota, deduplication, share links and the activity log.
// Every function works for one tenant only. The caller passes the membership of
// the logged-in user, and every file lookup checks the tenant of that membership.

import crypto from 'node:crypto';
import { HttpError } from './errors.js';
import { fmtBytes, isUuid } from './util.js';

// Check the first bytes of the file, so a renamed .exe cannot pass as a .pdf.
function sniffType(buffer) {
  if (!buffer || buffer.length < 4) return null;
  const head = buffer.subarray(0, 8);
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a
  ) return 'png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return 'zip'; // docx
  return null;
}

function extensionOf(name) {
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  if (!match) return '';
  const ext = match[1].toLowerCase();
  return ext === 'jpeg' ? 'jpg' : ext;
}

function cleanName(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  let name = raw;
  // Some browsers send multipart filenames as latin1. Repair that when possible.
  const repaired = Buffer.from(raw, 'latin1').toString('utf8');
  if (!repaired.includes('\uFFFD')) name = repaired;
  name = name.split(/[\\/]/).pop() || '';
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (name === '.' || name === '..') return '';
  if (name.length > 120) {
    const ext = extensionOf(name);
    name = ext
      ? `${name.slice(0, 120 - ext.length - 1)}.${ext}`
      : name.slice(0, 120);
  }
  return name;
}

export function createVault({ repo, storage, config }) {
  const { quotaBytes, maxVersions, allowedTypes, mimeByExt } = config;

  // ----- activity log -----
  async function logActivity({ tenantId, user, action, detail }) {
    await repo.logActivity({
      tenantId,
      userId: user?.id || null,
      userName: user?.name || 'Share link',
      action,
      detail,
    });
  }

  // ----- quota meter -----
  async function buildUsage(tenantId) {
    const [usedBytes, files, versions] = await Promise.all([
      repo.tenantUsedBytes(tenantId),
      repo.listFiles(tenantId),
      repo.listVersionsByTenant(tenantId),
    ]);
    return {
      tenantId,
      quotaBytes,
      usedBytes,
      remainingBytes: Math.max(0, quotaBytes - usedBytes),
      usedPercent: Math.round((usedBytes / quotaBytes) * 1000) / 10,
      fileCount: files.length,
      versionCount: versions.length,
    };
  }

  async function saveSnapshot(tenantId) {
    const usedBytes = await repo.tenantUsedBytes(tenantId);
    await repo.addUsageSnapshot(tenantId, usedBytes);
  }

  // ----- blob clean-up -----
  // A blob is deleted from object storage only when no version anywhere uses it.
  async function removeBlobIfUnused(blobId) {
    if ((await repo.countBlobRefs(blobId)) > 0) return;
    const blob = await repo.getBlobById(blobId);
    if (!blob) return;
    await storage.remove(blob.storagePath);
    await repo.deleteBlob(blobId);
  }

  // Keep only the latest `maxVersions` versions of a file.
  async function trimVersions(fileId) {
    const versions = await repo.listVersions(fileId); // newest first
    const removed = [];
    for (const old of versions.slice(maxVersions)) {
      await repo.deleteVersion(old.id);
      removed.push(old.version);
      await removeBlobIfUnused(old.blobId);
    }
    return removed;
  }

  // ----- tenant isolation -----
  async function getOwnedFile(membership, fileId) {
    if (!isUuid(fileId)) throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    const file = await repo.getFile(fileId);
    // A file of another tenant looks exactly the same as a file that does not exist.
    if (!file || file.tenantId !== membership.tenantId) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    }
    return file;
  }

  // ----- error for a single file larger than the whole quota -----
  async function tooLargeError(membership) {
    const used = await repo.tenantUsedBytes(membership.tenantId);
    const remaining = Math.max(0, quotaBytes - used);
    return new HttpError(
      413,
      'QUOTA_EXCEEDED',
      `This file is larger than the ${fmtBytes(quotaBytes)} tenant quota. The tenant has ${fmtBytes(remaining)} free now (used ${fmtBytes(used)} of ${fmtBytes(quotaBytes)}). Delete a file or an old version to free space.`,
      { quotaBytes, usedBytes: used, remainingBytes: remaining },
    );
  }

  // ----- upload (new file or new version of an existing name) -----
  async function upload({ membership, user, file }) {
    const tenantId = membership.tenantId;
    if (!file || !file.buffer) {
      throw new HttpError(400, 'NO_FILE', 'Choose a file to upload. Send it in a multipart form field named "file".');
    }

    const name = cleanName(file.originalname);
    if (!name) throw new HttpError(400, 'BAD_NAME', 'The file name is empty. Rename the file and try again.');

    const ext = extensionOf(name);
    if (!allowedTypes.includes(ext)) {
      throw new HttpError(
        415,
        'FILE_TYPE_NOT_ALLOWED',
        `The file type ".${ext || 'none'}" is not allowed. Allowed types are PDF, PNG, JPG and DOCX.`,
      );
    }
    const expectedSniff = ext === 'docx' ? 'zip' : ext;
    if (sniffType(file.buffer) !== expectedSniff) {
      throw new HttpError(
        415,
        'FILE_TYPE_NOT_ALLOWED',
        `The content of "${name}" does not match its ".${ext}" extension. Allowed types are PDF, PNG, JPG and DOCX (with real PDF, PNG, JPG or DOCX content).`,
      );
    }
    if (file.buffer.length === 0) throw new HttpError(400, 'EMPTY_FILE', 'The file is empty.');

    const sizeBytes = file.buffer.length;
    const mime = mimeByExt[ext];

    // Deduplication: the storage path is the SHA-256 hash of the content.
    // Identical content is stored once and counted once per tenant.
    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
    let blob = await repo.getBlobByHash(sha256);
    const contentAlreadyCounted = blob ? await repo.tenantHasBlob(tenantId, blob.id) : false;
    const neededBytes = contentAlreadyCounted ? 0 : sizeBytes;

    // Quota check before anything is written.
    const usedBytes = await repo.tenantUsedBytes(tenantId);
    const remainingBytes = Math.max(0, quotaBytes - usedBytes);
    if (usedBytes + neededBytes > quotaBytes) {
      throw new HttpError(
        413,
        'QUOTA_EXCEEDED',
        `Upload needs ${fmtBytes(neededBytes)}, but the tenant has only ${fmtBytes(remainingBytes)} free of ${fmtBytes(quotaBytes)} (used ${fmtBytes(usedBytes)}). Delete a file or an old version to free space.`,
        { quotaBytes, usedBytes, remainingBytes, fileBytes: sizeBytes, neededBytes },
      );
    }

    // Store the bytes in object storage (address by content hash).
    if (!blob) {
      const storagePath = `blobs/${sha256}`;
      await storage.put(storagePath, file.buffer, mime);
      blob = await repo.createBlob({ sha256, sizeBytes, storagePath });
    }

    // Create the file row, or add a new version to the existing name.
    let existing = await repo.getFileByName(tenantId, name);
    let created = false;
    if (!existing) {
      existing = await repo.createFile({ tenantId, name, createdBy: user.id });
      created = true;
    }
    const nextVersion = existing.latestVersion + 1;
    const version = await repo.addVersion({
      fileId: existing.id,
      tenantId,
      version: nextVersion,
      blobId: blob.id,
      sizeBytes,
      mime,
      uploadedBy: user.id,
      uploaderName: user.name,
    });
    await repo.setLatestVersion(existing.id, nextVersion);

    // Keep only the latest 3 versions.
    const removedVersions = await trimVersions(existing.id);

    await saveSnapshot(tenantId);
    await logActivity({
      tenantId,
      user,
      action: 'upload',
      detail: `${created ? 'Uploaded' : `New version v${nextVersion} of`} "${name}" (${fmtBytes(sizeBytes)})` +
        (removedVersions.length ? `, removed old v${removedVersions.join(', v')}` : '') +
        (contentAlreadyCounted ? ', identical content already stored (no extra quota used)' : ''),
    });

    return {
      created,
      file: { ...existing, latestVersion: nextVersion },
      version,
      deduplicated: contentAlreadyCounted,
      removedVersions,
      usage: await buildUsage(tenantId),
    };
  }

  // ----- list files of the tenant -----
  async function listFiles(membership) {
    const tenantId = membership.tenantId;
    const [files, versions, usage] = await Promise.all([
      repo.listFiles(tenantId),
      repo.listVersionsByTenant(tenantId),
      buildUsage(tenantId),
    ]);
    const byFile = new Map();
    for (const v of versions) {
      if (!byFile.has(v.fileId)) byFile.set(v.fileId, []);
      byFile.get(v.fileId).push(v);
    }
    const list = files.map((file) => {
      const fileVersions = byFile.get(file.id) || [];
      const latest = fileVersions.find((v) => v.version === file.latestVersion) || fileVersions[0];
      return {
        id: file.id,
        name: file.name,
        latestVersion: file.latestVersion,
        mime: latest?.mime || '',
        sizeBytes: latest?.sizeBytes || 0,
        versionCount: fileVersions.length,
        uploaderName: latest?.uploaderName || '',
        updatedAt: latest?.createdAt || file.createdAt,
        createdAt: file.createdAt,
      };
    });
    list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    return { files: list, usage };
  }

  // ----- one file with all its versions -----
  async function getFileDetails(membership, fileId) {
    const file = await getOwnedFile(membership, fileId);
    const versions = await repo.listVersions(file.id); // newest first
    const latest = versions.find((v) => v.version === file.latestVersion) || versions[0];
    return {
      file: {
        id: file.id,
        name: file.name,
        latestVersion: file.latestVersion,
        mime: latest?.mime || '',
        sizeBytes: latest?.sizeBytes || 0,
        versionCount: versions.length,
        createdAt: file.createdAt,
        updatedAt: latest?.createdAt || file.createdAt,
      },
      versions: versions.map((v) => ({
        id: v.id,
        version: v.version,
        sizeBytes: v.sizeBytes,
        mime: v.mime,
        uploaderName: v.uploaderName,
        createdAt: v.createdAt,
        isLatest: v.version === file.latestVersion,
      })),
      usage: await buildUsage(membership.tenantId),
    };
  }

  // ----- download (latest or a chosen version) -----
  async function download({ membership, user, fileId, version = null, inline = false }) {
    const file = await getOwnedFile(membership, fileId);
    const wanted = version ?? file.latestVersion;
    const record = await repo.getVersion(file.id, wanted);
    if (!record) {
      throw new HttpError(404, 'VERSION_NOT_FOUND', `Version v${wanted} of "${file.name}" does not exist.`);
    }
    const blob = await repo.getBlobById(record.blobId);
    if (!blob) throw new HttpError(404, 'OBJECT_MISSING', 'The stored file is not available.');
    const data = await storage.get(blob.storagePath);

    await logActivity({
      tenantId: membership.tenantId,
      user,
      action: 'download',
      detail: `${inline ? 'Previewed' : 'Downloaded'} "${file.name}" v${record.version} (${fmtBytes(record.sizeBytes)})`,
    });

    return { data, mime: record.mime, filename: file.name, version: record.version, inline };
  }

  // ----- expiring share link -----
  async function createShare({ membership, user, fileId, version = null }) {
    const file = await getOwnedFile(membership, fileId);
    const wanted = version ?? file.latestVersion;
    const record = await repo.getVersion(file.id, wanted);
    if (!record) {
      throw new HttpError(404, 'VERSION_NOT_FOUND', `Version v${wanted} of "${file.name}" does not exist.`);
    }
    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + config.shareTtlMinutes * 60 * 1000).toISOString();
    await repo.createShare({
      token,
      tenantId: membership.tenantId,
      fileId: file.id,
      versionId: record.id,
      createdBy: user.id,
      expiresAt,
    });
    await logActivity({
      tenantId: membership.tenantId,
      user,
      action: 'share',
      detail: `Shared "${file.name}" v${record.version} with a link that expires ${expiresAt}`,
    });
    return {
      token,
      expiresAt,
      ttlMinutes: config.shareTtlMinutes,
      file: { id: file.id, name: file.name },
      version: record.version,
      mime: record.mime,
      sizeBytes: record.sizeBytes,
    };
  }

  // Anyone with the link can download it until it expires. After that: HTTP 410.
  async function openShare(token) {
    if (typeof token !== 'string' || token.length < 10 || token.length > 200) {
      throw new HttpError(404, 'SHARE_NOT_FOUND', 'This share link is not valid.');
    }
    const share = await repo.getShareByToken(token);
    if (!share) throw new HttpError(404, 'SHARE_NOT_FOUND', 'This share link is not valid.');
    if (Date.parse(share.expiresAt) <= Date.now()) {
      throw new HttpError(
        410,
        'SHARE_EXPIRED',
        `This share link expired on ${new Date(share.expiresAt).toUTCString()}. Ask a member of the tenant to create a new link.`,
        { expiresAt: share.expiresAt },
      );
    }
    const blob = await repo.getBlobById(share.blobId);
    if (!blob) throw new HttpError(404, 'OBJECT_MISSING', 'The stored file is not available.');
    const data = await storage.get(blob.storagePath);

    await logActivity({
      tenantId: share.tenantId,
      user: null, // visitor with the link, not a logged-in member
      action: 'download',
      detail: `Downloaded "${share.fileName}" v${share.version} through a share link`,
    });

    return { data, mime: share.mime, filename: share.fileName, inline: true, version: share.version };
  }

  // ----- restore an old version -----
  // The content of the old version becomes a new latest version (vN+1).
  async function restore({ membership, user, fileId, version }) {
    const tenantId = membership.tenantId;
    const file = await getOwnedFile(membership, fileId);
    const target = await repo.getVersion(file.id, version);
    if (!target) {
      throw new HttpError(404, 'VERSION_NOT_FOUND', `Version v${version} of "${file.name}" does not exist.`);
    }
    const nextVersion = file.latestVersion + 1;
    const newVersion = await repo.addVersion({
      fileId: file.id,
      tenantId,
      version: nextVersion,
      blobId: target.blobId,
      sizeBytes: target.sizeBytes,
      mime: target.mime,
      uploadedBy: user.id,
      uploaderName: user.name,
    });
    await repo.setLatestVersion(file.id, nextVersion);
    const removedVersions = await trimVersions(file.id);

    await saveSnapshot(tenantId);
    await logActivity({
      tenantId,
      user,
      action: 'restore',
      detail: `Restored "${file.name}" from v${version} as the new v${nextVersion}` +
        (removedVersions.length ? `, removed old v${removedVersions.join(', v')}` : ''),
    });

    return {
      file: { ...file, latestVersion: nextVersion },
      version: newVersion,
      restoredFrom: version,
      removedVersions,
      usage: await buildUsage(tenantId),
    };
  }

  // ----- delete a file with all its versions -----
  async function remove({ membership, user, fileId }) {
    const tenantId = membership.tenantId;
    const file = await getOwnedFile(membership, fileId);
    const before = await repo.tenantUsedBytes(tenantId);
    const versions = await repo.listVersions(file.id);
    await repo.deleteFile(file.id);
    for (const v of versions) {
      await removeBlobIfUnused(v.blobId);
    }
    const after = await repo.tenantUsedBytes(tenantId);
    const freedBytes = Math.max(0, before - after);

    await saveSnapshot(tenantId);
    await logActivity({
      tenantId,
      user,
      action: 'delete',
      detail: `Deleted "${file.name}" with ${versions.length} version${versions.length === 1 ? '' : 's'} (${fmtBytes(freedBytes)} freed)`,
    });

    return { deleted: true, freedBytes, usage: await buildUsage(tenantId) };
  }

  return {
    buildUsage,
    logActivity,
    tooLargeError,
    upload,
    listFiles,
    getFileDetails,
    download,
    createShare,
    openShare,
    restore,
    remove,
  };
}
