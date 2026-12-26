import { useState } from 'react';
import { request } from '../api.js';

const TABS = [
  { id: 'login', label: 'Log in' },
  { id: 'create', label: 'Create a tenant' },
  { id: 'join', label: 'Join a tenant' },
];

export default function AuthScreen({ onAuth }) {
  const [mode, setMode] = useState('create');
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    tenantName: '',
    inviteCode: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setField = (field) => (event) => setForm((f) => ({ ...f, [field]: event.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      let data;
      if (mode === 'login') {
        data = await request('/api/auth/login', {
          method: 'POST',
          body: { email: form.email, password: form.password },
        });
      } else if (mode === 'create') {
        data = await request('/api/auth/signup', {
          method: 'POST',
          body: {
            name: form.name,
            email: form.email,
            password: form.password,
            tenantName: form.tenantName,
          },
        });
      } else {
        data = await request('/api/auth/join', {
          method: 'POST',
          body: {
            name: form.name,
            email: form.email,
            password: form.password,
            inviteCode: form.inviteCode,
          },
        });
      }
      onAuth(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-brand">
        <div className="brand-badge">CampusDrive</div>
        <h1 className="brand-title">One private file vault for every ABES club and department.</h1>
        <p className="brand-lead">
          Each club or department gets its own tenant: a private space, a 15 MB quota, file versions
          and share links that expire. Files live in cloud object storage, not on the server.
        </p>
        <ul className="brand-points">
          <li>Tenant isolation: other tenants cannot see your files, even by changing an ID in the URL.</li>
          <li>Uploading an existing file name creates a new version. The latest 3 are kept.</li>
          <li>Share links stop working after 10 minutes.</li>
          <li>Every upload, download, share, restore and delete is logged.</li>
        </ul>
      </div>

      <div className="auth-card">
        <div className="auth-tabs" role="tablist">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              className={`auth-tab${mode === tab.id ? ' active' : ''}`}
              onClick={() => {
                setMode(tab.id);
                setError('');
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <h2 className="auth-heading">
          {mode === 'login' && 'Welcome back'}
          {mode === 'create' && 'Create your club space'}
          {mode === 'join' && 'Join with an invite code'}
        </h2>
        <p className="auth-sub">
          {mode === 'login' && 'Log in with the email and password you signed up with.'}
          {mode === 'create' && 'You become the owner of the new tenant and get an invite code for your members.'}
          {mode === 'join' && 'Ask the tenant owner for the 8 character invite code, then become a member.'}
        </p>

        <form className="auth-form" onSubmit={submit}>
          {mode !== 'login' && (
            <label className="field">
              <span>Your name</span>
              <input
                type="text"
                value={form.name}
                onChange={setField('name')}
                placeholder="e.g. Priya Singh"
                autoComplete="name"
                required
                maxLength={80}
              />
            </label>
          )}

          {mode === 'create' && (
            <label className="field">
              <span>Club or department name (tenant)</span>
              <input
                type="text"
                value={form.tenantName}
                onChange={setField('tenantName')}
                placeholder="e.g. Coding Club"
                required
                maxLength={80}
              />
            </label>
          )}

          {mode === 'join' && (
            <label className="field">
              <span>Invite code</span>
              <input
                type="text"
                value={form.inviteCode}
                onChange={setField('inviteCode')}
                placeholder="8 characters, e.g. K7M2PQ4X"
                required
                maxLength={12}
                className="code-input"
              />
            </label>
          )}

          <label className="field">
            <span>Email</span>
            <input
              type="email"
              value={form.email}
              onChange={setField('email')}
              placeholder="you@abes.ac.in"
              autoComplete="email"
              required
            />
          </label>

          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={form.password}
              onChange={setField('password')}
              placeholder="At least 6 characters"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={6}
            />
          </label>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy
              ? 'Please wait...'
              : mode === 'login'
                ? 'Log in'
                : mode === 'create'
                  ? 'Create tenant'
                  : 'Join tenant'}
          </button>
        </form>

        <p className="auth-foot">
          Free tier only: React on Vercel, Node.js on Render, Supabase for Postgres and object storage.
        </p>
      </div>
    </div>
  );
}
