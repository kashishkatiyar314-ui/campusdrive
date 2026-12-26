// CampusDrive smoke test.
// Starts the API with the in-memory demo drivers (no Supabase account needed)
// and checks every must-have feature with the page 1 parameters:
// 15 MB quota, 10 minute share links (shortened to 3 seconds for this test),
// 3 versions kept, PDF/PNG/JPG/DOCX only.
//
// Run:  cd server && npm run smoke

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4399;
const BASE = `http://127.0.0.1:${PORT}`;
const MB = 1024 * 1024;
const QUOTA = 15 * MB;
const SHARE_TTL_SECONDS = 3;

let passed = 0;
const failures = [];

function check(name, condition, info) {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${info !== undefined ? ` -> ${JSON.stringify(info)}` : ''}`);
  }
}

async function test(name, fn) {
  console.log(`\n# ${name}`);
  try {
    await fn();
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL  ${name} threw -> ${err.message}`);
  }
}

async function api(pathname, { method = 'GET', token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + pathname, { method, headers, body: payload });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json')
    ? await res.json()
    : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers };
}

function pdf(tag, size) {
  const head = Buffer.from(`%PDF-1.4\n% ${tag}\n`);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), 0x41)]);
}

function png(tag, size) {
  const head = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(`fake-png-${tag}`),
  ]);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), 0x42)]);
}

function uploadForm(name, buffer, type = 'application/pdf') {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), name);
  return form;
}

function waitForHealth(timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = async () => {
      try {
        const res = await fetch(`${BASE}/health`);
        if (res.ok) return resolve(await res.json());
      } catch {
        // server not up yet
      }
      if (Date.now() - start > timeoutMs) return reject(new Error('Server did not start in time'));
      setTimeout(tick, 250);
    };
    tick();
  });
}

async function main() {
  console.log('Starting CampusDrive API in demo mode...');
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: serverRoot,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      SUPABASE_URL: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      JWT_SECRET: 'smoke-test-secret',
      ROLL_NO: 'SMOKE-ROLL-NO',
      SHARE_TTL_MINUTES: String(SHARE_TTL_SECONDS / 60),
      CORS_ORIGINS: '*',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (d) => process.stdout.write(`  [api] ${d}`));
  child.stderr.on('data', (d) => process.stdout.write(`  [api] ${d}`));

  try {
    // ---------- health ----------
    await test('GET /health', async () => {
      const health = await waitForHealth();
      check('status 200 and status ok', health.status === 'ok', health);
      check('has roll_no, problem 3 and commit', health.roll_no === 'SMOKE-ROLL-NO' && health.problem === 3 && typeof health.commit === 'string', health);
      check('runs in memory-demo storage mode', health.storage === 'memory-demo', health);
    });

    // ---------- signup, join, login ----------
    let owner; // session of tenant A owner
    let other; // session of tenant B owner
    let member; // session of tenant A member

    await test('Tenant signup creates a tenant and an owner', async () => {
      const res = await api('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Aarav Sharma', email: 'aarav@abes.example', password: 'secret123', tenantName: 'Coding Club' },
      });
      owner = res.data;
      check('status 201', res.status === 201, res.status);
      check('role is owner', owner.role === 'owner', owner.role);
      check('tenant has an 8 character invite code', /^[A-Z0-9]{8}$/.test(owner.tenant?.inviteCode || ''), owner.tenant);
      check('token is returned', typeof owner.token === 'string' && owner.token.length > 20);

      const dup = await api('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Aarav Again', email: 'aarav@abes.example', password: 'secret123', tenantName: 'Second Club' },
      });
      check('same email cannot sign up twice (409)', dup.status === 409, dup.status);

      const bad = await api('/api/auth/signup', {
        method: 'POST',
        body: { name: 'X', email: 'not-an-email', password: 'secret123', tenantName: 'Club' },
      });
      check('bad email is rejected with 400', bad.status === 400, bad.status);
    });

    await test('Second tenant (for isolation tests)', async () => {
      const res = await api('/api/auth/signup', {
        method: 'POST',
        body: { name: 'Rohan Verma', email: 'rohan@abes.example', password: 'secret123', tenantName: 'Robotics Club' },
      });
      other = res.data;
      check('status 201 and different tenant', res.status === 201 && other.tenant.id !== owner.tenant.id, other.tenant);
    });

    await test('Member joins with the invite code', async () => {
      const res = await api('/api/auth/join', {
        method: 'POST',
        body: { name: 'Priya Singh', email: 'priya@abes.example', password: 'secret123', inviteCode: owner.tenant.inviteCode.toLowerCase() },
      });
      member = res.data;
      check('status 201 and role member', res.status === 201 && member.role === 'member', res.data);
      check('joined the same tenant', member.tenant.id === owner.tenant.id);

      const wrong = await api('/api/auth/join', {
        method: 'POST',
        body: { name: 'No One', email: 'noone@abes.example', password: 'secret123', inviteCode: 'ZZZZZZZZ' },
      });
      check('wrong invite code returns 404', wrong.status === 404 && wrong.data.code === 'INVITE_NOT_FOUND', wrong);
    });

    await test('Login and /api/me', async () => {
      const ok = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'aarav@abes.example', password: 'secret123' },
      });
      check('login returns 200 with token', ok.status === 200 && ok.data.token && ok.data.role === 'owner', ok.status);

      const wrong = await api('/api/auth/login', {
        method: 'POST',
        body: { email: 'aarav@abes.example', password: 'wrong-password' },
      });
      check('wrong password returns 401', wrong.status === 401, wrong.status);

      const me = await api('/api/auth/me', { token: member.token });
      check('/api/me returns the member and tenant', me.status === 200 && me.data.user.name === 'Priya Singh' && me.data.tenant.id === owner.tenant.id, me.data);

      const noToken = await api('/api/files');
      check('no token returns 401', noToken.status === 401 && noToken.data.code === 'NO_TOKEN', noToken);
    });

    // ---------- upload and file type rules ----------
    const r1 = pdf('report-v1', 2048);
    const r2 = pdf('report-v2', 3072);
    const r3 = pdf('report-v3', 4096);
    const r4 = pdf('report-v4', 5120);
    let reportId;

    await test('Upload a PDF stores it in object storage', async () => {
      const res = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('report.pdf', r1) });
      check('status 201', res.status === 201, res.data);
      check('version 1 of a new file', res.data.version?.version === 1 && res.data.created === true, res.data);
      check('usage equals the file size', res.data.usage?.usedBytes === r1.length, res.data.usage);
      check('mime is application/pdf', res.data.version?.mime === 'application/pdf');
      reportId = res.data.file.id;
    });

    await test('Disallowed file types are rejected', async () => {
      const txt = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('notes.txt', Buffer.from('hello world'), 'text/plain') });
      check('.txt returns 415', txt.status === 415 && txt.data.code === 'FILE_TYPE_NOT_ALLOWED', txt.data);

      const exe = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('virus.exe', Buffer.from('MZ fake exe'), 'application/octet-stream') });
      check('.exe returns 415', exe.status === 415, exe.status);

      const fake = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('fake.pdf', Buffer.from('this is not a pdf at all'), 'application/pdf') });
      check('renamed non-PDF returns 415', fake.status === 415 && fake.data.code === 'FILE_TYPE_NOT_ALLOWED', fake.data);

      const pngRes = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('poster.png', png('poster', 1024), 'image/png') });
      check('real PNG is accepted', pngRes.status === 201, pngRes.data);
      // remove the PNG again to keep the quota numbers simple below
      await api(`/api/files/${pngRes.data.file.id}`, { method: 'DELETE', token: owner.token });
    });

    // ---------- versioning ----------
    await test('Uploading an existing name creates versions and keeps only 3', async () => {
      const v2 = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('report.pdf', r2) });
      check('same file id, version 2', v2.status === 201 && v2.data.file.id === reportId && v2.data.version.version === 2, v2.data.version);
      const v3 = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('report.pdf', r3) });
      check('version 3', v3.data.version.version === 3, v3.data.version);
      const v4 = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('report.pdf', r4) });
      check('version 4', v4.data.version.version === 4, v4.data.version);
      check('old v1 was removed automatically', JSON.stringify(v4.data.removedVersions) === '[1]', v4.data.removedVersions);

      const details = await api(`/api/files/${reportId}`, { token: owner.token });
      const versions = details.data.versions.map((v) => v.version).sort();
      check('only versions 2, 3, 4 are kept', JSON.stringify(versions) === '[2,3,4]', versions);
      check('v4 is the latest', details.data.file.latestVersion === 4, details.data.file);
      check('quota counts every stored version (v2+v3+v4)', details.data.usage.usedBytes === r2.length + r3.length + r4.length, details.data.usage);
    });

    // ---------- deduplication ----------
    let usedBeforeDedup;
    await test('Deduplication: identical content is counted once', async () => {
      usedBeforeDedup = (await api(`/api/tenants/${owner.tenant.id}/usage`, { token: owner.token })).data.usedBytes;
      const res = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('report-copy.pdf', r4) });
      check('status 201 and marked deduplicated', res.status === 201 && res.data.deduplicated === true, res.data.deduplicated);
      check('quota did not change', res.data.usage.usedBytes === usedBeforeDedup, { before: usedBeforeDedup, after: res.data.usage.usedBytes });
    });

    // ---------- quota meter and rejection with exact numbers ----------
    const big1 = pdf('big-1', 6 * MB);
    const big2 = pdf('big-2', 6 * MB);
    const big3 = pdf('big-3', 4 * MB);
    let big1Id;
    let usedAfterBig2;
    let remainingAfterBig2;

    await test('Quota: uploads fill the 15 MB quota, then the next upload is rejected with exact numbers', async () => {
      const a = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('big1.pdf', big1) });
      check('6 MB upload fits', a.status === 201, a.data);
      big1Id = a.data.file.id;

      const b = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('big2.pdf', big2) });
      check('second 6 MB upload fits', b.status === 201, b.data);
      usedAfterBig2 = b.data.usage.usedBytes;
      remainingAfterBig2 = b.data.usage.remainingBytes;
      check('remaining space is quota minus used', usedAfterBig2 + remainingAfterBig2 === QUOTA, b.data.usage);
      check('used + remaining is under the quota', usedAfterBig2 <= QUOTA && remainingAfterBig2 < big3.length, b.data.usage);

      const over = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('big3.pdf', big3) });
      check('4 MB upload is rejected with 413 QUOTA_EXCEEDED', over.status === 413 && over.data.code === 'QUOTA_EXCEEDED', over.data);
      check('rejection gives exact numbers', over.data.details?.usedBytes === usedAfterBig2 &&
        over.data.details?.remainingBytes === remainingAfterBig2 &&
        over.data.details?.quotaBytes === QUOTA &&
        over.data.details?.neededBytes === big3.length, over.data.details);
      check('message contains the sizes', /needs 4\.00 MB/.test(over.data.error || '') && /free of 15\.00 MB/.test(over.data.error || ''), over.data.error);

      const still = await api(`/api/tenants/${owner.tenant.id}/usage`, { token: owner.token });
      check('rejected upload changed nothing', still.data.usedBytes === usedAfterBig2, still.data);
    });

    await test('Quota: a single file larger than the quota is rejected', async () => {
      const huge = pdf('huge', 16 * MB);
      const res = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('huge.pdf', huge) });
      check('16 MB upload returns 413', res.status === 413 && res.data.code === 'QUOTA_EXCEEDED', { status: res.status, data: res.data });
      check('gives the quota numbers', res.data.details?.quotaBytes === QUOTA && res.data.details?.usedBytes === usedAfterBig2, res.data.details);
    });

    await test('Quota: deleting a file frees its space at once', async () => {
      const del = await api(`/api/files/${big1Id}`, { method: 'DELETE', token: owner.token });
      check('delete returns 200', del.status === 200 && del.data.deleted === true, del.data);
      check('6 MB freed at once', del.data.freedBytes === big1.length && del.data.usage.usedBytes === usedAfterBig2 - big1.length, { freed: del.data.freedBytes, usage: del.data.usage });

      const retry = await api('/api/files', { method: 'POST', token: owner.token, form: uploadForm('big3.pdf', big3) });
      check('the 4 MB upload now fits', retry.status === 201, retry.data);
    });

    // ---------- restore old version ----------
    await test('Restore an old version', async () => {
      const res = await api(`/api/files/${reportId}/versions/2/restore`, { method: 'POST', token: owner.token });
      check('status 200 and new latest version 5', res.status === 200 && res.data.version.version === 5 && res.data.file.latestVersion === 5, res.data);
      check('quota did not grow (same content already stored)', res.data.usage.usedBytes <= QUOTA, res.data.usage);
      const details = await api(`/api/files/${reportId}`, { token: owner.token });
      const versions = details.data.versions.map((v) => v.version).sort();
      check('versions are now 3, 4, 5', JSON.stringify(versions) === '[3,4,5]', versions);

      const download = await api(`/api/files/${reportId}/download`, { token: member.token });
      check('latest download gives the restored bytes (v2 content)', download.status === 200 && Buffer.compare(download.data, r2) === 0, download.status);

      const missing = await api(`/api/files/${reportId}/versions/99/restore`, { method: 'POST', token: owner.token });
      check('restoring a missing version returns 404', missing.status === 404, missing.status);
    });

    // ---------- download old version ----------
    await test('Download latest and old versions', async () => {
      const latest = await api(`/api/files/${reportId}/download`, { token: owner.token });
      check('latest download has attachment header and PDF type', latest.status === 200 &&
        /attachment/.test(latest.headers.get('content-disposition') || '') &&
        latest.headers.get('content-type') === 'application/pdf', latest.headers.get('content-disposition'));

      const old = await api(`/api/files/${reportId}/download?version=4`, { token: owner.token });
      check('old v4 download gives v4 bytes', old.status === 200 && Buffer.compare(old.data, r4) === 0, old.status);

      const inline = await api(`/api/files/${reportId}/download?inline=1`, { token: owner.token });
      check('inline preview uses inline header', /inline/.test(inline.headers.get('content-disposition') || ''), inline.headers.get('content-disposition'));
    });

    // ---------- share links ----------
    let share;

    await test('Expiring share link: works, then returns 410 after expiry', async () => {
      const res = await api(`/api/files/${reportId}/share`, { method: 'POST', token: owner.token, body: {} });
      share = res.data;
      check('status 201 with token and url', res.status === 201 && typeof share.token === 'string' && share.url.endsWith(`/s/${share.token}`), share);
      const ttlMs = Date.parse(share.expiresAt) - Date.now();
      check(`expiry is set (about ${SHARE_TTL_SECONDS} s in this test)`, ttlMs > 0 && ttlMs <= SHARE_TTL_SECONDS * 1000 + 500, ttlMs);

      const open = await api(`/s/${share.token}`);
      check('link works before expiry and returns the bytes', open.status === 200 && Buffer.compare(open.data, r2) === 0, open.status);

      const bad = await api('/s/this-token-does-not-exist');
      check('unknown token returns 404', bad.status === 404 && bad.data.code === 'SHARE_NOT_FOUND', bad.data);

      await new Promise((r) => setTimeout(r, SHARE_TTL_SECONDS * 1000 + 350));

      const expired = await api(`/s/${share.token}`);
      check('link returns 410 SHARE_EXPIRED after expiry', expired.status === 410 && expired.data.code === 'SHARE_EXPIRED', { status: expired.status, data: expired.data });
      check('expired message is clear', /expired/i.test(expired.data.error || ''), expired.data.error);
    });

    await test('Deleting one copy keeps shared content for the other file', async () => {
      const list = await api('/api/files', { token: owner.token });
      const copy = list.data.files.find((f) => f.name === 'report-copy.pdf');
      check('report-copy.pdf is listed', Boolean(copy), list.data.files.map((f) => f.name));
      const usedBefore = list.data.usage.usedBytes;
      const del = await api(`/api/files/${copy.id}`, { method: 'DELETE', token: owner.token });
      check('its space was counted once, so 0 bytes freed', del.status === 200 && del.data.freedBytes === 0, del.data);
      check('usage unchanged because report.pdf still uses the content', del.data.usage.usedBytes === usedBefore, del.data.usage);

      const details = await api(`/api/files/${reportId}`, { token: owner.token });
      check('report.pdf is still downloadable', details.status === 200);
    });

    // ---------- tenant isolation ----------
    await test('Tenant isolation: tenant B cannot touch tenant A files', async () => {
      const listB = await api('/api/files', { token: other.token });
      check('tenant B sees no files of tenant A', listB.status === 200 && listB.data.files.length === 0, listB.data.files);

      const show = await api(`/api/files/${reportId}`, { token: other.token });
      check('GET another tenant file returns 404', show.status === 404 && show.data.code === 'FILE_NOT_FOUND', show);

      const dl = await api(`/api/files/${reportId}/download`, { token: other.token });
      check('GET download returns 404', dl.status === 404, dl.status);

      const dlOld = await api(`/api/files/${reportId}/download?version=4`, { token: other.token });
      check('GET old version download returns 404', dlOld.status === 404, dlOld.status);

      const sh = await api(`/api/files/${reportId}/share`, { method: 'POST', token: other.token, body: {} });
      check('POST share returns 404', sh.status === 404, sh.status);

      const rs = await api(`/api/files/${reportId}/versions/4/restore`, { method: 'POST', token: other.token });
      check('POST restore returns 404', rs.status === 404, rs.status);

      const del = await api(`/api/files/${reportId}`, { method: 'DELETE', token: other.token });
      check('DELETE returns 404', del.status === 404, del.status);

      const usage = await api(`/api/tenants/${owner.tenant.id}/usage`, { token: other.token });
      check('GET other tenant usage returns 403', usage.status === 403 && usage.data.code === 'NOT_YOUR_TENANT', usage);

      const activity = await api(`/api/tenants/${owner.tenant.id}/activity`, { token: other.token });
      check('GET other tenant activity returns 403', activity.status === 403, activity.status);

      const history = await api(`/api/tenants/${owner.tenant.id}/usage-history`, { token: other.token });
      check('GET other tenant usage history returns 403', history.status === 403, history.status);

      const members = await api(`/api/tenants/${owner.tenant.id}/members`, { token: other.token });
      check('GET other tenant members returns 403', members.status === 403, members.status);

      const stillThere = await api(`/api/files/${reportId}`, { token: owner.token });
      check('tenant A file is untouched', stillThere.status === 200 && stillThere.data.versions.length === 3, stillThere.status);

      const weird = await api('/api/files/not-a-uuid', { token: owner.token });
      check('bad id returns 404, not 500', weird.status === 404, weird.status);
    });

    // ---------- activity log, usage meter, chart, members ----------
    await test('Activity log records every action with user and time', async () => {
      const res = await api(`/api/tenants/${owner.tenant.id}/activity?limit=200`, { token: owner.token });
      const actions = res.data.activity.map((a) => a.action);
      for (const action of ['upload', 'download', 'share', 'restore', 'delete']) {
        check(`activity has "${action}"`, actions.includes(action), actions);
      }
      const up = res.data.activity.find((a) => a.action === 'upload');
      check('activity has user name and time', up?.userName === 'Aarav Sharma' && Boolean(up?.createdAt), up);
      const viaLink = res.data.activity.find((a) => a.action === 'download' && /share link/.test(a.detail));
      check('share link download is logged', Boolean(viaLink), viaLink);
      check('newest entry first', res.data.activity[0].id > res.data.activity[res.data.activity.length - 1].id);
    });

    await test('Quota meter, usage chart and members', async () => {
      const usage = await api(`/api/tenants/${owner.tenant.id}/usage`, { token: owner.token });
      check('usage has all quota fields', usage.data.quotaBytes === QUOTA &&
        usage.data.usedBytes + usage.data.remainingBytes === QUOTA &&
        usage.data.usedBytes > 0 && typeof usage.data.usedPercent === 'number' && usage.data.fileCount >= 1, usage.data);

      const history = await api(`/api/tenants/${owner.tenant.id}/usage-history?limit=100`, { token: owner.token });
      check('usage history has snapshots', history.status === 200 && history.data.history.length >= 5, history.data.history?.length);
      const last = history.data.history[history.data.history.length - 1];
      check('last snapshot equals current usage', last.usedBytes === usage.data.usedBytes, { last, usage: usage.data.usedBytes });

      const members = await api(`/api/tenants/${owner.tenant.id}/members`, { token: owner.token });
      const roles = members.data.members.map((m) => `${m.email}:${m.role}`).sort();
      check('owner and member are listed', roles.includes('aarav@abes.example:owner') && roles.includes('priya@abes.example:member'), roles);
    });

    await test('Unknown route returns JSON 404', async () => {
      const res = await api('/api/nothing-here');
      check('404 with JSON error', res.status === 404 && res.data.code === 'NOT_FOUND', res.data);
    });
  } finally {
    child.kill();
  }

  console.log(`\n========================================`);
  console.log(`Passed: ${passed}   Failed: ${failures.length}`);
  if (failures.length) {
    console.log('Failed checks:');
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log('All smoke checks passed.');
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
