import { formatBytes } from '../format.js';

export default function QuotaMeter({ usage }) {
  if (!usage) {
    return (
      <div className="card">
        <div className="card-title">Storage quota</div>
        <div className="muted">Loading usage...</div>
      </div>
    );
  }

  const percent = Math.min(100, Math.max(0, usage.usedPercent));
  const tone = percent >= 90 ? 'danger' : percent >= 70 ? 'warn' : 'ok';

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Storage quota</div>
          <div className="card-sub">Every stored version counts. Deleting a file frees its space at once.</div>
        </div>
        <span className={`pct-badge pct-${tone}`}>{percent}% used</span>
      </div>

      <div
        className="meter"
        role="progressbar"
        aria-label="Quota used"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className={`meter-fill meter-${tone}`} style={{ width: `${percent}%` }} />
      </div>

      <div className="meter-stats">
        <div className="stat">
          <div className="stat-value">{formatBytes(usage.usedBytes)}</div>
          <div className="stat-label">Used</div>
        </div>
        <div className="stat">
          <div className="stat-value">{formatBytes(usage.remainingBytes)}</div>
          <div className="stat-label">Remaining</div>
        </div>
        <div className="stat">
          <div className="stat-value">{formatBytes(usage.quotaBytes)}</div>
          <div className="stat-label">Quota</div>
        </div>
        <div className="stat">
          <div className="stat-value">{usage.fileCount}</div>
          <div className="stat-label">Files</div>
        </div>
        <div className="stat">
          <div className="stat-value">{usage.versionCount}</div>
          <div className="stat-label">Versions</div>
        </div>
      </div>
    </div>
  );
}
