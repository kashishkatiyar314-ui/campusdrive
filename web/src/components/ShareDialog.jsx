import { useEffect, useState } from 'react';
import { formatBytes, formatDateTime } from '../format.js';

export default function ShareDialog({ share, onClose }) {
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState('');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const remainingMs = Math.max(0, Date.parse(share.expiresAt) - now);
  const totalMs = Math.max(1, (share.ttlMinutes || 10) * 60 * 1000);
  const percent = Math.max(0, Math.min(100, (remainingMs / totalMs) * 100));
  const expired = remainingMs <= 0;
  const minutes = Math.floor(remainingMs / 60000);
  const seconds = Math.floor((remainingMs % 60000) / 1000);
  const countdown = `${minutes}:${String(seconds).padStart(2, '0')}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(share.link);
      setCopied(true);
      setCopyError('');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError('Copy did not work. Select the link and copy it with Ctrl+C.');
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Share link"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <div className="modal-title">Share &quot;{share.file.name}&quot;</div>
            <div className="card-sub">
              Version v{share.version} · {formatBytes(share.sizeBytes)} · link valid for{' '}
              {share.ttlMinutes} minute{share.ttlMinutes === 1 ? '' : 's'}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <p className="modal-text">
          Anyone with this link can download the file until it expires. After that, the link stops
          working for everyone.
        </p>

        <div className="share-link-box">
          <code className="share-link-text">{share.link}</code>
          <button type="button" className="btn btn-primary" onClick={copy} disabled={expired}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
        </div>

        {copyError && <div className="alert alert-error">{copyError}</div>}

        <div className="countdown">
          <div className="countdown-row">
            <span>{expired ? 'This link has expired.' : 'Link expires in'}</span>
            <strong>{expired ? formatDateTime(share.expiresAt) : countdown}</strong>
          </div>
          <div className="countdown-bar">
            <div className={`countdown-fill${expired ? ' expired' : ''}`} style={{ width: `${percent}%` }} />
          </div>
          <div className="muted small">Expires at {formatDateTime(share.expiresAt)}.</div>
        </div>

        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
