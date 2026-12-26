import { formatBytes, formatClock } from '../format.js';

// Bonus: usage chart for the tenant over time. A small SVG line chart of the
// usage snapshots saved after every upload, restore and delete.
export default function UsageChart({ history, quotaBytes }) {
  const quota = quotaBytes || 15 * 1024 * 1024;
  const points = (history || []).map((item) => ({
    used: Math.min(item.usedBytes, quota),
    at: item.createdAt,
  }));
  if (points.length === 1) points.push(points[0]); // one point draws a flat line

  const W = 560;
  const H = 190;
  const left = 56;
  const right = 14;
  const top = 14;
  const bottom = 30;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const x = (index) => (points.length <= 1 ? left : left + (index / (points.length - 1)) * plotW);
  const y = (value) => top + plotH - (value / quota) * plotH;
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.used).toFixed(1)}`).join(' ');
  const area = points.length
    ? `${line} L${x(points.length - 1).toFixed(1)},${top + plotH} L${x(0).toFixed(1)},${top + plotH} Z`
    : '';
  const last = points[points.length - 1];
  const gridValues = [0, quota / 2, quota];

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Storage over time</div>
          <div className="card-sub">Used space after each upload, restore or delete.</div>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="empty">Upload or delete a file to start the chart.</div>
      ) : (
        <div className="chart-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="img" aria-label="Storage used over time">
            {gridValues.map((value) => (
              <g key={value}>
                <line x1={left} x2={W - right} y1={y(value)} y2={y(value)} className="chart-grid" />
                <text x={left - 8} y={y(value) + 4} textAnchor="end" className="chart-label">
                  {formatBytes(value)}
                </text>
              </g>
            ))}
            <path d={area} className="chart-area" />
            <path d={line} className="chart-line" fill="none" />
            {points.map((p, i) => (
              <circle
                key={`${p.at}-${i}`}
                cx={x(i)}
                cy={y(p.used)}
                r={i === points.length - 1 ? 4 : 2.5}
                className={i === points.length - 1 ? 'chart-dot-last' : 'chart-dot'}
              />
            ))}
            <text x={left} y={H - 8} className="chart-label">
              {formatClock(points[0].at)}
            </text>
            <text x={W - right} y={H - 8} textAnchor="end" className="chart-label">
              {formatClock(last.at)}
            </text>
          </svg>
          <div className="chart-foot">
            Latest: <strong>{formatBytes(last.used)}</strong> of {formatBytes(quota)} used
          </div>
        </div>
      )}
    </div>
  );
}
