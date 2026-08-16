// TapIn Teacher Portal — a plain Node HTTP server (no Electron) that exposes
// the same backend as the desktop companion app, so teachers/department heads
// just open a URL in their browser and sign in — no install.
//
//   • Reuses the exact same services (auth, sections, attendance, badges,
//     reports) against the shared tapin_school MySQL database.
//   • JSON-RPC-ish endpoint:  POST /api/rpc  { method, params } → { result }
//     or { error: { message } } — mirrors the TeacherApi contract 1:1.
//   • Cookie sessions (httpOnly, SameSite=Lax) issued on login; the server
//     identity is authoritative — the client never picks its own actor.
//   • Exports: POST /api/export { kind: 'csv'|'xlsx'|'pdf', data } streams the
//     file as a download (PDF opens as a print-ready HTML page).
//   • Serves the built renderer (dist/) at / with a portal-mode flag.
//
// Run:  npm run build && node dist-electron/server/index.js
// Env:  DB_* (same as the desktop app) · PORT (default 4000) · PORTAL_BIND
//       (default 0.0.0.0 so LAN laptops can reach it) · SESSION_TTL_HOURS.
import * as http from 'http';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { loadEnv } from '../electron/lib/env';
import { currentConfig, db } from '../electron/db/connection';
import { ensureSchema } from '../electron/db/schema';
import { withJobLock } from '../electron/services/job-lock';
import * as auth from '../electron/services/auth';
import * as sections from '../electron/services/sections';
import * as attendance from '../electron/services/attendance';
import * as badges from '../electron/services/badges';
import * as reports from '../electron/services/reports';
import { csvText, defaultFileName, pdfHtml, xlsxBuffer } from '../electron/services/export-data';
import { readSchoolInfo } from '../electron/services/settings';
import type { ReportData, TeacherRole } from '../shared/types';

// dist-electron/server/index.js → project root.
const ROOT = path.join(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist');
const INDEX_HTML = path.join(DIST, 'index.html');

loadEnv(ROOT);

const PORT = Number(process.env.PORT || 4000);
const BIND = process.env.PORTAL_BIND || '0.0.0.0';
const SESSION_TTL_MS = (Number(process.env.SESSION_TTL_HOURS) || 12) * 3600 * 1000;
const COOKIE = 'tapin_portal';
const MAX_BODY = 10 * 1024 * 1024; // exports can carry big report payloads

// ---------------------------------------------------------------------------
// Sessions (in-memory; a server restart signs everyone out — fine for a LAN)
// ---------------------------------------------------------------------------
interface Session {
  id: number;
  username: string;
  role: TeacherRole;
  expiresAt: number;
}

const sessions = new Map<string, Session>();

function parseCookies(req: http.IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  const header = String(req.headers.cookie ?? '');
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim());
  }
  return out;
}

function sessionFrom(req: http.IncomingMessage): Session | null {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const s = sessions.get(token);
  if (!s) return null;
  if (s.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return s;
}

function setSessionCookie(res: http.ServerResponse, token: string, maxAgeSeconds: number): void {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.max(0, maxAgeSeconds)}`,
  );
}

// ---- Login rate limiting (tiny in-memory, per IP) ---------------------------
const loginAttempts = new Map<string, { count: number; windowStart: number }>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX = 10;

function allowLogin(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { count: 1, windowStart: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= LOGIN_MAX;
}

// ---------------------------------------------------------------------------
// RPC dispatch — mirrors the TeacherApi contract. The session (cookie) is the
// identity: the client never supplies its own actor for management calls.
// ---------------------------------------------------------------------------
type RpcHandler = (params: unknown[], session: Session) => Promise<unknown>;

const rpcHandlers: Record<string, RpcHandler> = {
  logout: async (_p, _s) => {
    // Session removal happens in the HTTP layer (needs the token).
    return undefined;
  },
  listTeachers: async (_p, s) => auth.listTeachers(s),
  createTeacher: async (p, s) => auth.createTeacher(p[0] as Parameters<typeof auth.createTeacher>[0], s),
  updateTeacher: async (p, s) => auth.updateTeacher(Number(p[0]), p[1] as Parameters<typeof auth.updateTeacher>[1], s),
  deleteTeacher: async (p, s) => auth.deleteTeacher(Number(p[0]), s),

  listAllSections: async () => sections.listAllSections(),
  listMySections: async (_p, s) => sections.listMySections(s.id),

  getRoster: async (p) => attendance.getRoster(String(p[0]), p[1] as string | undefined),
  getStudentDay: async (p) => attendance.getStudentDay(Number(p[0]), p[1] as string | undefined),
  manualCheckIn: async (p) => attendance.manualCheckIn(Number(p[0])),
  sectionTodayStats: async (p) => attendance.sectionTodayStats(String(p[0])),

  listExcuses: async (p) => badges.listExcuses(Number(p[0])),
  addExcuse: async (p) => badges.addExcuse(Number(p[0]), String(p[1]), p[2] as Parameters<typeof badges.addExcuse>[2], p[3] as string | undefined),
  removeExcuse: async (p) => badges.removeExcuse(Number(p[0])),
  getStudentBadges: async (p) => badges.evaluateStudentToday(Number(p[0])),
  badgeLeaderboard: async (p) => badges.badgeLeaderboard(p[0] as string | undefined, Number(p[1]) || 10),

  getSectionReport: async (p) => reports.getSectionReport(String(p[0]), String(p[1]), String(p[2])),
  getPerSectionReport: async (p) => reports.getPerSectionReport(p[0] as string[], String(p[1]), String(p[2])),
  getAbsenteeReport: async (p) => reports.getAbsenteeReport(String(p[0]), String(p[1]), String(p[2])),
  getTardinessReport: async (p) => reports.getTardinessReport(String(p[0]), String(p[1]), String(p[2])),
  getRegisterReport: async (p) => reports.getRegisterReport(String(p[0]), String(p[1]), String(p[2])),

  // The Connect-to-database dialog is desktop-only; the portal reads .env.
  connectDb: async () => {
    throw new Error('Not available in the portal — set DB_* variables in the portal server\u2019s .env file.');
  },
  resetDbConfig: async () => {
    throw new Error('Not available in the portal — set DB_* variables in the portal server\u2019s .env file.');
  },
};

function rpcResult(method: string, params: unknown[], session: Session | null): Promise<{ result: unknown } | { error: { message: string } }> {
  const handler = rpcHandlers[method];
  if (!handler) {
    return Promise.resolve({ error: { message: `Unknown method "${method}".` } });
  }
  return Promise.resolve()
    .then(() => handler(params, session as Session))
    .then((result) => ({ result }))
    .catch((err: Error) => ({ error: { message: err?.message ?? 'Internal error.' } }));
}

// ---------------------------------------------------------------------------
// Exports (browser downloads)
// ---------------------------------------------------------------------------
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

const PORTAL_SCRIPT = '<script>window.__TAPIN_PORTAL__ = true;</script>';

/** The built index.html with the portal-mode flag injected. The inline script
 *  in index.html sets a default (e.g. `?portal` in dev); this unconditional
 *  assignment runs after it, so portal mode is always on when the portal
 *  server serves the page. */
function portalIndexHtml(): string {
  let html = fs.readFileSync(INDEX_HTML, 'utf8');
  if (!html.includes('window.__TAPIN_PORTAL__ = true')) {
    html = html.replace('</head>', `${PORTAL_SCRIPT}</head>`);
  }
  return html;
}

async function handleExport(req: http.IncomingMessage, res: http.ServerResponse, _session: Session): Promise<void> {
  const body = await readJsonBody(req);
  const kind = String(body?.kind ?? '');
  const data = body?.data as ReportData | undefined;
  if (!data || typeof data !== 'object' || typeof data.kind !== 'string') {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { message: 'Invalid export payload.' } }));
    return;
  }

  const filename = defaultFileName(data, kind === 'pdf' ? 'html' : kind);
  if (kind === 'csv') {
    const text = csvText(data);
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(text);
    return;
  }
  if (kind === 'xlsx') {
    const buf = await xlsxBuffer(data);
    res.writeHead(200, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.end(buf);
    return;
  }
  if (kind === 'pdf') {
    // No headless printer on a plain Node server: stream a print-ready HTML
    // page that auto-opens the browser print dialog (Save as PDF).
    const info = await readSchoolInfo();
    const html = pdfHtml(data, { schoolName: info.schoolName, schoolYear: info.schoolYear }).replace(
      '</body>',
      '<script>window.addEventListener(\'load\', () => setTimeout(() => window.print(), 250));</script></body>',
    );
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': 'inline',
    });
    res.end(html);
    return;
  }
  res.writeHead(400, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { message: 'Unknown export kind.' } }));
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------
function readJsonBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse): void {
  const url = (req.url ?? '/').split('?')[0];
  const requested = url === '/' ? '/index.html' : url;
  const filePath = path.normalize(path.join(DIST, requested));
  if (!filePath.startsWith(DIST) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    // SPA fallback — unknown non-API paths render the app (it has no client
    // routes today, but this keeps deep links working).
    if (!url.startsWith('/api/')) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(portalIndexHtml());
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
  const isIndex = filePath === INDEX_HTML;
  if (isIndex) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(portalIndexHtml());
    return;
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
  });
  fs.createReadStream(filePath).pipe(res);
}

function clientIp(req: http.IncomingMessage): string {
  return String(req.socket.remoteAddress ?? 'unknown');
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
let server: http.Server | null = null;

const handler: http.RequestListener = async (req, res) => {
  const method = req.method ?? 'GET';
  const url = (req.url ?? '/').split('?')[0];

  // Hardening headers (LAN-grade; production would add a stricter CSP).
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');

  try {
    // Health probe (no auth).
    if (url === '/api/health' && method === 'GET') {
      sendJson(res, 200, { ok: true, db: db.isOnline() });
      return;
    }

    if (url === '/api/rpc' && method === 'POST') {
      const body = await readJsonBody(req);
      const rpcMethod = String(body?.method ?? '');
      const params: unknown[] = Array.isArray(body?.params) ? body.params : [];

      // login: validate, then mint the session + cookie.
      if (rpcMethod === 'login') {
        const ip = clientIp(req);
        if (!allowLogin(ip)) {
          sendJson(res, 429, { error: { message: 'Too many sign-in attempts. Try again in a few minutes.' } });
          return;
        }
        const result = await auth.login(String(params[0] ?? ''), String(params[1] ?? ''));
        if (result.ok && result.teacher) {
          const token = crypto.randomBytes(24).toString('hex');
          sessions.set(token, {
            id: result.teacher.id,
            username: result.teacher.username,
            role: result.teacher.role,
            expiresAt: Date.now() + SESSION_TTL_MS,
          });
          setSessionCookie(res, token, Math.floor(SESSION_TTL_MS / 1000));
        }
        sendJson(res, 200, { result });
        return;
      }

      if (rpcMethod === 'countTeachers' || rpcMethod === 'getStatus' || rpcMethod === 'getDbConfig') {
        let result: unknown;
        if (rpcMethod === 'countTeachers') result = await auth.countTeachers();
        else if (rpcMethod === 'getStatus') result = { db: db.getStatus() };
        else {
          const cfg = currentConfig();
          const fromEnv = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].some((k) => process.env[k] !== undefined);
          result = {
            host: cfg.host,
            port: cfg.port,
            user: cfg.user,
            database: cfg.database,
            hasSavedPassword: false,
            isSaved: false,
            source: fromEnv ? 'env' : 'defaults',
            online: db.isOnline(),
          };
        }
        sendJson(res, 200, { result });
        return;
      }

      // Everything else needs a session.
      const session = sessionFrom(req);
      if (!session) {
        sendJson(res, 401, { error: { message: 'Session expired — sign in again.' } });
        return;
      }

      if (rpcMethod === 'logout') {
        const token = parseCookies(req)[COOKIE];
        if (token) sessions.delete(token);
        setSessionCookie(res, token, 0);
        sendJson(res, 200, { result: undefined });
        return;
      }

      const out = await rpcResult(rpcMethod, params, session);
      sendJson(res, 200, out);
      return;
    }

    if (url === '/api/export' && method === 'POST') {
      const session = sessionFrom(req);
      if (!session) {
        sendJson(res, 401, { error: { message: 'Session expired — sign in again.' } });
        return;
      }
      await handleExport(req, res, session);
      return;
    }

    if (url.startsWith('/api/')) {
      sendJson(res, 404, { error: { message: 'Not found.' } });
      return;
    }

    serveStatic(req, res);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 400, { error: { message: (err as Error).message ?? 'Bad request.' } });
    } else {
      res.destroy();
    }
  }
};

// ---------------------------------------------------------------------------
// Portal lifecycle — embedded in the desktop app (auto-start) or standalone
// ---------------------------------------------------------------------------
export function isPortalRunning(): boolean {
  return server !== null;
}

/** Starts the portal HTTP server. Safe to call once. When embedded in the
 *  desktop app the DB + schema are already handled by the app's own boot; the
 *  standalone `npm run portal` script boots the DB itself. Set
 *  PORTAL_ENABLED=0 (or take the port) to disable without crashing the app. */
export function startPortal(): void {
  if (server || String(process.env.PORTAL_ENABLED) === '0') return;
  const srv = http.createServer(handler);
  server = srv;
  srv.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[tapin-portal] port ${PORT} already in use — portal disabled on this machine.`);
    } else {
      console.error('[tapin-portal] server error:', err.message);
    }
    server = null;
  });
  srv.listen(PORT, BIND, () => {
    console.log(`[tapin-portal] TapIn Teacher portal on http://${BIND}:${PORT}`);
    if (require.main !== module) {
      console.log(`[tapin-portal] MySQL ${db.isOnline() ? 'connected' : 'offline'} (${currentConfig().host}:${currentConfig().port}/${currentConfig().database})`);
    }
  });
}

export function stopPortal(): void {
  if (!server) return;
  const srv = server;
  server = null;
  srv.close(() => undefined);
}

async function bootDatabase(): Promise<void> {
  db.on('status', (s: { online: boolean }) => {
    // Self-heal the schema on reconnect too (DB was offline during boot).
    if (s.online) {
      void withJobLock('tapin:schema', () => ensureSchema(db.query.bind(db)), 60)
        .catch((err) => console.error('[tapin-portal] schema apply failed:', err));
    }
  });
  db.start();
  const deadline = Date.now() + 30000;
  while (!db.isOnline() && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  if (db.isOnline()) {
    try {
      await withJobLock('tapin:schema', () => ensureSchema(db.query.bind(db)), 60);
    } catch (err) {
      console.error('[tapin-portal] schema init failed:', err);
    }
  }
}

// Standalone run: `npm run portal` (node dist-electron/server/index.js). The
// desktop app imports startPortal/stopPortal instead and never hits this.
if (require.main === module) {
  const { loadEnv } = require('../electron/lib/env') as typeof import('../electron/lib/env');
  loadEnv(path.join(__dirname, '..', '..'));
  startPortal();
  void bootDatabase();
  process.on('SIGINT', () => {
    void db.stop().finally(() => {
      stopPortal();
      process.exit(0);
    });
  });
  process.on('SIGTERM', () => {
    void db.stop().finally(() => {
      stopPortal();
      process.exit(0);
    });
  });
}
