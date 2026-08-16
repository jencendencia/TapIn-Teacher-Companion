import { Fragment, useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { fmtDay } from '../../shared/badge-windows';
import type { RosterStudent, SectionSummary, StudentScan } from '../../shared/types';

export function RosterScreen({ teacherId }: { teacherId: number }) {
  const [sections, setSections] = useState<SectionSummary[] | null>(null);
  const [section, setSection] = useState('');
  const [date, setDate] = useState(fmtDay(new Date()));
  const [roster, setRoster] = useState<RosterStudent[] | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [day, setDay] = useState<StudentScan[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    void api.listMySections(teacherId).then((s) => {
      setSections(s);
      setSection((cur) => cur || s[0]?.grade_section || '');
    });
  }, [teacherId]);

  const load = useCallback(() => {
    if (!section) return;
    let alive = true;
    void api.getRoster(section, date).then((r) => { if (alive) setRoster(r); });
    return () => {
      alive = false;
    };
  }, [section, date]);

  useEffect(load, [load]);

  // Auto-dismiss the toast after 4 s.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const openDay = async (id: number) => {
    if (expanded === id) {
      setExpanded(null);
      setDay(null);
      return;
    }
    setExpanded(id);
    setDay(null);
    setDay(await api.getStudentDay(id, date));
  };

  const checkIn = async (id: number) => {
    setBusyId(id);
    const res = await api.manualCheckIn(id);
    if (!res.ok) {
      setToast({ text: res.error ?? 'Check-in failed.', error: true });
    } else {
      setToast({ text: `${res.entryType === 'IN' ? 'Checked IN' : 'Checked OUT'} ${res.time}${res.flag ? ` · ${res.flag}` : ''} (manual)` });
    }
    setBusyId(null);
    load();
  };

  if (!sections || sections.length === 0) {
    return <div className="card"><div className="empty">No sections assigned to you yet.</div></div>;
  }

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
        <span className="picker-label">Date</span>
        <input className="input" type="date" value={date} max={fmtDay(new Date())} onChange={(e) => setDate(e.target.value)} />
      </div>

      {!roster ? (
        <div className="spinner" />
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>#</th>
                <th>Student No</th>
                <th>Name</th>
                <th>IN</th>
                <th>OUT</th>
                <th>Status</th>
                <th>Scans</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {roster.map((s, i) => (
                <Fragment key={s.id}>
                  <tr>
                    <td>{i + 1}</td>
                    <td>{s.student_no}</td>
                    <td>{s.full_name}</td>
                    <td>{s.firstIn ?? '—'}</td>
                    <td>{s.lastOut ?? '—'}</td>
                    <td>
                      {!s.present ? (
                        <span className="pill red">ABSENT</span>
                      ) : s.late ? (
                        <span className="pill amber">LATE</span>
                      ) : s.early ? (
                        <span className="pill indigo">EARLY</span>
                      ) : (
                        <span className="pill green">PRESENT</span>
                      )}
                    </td>
                    <td>
                      <button className="btn btn-ghost btn-sm" onClick={() => void openDay(s.id)}>
                        {expanded === s.id ? 'Hide' : `${s.scans.length} scan${s.scans.length === 1 ? '' : 's'}`}
                      </button>
                    </td>
                    <td>
                      <button className="btn btn-sm" disabled={busyId === s.id} onClick={() => void checkIn(s.id)}>
                        {busyId === s.id ? '…' : s.firstIn && !s.lastOut ? 'Check OUT' : 'Check IN'}
                      </button>
                    </td>
                  </tr>
                  {expanded === s.id && (
                    <tr>
                      <td colSpan={8}>
                        <div className="card" style={{ background: '#111c33' }}>
                          <h4 className="card-title">{s.full_name} — scans on {date}</h4>
                          {!day ? (
                            <div className="spinner" />
                          ) : day.length === 0 ? (
                            <div className="empty">No scans on this day.</div>
                          ) : (
                            <table className="data">
                              <thead>
                                <tr><th>Time</th><th>Type</th><th>Flag</th><th>Source</th></tr>
                              </thead>
                              <tbody>
                                {day.map((x) => (
                                  <tr key={x.id}>
                                    <td>{x.time}</td>
                                    <td>{x.entryType}</td>
                                    <td>{x.flag ? <span className={`pill ${x.flag === 'LATE' ? 'amber' : 'indigo'}`}>{x.flag}</span> : <span className="pill green">ON TIME</span>}</td>
                                    <td>{x.source}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.text}</div>}
    </div>
  );
}
