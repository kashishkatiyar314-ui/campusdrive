// CampusDrive configuration.
// The page 1 system parameters live here. Change them in this one file.
// Every value can also be overridden with an environment variable.

import { execSync } from 'node:child_process';

function numberOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function readGitCommit() {
  if (process.env.GIT_COMMIT) return String(process.env.GIT_COMMIT).slice(0, 12);
  if (process.env.RENDER_GIT_COMMIT) return String(process.env.RENDER_GIT_COMMIT).slice(0, 12);
  try {
    return (
      execSync('git rev-parse --short HEAD', {
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 1500,
      })
        .toString()
        .trim() || 'dev'
    );
  } catch {
    return 'dev';
  }
}

export const config = {
  // ===== SYSTEM PARAMETERS (Problem 3, page 1) =====
  quotaBytes: numberOr(process.env.QUOTA_BYTES, 15 * 1024 * 1024), // 15 MB per tenant
  shareTtlMinutes: numberOr(process.env.SHARE_TTL_MINUTES, 10), // share links expire after 10 minutes
  maxVersions: numberOr(process.env.MAX_VERSIONS, 3), // keep the latest 3 versions of each file
  allowedTypes: ['pdf', 'png', 'jpg', 'docx'], // anything else is rejected

  // ===== SERVICE IDENTITY (GET /health) =====
  rollNo: process.env.ROLL_NO || 'ROLL_NO_NOT_SET',
  problem: 3,
  commit: readGitCommit(),

  // ===== RUNTIME =====
  port: numberOr(process.env.PORT, 4000),
  host: process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1'),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  jwtExpiresIn: '7d',
  corsOrigins: (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, ''),

  // ===== SUPABASE (Postgres + Storage) =====
  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  supabaseBucket: process.env.SUPABASE_BUCKET || 'campusdrive',

  // ===== MIME TYPES FOR ALLOWED FILE TYPES =====
  mimeByExt: {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
};

// 'supabase' when both Supabase variables are set. Otherwise a local in-memory
// demo driver is used so the project can run without an account. Data in the
// demo driver is lost on restart, so never deploy in that mode.
export function storageMode() {
  return config.supabaseUrl && config.supabaseServiceKey ? 'supabase' : 'memory-demo';
}
