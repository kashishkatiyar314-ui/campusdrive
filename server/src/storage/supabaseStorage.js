// Object storage: Supabase Storage, private bucket.
// The bucket is never public. The backend reads the bytes with the service_role
// key and sends them to the browser, so every download passes the tenant check.

import { HttpError } from '../errors.js';

export function createSupabaseStorage(sb, bucket) {
  return {
    kind: 'supabase',
    // Create the bucket on first start if it does not exist yet.
    async ensureReady() {
      const { error } = await sb.storage.getBucket(bucket);
      if (!error) return;
      const created = await sb.storage.createBucket(bucket, { public: false });
      if (created.error && !/already exists|duplicate/i.test(created.error.message)) {
        throw new Error(created.error.message);
      }
    },
    async put(path, buffer, contentType) {
      const { error } = await sb.storage.from(bucket).upload(path, buffer, {
        contentType,
        upsert: true, // paths are content hashes, so the same bytes are stored once
      });
      if (error) {
        throw new HttpError(502, 'STORAGE_ERROR', `Object storage error while saving the file: ${error.message}`);
      }
    },
    async get(path) {
      const { data, error } = await sb.storage.from(bucket).download(path);
      if (error || !data) {
        throw new HttpError(404, 'OBJECT_MISSING', 'The stored file is not available in object storage.');
      }
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(path) {
      const { error } = await sb.storage.from(bucket).remove([path]);
      if (error) {
        throw new HttpError(502, 'STORAGE_ERROR', `Object storage error while deleting the file: ${error.message}`);
      }
    },
  };
}
