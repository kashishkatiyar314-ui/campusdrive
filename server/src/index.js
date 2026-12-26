// Entry point. Picks the drivers and starts the HTTP server.
//   SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set  -> Supabase Postgres + Storage (real deployment)
//   not set                                       -> in-memory demo drivers (local use only)

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { config, storageMode } from './config.js';
import { createApp } from './app.js';
import { createMemoryRepo } from './repo/memoryRepo.js';
import { createSupabaseRepo } from './repo/supabaseRepo.js';
import { createMemoryStorage } from './storage/memoryStorage.js';
import { createSupabaseStorage } from './storage/supabaseStorage.js';

const mode = storageMode();
let repo;
let storage;

if (mode === 'supabase') {
  const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  repo = createSupabaseRepo(supabase);
  storage = createSupabaseStorage(supabase, config.supabaseBucket);
  try {
    await storage.ensureReady();
    console.log(`[campusdrive] Supabase Storage bucket "${config.supabaseBucket}" is ready.`);
  } catch (err) {
    console.error(`[campusdrive] Could not prepare the Supabase Storage bucket: ${err.message}`);
  }
} else {
  repo = createMemoryRepo();
  storage = createMemoryStorage();
  console.warn(
    '[campusdrive] DEMO MODE: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set. Data lives in memory and is lost on restart. Set both variables for the real deployment.',
  );
}
if (config.jwtSecret === 'dev-only-secret-change-me') {
  console.warn('[campusdrive] JWT_SECRET is not set. Using the development secret. Set JWT_SECRET in production.');
}

const app = createApp({ repo, storage, config, storageMode: mode });

app.listen(config.port, config.host, () => {
  console.log(`[campusdrive] API listening on http://${config.host}:${config.port} (storage: ${mode})`);
});
