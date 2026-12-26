import { formatDateTime } from '../format.js';

const LABELS = {
  upload: 'Upload',
  download: 'Download',
  share: 'Share',
  restore: 'Restore',
  delete: 'Delete',
  join: 'Join',
  tenant_create: 'Tenant',
};

export default function ActivityPanel({ activity }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Activity log</div>
          <div className="card-sub">Every upload, download, share, restore and delete, with user and time.</div>
        </div>
      </div>

      {activity.length === 0 ? (
        <div className="empty">No activity yet.</div>
      ) : (
        <ul className="activity-list">
          {activity.map((item) => (
            <li key={item.id} className="activity-item">
              <span className={`action-badge action-${item.action}`}>{LABELS[item.action] || item.action}</span>
              <div className="activity-body">
                <div className="activity-detail">{item.detail}</div>
                <div className="activity-meta">
                  {item.userName} · {formatDateTime(item.createdAt)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
