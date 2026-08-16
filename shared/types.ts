// ---------------------------------------------------------------------------
// TapIn Teacher Companion — shared type contract between the Electron main
// process, the preload bridge (window.tapinTeacher), and the React renderer.
// Keep this file dependency-free.
//
// The app reads and writes the SAME `tapin_school` MySQL database as TapIn
// School (the gate kiosk). Types here are the teacher app's surface; badge
// constants are copied from TapIn School's shared/types.ts so both apps
// render badges identically.
// ---------------------------------------------------------------------------

export type EntryType = 'IN' | 'OUT';
export type ScanSource = 'SCANNER' | 'WEBCAM' | 'MANUAL';
export type AttendanceFlag = '' | 'LATE' | 'EARLY';

// ---- Auth ------------------------------------------------------------------
/** Who can sign into this app. Dept heads additionally manage teachers. */
export type TeacherRole = 'teacher' | 'dept_head';

export interface TeacherSession {
  id: number;
  username: string;
  role: TeacherRole;
}

export interface LoginResult {
  ok: boolean;
  error?: string;
  /** Populated on success — the signed-in account. */
  teacher?: TeacherSession;
}

// ---- Teacher accounts --------------------------------------------------------
export interface TeacherInfo {
  id: number;
  username: string;
  /** Optional contact email — copied onto assigned sections as the adviser
   *  email so the kiosk's "Send to advisers" reports reach this teacher. */
  email: string;
  /** Sections mapped to this teacher for the current school year. */
  sections: string[];
  created_at: string;
}

export interface TeacherInput {
  username: string;
  /** Required on create; optional on update (blank = keep current). */
  password?: string;
  /** Optional contact email (used as the adviser report recipient). */
  email?: string;
  /** grade_section keys to map this teacher to (current school year). */
  sections?: string[];
}

// ---- Sections ----------------------------------------------------------------
export interface SectionSummary {
  grade_section: string;
  school_year: string;
  /** Active students currently in this section. */
  enrolled: number;
}

// ---- Attendance --------------------------------------------------------------
/** One scan inside a roster row or a student-day drilldown. */
export interface StudentScan {
  id: number;
  /** 'HH:MM' local time. */
  time: string;
  entryType: EntryType;
  flag: AttendanceFlag;
  source: ScanSource;
}

/** One student on a section roster for a given day. */
export interface RosterStudent {
  id: number;
  student_no: string;
  full_name: string;
  gender: string;
  grade_section: string;
  lrn: string;
  photo_url: string | null;
  /** That day's scans, oldest first. */
  scans: StudentScan[];
  /** True when the student has at least one scan that day. */
  present: boolean;
  /** First IN time 'HH:MM' or null. */
  firstIn: string | null;
  /** Last OUT time 'HH:MM' or null. */
  lastOut: string | null;
  /** ≥1 flagged-late IN that day. */
  late: boolean;
  /** ≥1 flagged-early OUT that day. */
  early: boolean;
}

export interface SectionTodayStats {
  enrolled: number;
  present: number;
  absent: number;
  late: number;
  early: number;
  scans: number;
}

export interface ManualCheckResult {
  ok: boolean;
  error?: string;
  entryType?: EntryType;
  flag?: AttendanceFlag;
  /** 'HH:MM' of the recorded scan. */
  time?: string;
}

// ---- Excuses & badges (copied from TapIn School) -----------------------------
export type ExcuseCategory = 'SICK' | 'RELIGIOUS' | 'SCHOOL_ACTIVITY' | 'OTHER';
export const EXCUSE_CATEGORIES: ExcuseCategory[] = ['SICK', 'RELIGIOUS', 'SCHOOL_ACTIVITY', 'OTHER'];

export interface Excuse {
  id: number;
  studentId: number;
  /** YYYY-MM-DD */
  excuseDate: string;
  category: ExcuseCategory;
  note: string;
}

export type BadgeCode =
  | 'ATT_W' | 'ATT_M' | 'ATT_Q' | 'ATT_Y'
  | 'PUNCT_W' | 'PUNCT_M' | 'PUNCT_Q' | 'PUNCT_Y';

export interface BadgeInfo {
  label: string;
  icon: string;
  tier: 1 | 2 | 3 | 4;
  points: number;
  windowLabel: string;
  tierIcon: string;
  metal: string;
}

export const BADGE_INFO: Record<BadgeCode, BadgeInfo> = {
  ATT_W: { label: 'Attendance Champion', icon: '🎖', tier: 1, points: 1, windowLabel: 'Weekly', tierIcon: '🥉', metal: 'Bronze' },
  ATT_M: { label: 'Attendance Champion', icon: '🎖', tier: 2, points: 3, windowLabel: 'Monthly', tierIcon: '🥈', metal: 'Silver' },
  ATT_Q: { label: 'Attendance Champion', icon: '🎖', tier: 3, points: 6, windowLabel: 'Quarterly', tierIcon: '🥇', metal: 'Gold' },
  ATT_Y: { label: 'Attendance Champion', icon: '🎖', tier: 4, points: 10, windowLabel: 'School Year', tierIcon: '💎', metal: 'Platinum' },
  PUNCT_W: { label: 'Punctuality Champion', icon: '⏱', tier: 1, points: 1, windowLabel: 'Weekly', tierIcon: '🥉', metal: 'Bronze' },
  PUNCT_M: { label: 'Punctuality Champion', icon: '⏱', tier: 2, points: 3, windowLabel: 'Monthly', tierIcon: '🥈', metal: 'Silver' },
  PUNCT_Q: { label: 'Punctuality Champion', icon: '⏱', tier: 3, points: 6, windowLabel: 'Quarterly', tierIcon: '🥇', metal: 'Gold' },
  PUNCT_Y: { label: 'Punctuality Champion', icon: '⏱', tier: 4, points: 10, windowLabel: 'School Year', tierIcon: '💎', metal: 'Platinum' },
};

export interface Badge {
  id: number;
  studentId: number;
  schoolYear: string;
  badgeCode: BadgeCode;
  /** YYYY-MM-DD start of the covered window. */
  periodStart: string;
  earnedAt: string;
}

export interface BadgeWeekProgress {
  weekStart: string;
  weekEnd: string;
  requiredDays: number;
  presentDays: number;
  excusedDays: number;
  attendanceMissed: boolean;
  punctualityMissed: boolean;
  attendanceComplete: boolean;
  punctualityComplete: boolean;
}

export interface StudentBadgeSummary {
  badges: Badge[];
  currentWeek: BadgeWeekProgress | null;
  newlyEarned: Badge | null;
}

export interface BadgeLeaderboardRow {
  studentId: number;
  fullName: string;
  gradeSection: string;
  studentNo: string;
  badgeCount: number;
  score: number;
  attendanceBadges: number;
  punctualityBadges: number;
}

// ---- Reports -----------------------------------------------------------------
export type ReportKind = 'section' | 'per-section' | 'absentee' | 'tardiness' | 'register';

export interface SectionReportRow {
  studentId: number;
  studentNo: string;
  fullName: string;
  daysPresent: number;
  daysLate: number;
  /** schoolDays − daysPresent (≥ 0). */
  daysAbsent: number;
  /** daysPresent / schoolDays × 100; null when there are no school days. */
  attendanceRate: number | null;
  totalIn: number;
  totalOut: number;
  /** Sum of minutes past the late cutoff on flagged IN scans. */
  totalMinutesLate: number;
}

export interface SectionReport {
  kind: 'section';
  section: string;
  from: string;
  to: string;
  /** Gate-used (school) days inside the range. */
  schoolDays: number;
  rows: SectionReportRow[];
}

export interface PerSectionRow {
  gradeSection: string;
  enrolled: number;
  present: number;
  absent: number;
  late: number;
  early: number;
  attendanceRate: number | null;
}

export interface PerSectionReport {
  kind: 'per-section';
  /** The sections the teacher asked for. */
  sections: string[];
  from: string;
  to: string;
  rows: PerSectionRow[];
}

export interface AbsenteeReportRow {
  studentId: number;
  studentNo: string;
  fullName: string;
  /** YYYY-MM-DD the student had zero scans on a school day. */
  day: string;
}

export interface AbsenteeReport {
  kind: 'absentee';
  section: string;
  from: string;
  to: string;
  rows: AbsenteeReportRow[];
}

export interface TardinessRow {
  studentNo: string;
  fullName: string;
  day: string;
  /** 'HH:MM' scan time. */
  scannedTime: string;
  minutesLate: number;
}

export interface TardinessReport {
  kind: 'tardiness';
  section: string;
  from: string;
  to: string;
  rows: TardinessRow[];
}

/** One learner row of the SF2 (School Form 2) daily-attendance matrix. */
export interface RegisterRow {
  studentId: number;
  studentNo: string;
  lrn: string;
  fullName: string;
  /** 'M' or 'F' (from students.gender). */
  sex: string;
  /** One mark per entry in RegisterReport.days: '' = present, 'X' = absent,
   *  'L' = tardy (late IN), 'E' = excused (logged excuse, no scan). */
  marks: string[];
  daysPresent: number;
  daysLate: number;
  /** No scan and not excused. */
  daysAbsent: number;
  daysExcused: number;
}

export interface RegisterReport {
  kind: 'register';
  section: string;
  from: string;
  to: string;
  /** True when the requested range exceeded the 35-day matrix cap. */
  capped: boolean;
  /** School days in the range — the matrix columns. */
  days: string[];
  /** Weekday letter per column ('M' | 'T' | 'W' | 'TH' | 'F' | 'SA' | 'SU'). */
  dayLetters: string[];
  /** Learners present per day column (the SF2 "per day" total rows). */
  perDayTotal: number[];
  perDayMale: number[];
  perDayFemale: number[];
  /** School name for the DepEd letterhead (settings.school_name). */
  schoolName: string;
  /** Current school year, e.g. "2026 - 2027". */
  schoolYear: string;
  /** "August 2026" — a span when the range crosses months. */
  monthLabel: string;
  rows: RegisterRow[];
}

/** Any report payload — carried into the export IPC handlers. */
export type ReportData =
  | SectionReport
  | PerSectionReport
  | AbsenteeReport
  | TardinessReport
  | RegisterReport;

export interface ExportResult {
  ok: boolean;
  filePath?: string;
  error?: string;
}

// ---- DB connection ------------------------------------------------------------
export type DbConfigSource = 'saved' | 'env' | 'defaults';

export interface DbConfigInfo {
  host: string;
  port: number;
  user: string;
  database: string;
  /** True when a password is saved on this machine. */
  hasSavedPassword: boolean;
  isSaved: boolean;
  source: DbConfigSource;
  online: boolean;
}

export interface DbConfigInput {
  host: string;
  port: number;
  user: string;
  /** Blank reuses the saved password only for the exact same server. */
  password: string;
  database: string;
}

export interface DbConnectResult {
  ok: boolean;
  error?: string;
}

export interface SystemStatus {
  db: { online: boolean; detail: string };
}

// ---------------------------------------------------------------------------
// The full API surface exposed on window.tapinTeacher by the preload script.
// The renderer mock (browser preview) implements this too.
// ---------------------------------------------------------------------------
export interface TeacherApi {
  getStatus(): Promise<SystemStatus>;

  // ---- Network database connection (title-bar Connect-to-database) --------
  getDbConfig(): Promise<DbConfigInfo>;
  connectDb(input: DbConfigInput): Promise<DbConnectResult>;
  resetDbConfig(): Promise<DbConnectResult>;

  // ---- Auth ----------------------------------------------------------------
  /** Signs in a `users` row whose role is 'teacher' or 'dept_head' (username + password). */
  login(username: string, password: string): Promise<LoginResult>;
  logout(): Promise<void>;

  // ---- Teacher accounts + section mapping -----------------------------------
  /** How many teacher/dept-head accounts exist (drives the first-run setup screen). */
  countTeachers(): Promise<number>;
  /** Teacher accounts the actor may manage. Plain teachers have none.
   *  Dept heads see the teachers of their own sections (plus unassigned ones). */
  listTeachers(actor: TeacherSession): Promise<TeacherInfo[]>;
  /** Creates a teacher. Dept heads may only assign their own sections. */
  createTeacher(input: TeacherInput, actor: TeacherSession): Promise<TeacherInfo>;
  /** Updates a teacher the actor may manage. Dept-head section edits stay
   *  inside the actor's own sections; other departments' mappings are kept. */
  updateTeacher(id: number, patch: Partial<TeacherInput>, actor: TeacherSession): Promise<TeacherInfo>;
  deleteTeacher(id: number, actor: TeacherSession): Promise<void>;

  /** Every grade_section the school has (registry + student-derived). */
  listAllSections(): Promise<string[]>;
  /** Sections mapped to one teacher for the current school year. */
  listMySections(teacherId: number): Promise<SectionSummary[]>;

  // ---- Attendance ------------------------------------------------------------
  /** Full section roster with that day's scans + flags. */
  getRoster(section: string, date?: string): Promise<RosterStudent[]>;
  /** One student's scans on a day, oldest first. */
  getStudentDay(studentId: number, date?: string): Promise<StudentScan[]>;
  /** Toggles IN/OUT (last scan of the day decides) — writes attendance_logs
   *  with source 'MANUAL'. Never queues an SMS (teacher marks don't notify). */
  manualCheckIn(studentId: number): Promise<ManualCheckResult>;
  sectionTodayStats(section: string): Promise<SectionTodayStats>;

  // ---- Excuses + badges -------------------------------------------------------
  listExcuses(studentId: number): Promise<Excuse[]>;
  addExcuse(studentId: number, date: string, category: ExcuseCategory, note?: string): Promise<Excuse>;
  removeExcuse(excuseId: number): Promise<void>;
  getStudentBadges(studentId: number): Promise<StudentBadgeSummary>;
  badgeLeaderboard(section?: string, topN?: number): Promise<BadgeLeaderboardRow[]>;

  // ---- Reports + exports ------------------------------------------------------
  getSectionReport(section: string, from: string, to: string): Promise<SectionReport>;
  getPerSectionReport(sections: string[], from: string, to: string): Promise<PerSectionReport>;
  getAbsenteeReport(section: string, from: string, to: string): Promise<AbsenteeReport>;
  getTardinessReport(section: string, from: string, to: string): Promise<TardinessReport>;
  getRegisterReport(section: string, from: string, to: string): Promise<RegisterReport>;
  exportCsv(data: ReportData): Promise<ExportResult>;
  exportReportXlsx(data: ReportData): Promise<ExportResult>;
  exportReportPdf(data: ReportData): Promise<ExportResult>;
}
