// TapIn Teacher Companion — Electron main process.
import { app, BrowserWindow, Menu } from 'electron';
import * as path from 'path';
import { loadEnv } from './lib/env';
import { db } from './db/connection';
import { configureDbFromDisk } from './db/config';
import { ensureSchema } from './db/schema';
import { withJobLock } from './services/job-lock';
import { registerIpc } from './ipc';
import { startPortal, stopPortal } from '../server';

loadEnv(app.getAppPath());

let mainWindow: BrowserWindow | null = null;

// Serializes schema applications (boot + reconnect + dialog connect). The
// statements are idempotent (CREATE TABLE IF NOT EXISTS + information_schema-
// guarded ALTER), and a MySQL GET_LOCK makes the check-then-act ALTER window
// safe ACROSS machines (a kiosk booting at the same time can't race the
// users.role change). Waits up to 60 s for a busy peer.
let schemaApplying: Promise<void> | null = null;
function applySchema(): Promise<void> {
  if (!schemaApplying) {
    schemaApplying = withJobLock('tapin:schema', () => ensureSchema(db.query.bind(db)), 60)
      .then(() => undefined)
      .catch((err) => console.error('[tapin-teacher] schema apply failed:', err))
      .finally(() => {
        schemaApplying = null;
      });
  }
  return schemaApplying;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#020617',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // No DevTools in packaged builds (same hardening as the kiosk).
      devTools: !app.isPackaged,
    },
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    // main.js lives at dist-electron/electron/, so dist/ is two levels up.
    void mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function broadcastStatus(): Promise<void> {
  const s = db.getStatus();
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('tapinTeacher:status', { db: { online: s.online, detail: s.detail } });
  }
}

async function bootDatabase(): Promise<void> {
  // A connection saved from the title-bar Connect-to-database dialog (per
  // machine, userData/db-config.json) is applied before the first connect.
  await configureDbFromDisk();
  db.on('status', (s: { online: boolean }) => {
    // Self-heal the schema on reconnect too (DB was offline during boot).
    if (s.online) void applySchema();
    void broadcastStatus();
  });
  db.start();
  // Wait for the first successful connect (bounded), then ensure our schema.
  const deadline = Date.now() + 30000;
  while (!db.isOnline() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (db.isOnline()) {
    try {
      await applySchema();
    } catch (err) {
      console.error('[tapin-teacher] schema init failed:', err);
    }
  }
}

app.whenReady().then(async () => {
  // Strip the application menu and block right-click context menus.
  Menu.setApplicationMenu(null);
  app.on('web-contents-created', (_event, contents) => {
    contents.on('context-menu', (e) => e.preventDefault());
  });

  registerIpc({
    // After a successful connect/reconnect from the Connect-to-database
    // dialog: re-apply our additive schema against the (possibly different)
    // server, then reload the window so every page refetches.
    onDbConnected: async () => {
      try {
        await applySchema();
      } catch (err) {
        console.error('[tapin-teacher] post-connect bootstrap failed:', err);
      }
      setTimeout(() => {
        for (const win of BrowserWindow.getAllWindows()) {
          if (!win.isDestroyed()) win.reload();
        }
      }, 150);
    },
  });

  createWindow();
  void bootDatabase();
  // Web portal: this same app doubles as the no-install portal for other
  // teachers/dept heads. Run it on one machine with DB access and everyone
  // else just opens http://<this-machine-ip>:4000 in a browser.
  startPortal();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('will-quit', () => {
  stopPortal();
  void db.stop();
});
