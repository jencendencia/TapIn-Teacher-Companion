import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { RegisterReport, RegisterRow, ReportData, SectionSummary } from '../../shared/types';

type Kind = 'section' | 'per-section' | 'absentee' | 'tardiness' | 'register';

const KINDS: Array<{ kind: Kind; label: string }> = [
  { kind: 'section', label: 'Per-student' },
  { kind: 'per-section', label: 'Sections summary' },
  { kind: 'absentee', label: 'Absentees' },
  { kind: 'tardiness', label: 'Tardiness' },
  { kind: 'register', label: 'Register (SF2)' },
];

function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ReportsScreen({ teacherId }: { teacherId: number }) {
  const [sections, setSections] = useState<SectionSummary[] | null>(null);
  const [section, setSection] = useState('');
  const [kind, setKind] = useState<Kind>('section');
  const [from, setFrom] = useState(firstOfMonth());
  const [to, setTo] = useState(today());
  const [data, setData] = useState<ReportData | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  useEffect(() => {
    void api.listMySections(teacherId).then((s) => {
      setSections(s);
      setSection((cur) => cur || s[0]?.grade_section || '');
    });
  }, [teacherId]);

  useEffect(() => {
    if (!sections || !from || !to || from > to) return;
    let alive = true;
    setBusy(true);
    const all = sections.map((s) => s.grade_section);
    const sec = kind === 'per-section' ? '' : section;
    const load: Promise<ReportData> =
      kind === 'section'
        ? api.getSectionReport(sec, from, to)
        : kind === 'per-section'
          ? api.getPerSectionReport(all, from, to)
          : kind === 'absentee'
            ? api.getAbsenteeReport(sec, from, to)
            : kind === 'tardiness'
              ? api.getTardinessReport(sec, from, to)
              : api.getRegisterReport(sec, from, to);
    void load
      .then((d) => { if (alive) setData(d); })
      .catch((e) => { if (alive) setToast({ text: String((e as Error).message ?? e), error: true }); })
      .finally(() => { if (alive) setBusy(false); });
    return () => {
      alive = false;
    };
  }, [kind, section, sections, from, to]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const exportTo = async (fn: (d: ReportData) => Promise<{ ok: boolean; filePath?: string; error?: string }>, label: string) => {
    if (!data) return;
    const res = await fn(data);
    if (res.ok) setToast({ text: `${label} saved: ${res.filePath}` });
    else setToast({ text: res.error ?? `${label} failed.`, error: true });
  };

  const noSection = kind === 'per-section';

  return (
    <div>
      <div className="section-picker">
        <span className="picker-label">Report</span>
        <div className="chip-row">
          {KINDS.map((k) => (
            <button key={k.kind} className={`chip ${kind === k.kind ? 'on' : ''}`} onClick={() => setKind(k.kind)}>
              {k.label}
            </button>
          ))}
        </div>
      </div>

      <div className="section-picker">
        {!noSection && (
          <>
            <span className="picker-label">Section</span>
            <select className="input" value={section} onChange={(e) => setSection(e.target.value)}>
              {sections?.map((s) => (
                <option key={s.grade_section} value={s.grade_section}>
                  {s.grade_section}
                </option>
              ))}
            </select>
          </>
        )}
        <span className="picker-label">From</span>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="picker-label">To</span>
        <input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        {data && (
          <div className="row" style={{ marginLeft: 'auto' }}>
            <button className="btn btn-ghost btn-sm" onClick={() => void exportTo((d) => api.exportCsv(d), 'CSV')}>CSV</button>
            <button className="btn btn-ghost btn-sm" onClick={() => void exportTo((d) => api.exportReportXlsx(d), 'Excel')}>Excel</button>
            <button className="btn btn-sm" onClick={() => void exportTo((d) => api.exportReportPdf(d), 'PDF')}>PDF</button>
          </div>
        )}
      </div>

      {busy ? (
        <div className="spinner" />
      ) : !data ? (
        <div className="empty">Pick a range and report type.</div>
      ) : (
        <ReportTable data={data} />
      )}
      {toast && <div className={`toast ${toast.error ? 'error' : ''}`}>{toast.text}</div>}
    </div>
  );
}

function ReportTable({ data }: { data: ReportData }) {
  const meta = `Range: ${data.from} → ${data.to}${'section' in data && data.section ? ` · Section: ${data.section}` : ''}`;
  const rowCount = 'rows' in data ? data.rows.length : 0;
  return (
    <div className="card">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <h4 className="card-title" style={{ margin: 0 }}>{KINDS.find((k) => k.kind === data.kind)?.label}</h4>
        <span className="hint" style={{ margin: 0 }}>
          {meta}
          {'section' in data && data.section && data.kind === 'section' ? ` · school days: ${data.schoolDays}` : ''}
          {'capped' in data && data.capped ? ' · (range capped to 35 days)' : ''}
        </span>
      </div>
      {rowCount === 0 ? (
        <div className="empty">No data in this range.</div>
      ) : (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          {data.kind === 'section' && (
            <table className="data">
              <thead><tr><th>No</th><th>Name</th><th>Present</th><th>Late</th><th>Absent</th><th>Rate %</th><th>IN</th><th>OUT</th><th>Min late</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.studentId}>
                    <td>{r.studentNo}</td>
                    <td>{r.fullName}</td>
                    <td>{r.daysPresent}</td>
                    <td>{r.daysLate}</td>
                    <td>{r.daysAbsent}</td>
                    <td>{r.attendanceRate === null ? '—' : r.attendanceRate}</td>
                    <td>{r.totalIn}</td>
                    <td>{r.totalOut}</td>
                    <td>{r.totalMinutesLate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.kind === 'per-section' && (
            <table className="data">
              <thead><tr><th>Section</th><th>Enrolled</th><th>Present</th><th>Absent</th><th>Late</th><th>Early</th><th>Rate %</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.gradeSection}>
                    <td>{r.gradeSection}</td>
                    <td>{r.enrolled}</td>
                    <td>{r.present}</td>
                    <td>{r.absent}</td>
                    <td>{r.late}</td>
                    <td>{r.early}</td>
                    <td>{r.attendanceRate === null ? '—' : r.attendanceRate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.kind === 'absentee' && (
            <table className="data">
              <thead><tr><th>No</th><th>Name</th><th>Day</th></tr></thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.studentNo}</td>
                    <td>{r.fullName}</td>
                    <td>{r.day}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.kind === 'tardiness' && (
            <table className="data">
              <thead><tr><th>No</th><th>Name</th><th>Day</th><th>Time</th><th>Min late</th></tr></thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.studentNo}</td>
                    <td>{r.fullName}</td>
                    <td>{r.day}</td>
                    <td>{r.scannedTime}</td>
                    <td>{r.minutesLate}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data.kind === 'register' && <Sf2Table data={data} />}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// DepEd SF2 — School Form 2: Daily Attendance Report of Learners
// ---------------------------------------------------------------------------
// Faithful to the official DepEd form: letterhead + "(This replaces Form 1,
// Form 2 & STS Form 4…)" subtitle, the School ID / SY / Month / School /
// Grade / Section field block, a grid of learners × school days (2-row header:
// dates + weekday letters), learners grouped MALE then FEMALE with "TOTAL Per
// Day" divider rows and a Combined row, ABSENT / TARDY monthly totals, the
// official codes (blank = present, x = absent, half-shaded = tardy), the
// guidelines note, and the "I certify…" signature block.
function Sf2Table({ data }: { data: RegisterReport }) {
  const males = data.rows.filter((r) => r.sex === 'M');
  const females = data.rows.filter((r) => r.sex === 'F');
  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  const absentOf = (r: RegisterRow) => r.marks.filter((m) => m === 'X' || m === 'E').length;
  const tardyOf = (r: RegisterRow) => r.marks.filter((m) => m === 'L').length;
  const gradeLevel = /^Grade\s*\d+/i.test(data.section) ? data.section.split('-')[0].trim() : '';
  const maleAbsent = sum(males.map(absentOf));
  const maleTardy = sum(males.map(tardyOf));
  const femaleAbsent = sum(females.map(absentOf));
  const femaleTardy = sum(females.map(tardyOf));
  const totalDaily = sum(data.perDayTotal);
  const avgDaily = data.days.length > 0 ? Math.round((totalDaily / data.days.length) * 10) / 10 : 0;
  const attPct =
    data.rows.length > 0 && data.days.length > 0
      ? Math.round((totalDaily / (data.rows.length * data.days.length)) * 1000) / 10
      : 0;

  const learnerRow = (r: RegisterRow) => (
    <tr key={r.studentId}>
      <td className="sf2-lrn">{r.lrn || r.studentNo}</td>
      <td className="sf2-name">{r.fullName}</td>
      {r.marks.map((m, i) => (
        <td key={i} className={`sf2-mark ${m === 'L' ? 'sf2-tardy' : ''}`}>
          {m === 'X' || m === 'E' ? 'x' : ''}
        </td>
      ))}
      <td className="sf2-num">{absentOf(r)}</td>
      <td className="sf2-num">{tardyOf(r)}</td>
      <td />
    </tr>
  );

  const totalRow = (label: string, perDay: number[], absent: number, tardy: number, key: string) => (
    <tr key={key} className="sf2-gender-total">
      <td colSpan={2} className="sf2-gender-label">{label} | TOTAL Per Day</td>
      {perDay.map((n, i) => <td key={i} className="sf2-num">{n || ''}</td>)}
      <td className="sf2-num">{absent}</td>
      <td className="sf2-num">{tardy}</td>
      <td />
    </tr>
  );

  return (
    <div className="sf2">
      <div className="sf2-letterhead">
        <div className="sf2-republic">Republic of the Philippines</div>
        <div className="sf2-deped">Department of Education</div>
        <div className="sf2-school">{data.schoolName}</div>
      </div>
      <div className="sf2-title">School Form 2 (SF2) Daily Attendance Report of Learners</div>
      <div className="sf2-subtitle">(This replaces Form 1, Form 2 &amp; STS Form 4 – Absenteeism and Dropout Profile)</div>
      <div className="sf2-fields">
        <div className="sf2-fields-row">
          <span><b>School ID:</b> _______________</span>
          <span><b>School Year:</b> {data.schoolYear}</span>
          <span><b>Report for the Month of:</b> {data.monthLabel}</span>
        </div>
        <div className="sf2-fields-row">
          <span><b>Name of School:</b> {data.schoolName}</span>
          <span><b>Grade Level:</b> {gradeLevel}</span>
          <span><b>Section:</b> {data.section}</span>
        </div>
      </div>
      <div className="table-wrap sf2-wrap">
        <table className="sf2-table">
          <thead>
            <tr>
              <th rowSpan={2} className="sf2-lrn-hdr">LRN</th>
              <th rowSpan={2} className="sf2-name-hdr">
                NAME
                <br />
                <span className="sf2-sub">(Last Name, First Name, Middle Name)</span>
              </th>
              {data.days.map((d) => <th key={d}>{Number(d.slice(8))}</th>)}
              <th colSpan={2}>Total for the Month</th>
              <th rowSpan={2} className="sf2-remarks-hdr">
                REMARKS
                <br />
                <span className="sf2-sub">(If DROPPED OUT, state reason, please refer to legend no. 2. If TRANSFERRED IN/OUT, write the name of School.)</span>
              </th>
            </tr>
            <tr>
              {data.days.map((d) => <th key={d} className="sf2-dow">{data.dayLetters[data.days.indexOf(d)]}</th>)}
              <th>ABSENT</th>
              <th>TARDY</th>
            </tr>
          </thead>
          <tbody>
            {males.map(learnerRow)}
            {totalRow('MALE', data.perDayMale, maleAbsent, maleTardy, 'm')}
            {females.map(learnerRow)}
            {totalRow('FEMALE', data.perDayFemale, femaleAbsent, femaleTardy, 'f')}
            {totalRow('Combined', data.perDayTotal, maleAbsent + femaleAbsent, maleTardy + femaleTardy, 'c')}
          </tbody>
        </table>
      </div>
      <div className="sf2-guidelines">
        <b>GUIDELINES:</b>
        <ol>
          <li>The attendance shall be accomplished daily. Refer to the codes for checking learners' attendance.</li>
          <li>
            CODES FOR CHECKING ATTENDANCE: (blank) – Present; (x) – Absent; Tardy (half shaded = Upper for Late Comer, Lower for Cutting Classes)
          </li>
          <li>Dates shall be written in the columns after Learner's Name.</li>
        </ol>
        {data.capped && <div className="sf2-cap">Note: range capped to the last 35 school days.</div>}
      </div>
      <div className="sf2-summary">
        <table>
          <tbody>
            <tr><td>No. of Days of Classes:</td><td className="sf2-num">{data.days.length}</td></tr>
            <tr><td>Enrolment (M / F / TOTAL):</td><td className="sf2-num">{males.length} / {females.length} / {data.rows.length}</td></tr>
            <tr><td>Average Daily Attendance:</td><td className="sf2-num">{avgDaily}</td></tr>
            <tr><td>Percentage of Attendance for the month:</td><td className="sf2-num">{attPct}%</td></tr>
          </tbody>
        </table>
      </div>
      <div className="sf2-sig">
        <div>
          <div>I certify that this is a true and correct report.</div>
          <div className="sf2-sig-line">______________________________</div>
          <div className="sf2-sig-role">(Signature of Teacher over Printed Name)</div>
        </div>
        <div>
          <div>Attested by:</div>
          <div className="sf2-sig-line">______________________________</div>
          <div className="sf2-sig-role">(Signature of School Head over Printed Name)</div>
        </div>
      </div>
    </div>
  );
}
