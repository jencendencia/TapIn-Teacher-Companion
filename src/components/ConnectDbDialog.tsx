import { useEffect, useState } from 'react';
import { api, isElectron } from '../lib/api';
import type { DbConfigInfo } from '../../shared/types';

/** Connect-to-database dialog. On success the main process re-applies the
 *  schema against the new server and reloads the window, so no extra work
 *  happens here (in browser mock mode it just closes). */
export function ConnectDbDialog({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<DbConfigInfo | null>(null);
  const [host, setHost] = useState('');
  const [port, setPort] = useState(3306);
  const [user, setUser] = useState('root');
  const [database, setDatabase] = useState('tapin_school');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.getDbConfig().then((c) => {
      setInfo(c);
      setHost(c.host);
      setPort(c.port);
      setUser(c.user);
      setDatabase(c.database);
    });
  }, []);

  const connect = async () => {
    setBusy(true);
    setError(null);
    const res = await api.connectDb({ host, port, user, password, database });
    if (!res.ok) {
      setError(res.error ?? 'Connection failed.');
      setBusy(false);
      return;
    }
    // In Electron the main process reloads the window; in mock mode just close.
    if (!isElectron) onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h3>Connect to database</h3>
        <div className="sub">
          Point this app at the shared <code>tapin_school</code> database (the same server the kiosk uses).
        </div>
        {error && <div className="error-box">{error}</div>}
        <div className="field">
          <label>Host</label>
          <input className="input" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.129" />
        </div>
        <div className="row">
          <div className="field" style={{ width: 120 }}>
            <label>Port</label>
            <input className="input" type="number" value={port} onChange={(e) => setPort(Number(e.target.value) || 3306)} />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label>User</label>
            <input className="input" value={user} onChange={(e) => setUser(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label>Database</label>
          <input className="input" value={database} onChange={(e) => setDatabase(e.target.value)} />
        </div>
        <div className="field">
          <label>Password</label>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={info?.hasSavedPassword ? 'Leave blank to reuse the saved password' : 'Password'}
          />
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" onClick={connect} disabled={busy || !host || !database}>
            {busy ? 'Connecting…' : 'Connect'}
          </button>
        </div>
      </div>
    </div>
  );
}
