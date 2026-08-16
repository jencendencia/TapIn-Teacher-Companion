// Report exports for the DESKTOP app: pick a save location (dialog) and write
// the file. The byte generators live in export-data.ts (shared with the web
// portal, which streams them as downloads instead).
import { BrowserWindow, dialog } from 'electron';
import { promises as fs } from 'fs';
import type { ExportResult, ReportData } from '../../shared/types';
import { csvText, defaultFileName, pdfHtml, xlsxBuffer } from './export-data';
import { readSchoolInfo } from './settings';

async function pickPath(defaultPath: string, filters: { name: string; extensions: string[] }[]): Promise<string | null> {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const result = win
    ? await dialog.showSaveDialog(win, { defaultPath, filters })
    : await dialog.showSaveDialog({ defaultPath, filters });
  return result.canceled || !result.filePath ? null : result.filePath;
}

export async function exportCsv(data: ReportData): Promise<ExportResult> {
  const filePath = await pickPath(defaultFileName(data, 'csv'), [{ name: 'CSV', extensions: ['csv'] }]);
  if (!filePath) return { ok: false, error: 'Export cancelled.' };
  await fs.writeFile(filePath, csvText(data), 'utf8');
  return { ok: true, filePath };
}

export async function exportReportXlsx(data: ReportData): Promise<ExportResult> {
  const filePath = await pickPath(defaultFileName(data, 'xlsx'), [{ name: 'Excel Workbook', extensions: ['xlsx'] }]);
  if (!filePath) return { ok: false, error: 'Export cancelled.' };
  await fs.writeFile(filePath, await xlsxBuffer(data));
  return { ok: true, filePath };
}

export async function exportReportPdf(data: ReportData): Promise<ExportResult> {
  const filePath = await pickPath(defaultFileName(data, 'pdf'), [{ name: 'PDF', extensions: ['pdf'] }]);
  if (!filePath) return { ok: false, error: 'Export cancelled.' };
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  try {
    const info = await readSchoolInfo();
    const html = pdfHtml(data, { schoolName: info.schoolName, schoolYear: info.schoolYear });
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.5, right: 0.5 } });
    await fs.writeFile(filePath, pdf);
    return { ok: true, filePath };
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}
