import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadFile, request, uploadFile } from '../api.js';
import { formatBytes } from '../format.js';
import QuotaMeter from './QuotaMeter.jsx';
import UploadBox from './UploadBox.jsx';
import FileTable from './FileTable.jsx';
import UsageChart from './UsageChart.jsx';
import ActivityPanel from './ActivityPanel.jsx';
import MembersPanel from './MembersPanel.jsx';
import ShareDialog from './ShareDialog.jsx';
import PreviewModal from './PreviewModal.jsx';

export default function Dashboard({ session, onLogout }) {
  const { user, role, tenant } = session;

  const [files, setFiles] = useState([]);
  const [usage, setUsage] = useState(null);
  const [activity, setActivity] = useState([]);
  const [history, setHistory] = useState([]);
  const [members, setMembers] = useState([]);
  const [expanded, setExpanded] = useState(null); // { fileId, versions }
  const [share, setShare] = useState(null);
  const [preview, setPreview] = useState(null); // { file, version }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  function flash(message) {
    setToast(message);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setToast(''), 6000);
  }

  // Load everything the dashboard shows.
  const load = useCallback(async () => {
    const tid = tenant.id;
    const [filesRes, usageRes, activityRes, historyRes, membersRes] = await Promise.all([
      request('/api/files'),
      request(`/api/tenants/${tid}/usage`),
      request(`/api/tenants/${tid}/activity?limit=40`),
      request(`/api/tenants/${tid}/usage-history?limit=40`),
      request(`/api/tenants/${tid}/members`),
    ]);
    setFiles(filesRes.files);
    setUsage(usageRes);
    setActivity(activityRes.activity);
    setHistory(historyRes.history);
    setMembers(membersRes.members);
  }, [tenant.id]);

  const reloadAll = useCallback(async () => {
    try {
      await load();
    } catch (err) {
      if (err.status === 401) {
        onLogout();
        return;
      }
      setError(err.message);
    }
  }, [load, onLogout]);

  useEffect(() => {
    reloadAll();
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [reloadAll]);

  // Keep the open version panel in sync after a change.
  async function refreshExpanded() {
    if (!expanded) return;
    try {
      const details = await request(`/api/files/${expanded.fileId}`);
      setExpanded({ fileId: expanded.fileId, versions: details.versions });
    } catch {
      setExpanded(null);
    }
  }

  async function afterChange() {
    await reloadAll();
    await refreshExpanded();
  }

  function handleFailure(err) {
    if (err.status === 401) {
      onLogout();
      return;
    }
    setError(err.message);
  }

  async function handleUpload(file) {
    setError('');
    setBusy(true);
    try {
      const res = await uploadFile(file);
      let message = res.created
        ? `"${res.file.name}" uploaded as v${res.version.version} (${formatBytes(res.version.sizeBytes)}).`
        : `New version v${res.version.version} of "${res.file.name}" saved (${formatBytes(res.version.sizeBytes)}).`;
      if (res.removedVersions?.length) {
        message += ` Old v${res.removedVersions.join(', v')} was removed to keep the latest 3 versions.`;
      }
      if (res.deduplicated) {
        message += ' Identical content was already stored, so no extra quota was used.';
      }
      await afterChange();
      flash(message);
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDownload(file, version) {
    setError('');
    try {
      await downloadFile(file.id, version, file.name);
      flash(`Downloaded "${file.name}"${version ? ` v${version}` : ''}.`);
      await afterChange();
    } catch (err) {
      handleFailure(err);
    }
  }

  async function handleShare(file, version) {
    setError('');
    setBusy(true);
    try {
      const res = await request(`/api/files/${file.id}/share`, {
        method: 'POST',
        body: version ? { version } : {},
      });
      setShare({ ...res, link: res.url || `${window.location.origin}/s/${res.token}` });
      await afterChange();
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(file) {
    const ok = window.confirm(`Delete "${file.name}" and all its versions? This frees its space at once.`);
    if (!ok) return;
    setError('');
    setBusy(true);
    try {
      const res = await request(`/api/files/${file.id}`, { method: 'DELETE' });
      if (expanded?.fileId === file.id) setExpanded(null);
      await afterChange();
      flash(`"${file.name}" deleted. ${formatBytes(res.freedBytes)} freed.`);
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(file, version) {
    setError('');
    setBusy(true);
    try {
      const res = await request(`/api/files/${file.id}/versions/${version}/restore`, { method: 'POST' });
      await afterChange();
      flash(`Restored v${version} of "${file.name}" as the new v${res.version.version}.`);
    } catch (err) {
      handleFailure(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleVersions(file) {
    if (expanded?.fileId === file.id) {
      setExpanded(null);
      return;
    }
    setError('');
    try {
      const details = await request(`/api/files/${file.id}`);
      setExpanded({ fileId: file.id, versions: details.versions });
    } catch (err) {
      handleFailure(err);
    }
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(tenant.inviteCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      flash(`Invite code: ${tenant.inviteCode}`);
    }
  }

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-left">
          <div className="logo-mark" aria-hidden="true">
            CD
          </div>
          <div>
            <div className="tenant-name">{tenant.name}</div>
            <div className="tenant-sub">
              Invite code <code className="code-pill">{tenant.inviteCode}</code>
              <button type="button" className="btn btn-tiny" onClick={copyInvite}>
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
        <div className="topbar-right">
          <div className="user-chip">
            <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
            <div>
              <div className="user-name">{user.name}</div>
              <div className="user-role">{role === 'owner' ? 'Owner' : 'Member'}</div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onLogout}>
            Log out
          </button>
        </div>
      </header>

      <main className="main">
        {error && (
          <div className="alert alert-error alert-banner" role="alert">
            <span>{error}</span>
            <button type="button" className="alert-close" onClick={() => setError('')}>
              Dismiss
            </button>
          </div>
        )}

        <div className="grid">
          <section className="col col-main">
            <QuotaMeter usage={usage} />
            <UploadBox onUpload={handleUpload} busy={busy} usage={usage} />
            <FileTable
              files={files}
              expanded={expanded}
              busy={busy}
              onToggleVersions={handleToggleVersions}
              onPreview={(file, version) => setPreview({ file, version })}
              onDownload={handleDownload}
              onShare={handleShare}
              onRestore={handleRestore}
              onDelete={handleDelete}
            />
          </section>

          <aside className="col col-side">
            <UsageChart history={history} quotaBytes={usage?.quotaBytes} />
            <ActivityPanel activity={activity} />
            <MembersPanel members={members} />
          </aside>
        </div>
      </main>

      {share && <ShareDialog share={share} onClose={() => setShare(null)} />}
      {preview && <PreviewModal preview={preview} onClose={() => setPreview(null)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
