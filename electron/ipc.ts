// IPC surface for the renderer. Every channel maps 1:1 to a method on the
// shared TeacherApi contract (shared/types.ts).
import { ipcMain } from 'electron';
import { currentConfig, db, getSavedConfig, type DbConfig } from './db/connection';
import { clearDbConfig, saveDbConfig } from './db/config';
import {
  countTeachers,
  createTeacher as svcCreateTeacher,
  deleteTeacher as svcDeleteTeacher,
  listTeachers as svcListTeachers,
  login as svcLogin,
  updateTeacher as svcUpdateTeacher,
} from './services/auth';
import { listAllSections, listMySections } from './services/sections';
import { getRoster, getStudentDay, manualCheckIn, sectionTodayStats } from './services/attendance';
import {
  addExcuse,
  badgeLeaderboard,
  evaluateStudentToday,
  listExcuses,
  removeExcuse,
} from './services/badges';
import {
  getAbsenteeReport,
  getPerSectionReport,
  getRegisterReport,
  getSectionReport,
  getTardinessReport,
} from './services/reports';
import { exportCsv, exportReportPdf, exportReportXlsx } from './services/export';
import type {
  AbsenteeReport,
  DbConfigInfo,
  DbConfigInput,
  DbConnectResult,
  Excuse,
  ExcuseCategory,
  ExportResult,
  LoginResult,
  ManualCheckResult,
  PerSectionReport,
  RegisterReport,
  ReportData,
  RosterStudent,
  SectionReport,
  SectionSummary,
  SectionTodayStats,
  StudentBadgeSummary,
  StudentScan,
  SystemStatus,
  TardinessReport,
  TeacherInfo,
  TeacherInput,
  TeacherSession,
} from '../shared/types';

interface Hooks {
  /** Runs after a successful connect/reconnect from the DB dialog (re-boot + reload). */
  onDbConnected?(): Promise<void> | void;
}

export function registerIpc(hooks: Hooks): void {
  // ---- System status ------------------------------------------------------
  ipcMain.handle('tapinTeacher:getStatus', async (): Promise<SystemStatus> => {
    const s = db.getStatus();
    return { db: { online: s.online, detail: s.detail } };
  });

  // ---- Network database connection (title-bar Connect-to-database) --------
  ipcMain.handle('tapinTeacher:getDbConfig', async (): Promise<DbConfigInfo> => {
    const cfg = currentConfig();
    const saved = getSavedConfig();
    return {
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      database: cfg.database,
      hasSavedPassword: !!saved?.password,
      isSaved: !!saved,
      source: saved
        ? 'saved'
        : ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'].some((k) => process.env[k] !== undefined)
          ? 'env'
          : 'defaults',
      online: db.isOnline(),
    };
  });

  ipcMain.handle('tapinTeacher:connectDb', async (_e, input: DbConfigInput): Promise<DbConnectResult> => {
    const host = String(input?.host ?? '').trim();
    const database = String(input?.database ?? '').trim();
    if (!host || !database) return { ok: false, error: 'Host and database are required.' };
    const cfg: DbConfig = {
      host,
      port: Number(input?.port) || 3306,
      user: String(input?.user ?? '').trim() || 'root',
      password: String(input?.password ?? ''),
      database,
    };
    // The dialog never receives the saved password. An empty password field
    // reuses the saved one ONLY when connecting to the exact same server.
    if (!cfg.password) {
      const saved = getSavedConfig();
      if (
        saved &&
        saved.host === cfg.host &&
        saved.port === cfg.port &&
        saved.user === cfg.user &&
        saved.database === cfg.database
      ) {
        cfg.password = saved.password;
      }
    }
    const test = await db.testConnection(cfg);
    if (!test.ok) return test;
    try {
      await saveDbConfig(cfg);
    } catch (err) {
      return { ok: false, error: `Connected, but could not save the config: ${(err as Error).message}` };
    }
    const applied = await db.setConfig(cfg);
    if (!applied) {
      console.error('[tapin-teacher] live reconnect failed after successful test:', db.getStatus().detail);
    }
    if (hooks.onDbConnected) await hooks.onDbConnected();
    return { ok: true };
  });

  ipcMain.handle('tapinTeacher:resetDbConfig', async (): Promise<DbConnectResult> => {
    await clearDbConfig();
    await db.resetConfig();
    if (hooks.onDbConnected) await hooks.onDbConnected();
    return { ok: true };
  });

  // ---- Auth ----------------------------------------------------------------
  ipcMain.handle('tapinTeacher:login', async (_e, username: string, password: string): Promise<LoginResult> => {
    return svcLogin(username, password);
  });

  ipcMain.handle('tapinTeacher:logout', async (): Promise<void> => {
    // The renderer owns the session; nothing server-side to clear.
  });

  ipcMain.handle('tapinTeacher:countTeachers', async (): Promise<number> => countTeachers());

  ipcMain.handle('tapinTeacher:listTeachers', async (_e, actor: TeacherSession): Promise<TeacherInfo[]> => {
    return svcListTeachers(actor);
  });

  ipcMain.handle('tapinTeacher:createTeacher', async (_e, input: TeacherInput, actor: TeacherSession): Promise<TeacherInfo> => {
    return svcCreateTeacher(input, actor);
  });

  ipcMain.handle('tapinTeacher:updateTeacher', async (_e, id: number, patch: Partial<TeacherInput>, actor: TeacherSession): Promise<TeacherInfo> => {
    return svcUpdateTeacher(id, patch, actor);
  });

  ipcMain.handle('tapinTeacher:deleteTeacher', async (_e, id: number, actor: TeacherSession): Promise<void> => {
    return svcDeleteTeacher(id, actor);
  });

  // ---- Sections --------------------------------------------------------------
  ipcMain.handle('tapinTeacher:listAllSections', async (): Promise<string[]> => listAllSections());

  ipcMain.handle('tapinTeacher:listMySections', async (_e, teacherId: number): Promise<SectionSummary[]> => {
    return listMySections(Number(teacherId));
  });

  // ---- Attendance -------------------------------------------------------------
  ipcMain.handle('tapinTeacher:getRoster', async (_e, section: string, date?: string): Promise<RosterStudent[]> => {
    return getRoster(String(section), date);
  });

  ipcMain.handle('tapinTeacher:getStudentDay', async (_e, studentId: number, date?: string): Promise<StudentScan[]> => {
    return getStudentDay(Number(studentId), date);
  });

  ipcMain.handle('tapinTeacher:manualCheckIn', async (_e, studentId: number): Promise<ManualCheckResult> => {
    return manualCheckIn(Number(studentId));
  });

  ipcMain.handle('tapinTeacher:sectionTodayStats', async (_e, section: string): Promise<SectionTodayStats> => {
    return sectionTodayStats(String(section));
  });

  // ---- Excuses + badges --------------------------------------------------------
  ipcMain.handle('tapinTeacher:listExcuses', async (_e, studentId: number): Promise<Excuse[]> => {
    return listExcuses(Number(studentId));
  });

  ipcMain.handle(
    'tapinTeacher:addExcuse',
    async (_e, studentId: number, date: string, category: ExcuseCategory, note?: string): Promise<Excuse> => {
      return addExcuse(Number(studentId), date, category, note);
    },
  );

  ipcMain.handle('tapinTeacher:removeExcuse', async (_e, excuseId: number): Promise<void> => {
    await removeExcuse(Number(excuseId));
  });

  ipcMain.handle('tapinTeacher:getStudentBadges', async (_e, studentId: number): Promise<StudentBadgeSummary> => {
    return evaluateStudentToday(Number(studentId));
  });

  ipcMain.handle('tapinTeacher:badgeLeaderboard', async (_e, section?: string, topN = 10): Promise<import('../shared/types').BadgeLeaderboardRow[]> => {
    return badgeLeaderboard(section, Number(topN));
  });

  // ---- Reports + exports ---------------------------------------------------------
  ipcMain.handle('tapinTeacher:getSectionReport', async (_e, section: string, from: string, to: string): Promise<SectionReport> => {
    return getSectionReport(String(section), from, to);
  });

  ipcMain.handle('tapinTeacher:getPerSectionReport', async (_e, sections: string[], from: string, to: string): Promise<PerSectionReport> => {
    return getPerSectionReport(sections, from, to);
  });

  ipcMain.handle('tapinTeacher:getAbsenteeReport', async (_e, section: string, from: string, to: string): Promise<AbsenteeReport> => {
    return getAbsenteeReport(String(section), from, to);
  });

  ipcMain.handle('tapinTeacher:getTardinessReport', async (_e, section: string, from: string, to: string): Promise<TardinessReport> => {
    return getTardinessReport(String(section), from, to);
  });

  ipcMain.handle('tapinTeacher:getRegisterReport', async (_e, section: string, from: string, to: string): Promise<RegisterReport> => {
    return getRegisterReport(String(section), from, to);
  });

  ipcMain.handle('tapinTeacher:exportCsv', async (_e, data: ReportData): Promise<ExportResult> => {
    return exportCsv(data);
  });

  ipcMain.handle('tapinTeacher:exportReportXlsx', async (_e, data: ReportData): Promise<ExportResult> => {
    return exportReportXlsx(data);
  });

  ipcMain.handle('tapinTeacher:exportReportPdf', async (_e, data: ReportData): Promise<ExportResult> => {
    return exportReportPdf(data);
  });
}
