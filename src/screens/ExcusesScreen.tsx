import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { EXCUSE_CATEGORIES, type Excuse, type ExcuseCategory, type RosterStudent, type SectionSummary } from '../../shared/types';

export function ExcusesScreen({ teacherId }: { teacherId: number }) {
  const [sections, setSections] = useState<SectionSummary[] | null>(null);
  const [section, setSection] = useState('');
  const [roster, setRoster] = useState<RosterStudent[] | null>(null);
  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState<number | null>(null);
  const [excuses, setExcuses] = useState<Excuse[] | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExcuseCategory>('SICK');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    void api.listMySections(teacherId).then((s) => {
      setSections(s);
      setSection((cur) => cur || s[0]?.grade_section || '');
    });
  }, [teacherId]);

  useEffect(() => {
    if (!section) return;
    let alive = true;
    void api.getRoster(section).then((r) => { if (alive) setRoster(r); });
    return () => {
      alive = false;
    };
  }, [section]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadExcuses = useCallback(() => {
    if (!studentId) return;
    let alive = true;
    void api.listExcuses(studentId).then((e) => { if (alive) setExcuses(e); });
    return () => {
      alive = false;
    };
  }, [studentId]);

  useEffect(loadExcuses, [loadExcuses]);

  const students = (roster ?? []).filter(
    (s) => !search || s.full_name.toLowerCase().includes(search.toLowerCase()) || s.student_no.includes(search),
  );
  const selected = (roster ?? []).find((s) => s.id === studentId);

  const add = async () => {
    if (!studentId) return;
    setBusy(true);
    try {
      await api.addExcuse(studentId, date, category, note);
      setNote('');
      setToast({ text: 'Excused day saved — badges updated.' });
      loadExcuses();
    } catch (err) {
      setToast({ text: String((err as Error).message ?? err), error: true });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number) => {
    await api.removeExcuse(id);
    setToast({ text: 'Excused day removed — badges updated.' });
    loadExcuses();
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
              {s.grade_section}
            </option>
          ))}
        </select>
        <input className="input" placeholder="Search student…" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 220 }} />
      </div>

      <div className="row" style={{ alignItems: 'stretch' }}>
        <div className="card" style={{ flex: 1 }}>
          <h4 className="card-title">Students</h4>
          <div className="table-wrap">
            <table className="data">
              <tbody>
                {students.map((s) => (
                  <tr key={s.id} className={studentId === s.id ? 'active-row' : ''} style={{ cursor: 'pointer' }} onClick={() => setStudentId(s.id)}>
                    <td>{s.student_no}</td>
                    <td>{s.full_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card" style={{ flex: 1.2 }}>
          <h4 className="card-title">{selected ? `${selected.full_name} — excused days` : 'Select a student'}</h4>
          {!selected ? (
            <div className="empty">Pick a student on the left to manage their excused days.</div>
          ) : (
            <>
              <div className="row">
                <div className="field" style={{ width: 170 }}>
                  <label>Date</label>
                  <input className="input" type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} />
                </div>
                <div className="field" style={{ width: 200 }}>
                  <label>Reason</label>
                  <select className="input" value={category} onChange={(e) => setCategory(e.target.value as ExcuseCategory)}>
                    {EXCUSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>{c.replace('_', ' ')}</option>
                    ))}
                  </select>
                </div>
                <div className="field" style={{ flex: 1 }}>
                  <label>Note</label>
                  <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. medical certificate" />
                </div>
                <button className="btn" disabled={busy || !date} onClick={add}>
                  {busy ? 'Saving…' : 'Add excused day'}
                </button>
              </div>

              <div style={{ marginTop: 14 }}>
                {!excuses ? (
                  <div className="spinner" />
                ) : excuses.length === 0 ? (
                  <div className="empty">No excused days recorded.</div>
                ) : (
                  <table className="data">
                    <thead>
                      <tr><th>Date</th><th>Category</th><th>Note</th><th></th></tr>
                    </thead>
                    <tbody>
                      {excuses.map((e) => (
                        <tr key={e.id}>
                          <td>{e.excuseDate}</td>
                          <td><span className="pill indigo">{e.category.replace('_', ' ')}</span></td>
                          <td>{e.note || '—'}</td>
                          <td>
                            <button className="btn btn-danger btn-sm" onClick={() => void remove(e.id)}>
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.text}</div>}
    </div>
  );
}
