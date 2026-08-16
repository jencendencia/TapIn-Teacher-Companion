// Authentication + account management.
//
// Accounts live in the shared `users` table: role 'teacher' (created here) and
// role 'dept_head' (created by an admin on the kiosk's Users & Roles page,
// with the sections they manage assigned there). Dept heads sign in here and
// manage the teachers of their own sections. Credentials use the SAME pbkdf2
// format as the kiosk (electron/services/auth.ts), so hashes are interchangeable.
import { randomBytes, pbkdf2Sync, timingSafeEqual } from 'crypto';
import { db } from '../db/connection';
import { currentSchoolYearName } from './school-year';
import { setTeacherSections, teacherSectionsFor } from './sections';
import type { LoginResult, TeacherInfo, TeacherInput, TeacherRole, TeacherSession } from '../../shared/types';

const ITERATIONS = 100_000;
const KEY_LEN = 32;
const DIGEST = 'sha256';

interface UserRow {
  id: number;
  username: string;
  email: string;
  password_hash: string | null;
  role: string;
  created_at: string;
}

/** Hash a password into the portable format `pbkdf2$<iterations>$<saltHex>$<hashHex>`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, KEY_LEN, DIGEST);
  return `pbkdf2$${ITERATIONS}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

/** Constant-time verification of a password against a stored hash. */
export function verifyPassword(password: string, stored: string | null): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iterations = Number(parts[1]);
  const salt = Buffer.from(parts[2], 'hex');
  const expected = Buffer.from(parts[3], 'hex');
  if (!Number.isFinite(iterations) || salt.length === 0 || expected.length === 0) return false;
  const actual = pbkdf2Sync(password, salt, iterations, expected.length, DIGEST);
  return timingSafeEqual(actual, expected);
}

/** Signs in a `users` row whose role is 'teacher' or 'dept_head'.
 *  Admins/staff are refused (they use the kiosk dashboard / kiosk PIN). */
export async function login(username: string, password: string): Promise<LoginResult> {
  if (!db.isOnline()) {
    return { ok: false, error: 'Database offline — cannot sign in.' };
  }
  try {
    const rows = await db.query<UserRow[]>(
      'SELECT * FROM users WHERE username = ? LIMIT 1',
      [String(username ?? '').trim()],
    );
    const user = rows[0];
    const role: TeacherRole | null =
      user?.role === 'teacher' || user?.role === 'dept_head' ? user.role : null;
    if (!user || !role || !verifyPassword(String(password ?? ''), user.password_hash)) {
      return { ok: false, error: 'Invalid username or password.' };
    }
    const session: TeacherSession = { id: user.id, username: user.username, role };
    return { ok: true, teacher: session };
  } catch (err) {
    return { ok: false, error: `Sign-in failed: ${(err as Error).message}` };
  }
}

export async function countTeachers(): Promise<number> {
  if (!db.isOnline()) return 0;
  try {
    const rows = await db.query<{ c: number }[]>(
      "SELECT COUNT(*) c FROM users WHERE role IN ('teacher','dept_head')",
    );
    return rows[0]?.c ?? 0;
  } catch {
    return 0;
  }
}

/** Self-heals the users.email column (added by this app's schema bootstrap) in
 *  case the schema pass hadn't run yet when the first teacher was saved — a
 *  missing column would otherwise silently fail the email write. Idempotent. */
async function ensureUserEmailColumn(): Promise<void> {
  if (!db.isOnline()) return;
  try {
    const cols = await db.query<{ COLUMN_NAME: string }[]>(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email'`,
    );
    if (!cols.length) {
      try {
        await db.execute("ALTER TABLE users ADD COLUMN email VARCHAR(255) NOT NULL DEFAULT '' AFTER username");
      } catch (err) {
        // A peer machine may have just added it — not an error for us.
        if ((err as { code?: string }).code !== 'ER_DUP_FIELDNAME') throw err;
      }
    }
  } catch {
    // users table missing / DB hiccup — the write below surfaces the real error.
  }
}

/** The grade_sections a dept_head manages for the current year — their scope.
 *  Plain teachers have no management scope (returns []). */
async function actorScope(actor: TeacherSession): Promise<string[]> {
  if (actor?.role !== 'dept_head') return [];
  return teacherSectionsFor(actor.id, await currentSchoolYearName());
}

/** Guards that the actor may manage teachers at all (only dept heads can). */
function requireDeptHead(actor: TeacherSession): void {
  if (actor?.role !== 'dept_head') {
    throw new Error('Only department heads can manage teacher accounts.');
  }
}

/** True when a teacher's sections make it visible to this dept head: it is
 *  mapped to ≥1 of their sections, or it has no sections at all yet. */
function inScope(teacherSections: string[], scope: string[]): boolean {
  return teacherSections.length === 0 || teacherSections.some((s) => scope.includes(s));
}

/** Every teacher account with the sections mapped to it (current school year),
 *  scoped to what the actor may manage. Plain teachers get none; dept heads
 *  see the teachers of their own sections plus unassigned teachers. */
export async function listTeachers(actor: TeacherSession): Promise<TeacherInfo[]> {
  if (actor?.role !== 'dept_head') return [];
  const scope = await actorScope(actor);
  const rows = await db.query<UserRow[]>(
    "SELECT id, username, email, password_hash, role, created_at FROM users WHERE role = 'teacher' ORDER BY username",
  );
  const year = await currentSchoolYearName();
  const out: TeacherInfo[] = [];
  for (const r of rows) {
    const sections = await teacherSectionsFor(r.id, year);
    if (inScope(sections, scope)) {
      out.push({ id: r.id, username: r.username, email: r.email ?? '', sections, created_at: r.created_at });
    }
  }
  return out;
}

export async function createTeacher(input: TeacherInput, actor: TeacherSession): Promise<TeacherInfo> {
  requireDeptHead(actor);
  await ensureUserEmailColumn();
  const username = String(input?.username ?? '').trim();
  if (!username) throw new Error('Username is required.');
  if (username.length > 64) throw new Error('Username is too long (max 64 characters).');
  const password = String(input?.password ?? '');
  if (password.length < 4) throw new Error('Password must be at least 4 characters.');
  const email = String(input?.email ?? '').trim().slice(0, 255);
  // Only the actor's own sections can be assigned (an unassigned teacher is
  // visible to every dept head, so a scope check here prevents two dept heads
  // from fighting over one account's mappings).
  const scope = await actorScope(actor);
  const sections = (Array.isArray(input.sections) ? input.sections : [])
    .map((s) => String(s).trim()).filter(Boolean)
    .filter((s) => scope.includes(s));
  try {
    const res = await db.execute(
      'INSERT INTO users (username, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [username, email, hashPassword(password), 'teacher'],
    );
    const year = await currentSchoolYearName();
    if (sections.length) await setTeacherSections(res.insertId, sections, year);
    const [row] = await db.query<UserRow[]>('SELECT * FROM users WHERE id = ?', [res.insertId]);
    return { id: row.id, username: row.username, email: row.email ?? '', sections, created_at: row.created_at };
  } catch (err) {
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      throw new Error(`Username "${username}" is already taken.`);
    }
    throw err;
  }
}

export async function updateTeacher(id: number, patch: Partial<TeacherInput>, actor: TeacherSession): Promise<TeacherInfo> {
  requireDeptHead(actor);
  await ensureUserEmailColumn();
  const userId = Number(id);
  const [current] = await db.query<UserRow[]>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!current || current.role !== 'teacher') throw new Error('Teacher not found.');

  const year = await currentSchoolYearName();
  const scope = await actorScope(actor);
  const currentSections = await teacherSectionsFor(userId, year);
  if (!inScope(currentSections, scope)) {
    throw new Error('This teacher is not in your department.');
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  if ('username' in patch) {
    const username = String(patch.username ?? '').trim();
    if (!username) throw new Error('Username is required.');
    if (username.length > 64) throw new Error('Username is too long (max 64 characters).');
    sets.push('username = ?');
    params.push(username);
  }
  if ('password' in patch) {
    const password = String(patch.password ?? '');
    if (password && password.length < 4) throw new Error('Password must be at least 4 characters.');
    if (password) {
      sets.push('password_hash = ?');
      params.push(hashPassword(password));
    }
  }
  if ('email' in patch) {
    sets.push('email = ?');
    params.push(String(patch.email ?? '').trim().slice(0, 255));
  }
  if (sets.length) {
    params.push(userId);
    try {
      await db.execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
        throw new Error(`Username "${patch.username}" is already taken.`);
      }
      throw err;
    }
  }
  let sections = currentSections;
  if ('sections' in patch) {
    // Keep other departments' mappings intact; only the actor's own sections
    // may be added/removed from the teacher's assignment.
    const kept = currentSections.filter((s) => !scope.includes(s));
    const mine = (Array.isArray(patch.sections) ? patch.sections : [])
      .map((s) => String(s).trim()).filter(Boolean)
      .filter((s) => scope.includes(s));
    sections = [...kept, ...mine];
    await setTeacherSections(userId, sections, year);
  }
  const [row] = await db.query<UserRow[]>('SELECT * FROM users WHERE id = ?', [userId]);
  return { id: row.id, username: row.username, email: row.email ?? '', sections, created_at: row.created_at };
}

export async function deleteTeacher(id: number, actor: TeacherSession): Promise<void> {
  requireDeptHead(actor);
  const userId = Number(id);
  const [target] = await db.query<UserRow[]>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!target || target.role !== 'teacher') throw new Error('Teacher not found.');
  const year = await currentSchoolYearName();
  const scope = await actorScope(actor);
  const sections = await teacherSectionsFor(userId, year);
  if (!inScope(sections, scope)) {
    throw new Error('This teacher is not in your department.');
  }
  // teacher_sections rows cascade via the FK; delete the account itself.
  await db.execute('DELETE FROM users WHERE id = ?', [userId]);
}
