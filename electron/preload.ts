// Preload bridge: exposes the typed TeacherApi on window.tapinTeacher through
// contextBridge with context isolation enabled.
import { contextBridge, ipcRenderer } from 'electron';
import type {
  BadgeLeaderboardRow,
  DbConfigInfo,
  DbConfigInput,
  DbConnectResult,
  Excuse,
  ExcuseCategory,
  ExportResult,
  LoginResult,
  ManualCheckResult,
  ReportData,
  RosterStudent,
  SectionSummary,
  SectionTodayStats,
  StudentBadgeSummary,
  StudentScan,
  SystemStatus,
  TeacherApi,
  TeacherInfo,
  TeacherInput,
  TeacherSession,
} from '../shared/types';

const api: TeacherApi = {
  getStatus: () => ipcRenderer.invoke('tapinTeacher:getStatus') as Promise<SystemStatus>,
  getDbConfig: () => ipcRenderer.invoke('tapinTeacher:getDbConfig') as Promise<DbConfigInfo>,
  connectDb: (input: DbConfigInput) =>
    ipcRenderer.invoke('tapinTeacher:connectDb', input) as Promise<DbConnectResult>,
  resetDbConfig: () => ipcRenderer.invoke('tapinTeacher:resetDbConfig') as Promise<DbConnectResult>,

  login: (username: string, password: string) =>
    ipcRenderer.invoke('tapinTeacher:login', username, password) as Promise<LoginResult>,
  logout: () => ipcRenderer.invoke('tapinTeacher:logout'),

  countTeachers: () => ipcRenderer.invoke('tapinTeacher:countTeachers') as Promise<number>,
  listTeachers: (actor: TeacherSession) =>
    ipcRenderer.invoke('tapinTeacher:listTeachers', actor) as Promise<TeacherInfo[]>,
  createTeacher: (input: TeacherInput, actor: TeacherSession) =>
    ipcRenderer.invoke('tapinTeacher:createTeacher', input, actor) as Promise<TeacherInfo>,
  updateTeacher: (id: number, patch: Partial<TeacherInput>, actor: TeacherSession) =>
    ipcRenderer.invoke('tapinTeacher:updateTeacher', id, patch, actor) as Promise<TeacherInfo>,
  deleteTeacher: (id: number, actor: TeacherSession) =>
    ipcRenderer.invoke('tapinTeacher:deleteTeacher', id, actor) as Promise<void>,

  listAllSections: () => ipcRenderer.invoke('tapinTeacher:listAllSections') as Promise<string[]>,
  listMySections: (teacherId: number) =>
    ipcRenderer.invoke('tapinTeacher:listMySections', teacherId) as Promise<SectionSummary[]>,

  getRoster: (section: string, date?: string) =>
    ipcRenderer.invoke('tapinTeacher:getRoster', section, date) as Promise<RosterStudent[]>,
  getStudentDay: (studentId: number, date?: string) =>
    ipcRenderer.invoke('tapinTeacher:getStudentDay', studentId, date) as Promise<StudentScan[]>,
  manualCheckIn: (studentId: number) =>
    ipcRenderer.invoke('tapinTeacher:manualCheckIn', studentId) as Promise<ManualCheckResult>,
  sectionTodayStats: (section: string) =>
    ipcRenderer.invoke('tapinTeacher:sectionTodayStats', section) as Promise<SectionTodayStats>,

  listExcuses: (studentId: number) =>
    ipcRenderer.invoke('tapinTeacher:listExcuses', studentId) as Promise<Excuse[]>,
  addExcuse: (studentId: number, date: string, category: ExcuseCategory, note?: string) =>
    ipcRenderer.invoke('tapinTeacher:addExcuse', studentId, date, category, note) as Promise<Excuse>,
  removeExcuse: (excuseId: number) => ipcRenderer.invoke('tapinTeacher:removeExcuse', excuseId) as Promise<void>,
  getStudentBadges: (studentId: number) =>
    ipcRenderer.invoke('tapinTeacher:getStudentBadges', studentId) as Promise<StudentBadgeSummary>,
  badgeLeaderboard: (section?: string, topN = 10) =>
    ipcRenderer.invoke('tapinTeacher:badgeLeaderboard', section, topN) as Promise<BadgeLeaderboardRow[]>,

  getSectionReport: (section: string, from: string, to: string) =>
    ipcRenderer.invoke('tapinTeacher:getSectionReport', section, from, to) as Promise<import('../shared/types').SectionReport>,
  getPerSectionReport: (sections: string[], from: string, to: string) =>
    ipcRenderer.invoke('tapinTeacher:getPerSectionReport', sections, from, to) as Promise<import('../shared/types').PerSectionReport>,
  getAbsenteeReport: (section: string, from: string, to: string) =>
    ipcRenderer.invoke('tapinTeacher:getAbsenteeReport', section, from, to) as Promise<import('../shared/types').AbsenteeReport>,
  getTardinessReport: (section: string, from: string, to: string) =>
    ipcRenderer.invoke('tapinTeacher:getTardinessReport', section, from, to) as Promise<import('../shared/types').TardinessReport>,
  getRegisterReport: (section: string, from: string, to: string) =>
    ipcRenderer.invoke('tapinTeacher:getRegisterReport', section, from, to) as Promise<import('../shared/types').RegisterReport>,
  exportCsv: (data: ReportData) => ipcRenderer.invoke('tapinTeacher:exportCsv', data) as Promise<ExportResult>,
  exportReportXlsx: (data: ReportData) =>
    ipcRenderer.invoke('tapinTeacher:exportReportXlsx', data) as Promise<ExportResult>,
  exportReportPdf: (data: ReportData) =>
    ipcRenderer.invoke('tapinTeacher:exportReportPdf', data) as Promise<ExportResult>,
};

contextBridge.exposeInMainWorld('tapinTeacher', api);
