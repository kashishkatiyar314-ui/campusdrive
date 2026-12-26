import { useEffect, useState } from 'react';
import { fetchFileBlob } from '../api.js';

// Previews PDFs and images in the browser. The file is fetched with the auth
// header, turned into a local blob URL and shown. DOCX files have no preview.
export default function PreviewModal({ preview, onClose }) {
  const { file, version } = preview; // version = null means latest
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    let objectUrl = '';
    setUrl('');
    setError('');
    fetchFileBlob(file.id, version)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, version]);

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isImage = file.mime === 'image/png' || file.mime === 'image/jpeg';

  return (
    <div className="overlay" onClick={onClose}>
      <div
        className="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-label={`Preview of ${file.name}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <div>
            <div className="modal-title">{file.name}</div>
            <div className="card-sub">{version ? `Version v${version}` : `Latest version v${file.latestVersion}`}</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="preview-body">
          {error && <div className="alert alert-error">{error}</div>}
          {!error && !url && <div className="empty">Loading preview...</div>}
          {url && isImage && <img className="preview-image" src={url} alt={`Preview of ${file.name}`} />}
          {url && !isImage && <iframe className="preview-frame" src={url} title={`Preview of ${file.name}`} />}
        </div>
      </div>
    </div>
  );
}
