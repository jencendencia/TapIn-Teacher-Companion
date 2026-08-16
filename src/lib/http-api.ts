// Portal-mode API client — used when the renderer is served by the portal
// server (window.__TAPIN_PORTAL__ === true) instead of running inside
// Electron. Every TeacherApi method becomes a POST to /api/rpc with the
// session cookie; exports stream through /api/export as browser downloads.
import type {
  AbsenteeReport,
  BadgeLeaderboardRow,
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
  TeacherApi,
  TeacherInfo,
  TeacherInput,
  TeacherSession,
} from '../../shared/types';

/** Fired when the portal rejects a session (401) — the app signs out. */
let authExpiredHandler: (() => void) | null = null;
export function onPortalAuthExpired(cb: () => void): void {
  authExpiredHandler = cb;
}

function notifyAuthExpired(): void {
  authExpiredHandler?.();
}

async function rpc<T>(method: string, ...params: unknown[]): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/rpc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Tapin-Request': '1' },
      body: JSON.stringify({ method, params }),
    });
  } catch (err) {
    throw new Error(`Cannot reach the portal server: ${(err as Error).message}`);
  }
  const body = (await res.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
  if (res.status === 401) {
    notifyAuthExpired();
    throw new Error(body?.error?.message ?? 'Session expired — sign in again.');
  }
  if (res.status === 429) {
    throw new Error(body?.error?.message ?? 'Too many sign-in attempts. Try again in a few minutes.');
  }
  if (body?.error?.message) throw new Error(body.error.message);
  return body?.result as T;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function postExport(kind: 'csv' | 'xlsx' | 'pdf', data: ReportData): Promise<ExportResult> {
  let res: Response;
  try {
    res = await fetch('/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Tapin-Request': '1' },
      body: JSON.stringify({ kind, data }),
    });
  } catch (err) {
    throw new Error(`Cannot reach the portal server: ${(err as Error).message}`);
  }
  if (res.status === 401) {
    notifyAuthExpired();
    throw new Error('Session expired — sign in again.');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? 'Export failed.');
  }

  // PDF: the portal may send EITHER a real PDF (the kiosk portal renders it
  // through a hidden Electron window) or a print-ready HTML page (plain-Node
  // portals with no printer). Branch on the Content-Type so we never dump
  // binary bytes into a tab.
  if (kind === 'pdf') {
    const contentType = res.headers.get('Content-Type') ?? '';
    if (contentType.includes('application/pdf')) {
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="?([^"]+)"?/.exec(disposition);
      const filename = match?.[1] ?? 'TapIn-report.pdf';
      triggerDownload(blob, filename);
      return { ok: true, filePath: filename };
    }
    const html = await res.text();
    const win = window.open('', '_blank');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      const blob = new Blob([html], { type: 'text/html' });
      window.open(URL.createObjectURL(blob), '_blank');
    }
    return { ok: true, filePath: 'portal://print' };
  }

  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^"]+)"?/.exec(disposition);
  const filename = match?.[1] ?? `TapIn-report.${kind}`;
  triggerDownload(blob, filename);
  return { ok: true, filePath: filename };
}

export class HttpApi implements TeacherApi {
  async getStatus(): Promise<SystemStatus> {
    return rpc<SystemStatus>('getStatus');
  }

  async getDbConfig(): Promise<DbConfigInfo> {
    return rpc<DbConfigInfo>('getDbConfig');
  }

  async connectDb(_input: DbConfigInput): Promise<DbConnectResult> {
    return { ok: false, error: 'Not available in the portal — set DB_* variables in the portal server\u2019s .env file.' };
  }

  async resetDbConfig(): Promise<DbConnectResult> {
    return { ok: false, error: 'Not available in the portal — set DB_* variables in the portal server\u2019s .env file.' };
  }

  async login(username: string, password: string): Promise<LoginResult> {
    return rpc<LoginResult>('login', username, password);
  }

  async logout(): Promise<void> {
    await rpc<undefined>('logout');
  }

  async countTeachers(): Promise<number> {
    return rpc<number>('countTeachers');
  }

  // The server derives the actor from the session cookie — the argument is
  // part of the shared contract but never trusted over HTTP.
  async listTeachers(_actor: TeacherSession): Promise<TeacherInfo[]> {
    return rpc<TeacherInfo[]>('listTeachers');
  }

  async createTeacher(input: TeacherInput, _actor: TeacherSession): Promise<TeacherInfo> {
    return rpc<TeacherInfo>('createTeacher', input);
  }

  async updateTeacher(id: number, patch: Partial<TeacherInput>, _actor: TeacherSession): Promise<TeacherInfo> {
    return rpc<TeacherInfo>('updateTeacher', id, patch);
  }

  async deleteTeacher(id: number, _actor: TeacherSession): Promise<void> {
    await rpc<undefined>('deleteTeacher', id);
  }

  async listAllSections(): Promise<string[]> {
    return rpc<string[]>('listAllSections');
  }

  async listMySections(teacherId: number): Promise<SectionSummary[]> {
    return rpc<SectionSummary[]>('listMySections', teacherId);
  }

  async getRoster(section: string, date?: string): Promise<RosterStudent[]> {
    return rpc<RosterStudent[]>('getRoster', section, date);
  }

  async getStudentDay(studentId: number, date?: string): Promise<StudentScan[]> {
    return rpc<StudentScan[]>('getStudentDay', studentId, date);
  }

  async manualCheckIn(studentId: number): Promise<ManualCheckResult> {
    return rpc<ManualCheckResult>('manualCheckIn', studentId);
  }

  async sectionTodayStats(section: string): Promise<SectionTodayStats> {
    return rpc<SectionTodayStats>('sectionTodayStats', section);
  }

  async listExcuses(studentId: number): Promise<Excuse[]> {
    return rpc<Excuse[]>('listExcuses', studentId);
  }

  async addExcuse(studentId: number, date: string, category: ExcuseCategory, note?: string): Promise<Excuse> {
    return rpc<Excuse>('addExcuse', studentId, date, category, note);
  }

  async removeExcuse(excuseId: number): Promise<void> {
    await rpc<undefined>('removeExcuse', excuseId);
  }

  async getStudentBadges(studentId: number): Promise<StudentBadgeSummary> {
    return rpc<StudentBadgeSummary>('getStudentBadges', studentId);
  }

  async badgeLeaderboard(section?: string, topN?: number): Promise<BadgeLeaderboardRow[]> {
    return rpc<BadgeLeaderboardRow[]>('badgeLeaderboard', section, topN);
  }

  async getSectionReport(section: string, from: string, to: string): Promise<SectionReport> {
    return rpc<SectionReport>('getSectionReport', section, from, to);
  }

  async getPerSectionReport(sections: string[], from: string, to: string): Promise<PerSectionReport> {
    return rpc<PerSectionReport>('getPerSectionReport', sections, from, to);
  }

  async getAbsenteeReport(section: string, from: string, to: string): Promise<AbsenteeReport> {
    return rpc<AbsenteeReport>('getAbsenteeReport', section, from, to);
  }

  async getTardinessReport(section: string, from: string, to: string): Promise<TardinessReport> {
    return rpc<TardinessReport>('getTardinessReport', section, from, to);
  }

  async getRegisterReport(section: string, from: string, to: string): Promise<RegisterReport> {
    return rpc<RegisterReport>('getRegisterReport', section, from, to);
  }

  async exportCsv(data: ReportData): Promise<ExportResult> {
    return postExport('csv', data);
  }

  async exportReportXlsx(data: ReportData): Promise<ExportResult> {
    return postExport('xlsx', data);
  }

  async exportReportPdf(data: ReportData): Promise<ExportResult> {
    return postExport('pdf', data);
  }
}
