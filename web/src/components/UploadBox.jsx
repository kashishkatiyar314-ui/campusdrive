import { useRef, useState } from 'react';
import { formatBytes } from '../format.js';

export default function UploadBox({ onUpload, busy, usage }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef(null);
  const quotaText = usage ? formatBytes(usage.quotaBytes) : '15 MB';

  function pick(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onUpload(file);
  }

  function drop(event) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const file = event.dataTransfer.files?.[0];
    if (file) onUpload(file);
  }

  return (
    <div
      className={`card upload-card${dragging ? ' dragging' : ''}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <div className="card-head">
        <div>
          <div className="card-title">Upload a file</div>
          <div className="card-sub">
            PDF, PNG, JPG or DOCX, up to {quotaText}. The same name creates a new version.
          </div>
        </div>
      </div>
      <div className="upload-inner">
        <div className="upload-icon" aria-hidden="true">
          {busy ? '...' : '↑'}
        </div>
        <div className="upload-text">
          {busy ? 'Uploading to object storage...' : dragging ? 'Drop the file to upload it' : 'Drag and drop a file here, or'}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? 'Uploading...' : 'Choose a file'}
        </button>
        <input
          ref={inputRef}
          type="file"
          className="visually-hidden"
          accept=".pdf,.png,.jpg,.jpeg,.docx"
          onChange={pick}
          disabled={busy}
          aria-label="Choose a file to upload"
        />
      </div>
    </div>
  );
}
