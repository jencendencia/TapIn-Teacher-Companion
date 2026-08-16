import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import type { TeacherInfo, TeacherSession } from '../../shared/types';

export function TeachersScreen({ session }: { session: TeacherSession }) {
  const [teachers, setTeachers] = useState<TeacherInfo[] | null>(null);
  const [mySections, setMySections] = useState<string[]>([]);
  const [editing, setEditing] = useState<TeacherInfo | null>(null);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [sections, setSections] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (session.role !== 'dept_head') return;
    let alive = true;
    // The assignable sections are the ones this department head manages — set
    // by the kiosk admin on the Users & Roles page (teacher_sections table).
    void Promise.all([api.listTeachers(session), api.listMySections(session.id)]).then(([t, s]) => {
      if (alive) {
        setTeachers(t);
        setMySections(s.map((x) => x.grade_section));
      }
    });
    return () => {
      alive = false;
    };
  }, [session]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Plain teachers can't manage accounts — the nav hides this screen, but
  // guard anyway so a stale session can't reach the form.
  if (session.role !== 'dept_head') {
    return (
      <div className="card">
        <div className="empty">Only department heads can manage teacher accounts.</div>
      </div>
    );
  }

  const reset = () => {
    setEditing(null);
    setUsername('');
    setEmail('');
    setPassword('');
    setSections([]);
    setError(null);
  };

  const startEdit = (t: TeacherInfo) => {
    setEditing(t);
    setUsername(t.username);
    setEmail(t.email);
    setPassword('');
    setSections([...t.sections]);
    setError(null);
  };

  const toggleSection = (sec: string) => {
    setSections((cur) => (cur.includes(sec) ? cur.filter((s) => s !== sec) : [...cur, sec]));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        const updated = await api.updateTeacher(editing.id, { username, email, password: password || undefined, sections }, session);
        setTeachers((cur) => (cur ?? []).map((t) => (t.id === updated.id ? updated : t)));
        setToast(`Updated ${updated.username}.`);
      } else {
        const created = await api.createTeacher({ username, email, password, sections }, session);
        setTeachers((cur) => [...(cur ?? []), created]);
        setToast(`Created ${created.username}.`);
      }
      reset();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t: TeacherInfo) => {
    if (!window.confirm(`Delete teacher "${t.username}"? Their section mappings are removed too.`)) return;
    try {
      await api.deleteTeacher(t.id, session);
      setTeachers((cur) => (cur ?? []).filter((x) => x.id !== t.id));
      if (editing?.id === t.id) reset();
      setToast(`Deleted ${t.username}.`);
    } catch (err) {
      setError(String((err as Error).message ?? err));
    }
  };

  return (
    <div>
      <div className="row" style={{ alignItems: 'stretch' }}>
        <div className="card" style={{ flex: 1 }}>
          <h4 className="card-title">{editing ? `Edit ${editing.username}` : 'Add a teacher'}</h4>
          <form onSubmit={submit}>
            <div className="field">
              <label>Username</label>
              <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
            </div>
            <div className="field">
              <label>Email (optional)</label>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="maria.reyes@school.edu.ph" />
              <span className="hint">
                Used as the adviser email when this teacher is assigned to a section — the kiosk sends
                the section's attendance report here.
              </span>
            </div>
            <div className="field">
              <label>{editing ? 'New password (blank = keep current)' : 'Password'}</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="field">
              <label>Sections you manage</label>
              <div className="chip-row">
                {mySections.length === 0 && (
                  <span className="hint">No sections assigned to you yet — ask the admin to map your account on the kiosk's Users & Roles page.</span>
                )}
                {mySections.map((sec) => (
                  <button key={sec} type="button" className={`chip ${sections.includes(sec) ? 'on' : ''}`} onClick={() => toggleSection(sec)}>
                    {sec}
                  </button>
                ))}
              </div>
              <span className="hint">Teachers can only be assigned to sections your department manages.</span>
            </div>
            {error && <div className="error-box">{error}</div>}
            <div className="row">
              <button className="btn" type="submit" disabled={busy || !username || (!editing && !password)}>
                {busy ? 'Saving…' : editing ? 'Save changes' : 'Create teacher'}
              </button>
              {editing && (
                <button className="btn btn-ghost" type="button" onClick={reset}>
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="card" style={{ flex: 1.4 }}>
          <h4 className="card-title">Teachers in your department</h4>
          {!teachers ? (
            <div className="spinner" />
          ) : teachers.length === 0 ? (
            <div className="empty">No teacher accounts in your department yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>Username</th><th>Sections</th><th></th><th></th></tr>
                </thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.id}>
                      <td>
                        {t.username}
                        {t.id === session.id && <span className="pill slate" style={{ marginLeft: 8 }}>you</span>}
                        {t.email && <div className="hint" style={{ margin: 0 }}>{t.email}</div>}
                      </td>
                      <td>{t.sections.length ? t.sections.join(', ') : <span className="pill slate">no sections</span>}</td>
                      <td>
                        <button className="btn btn-ghost btn-sm" onClick={() => startEdit(t)}>
                          Edit
                        </button>
                      </td>
                      <td>
                        <button className="btn btn-danger btn-sm" onClick={() => void remove(t)} disabled={t.id === session.id}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
