export default function MembersPanel({ members }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <div className="card-title">Members</div>
          <div className="card-sub">The owner and members of this tenant.</div>
        </div>
      </div>

      <ul className="member-list">
        {members.map((member) => (
          <li key={member.email} className="member-row">
            <span className="avatar">{member.name.slice(0, 1).toUpperCase()}</span>
            <div className="member-info">
              <div className="member-name">{member.name}</div>
              <div className="member-email">{member.email}</div>
            </div>
            <span className={`role-badge role-${member.role}`}>
              {member.role === 'owner' ? 'Owner' : 'Member'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
