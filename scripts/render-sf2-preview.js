// Renders the TapIn Teacher report PDFs (exactly the HTML the PDF export
// prints) to PNGs so they can be inspected. Run:
//   npx electron scripts/render-sf2-preview.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { pdfHtml, sf2Html } = require('../dist-electron/electron/services/export-data.js');

async function shot(win, html, outFile, width, minHeight) {
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 400));
  const h = await win.webContents.executeJavaScript('document.body.scrollHeight');
  win.setContentSize(width, Math.max(minHeight, h + 20));
  await new Promise((r) => setTimeout(r, 300));
  const image = await win.webContents.capturePage();
  fs.writeFileSync(outFile, image.toPNG());
  console.log('Saved:', outFile);
}

// ---- Sample data (realistic school class so the design shows fully) --------
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'TH', 'F', 'S'];
const days = [];
const d = new Date(2026, 7, 3); // Aug 3, 2026 (Monday)
while (d.getDate() <= 28) {
  if (d.getDay() !== 0 && d.getDay() !== 6) {
    days.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  }
  d.setDate(d.getDate() + 1);
}
const dayLetters = days.map((x) => DAY_LETTERS[new Date(x + 'T00:00:00').getDay()]);

const learners = [
  { name: 'Abad, Juan Miguel L.', sex: 'M', lrn: '136542110123', marks: ['', '', 'L', '', 'x', '', '', '', '', 'L', '', 'x', '', '', '', '', '', '', '', ''] },
  { name: 'Bautista, Andrea Marie C.', sex: 'F', lrn: '136542110124', marks: ['', '', '', 'L', '', '', '', '', 'x', '', '', '', '', '', '', '', '', '', '', ''] },
  { name: 'Cruz, Paolo Angelo R.', sex: 'M', lrn: '136542110125', marks: ['x', '', '', '', '', '', '', '', 'L', '', '', '', '', '', '', '', '', '', '', ''] },
  { name: 'Dela Cruz, Sofia Bianca T.', sex: 'F', lrn: '136542110126', marks: ['', 'x', '', '', '', '', 'x', '', '', '', '', '', '', '', '', '', '', '', '', ''] },
  { name: 'Garcia, Luis Gabriel M.', sex: 'M', lrn: '136542110127', marks: ['', '', '', '', 'x', '', '', '', '', '', '', '', '', '', '', 'L', '', '', '', ''] },
  { name: 'Hernandez, Kate Lorraine P.', sex: 'F', lrn: '136542110128', marks: ['L', '', '', '', '', '', '', '', '', '', '', '', '', 'x', '', '', '', '', '', ''] },
  { name: 'Mendoza, Rafael Antonio S.', sex: 'M', lrn: '136542110129', marks: ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''] },
  { name: 'Reyes, Gabrielle Anne D.', sex: 'F', lrn: '136542110130', marks: ['', '', 'x', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''] },
  { name: 'Santos, Miguel Carlo V.', sex: 'M', lrn: '136542110131', marks: ['', '', '', '', '', '', '', '', '', '', '', '', 'L', '', '', '', '', '', '', ''] },
  { name: 'Villanueva, Ma. Angelica R.', sex: 'F', lrn: '136542110132', marks: ['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''] },
];

const perDayTotal = days.map(() => 0);
const perDayMale = days.map(() => 0);
const perDayFemale = days.map(() => 0);
const rows = learners.map((l) => {
  const isMale = l.sex === 'M';
  l.marks.forEach((m, i) => {
    if (m === '' || m === 'L') {
      perDayTotal[i]++;
      if (isMale) perDayMale[i]++;
      else perDayFemale[i]++;
    }
  });
  return {
    studentId: learners.indexOf(l) + 1,
    studentNo: `2026-0${String(learners.indexOf(l) + 1).padStart(3, '0')}`,
    lrn: l.lrn,
    fullName: l.name,
    sex: l.sex,
    marks: l.marks,
    daysPresent: l.marks.filter((m) => m === '' || m === 'L').length,
    daysLate: l.marks.filter((m) => m === 'L').length,
    daysAbsent: l.marks.filter((m) => m === 'x').length,
    daysExcused: 0,
  };
});

const data = {
  kind: 'register',
  section: 'Grade 7 - Section A',
  from: '2026-08-01',
  to: '2026-08-31',
  capped: false,
  days,
  dayLetters,
  perDayTotal,
  perDayMale,
  perDayFemale,
  schoolName: 'Lucena National High School',
  schoolYear: '2026 - 2027',
  monthLabel: 'August 2026',
  rows,
};

// Per-student (section) report — the one the portal shows by default; renders
// with the DepEd letterhead like the SF2 form.
const sectionData = {
  kind: 'section',
  section: 'Grade 7 - Section A',
  from: '2026-08-01',
  to: '2026-08-16',
  schoolDays: 7,
  rows: [
    { studentId: 1, studentNo: '2024-0112', fullName: 'Juan Dela Cruz', daysPresent: 3, daysLate: 3, daysAbsent: 4, attendanceRate: 42.9, totalIn: 3, totalOut: 0, totalMinutesLate: 988 },
    { studentId: 2, studentNo: '2024-0113', fullName: 'Maria Santos', daysPresent: 0, daysLate: 0, daysAbsent: 7, attendanceRate: 0, totalIn: 0, totalOut: 0, totalMinutesLate: 0 },
    { studentId: 3, studentNo: '2024-0114', fullName: 'Pedro Reyes', daysPresent: 6, daysLate: 1, daysAbsent: 1, attendanceRate: 85.7, totalIn: 6, totalOut: 5, totalMinutesLate: 45 },
    { studentId: 4, studentNo: '2024-0215', fullName: 'Carlos Garcia', daysPresent: 5, daysLate: 0, daysAbsent: 2, attendanceRate: 71.4, totalIn: 5, totalOut: 5, totalMinutesLate: 0 },
  ],
};

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1240,
    height: 1650,
    show: false,
    backgroundColor: '#ffffff',
    webPreferences: { sandbox: true, backgroundThrottling: false },
  });
  await shot(win, sf2Html(data), path.join(__dirname, '..', 'sf2-preview.png'), 1240, 1650);
  await shot(
    win,
    pdfHtml(sectionData, { schoolName: 'Lucena National High School', schoolYear: '2026 - 2027' }),
    path.join(__dirname, '..', 'report-preview-per-student.png'),
    900,
    800,
  );
  app.quit();
});
