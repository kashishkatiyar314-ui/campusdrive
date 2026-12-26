import { Fragment } from 'react';
import { formatBytes, formatDateTime } from '../format.js';

const PREVIEWABLE = ['application/pdf', 'image/png', 'image/jpeg'];

function typeLabel(name) {
  const match = /\.([A-Za-z0-9]+)$/.exec(name);
  return (match ? match[1] : '?').toUpperCase();
}

export default function FileTable({
  files,
  expanded,
  busy,
  onToggleVersions,
  onPreview,
  onDownload,
  onShare,
  onRestore,
  onDelete,
}) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Files</div>
          <div className="card-sub">
            Only the latest 3 versions of each file are kept. Older versions are removed automatically.
          </div>
        </div>
        <span className="count-pill">
          {files.length} file{files.length === 1 ? '' : 's'}
        </span>
      </div>

      {files.length === 0 ? (
        <div className="empty">No files yet. Upload a PDF, image or DOCX file to start.</div>
      ) : (
        <div className="table-wrap">
          <table className="files-table">
            <thead>
              <tr>
                <th>File</th>
                <th>Latest</th>
                <th>Size</th>
                <th>Updated</th>
                <th className="th-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {files.map((file) => {
                const isOpen = expanded?.fileId === file.id;
                const canPreview = PREVIEWABLE.includes(file.mime);
                return (
                  <Fragment key={file.id}>
                    <tr>
                      <td>
                        <div className="file-cell">
                          <span className="type-badge">{typeLabel(file.name)}</span>
                          <div>
                            <div className="file-name" title={file.name}>
                              {file.name}
                            </div>
                            <div className="file-meta">
                              {file.versionCount} version{file.versionCount === 1 ? '' : 's'} · by{' '}
                              {file.uploaderName || 'member'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="ver-pill">v{file.latestVersion}</span>
                      </td>
                      <td className="nowrap">{formatBytes(file.sizeBytes)}</td>
                      <td className="nowrap">{formatDateTime(file.updatedAt)}</td>
                      <td>
                        <div className="row-actions">
                          {canPreview && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => onPreview(file, null)}
                              title="Preview the latest version in the browser"
                            >
                              Preview
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => onDownload(file, null)}
                          >
                            Download
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => onShare(file, null)}
                          >
                            Share
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onToggleVersions(file)}
                          >
                            {isOpen ? 'Hide versions' : 'Versions'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busy}
                            onClick={() => onDelete(file)}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="versions-row">
                        <td colSpan={5}>
                          <div className="versions-panel">
                            <div className="versions-title">Version history of &quot;{file.name}&quot;</div>
                            <table className="versions-table">
                              <thead>
                                <tr>
                                  <th>Version</th>
                                  <th>Size</th>
                                  <th>Uploaded by</th>
                                  <th>Time</th>
                                  <th></th>
                                </tr>
                              </thead>
                              <tbody>
                                {(expanded.versions || []).map((v) => (
                                  <tr key={v.id}>
                                    <td>
                                      <span className="ver-pill">v{v.version}</span>
                                      {v.isLatest && <span className="tag-current">Current</span>}
                                    </td>
                                    <td>{formatBytes(v.sizeBytes)}</td>
                                    <td>{v.uploaderName}</td>
                                    <td>{formatDateTime(v.createdAt)}</td>
                                    <td>
                                      <div className="row-actions">
                                        {PREVIEWABLE.includes(v.mime) && (
                                          <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => onPreview({ ...file, mime: v.mime }, v.version)}
                                          >
                                            Preview
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="btn btn-sm"
                                          disabled={busy}
                                          onClick={() => onDownload(file, v.version)}
                                        >
                                          Download
                                        </button>
                                        {!v.isLatest && (
                                          <button
                                            type="button"
                                            className="btn btn-sm btn-amber"
                                            disabled={busy}
                                            onClick={() => onRestore(file, v.version)}
                                          >
                                            Restore
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
