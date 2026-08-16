// Renderer-side API client.
//  - Inside Electron: delegates to window.tapinTeacher (preload bridge → main).
//  - In a plain browser (vite dev / preview): uses a small in-memory mock so
//    the UI can be previewed with no Electron or MySQL.
import type {
  AbsenteeReport,
  AttendanceFlag,
  Badge,
  BadgeLeaderboardRow,
  DbConfigInfo,
  DbConfigInput,
  DbConnectResult,
  EntryType,
  Excuse,
  ExcuseCategory,
  ExportResult,
  LoginResult,
  ManualCheckResult,
  PerSectionReport,
  RegisterReport,
  ReportData,
  RosterStudent,
  ScanSource,
  SectionReport,
  SectionSummary,
  SectionTodayStats,
  StudentBadgeSummary,
  StudentScan,
  SystemStatus,
  TardinessReport,
  TeacherApi,
  TeacherInfo,
  TeacherInput,
  TeacherSession,
} from '../../shared/types';
import { addDays, fmtDay, parseDay } from '../../shared/badge-windows';
import { HttpApi, onPortalAuthExpired } from './http-api';

export { onPortalAuthExpired };

export const isElectron = typeof window !== 'undefined' && !!window.tapinTeacher;
/** True when served by the portal server (web mode — HTTP instead of IPC). */
export const isPortal =
  !isElectron &&
  typeof window !== 'undefined' &&
  (window as { __TAPIN_PORTAL__?: boolean }).__TAPIN_PORTAL__ === true;

// ---------------------------------------------------------------------------
// Light browser mock — enough to preview every screen with no backend.
// ---------------------------------------------------------------------------
interface MockStudent {
  id: number;
  student_no: string;
  full_name: string;
  gender: string;
  grade_section: string;
  lrn: string;
  photo_url: string | null;
}
interface MockLog {
  id: number;
  student_id: number;
  entry_type: EntryType;
  scanned_at: string;
  source: ScanSource;
}
interface MockTeacher {
  id: number;
  username: string;
  email: string;
  password: string;
  /** 'teacher' or 'dept_head'. */
  role: 'teacher' | 'dept_head';
  sections: string[];
  created_at: string;
}

const MOCK_LATE_CUTOFF = 7 * 60 + 15; // 07:00 bell + 15 min grace
const MOCK_EARLY_CUTOFF = 16 * 60;

function flagFor(entryType: EntryType, at: string): AttendanceFlag {
  const hm = String(at).slice(11, 16);
  const mins = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  if (entryType === 'IN' && mins > MOCK_LATE_CUTOFF) return 'LATE';
  if (entryType === 'OUT' && mins < MOCK_EARLY_CUTOFF) return 'EARLY';
  return '';
}
function minutesLate(at: string): number {
  const hm = String(at).slice(11, 16);
  const mins = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  return Math.max(0, mins - MOCK_LATE_CUTOFF);
}

class MockApi implements TeacherApi {
  private teachers: MockTeacher[];
  private teacherSeq = 2;
  private allSections = ['Grade 7 - Section A', 'Grade 8 - Section B'];
  private students: MockStudent[];
  private logs: MockLog[] = [];
  private logSeq = 1;
  private excuses: Excuse[] = [];
  private excuseSeq = 1;
  private badges: Badge[] = [];
  private badgeSeq = 1;

  constructor() {
    this.teachers = [
      { id: 1, username: 'teacher', email: 'teacher@school.edu.ph', password: 'teacher', role: 'teacher', sections: ['Grade 7 - Section A'], created_at: new Date().toISOString() },
      { id: 2, username: 'head', email: 'head@school.edu.ph', password: 'head', role: 'dept_head', sections: ['Grade 7 - Section A'], created_at: new Date().toISOString() },
    ];
    this.teacherSeq = 3;
    this.students = [
      { id: 1, student_no: '2024-0112', full_name: 'Juan Dela Cruz', gender: 'male', grade_section: 'Grade 7 - Section A', lrn: '136542110123', photo_url: null },
      { id: 2, student_no: '2024-0113', full_name: 'Maria Santos', gender: 'female', grade_section: 'Grade 7 - Section A', lrn: '136542110124', photo_url: null },
      { id: 3, student_no: '2024-0114', full_name: 'Pedro Reyes', gender: 'male', grade_section: 'Grade 7 - Section A', lrn: '136542110125', photo_url: null },
      { id: 4, student_no: '2024-0215', full_name: 'Carlos Garcia', gender: 'male', grade_section: 'Grade 8 - Section B', lrn: '136542110126', photo_url: null },
    ];

    const day = (offset: number) => fmtDay(addDays(new Date(), offset));
    const push = (studentId: number, entryType: EntryType, at: string, source: ScanSource = 'SCANNER') => {
      this.logs.push({ id: this.logSeq++, student_id: studentId, entry_type: entryType, scanned_at: at, source });
    };
    // Today: Juan late IN + no OUT yet; Maria early IN; Pedro absent.
    push(1, 'IN', `${day(0)} 07:20:00`);
    push(2, 'IN', `${day(0)} 06:48:00`);
    // Yesterday: everyone in/out.
    push(1, 'IN', `${day(-1)} 06:55:00`);
    push(1, 'OUT', `${day(-1)} 16:10:00`);
    push(2, 'IN', `${day(-1)} 07:02:00`);
    push(2, 'OUT', `${day(-1)} 16:05:00`);
    push(3, 'IN', `${day(-1)} 06:58:00`);
    push(3, 'OUT', `${day(-1)} 16:12:00`);
    push(4, 'IN', `${day(-1)} 07:10:00`);
    push(4, 'OUT', `${day(-1)} 16:00:00`);
    // Two days ago: Juan late; Maria out early.
    push(1, 'IN', `${day(-2)} 07:30:00`);
    push(1, 'OUT', `${day(-2)} 16:08:00`);
    push(2, 'IN', `${day(-2)} 06:52:00`);
    push(2, 'OUT', `${day(-2)} 15:45:00`);
    push(3, 'IN', `${day(-2)} 07:00:00`);
    push(3, 'OUT', `${day(-2)} 16:15:00`);

    // Juan's missed day (-1) is excused — demonstrates the lenient badge rule.
    this.excuses.push({ id: this.excuseSeq++, studentId: 1, excuseDate: day(-1), category: 'SICK', note: 'Flu — adviser approved' });
    this.badges.push({ id: this.badgeSeq++, studentId: 2, schoolYear: '2026 - 2027', badgeCode: 'ATT_M', periodStart: `${day(-31).slice(0, 7)}-01`, earnedAt: new Date().toISOString() });
  }

  // ---- Status + DB connection ---------------------------------------------
  async getStatus(): Promise<SystemStatus> {
    return { db: { online: true, detail: 'MySQL connected (mock mode)' } };
  }
  async getDbConfig(): Promise<DbConfigInfo> {
    return { host: '127.0.0.1', port: 3306, user: 'root', database: 'tapin_school', hasSavedPassword: false, isSaved: false, source: 'env', online: true };
  }
  async connectDb(_input: DbConfigInput): Promise<DbConnectResult> {
    await new Promise((r) => setTimeout(r, 500));
    return { ok: true };
  }
  async resetDbConfig(): Promise<DbConnectResult> {
    return { ok: true };
  }

  // ---- Auth ----------------------------------------------------------------
  async login(username: string, password: string): Promise<LoginResult> {
    await new Promise((r) => setTimeout(r, 350));
    const t = this.teachers.find((x) => x.username === username.trim());
    if (t && t.password === password) {
      return { ok: true, teacher: { id: t.id, username: t.username, role: t.role } };
    }
    return { ok: false, error: 'Invalid username or password.' };
  }
  async logout(): Promise<void> {}

  // ---- Teachers + sections ---------------------------------------------------
  async countTeachers(): Promise<number> {
    return this.teachers.length;
  }
  /** The actor's own sections (dept heads) — plain teachers have none. */
  private actorScope(actor: TeacherSession): string[] {
    const me = this.teachers.find((t) => t.id === actor?.id);
    return actor?.role === 'dept_head' ? [...(me?.sections ?? [])] : [];
  }
  async listTeachers(actor: TeacherSession): Promise<TeacherInfo[]> {
    if (actor?.role !== 'dept_head') return [];
    const scope = this.actorScope(actor);
    return this.teachers
      .filter((t) => t.role === 'teacher')
      .filter((t) => t.sections.length === 0 || t.sections.some((s) => scope.includes(s)))
      .map((t) => ({ id: t.id, username: t.username, email: t.email, sections: [...t.sections], created_at: t.created_at }));
  }
  async createTeacher(input: TeacherInput, actor: TeacherSession): Promise<TeacherInfo> {
    if (actor?.role !== 'dept_head') throw new Error('Only department heads can manage teacher accounts.');
    const username = String(input.username ?? '').trim();
    if (!username) throw new Error('Username is required.');
    if (this.teachers.some((t) => t.username === username)) throw new Error(`Username "${username}" is already taken.`);
    if (String(input.password ?? '').length < 4) throw new Error('Password must be at least 4 characters.');
    const scope = this.actorScope(actor);
    const sections = (input.sections ?? []).filter((s) => scope.includes(s));
    const t: MockTeacher = { id: this.teacherSeq++, username, email: String(input.email ?? '').trim(), password: String(input.password), role: 'teacher', sections, created_at: new Date().toISOString() };
    this.teachers.push(t);
    return { id: t.id, username: t.username, email: t.email, sections: [...t.sections], created_at: t.created_at };
  }
  async updateTeacher(id: number, patch: Partial<TeacherInput>, actor: TeacherSession): Promise<TeacherInfo> {
    if (actor?.role !== 'dept_head') throw new Error('Only department heads can manage teacher accounts.');
    const t = this.teachers.find((x) => x.id === id && x.role === 'teacher');
    if (!t) throw new Error('Teacher not found.');
    const scope = this.actorScope(actor);
    if (t.sections.length > 0 && !t.sections.some((s) => scope.includes(s))) {
      throw new Error('This teacher is not in your department.');
    }
    if ('username' in patch) {
      const username = String(patch.username ?? '').trim();
      if (!username) throw new Error('Username is required.');
      if (this.teachers.some((x) => x.username === username && x.id !== id)) throw new Error(`Username "${username}" is already taken.`);
      t.username = username;
    }
    if ('password' in patch && patch.password) t.password = patch.password;
    if ('email' in patch) t.email = String(patch.email ?? '').trim();
    if ('sections' in patch) {
      const kept = t.sections.filter((s) => !scope.includes(s));
      const mine = (patch.sections ?? []).filter((s) => scope.includes(s));
      t.sections = [...kept, ...mine];
    }
    return { id: t.id, username: t.username, email: t.email, sections: [...t.sections], created_at: t.created_at };
  }
  async deleteTeacher(id: number, actor: TeacherSession): Promise<void> {
    if (actor?.role !== 'dept_head') throw new Error('Only department heads can manage teacher accounts.');
    const t = this.teachers.find((x) => x.id === id && x.role === 'teacher');
    if (!t) throw new Error('Teacher not found.');
    const scope = this.actorScope(actor);
    if (t.sections.length > 0 && !t.sections.some((s) => scope.includes(s))) {
      throw new Error('This teacher is not in your department.');
    }
    this.teachers = this.teachers.filter((x) => x.id !== id);
  }
  async listAllSections(): Promise<string[]> {
    return [...this.allSections];
  }
  async listMySections(teacherId: number): Promise<SectionSummary[]> {
    const t = this.teachers.find((x) => x.id === teacherId);
    return (t?.sections ?? []).map((sec) => ({
      grade_section: sec,
      school_year: '2026 - 2027',
      enrolled: this.students.filter((s) => s.grade_section === sec).length,
    }));
  }

  // ---- Attendance -------------------------------------------------------------
  private rosterFor(section: string, date: string): RosterStudent[] {
    const inDay = (at: string) => String(at).slice(0, 10) === date;
    return this.students
      .filter((s) => s.grade_section === section)
      .map((s) => {
        const scans: StudentScan[] = this.logs
          .filter((l) => l.student_id === s.id && inDay(l.scanned_at))
          .sort((a, b) => (a.scanned_at < b.scanned_at ? -1 : 1))
          .map((l) => ({ id: l.id, time: l.scanned_at.slice(11, 16), entryType: l.entry_type, flag: flagFor(l.entry_type, l.scanned_at), source: l.source }));
        const firstIn = scans.find((x) => x.entryType === 'IN')?.time ?? null;
        const lastOut = [...scans].reverse().find((x) => x.entryType === 'OUT')?.time ?? null;
        return {
          id: s.id,
          student_no: s.student_no,
          full_name: s.full_name,
          gender: s.gender,
          grade_section: s.grade_section,
          lrn: s.lrn,
          photo_url: s.photo_url,
          scans,
          present: scans.length > 0,
          firstIn,
          lastOut,
          late: scans.some((x) => x.flag === 'LATE'),
          early: scans.some((x) => x.flag === 'EARLY'),
        };
      });
  }
  async getRoster(section: string, date?: string): Promise<RosterStudent[]> {
    await new Promise((r) => setTimeout(r, 300));
    return this.rosterFor(section, date ?? fmtDay(new Date()));
  }
  async getStudentDay(studentId: number, date?: string): Promise<StudentScan[]> {
    const d = date ?? fmtDay(new Date());
    return this.logs
      .filter((l) => l.student_id === studentId && l.scanned_at.slice(0, 10) === d)
      .sort((a, b) => (a.scanned_at < b.scanned_at ? -1 : 1))
      .map((l) => ({ id: l.id, time: l.scanned_at.slice(11, 16), entryType: l.entry_type, flag: flagFor(l.entry_type, l.scanned_at), source: l.source }));
  }
  async manualCheckIn(studentId: number): Promise<ManualCheckResult> {
    const today = fmtDay(new Date());
    const last = [...this.logs].reverse().find((l) => l.student_id === studentId && l.scanned_at.slice(0, 10) === today);
    const entryType: EntryType = last?.entry_type === 'IN' ? 'OUT' : 'IN';
    const at = `${today} ${new Date().toTimeString().slice(0, 5)}:00`;
    this.logs.push({ id: this.logSeq++, student_id: studentId, entry_type: entryType, scanned_at: at, source: 'MANUAL' });
    return { ok: true, entryType, flag: flagFor(entryType, at), time: at.slice(11, 16) };
  }
  async sectionTodayStats(section: string): Promise<SectionTodayStats> {
    const roster = this.rosterFor(section, fmtDay(new Date()));
    return {
      enrolled: roster.length,
      present: roster.filter((s) => s.present).length,
      absent: roster.filter((s) => !s.present).length,
      late: roster.filter((s) => s.late).length,
      early: roster.filter((s) => s.early).length,
      scans: roster.reduce((n, s) => n + s.scans.length, 0),
    };
  }

  // ---- Excuses + badges --------------------------------------------------------
  async listExcuses(studentId: number): Promise<Excuse[]> {
    return this.excuses.filter((e) => e.studentId === studentId).sort((a, b) => (a.excuseDate < b.excuseDate ? 1 : -1));
  }
  async addExcuse(studentId: number, date: string, category: ExcuseCategory, note?: string): Promise<Excuse> {
    const existing = this.excuses.find((e) => e.studentId === studentId && e.excuseDate === date);
    if (existing) {
      existing.category = category;
      existing.note = note ?? '';
      return { ...existing };
    }
    const e: Excuse = { id: this.excuseSeq++, studentId, excuseDate: date, category, note: note ?? '' };
    this.excuses.push(e);
    return { ...e };
  }
  async removeExcuse(excuseId: number): Promise<void> {
    this.excuses = this.excuses.filter((e) => e.id !== excuseId);
  }
  async getStudentBadges(studentId: number): Promise<StudentBadgeSummary> {
    return { badges: this.badges.filter((b) => b.studentId === studentId), currentWeek: null, newlyEarned: null };
  }
  async badgeLeaderboard(section?: string, _topN = 10): Promise<BadgeLeaderboardRow[]> {
    const students = this.students.filter((s) => !section || s.grade_section === section);
    return students
      .map((s) => {
        const badges = this.badges.filter((b) => b.studentId === s.id);
        const score = badges.reduce((n, b) => n + (b.badgeCode.startsWith('ATT_') ? 1 : 3), 0);
        return {
          studentId: s.id,
          fullName: s.full_name,
          gradeSection: s.grade_section,
          studentNo: s.student_no,
          badgeCount: badges.length,
          score,
          attendanceBadges: badges.filter((b) => b.badgeCode.startsWith('ATT_')).length,
          punctualityBadges: badges.filter((b) => b.badgeCode.startsWith('PUNCT_')).length,
        };
      })
      .filter((r) => r.badgeCount > 0)
      .sort((a, b) => b.score - a.score);
  }

  // ---- Reports + exports ---------------------------------------------------------
  private daysInRange(from: string, to: string): string[] {
    const days: string[] = [];
    for (let d = parseDay(from); fmtDay(d) <= to; d = addDays(d, 1)) days.push(fmtDay(d));
    return days.filter((day) => this.logs.some((l) => l.scanned_at.slice(0, 10) === day));
  }
  async getSectionReport(section: string, from: string, to: string): Promise<SectionReport> {
    const days = this.daysInRange(from, to);
    const rows = this.students
      .filter((s) => s.grade_section === section)
      .map((s) => {
        const logs = this.logs.filter((l) => l.student_id === s.id && l.scanned_at.slice(0, 10) >= from && l.scanned_at.slice(0, 10) <= to);
        const presentDays = new Set(logs.map((l) => l.scanned_at.slice(0, 10)));
        const lateDays = new Set(logs.filter((l) => flagFor(l.entry_type, l.scanned_at) === 'LATE').map((l) => l.scanned_at.slice(0, 10)));
        const totalIn = logs.filter((l) => l.entry_type === 'IN').length;
        const totalOut = logs.filter((l) => l.entry_type === 'OUT').length;
        const totalMinutesLate = logs.filter((l) => l.entry_type === 'IN' && flagFor(l.entry_type, l.scanned_at) === 'LATE').reduce((n, l) => n + minutesLate(l.scanned_at), 0);
        return {
          studentId: s.id,
          studentNo: s.student_no,
          fullName: s.full_name,
          daysPresent: presentDays.size,
          daysLate: lateDays.size,
          daysAbsent: Math.max(0, days.length - presentDays.size),
          attendanceRate: days.length ? Math.round((presentDays.size / days.length) * 1000) / 10 : null,
          totalIn,
          totalOut,
          totalMinutesLate,
        };
      });
    return { kind: 'section', section, from, to, schoolDays: days.length, rows };
  }
  async getPerSectionReport(sections: string[], from: string, to: string): Promise<PerSectionReport> {
    const days = this.daysInRange(from, to);
    const rows = sections.map((sec) => {
      const roster = this.rosterFor(sec, fmtDay(new Date()));
      const presentIds = new Set(
        this.logs.filter((l) => l.scanned_at.slice(0, 10) >= from && l.scanned_at.slice(0, 10) <= to).map((l) => l.student_id),
      );
      return {
        gradeSection: sec,
        enrolled: roster.length,
        present: presentIds.size,
        absent: Math.max(0, roster.length - presentIds.size),
        late: roster.filter((s) => s.late).length,
        early: roster.filter((s) => s.early).length,
        attendanceRate: days.length ? Math.round((presentIds.size / Math.max(1, roster.length) / days.length) * 100000) / 1000 : null,
      };
    });
    return { kind: 'per-section', sections, from, to, rows };
  }
  async getAbsenteeReport(section: string, from: string, to: string): Promise<AbsenteeReport> {
    const days = this.daysInRange(from, to);
    const rows: AbsenteeReport['rows'] = [];
    for (const day of days) {
      for (const s of this.students.filter((x) => x.grade_section === section)) {
        if (!this.logs.some((l) => l.student_id === s.id && l.scanned_at.slice(0, 10) === day)) {
          rows.push({ studentId: s.id, studentNo: s.student_no, fullName: s.full_name, day });
        }
      }
    }
    return { kind: 'absentee', section, from, to, rows };
  }
  async getTardinessReport(section: string, from: string, to: string): Promise<TardinessReport> {
    const rows = this.logs
      .filter((l) => l.entry_type === 'IN' && flagFor(l.entry_type, l.scanned_at) === 'LATE' && l.scanned_at.slice(0, 10) >= from && l.scanned_at.slice(0, 10) <= to)
      .map((l) => {
        const s = this.students.find((x) => x.id === l.student_id)!;
        return { studentNo: s.student_no, fullName: s.full_name, day: l.scanned_at.slice(0, 10), scannedTime: l.scanned_at.slice(11, 16), minutesLate: minutesLate(l.scanned_at) };
      });
    return { kind: 'tardiness', section, from, to, rows };
  }
  async getRegisterReport(section: string, from: string, to: string): Promise<RegisterReport> {
    const days = this.daysInRange(from, to).slice(-35);
    const DAY_LETTERS = ['S', 'M', 'T', 'W', 'TH', 'F', 'S'];
    const students = this.students.filter((x) => x.grade_section === section);
    const perDayTotal = days.map(() => 0);
    const perDayMale = days.map(() => 0);
    const perDayFemale = days.map(() => 0);
    const rows: RegisterReport['rows'] = students.map((s) => {
      const isMale = /^m/i.test(s.gender);
      const marks = days.map((day, i) => {
        const present = this.logs.some((l) => l.student_id === s.id && l.scanned_at.slice(0, 10) === day);
        if (present) {
          const late = this.logs.some((l) => l.student_id === s.id && l.scanned_at.slice(0, 10) === day && l.entry_type === 'IN' && flagFor(l.entry_type, l.scanned_at) === 'LATE');
          perDayTotal[i]++;
          if (isMale) perDayMale[i]++;
          else perDayFemale[i]++;
          return late ? 'L' : '';
        }
        return 'X';
      });
      return {
        studentId: s.id,
        studentNo: s.student_no,
        lrn: s.lrn,
        fullName: s.full_name,
        sex: isMale ? 'M' : 'F',
        marks,
        daysPresent: marks.filter((m) => m === '' || m === 'L').length,
        daysLate: marks.filter((m) => m === 'L').length,
        daysAbsent: marks.filter((m) => m === 'X').length,
        daysExcused: 0,
      };
    });
    return {
      kind: 'register',
      section,
      from,
      to,
      capped: false,
      days,
      dayLetters: days.map((d) => DAY_LETTERS[new Date(d + 'T00:00:00').getDay()]),
      perDayTotal,
      perDayMale,
      perDayFemale,
      schoolName: 'TapIn School',
      schoolYear: '2026 - 2027',
      monthLabel: 'Mock Preview',
      rows,
    };
  }
  async exportCsv(_data: ReportData): Promise<ExportResult> {
    return { ok: true, filePath: 'mock://export.csv (browser preview)' };
  }
  async exportReportXlsx(_data: ReportData): Promise<ExportResult> {
    return { ok: true, filePath: 'mock://export.xlsx (browser preview)' };
  }
  async exportReportPdf(_data: ReportData): Promise<ExportResult> {
    return { ok: true, filePath: 'mock://export.pdf (browser preview)' };
  }
}

export const api: TeacherApi = isElectron
  ? (window.tapinTeacher as TeacherApi)
  : isPortal
    ? new HttpApi()
    : new MockApi();
