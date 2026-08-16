import { useEffect, useState, type FormEvent } from 'react';
import { api, isPortal } from '../lib/api';
import type { SystemStatus, TeacherSession } from '../../shared/types';

interface Props {
  onLogin(session: TeacherSession): void;
  onOpenDb(): void;
  status: SystemStatus | null;
}

export function LoginScreen({ onLogin, onOpenDb, status }: Props) {
  // First-run setup: when no teacher account exists, the first user creates
  // one (username + password). After that it's a normal sign-in.
  const [setup, setSetup] = useState(false);
  const [checked, setChecked] = useState(false);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void api
      .countTeachers()
      .then((n) => {
        if (alive) {
          setSetup(n === 0);
          setChecked(true);
        }
      })
      .catch(() => setChecked(true));
    return () => {
      alive = false;
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (setup) {
        // Create the first account and sign in immediately. The teacher-management
        // APIs require a dept-head actor, so the bootstrap uses a synthetic one —
        // its scope is empty, which simply creates an unassigned teacher account.
        const t = await api.createTeacher({ username, email, password }, { id: 0, username: 'setup', role: 'dept_head' });
        onLogin({ id: t.id, username: t.username, role: 'teacher' });
        return;
      }
      const res = await api.login(username, password);
      if (res.ok && res.teacher) onLogin(res.teacher);
      else setError(res.error ?? 'Sign-in failed.');
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-title">🎓 TapIn Teacher</div>
        <div className="login-sub">
          {setup
            ? 'No teacher account yet — create the first one to get started.'
            : 'Sign in with your teacher account.'}
        </div>
        {error && <div className="error-box">{error}</div>}
        <form onSubmit={submit}>
          <div className="field">
            <label>Username</label>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          </div>
          {setup && (
            <div className="field">
              <label>Email (optional)</label>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@school.edu.ph" />
            </div>
          )}
          <div className="field">
            <label>Password</label>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button className="btn" style={{ width: '100%' }} disabled={busy || !checked || !username || !password}>
            {busy ? 'Please wait…' : setup ? 'Create first teacher account' : 'Sign in'}
          </button>
        </form>
        <div className="hint">
          <span className={`db-dot ${status?.db.online ? 'online' : 'offline'}`} />{' '}
          {status?.db.online ? (
            'Database connected'
          ) : isPortal ? (
            'Database offline — check the portal server\u2019s .env (DB_HOST / DB_USER / DB_PASSWORD)'
          ) : (
            <>Database offline — <button className="link" onClick={onOpenDb}>connect to database</button></>
          )}
        </div>
      </div>
    </div>
  );
}
