import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { RosterStudent, SectionSummary, SectionTodayStats } from '../../shared/types';

export function DashboardScreen({ teacherId }: { teacherId: number }) {
  const [sections, setSections] = useState<SectionSummary[] | null>(null);
  const [section, setSection] = useState('');
  const [stats, setStats] = useState<SectionTodayStats | null>(null);
  const [roster, setRoster] = useState<RosterStudent[] | null>(null);

  useEffect(() => {
    void api.listMySections(teacherId).then((s) => {
      setSections(s);
      setSection((cur) => cur || s[0]?.grade_section || '');
    });
  }, [teacherId]);

  useEffect(() => {
    if (!section) return;
    let alive = true;
    void api.sectionTodayStats(section).then((s) => { if (alive) setStats(s); });
    void api.getRoster(section).then((r) => { if (alive) setRoster(r); });
    return () => {
      alive = false;
    };
  }, [section]);

  if (!sections || sections.length === 0) {
    return (
      <div className="card">
        <div className="empty">
          No sections assigned to you yet. Ask an administrator to map your account to a section.
        </div>
      </div>
    );
  }

  const absent = (roster ?? []).filter((s) => !s.present);
  const recent = [...(roster ?? [])]
    .filter((s) => s.firstIn)
    .sort((a, b) => (a.firstIn! < b.firstIn! ? 1 : -1))
    .slice(0, 8);

  return (
    <div>
      <div className="section-picker">
        <span className="picker-label">Section</span>
        <select className="input" value={section} onChange={(e) => setSection(e.target.value)}>
          {sections.map((s) => (
            <option key={s.grade_section} value={s.grade_section}>
              {s.grade_section} ({s.enrolled})
            </option>
          ))}
        </select>
        <span className="hint" style={{ margin: 0 }}>
          {stats ? `Scans today: ${stats.scans}` : '…'}
        </span>
      </div>

      <div className="stat-grid">
        <div className="stat-card">
          <div className="stat-value">{stats?.present ?? '–'}</div>
          <div className="stat-label">Present today</div>
        </div>
        <div className="stat-card">
          <div className="stat-value red">{stats?.absent ?? '–'}</div>
          <div className="stat-label">Absent today</div>
        </div>
        <div className="stat-card">
          <div className="stat-value amber">{stats?.late ?? '–'}</div>
          <div className="stat-label">Late (IN after bell)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value slate">{stats?.early ?? '–'}</div>
          <div className="stat-label">Left early (OUT before bell)</div>
        </div>
        <div className="stat-card">
          <div className="stat-value green">{stats?.enrolled ?? '–'}</div>
          <div className="stat-label">Enrolled</div>
        </div>
      </div>

      <div className="row" style={{ alignItems: 'stretch' }}>
        <div className="card" style={{ flex: 1 }}>
          <h4 className="card-title">Absent today ({absent.length})</h4>
          {absent.length === 0 ? (
            <div className="empty">Everyone scanned — great!</div>
          ) : (
            <table className="data">
              <tbody>
                {absent.map((s) => (
                  <tr key={s.id}>
                    <td>{s.student_no}</td>
                    <td>{s.full_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card" style={{ flex: 1 }}>
          <h4 className="card-title">Latest check-ins</h4>
          {recent.length === 0 ? (
            <div className="empty">No scans yet today.</div>
          ) : (
            <table className="data">
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td>{s.firstIn}</td>
                    <td>{s.full_name}</td>
                    <td>
                      {s.late ? <span className="pill amber">LATE</span> : <span className="pill green">ON TIME</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
