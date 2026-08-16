// Teacher ↔ section mapping (the `teacher_sections` table this app owns).
// A teacher handles one or more grade_sections within a school year; rosters
// resolve through students.grade_section (the live, current-year section).
import { db } from '../db/connection';
import { currentSchoolYearName } from './school-year';
import type { SectionSummary } from '../../shared/types';

/** Every grade_section the school has: the sections registry + any section
 *  students are currently in (a section may exist without a registry row). */
export async function listAllSections(): Promise<string[]> {
  const rows = await db.query<{ grade_section: string }[]>(
    `SELECT DISTINCT grade_section FROM (
       SELECT grade_section FROM sections WHERE grade_section <> ''
       UNION
       SELECT grade_section FROM students WHERE grade_section <> ''
     ) t ORDER BY grade_section`,
  );
  return rows.map((r) => r.grade_section);
}

/** The grade_sections a teacher is mapped to for a school year. */
export async function teacherSectionsFor(teacherId: number, year: string): Promise<string[]> {
  const rows = await db.query<{ grade_section: string }[]>(
    'SELECT grade_section FROM teacher_sections WHERE teacher_id = ? AND school_year = ? ORDER BY grade_section',
    [Number(teacherId), year],
  );
  return rows.map((r) => r.grade_section);
}

/** Sections a teacher handles (with current enrolled counts) for the current year. */
export async function listMySections(teacherId: number): Promise<SectionSummary[]> {
  const year = await currentSchoolYearName();
  const rows = await db.query<{ grade_section: string; school_year: string; enrolled: number }[]>(
    `SELECT ts.grade_section, ts.school_year, COUNT(s.id) enrolled
     FROM teacher_sections ts
     LEFT JOIN students s ON s.grade_section = ts.grade_section AND s.is_active = 1
     WHERE ts.teacher_id = ? AND ts.school_year = ?
     GROUP BY ts.grade_section, ts.school_year
     ORDER BY ts.grade_section`,
    [Number(teacherId), year],
  );
  return rows.map((r) => ({
    grade_section: r.grade_section,
    school_year: r.school_year,
    enrolled: Number(r.enrolled),
  }));
}

/** Replaces a teacher's section mapping for a school year (delete + insert). */
export async function setTeacherSections(teacherId: number, sections: string[], year: string): Promise<void> {
  const id = Number(teacherId);
  await db.execute('DELETE FROM teacher_sections WHERE teacher_id = ? AND school_year = ?', [id, year]);
  const uniq = [...new Set(sections)];
  for (const section of uniq) {
    await db.execute(
      'INSERT INTO teacher_sections (teacher_id, grade_section, school_year) VALUES (?, ?, ?)',
      [id, section, year],
    );
  }
}
