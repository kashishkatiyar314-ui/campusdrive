// Local demo storage. Keeps file bytes in memory (never on disk). Used only
// when Supabase is not configured, for local testing of the project.

import { HttpError } from '../errors.js';

export function createMemoryStorage() {
  const objects = new Map(); // path -> { data, contentType }

  return {
    kind: 'memory-demo',
    async ensureReady() {},
    async put(path, buffer, contentType) {
      objects.set(path, { data: Buffer.from(buffer), contentType });
    },
    async get(path) {
      const object = objects.get(path);
      if (!object) throw new HttpError(404, 'OBJECT_MISSING', 'The stored file is not available.');
      return object.data;
    },
    async remove(path) {
      objects.delete(path);
    },
  };
}
