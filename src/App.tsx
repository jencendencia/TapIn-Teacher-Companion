import { useEffect, useState } from 'react';
import { api, isPortal, onPortalAuthExpired } from './lib/api';
import { ConnectDbDialog } from './components/ConnectDbDialog';
import { LoginScreen } from './screens/LoginScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { RosterScreen } from './screens/RosterScreen';
import { ExcusesScreen } from './screens/ExcusesScreen';
import { ReportsScreen } from './screens/ReportsScreen';
import { BadgesScreen } from './screens/BadgesScreen';
import { TeachersScreen } from './screens/TeachersScreen';
import type { SystemStatus, TeacherSession } from '../shared/types';

// Survives the window reload that follows a successful DB reconnect.
const SESSION_KEY = 'tapin-teacher:session';

type Tab = 'dashboard' | 'roster' | 'excuses' | 'reports' | 'badges' | 'teachers';

const NAV: Array<{ tab: Tab; label: string; icon: string; deptHeadOnly?: boolean }> = [
  { tab: 'dashboard', label: 'Dashboard', icon: '📊' },
  { tab: 'roster', label: 'Roster', icon: '👥' },
  { tab: 'excuses', label: 'Excused Days', icon: '🩹' },
  { tab: 'reports', label: 'Reports', icon: '📄' },
  { tab: 'badges', label: 'Badges', icon: '🏅' },
  { tab: 'teachers', label: 'Teachers', icon: '🧑‍🏫', deptHeadOnly: true },
];

function readSession(): TeacherSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as TeacherSession) : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [session, setSession] = useState<TeacherSession | null>(readSession);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [dbDialogOpen, setDbDialogOpen] = useState(false);
  // Mobile drawer: the sidebar overlays the screen on narrow viewports and is
  // opened with the hamburger button (auto-closes after picking a page).
  const [navOpen, setNavOpen] = useState(false);

  // Poll DB status every 5 s so the header dot + login screen stay honest.
  useEffect(() => {
    let alive = true;
    const tick = () => void api.getStatus().then((s) => { if (alive) setStatus(s); }).catch(() => undefined);
    tick();
    const t = setInterval(tick, 5000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  // Web portal: when the server rejects the session (expired / signed out on
  // another tab), clear the local session and bounce back to the login screen.
  useEffect(() => {
    if (!isPortal) return;
    return onPortalAuthExpired(() => {
      sessionStorage.removeItem(SESSION_KEY);
      window.location.reload();
    });
  }, []);

  const handleLogin = (s: TeacherSession) => {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
    setSession(s);
    setTab('dashboard');
  };

  const handleLogout = () => {
    sessionStorage.removeItem(SESSION_KEY);
    void api.logout();
    setSession(null);
    setTab('dashboard');
  };

  if (!session) {
    return (
      <>
        <LoginScreen onLogin={handleLogin} onOpenDb={() => setDbDialogOpen(true)} status={status} />
        {dbDialogOpen && <ConnectDbDialog onClose={() => setDbDialogOpen(false)} />}
      </>
    );
  }

  return (
    <div className="app-shell">
      {/* Backdrop behind the mobile drawer (hidden on desktop). */}
      {navOpen && <div className="sidebar-backdrop" onClick={() => setNavOpen(false)} />}
      <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
        <div className="brand">
          <span className="brand-mark">🎓</span>
          <div>
            <div className="brand-name">TapIn Teacher</div>
            <div className="brand-sub">Companion</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.filter((n) => !n.deptHeadOnly || session.role === 'dept_head').map((n) => (
            <button
              key={n.tab}
              className={`nav-item ${tab === n.tab ? 'active' : ''}`}
              onClick={() => {
                setTab(n.tab);
                setNavOpen(false);
              }}
            >
              <span className="nav-icon">{n.icon}</span>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className={`db-dot ${status?.db.online ? 'online' : 'offline'}`} />
          <span>{status?.db.online ? 'Connected' : 'Database offline'}</span>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button className="btn btn-ghost hamburger" onClick={() => setNavOpen(true)} aria-label="Open menu">
              ☰
            </button>
            <div className="topbar-title">
              {NAV.find((n) => n.tab === tab)?.label ?? ''}
            </div>
          </div>
          <div className="topbar-actions">
            {!isPortal && (
              <button className="btn btn-ghost" onClick={() => setDbDialogOpen(true)}>
                Connect to database
              </button>
            )}
            <span className="user-chip">{session.username}</span>
            <button className="btn btn-ghost" onClick={handleLogout}>
              Sign out
            </button>
          </div>
        </header>
        <main className="content">
          {tab === 'dashboard' && <DashboardScreen teacherId={session.id} />}
          {tab === 'roster' && <RosterScreen teacherId={session.id} />}
          {tab === 'excuses' && <ExcusesScreen teacherId={session.id} />}
          {tab === 'reports' && <ReportsScreen teacherId={session.id} />}
          {tab === 'badges' && <BadgesScreen teacherId={session.id} />}
          {tab === 'teachers' && <TeachersScreen session={session} />}
        </main>
      </div>
      {dbDialogOpen && <ConnectDbDialog onClose={() => setDbDialogOpen(false)} />}
    </div>
  );
}
