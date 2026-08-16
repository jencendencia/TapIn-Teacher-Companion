// Idempotent schema bootstrap for the teacher app.
//
// This app NEVER owns the kiosk tables (students, attendance_logs, ...) — the
// TapIn School app creates and migrates those. What the teacher app needs is
// strictly additive and safe to run alongside the kiosk:
//
//   1. `teacher_sections` — a NEW table (the kiosk never touches it) mapping a
//      teacher (a `users` row with role 'teacher') to the grade_sections they
//      handle for a school year.
//
//   2. `users.role` ENUM('admin','staff') → ENUM('admin','staff','teacher',
//      'dept_head') — an information_schema-guarded ALTER so it runs once and
//      is a no-op on every later boot. The kiosk's own code ignores the extra
//      values (its login still only admits role 'admin'; staff PIN checks only
//      read pin_hash; its CRUD only creates admin/staff/dept_head).
//
// All statements are idempotent; the whole pass is wrapped in the shared
// `tapin:schema` GET_LOCK by main.ts so two machines (e.g. a kiosk booting at
// the same time) can't race the ALTER.
export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS teacher_sections (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  teacher_id INT UNSIGNED NOT NULL,
  grade_section VARCHAR(40) NOT NULL,
  school_year VARCHAR(32) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_teacher_section (teacher_id, grade_section, school_year),
  KEY idx_ts_teacher (teacher_id),
  KEY idx_ts_section_year (grade_section, school_year),
  CONSTRAINT fk_ts_teacher FOREIGN KEY (teacher_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;

export async function ensureSchema(query: (sql: string, params?: unknown[]) => Promise<unknown[]>): Promise<void> {
  for (const stmt of SCHEMA_SQL.split(';').map((s) => s.trim()).filter(Boolean)) {
    await query(stmt);
  }

  // ---- Idempotent migration: users.role gains 'teacher' --------------------
  // Only when the users table exists (a brand-new database that never ran the
  // kiosk app has no users table — the kiosk owns its creation; we skip so we
  // never half-initialize a schema that isn't ours).
  const users = (await query(
    `SELECT TABLE_NAME FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`,
  )) as { TABLE_NAME: string }[];
  if (users.length) {
    // Optional contact email for teacher accounts — copied onto assigned
    // sections as the adviser email by the kiosk's Sections page. Additive.
    const emailCol = (await query(
      `SELECT COLUMN_NAME FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'email'`,
    )) as { COLUMN_NAME: string }[];
    if (!emailCol.length) {
      await query("ALTER TABLE users ADD COLUMN email VARCHAR(255) NOT NULL DEFAULT '' AFTER username");
    }
    const role = (await query(
      `SELECT COLUMN_TYPE FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'role'`,
    )) as { COLUMN_TYPE: string }[];
    if (!String(role[0]?.COLUMN_TYPE ?? '').includes('dept_head')) {
      await query(
        "ALTER TABLE users MODIFY role ENUM('admin','staff','teacher','dept_head') NOT NULL DEFAULT 'admin'",
      );
    }
  }
}
