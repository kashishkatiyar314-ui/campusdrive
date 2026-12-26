// API client. All requests go to the CampusDrive API (VITE_API_URL, or the
// local Vite proxy when it is empty). The JWT is kept in localStorage.

const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'campusdrive_token';

let token = '';
try {
  token = localStorage.getItem(TOKEN_KEY) || '';
} catch {
  token = '';
}

export function getToken() {
  return token;
}

export function setToken(value) {
  token = value || '';
  try {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage may be blocked in private mode; the session still works in memory
  }
}

async function parse(res) {
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json() : null;
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status}).`);
    err.status = res.status;
    err.code = data?.code;
    err.details = data?.details;
    throw err;
  }
  return data;
}

export async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(API_URL + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return parse(res);
}

// Upload one file. Same name in the same tenant creates a new version.
export async function uploadFile(file) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const form = new FormData();
  form.append('file', file);
  const res = await fetch(`${API_URL}/api/files`, { method: 'POST', headers, body: form });
  return parse(res);
}

// Fetch the bytes with the auth header. Used for previews (inline=1).
export async function fetchFileBlob(fileId, version) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const query = new URLSearchParams({ inline: '1' });
  if (version) query.set('version', version);
  const res = await fetch(`${API_URL}/api/files/${fileId}/download?${query}`, { headers });
  if (!res.ok) {
    let message = `Could not load the file (${res.status}).`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // not JSON; keep the generic message
    }
    throw new Error(message);
  }
  return res.blob();
}

// Download the file as an attachment (latest version, or a chosen version).
export async function downloadFile(fileId, version, fileName) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const query = new URLSearchParams();
  if (version) query.set('version', version);
  const qs = query.toString();
  const url = `${API_URL}/api/files/${fileId}/download${qs ? `?${qs}` : ''}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    let message = `Could not download the file (${res.status}).`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // not JSON; keep the generic message
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
}
