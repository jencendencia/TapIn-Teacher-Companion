import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { BADGE_INFO, type BadgeLeaderboardRow, type SectionSummary, type StudentBadgeSummary } from '../../shared/types';

export function BadgesScreen({ teacherId }: { teacherId: number }) {
  const [sections, setSections] = useState<SectionSummary[] | null>(null);
  const [section, setSection] = useState('');
  const [board, setBoard] = useState<BadgeLeaderboardRow[] | null>(null);
  const [selected, setSelected] = useState<BadgeLeaderboardRow | null>(null);
  const [summary, setSummary] = useState<StudentBadgeSummary | null>(null);

  useEffect(() => {
    void api.listMySections(teacherId).then((s) => {
      setSections(s);
      setSection((cur) => cur || s[0]?.grade_section || '');
    });
  }, [teacherId]);

  useEffect(() => {
    if (!section) return;
    let alive = true;
    void api.badgeLeaderboard(section, 20).then((b) => { if (alive) setBoard(b); });
    return () => {
      alive = false;
    };
  }, [section]);

  const pick = async (row: BadgeLeaderboardRow) => {
    setSelected(row);
    setSummary(null);
    setSummary(await api.getStudentBadges(row.studentId));
  };

  return (
    <div className="row" style={{ alignItems: 'stretch' }}>
      <div className="card" style={{ flex: 1.2 }}>
        <div className="section-picker" style={{ marginBottom: 0 }}>
          <span className="picker-label">Section</span>
          <select className="input" value={section} onChange={(e) => setSection(e.target.value)}>
            {sections?.map((s) => (
              <option key={s.grade_section} value={s.grade_section}>
                {s.grade_section}
              </option>
            ))}
          </select>
        </div>
        {!board ? (
          <div className="spinner" />
        ) : board.length === 0 ? (
          <div className="empty">No badges earned in this section yet.</div>
        ) : (
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table className="data">
              <thead>
                <tr><th>#</th><th>Student</th><th>Score</th><th>Badges</th><th>Att / Punct</th></tr>
              </thead>
              <tbody>
                {board.map((r, i) => (
                  <tr key={r.studentId} style={{ cursor: 'pointer' }} className={selected?.studentId === r.studentId ? 'active-row' : ''} onClick={() => void pick(r)}>
                    <td>{i + 1}</td>
                    <td>{r.fullName}</td>
                    <td><strong>{r.score}</strong></td>
                    <td>{r.badgeCount}</td>
                    <td>{r.attendanceBadges} / {r.punctualityBadges}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ flex: 1 }}>
        <h4 className="card-title">{selected ? `${selected.fullName} — badges` : 'Student badges'}</h4>
        {!selected ? (
          <div className="empty">Pick a student from the leaderboard.</div>
        ) : !summary ? (
          <div className="spinner" />
        ) : (
          <>
            {summary.currentWeek && (
              <div style={{ marginBottom: 14 }}>
                <div className="stat-label" style={{ marginBottom: 6 }}>
                  This week ({summary.currentWeek.weekStart} → {summary.currentWeek.weekEnd}):{' '}
                  {summary.currentWeek.presentDays}/{summary.currentWeek.requiredDays} days present
                  {summary.currentWeek.excusedDays > 0 ? ` · ${summary.currentWeek.excusedDays} excused` : ''}
                </div>
                <div style={{ background: '#1e293b', borderRadius: 8, height: 10, overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${summary.currentWeek.requiredDays ? Math.min(100, (summary.currentWeek.presentDays / summary.currentWeek.requiredDays) * 100) : 0}%`,
                      background: summary.currentWeek.attendanceMissed ? '#f43f5e' : '#0d9488',
                      height: '100%',
                    }}
                  />
                </div>
                {summary.currentWeek.attendanceComplete && (
                  <div style={{ marginTop: 6 }}>
                    <span className="pill green">Attendance complete ✓</span>{' '}
                    {summary.currentWeek.punctualityComplete && <span className="pill green">Punctuality complete ✓</span>}
                  </div>
                )}
              </div>
            )}
            {summary.badges.length === 0 ? (
              <div className="empty">No badges earned this school year.</div>
            ) : (
              <div className="chip-row">
                {summary.badges.map((b) => {
                  const info = BADGE_INFO[b.badgeCode];
                  return (
                    <span key={b.id} className="badge-chip" title={`${info.label} · ${info.metal} · ${info.windowLabel}`}>
                      {info.icon} {info.metal}
                      <span className="metal">{b.periodStart}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
