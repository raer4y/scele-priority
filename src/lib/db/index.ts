import { drizzle as drizzlePgLite } from "drizzle-orm/pglite";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { neon } from "@neondatabase/serverless";
import { PGlite } from "@electric-sql/pglite";
import * as schema from "./schema";
import path from "path";
import fs from "fs";

export async function getDb() {
  if (globalForDb.dbInstance) return globalForDb.dbInstance;

  const databaseUrl = process.env.DATABASE_URL;

  if (databaseUrl && databaseUrl.trim().length > 0) {
    // Production / Neon Postgres
    const sql = neon(databaseUrl);
    if (!globalForDb.neonInitialized) {
      await initNeon(sql);
      globalForDb.neonInitialized = true;
    }
    const db = drizzleNeon(sql, { schema });
    globalForDb.dbInstance = db;
    return db;
  }

  // Embedded local PGlite (development & tests)
  // In Vitest, use isolated in-memory PGlite so parallel test workers never collide on .pglite locks
  const isTest = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
  if (!globalForDb.pgliteInstance) {
    if (isTest) {
      globalForDb.pgliteInstance = new PGlite();
    } else {
      const dbDir = path.resolve(process.cwd(), ".pglite");
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }
      globalForDb.pgliteInstance = new PGlite(dbDir);
    }
    await initializeSchema(globalForDb.pgliteInstance);
  }

  const db = drizzlePgLite(globalForDb.pgliteInstance, { schema });
  globalForDb.dbInstance = db;

  return db;
}

const globalForDb = globalThis as unknown as {
  dbInstance?: any;
  pgliteInstance?: PGlite;
  neonInitialized?: boolean;
};

async function initNeon(sql: any) {
  try {
    // Fast path: verify latest schema columns & tables exist
    await sql`SELECT external_url, cutoff_at, previous_due_at, due_changed_at, description, attachments, notes, subtasks, in_progress, time_limit_minutes FROM tasks LIMIT 1`;
    await sql`SELECT nickname, color, muted FROM courses LIMIT 1`;
    await sql`SELECT notify_new_tasks, quiet_hours_enabled, calendar_exact_time FROM user_preferences LIMIT 1`;
    await sql`SELECT 1 FROM announcements LIMIT 1`;
    await sql`SELECT 1 FROM course_materials LIMIT 1`;
    await sql`SELECT 1 FROM sibangku_connections LIMIT 1`;
    await sql`SELECT notified_h7, notified_h3 FROM exams LIMIT 1`;
    return;
  } catch {
    // Columns or tables missing; apply migrations
  }

  for (const stmt of DDL_STATEMENTS) {
    try {
      await sql(stmt);
    } catch {
      // ignore if already exists
    }
  }
}

const DDL_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_agent TEXT,
    ip_address TEXT,
    remember_me BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);`,
  `CREATE TABLE IF NOT EXISTS recovery_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_hash TEXT NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE INDEX IF NOT EXISTS recovery_codes_user_id_idx ON recovery_codes(user_id);`,
  `CREATE TABLE IF NOT EXISTS scele_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    moodle_user_id INTEGER NOT NULL,
    moodle_full_name TEXT,
    moodle_site_name TEXT,
    encrypted_token TEXT NOT NULL,
    nonce TEXT NOT NULL,
    key_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'connected',
    last_synced_at TIMESTAMPTZ,
    last_sync_result TEXT,
    diagnostics JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS courses (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    moodle_course_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    nickname TEXT,
    color TEXT,
    term TEXT,
    visible BOOLEAN NOT NULL DEFAULT TRUE,
    muted BOOLEAN NOT NULL DEFAULT FALSE,
    priority TEXT NOT NULL DEFAULT 'normal',
    start_date TIMESTAMPTZ,
    end_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE courses ADD COLUMN IF NOT EXISTS nickname TEXT;`,
  `ALTER TABLE courses ADD COLUMN IF NOT EXISTS color TEXT;`,
  `ALTER TABLE courses ADD COLUMN IF NOT EXISTS muted BOOLEAN NOT NULL DEFAULT FALSE;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS courses_user_moodle_idx ON courses(user_id, moodle_course_id);`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT REFERENCES courses(id) ON DELETE CASCADE,
    moodle_ref TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'assign',
    title TEXT NOT NULL,
    due_at TIMESTAMPTZ,
    cutoff_at TIMESTAMPTZ,
    previous_due_at TIMESTAMPTZ,
    due_changed_at TIMESTAMPTZ,
    external_url TEXT,
    description TEXT,
    attachments JSONB,
    notes TEXT,
    subtasks JSONB,
    in_progress BOOLEAN NOT NULL DEFAULT FALSE,
    time_limit_minutes INTEGER,
    submitted BOOLEAN NOT NULL DEFAULT FALSE,
    graded BOOLEAN NOT NULL DEFAULT FALSE,
    grade_weight INTEGER,
    archived_state TEXT NOT NULL DEFAULT 'none',
    pinned BOOLEAN NOT NULL DEFAULT FALSE,
    snoozed_until TIMESTAMPTZ,
    effort TEXT NOT NULL DEFAULT 'M',
    accepts_late BOOLEAN NOT NULL DEFAULT FALSE,
    notified_h7 BOOLEAN NOT NULL DEFAULT FALSE,
    notified_h1 BOOLEAN NOT NULL DEFAULT FALSE,
    last_notified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE tasks ALTER COLUMN course_id DROP NOT NULL;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS notified_h7 BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS notified_h1 BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_notified_at TIMESTAMPTZ;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cutoff_at TIMESTAMPTZ;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS previous_due_at TIMESTAMPTZ;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_changed_at TIMESTAMPTZ;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS external_url TEXT;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS description TEXT;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS attachments JSONB;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS notes TEXT;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS subtasks JSONB;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS in_progress BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS time_limit_minutes INTEGER;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_moodle_ref_idx ON tasks(user_id, moodle_ref);`,
  `CREATE INDEX IF NOT EXISTS tasks_user_due_at_idx ON tasks(user_id, due_at);`,
  `CREATE TABLE IF NOT EXISTS grades_cache (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    course_total TEXT,
    payload JSONB NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS grades_cache_user_course_idx ON grades_cache(user_id, course_id);`,
  `CREATE TABLE IF NOT EXISTS audit_log (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    details TEXT,
    ip_address TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE INDEX IF NOT EXISTS audit_log_user_id_idx ON audit_log(user_id);`,
  `CREATE TABLE IF NOT EXISTS user_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    include_older_terms BOOLEAN NOT NULL DEFAULT FALSE,
    notify_new_tasks BOOLEAN NOT NULL DEFAULT TRUE,
    notify_reminders BOOLEAN NOT NULL DEFAULT TRUE,
    notify_deadline_changes BOOLEAN NOT NULL DEFAULT TRUE,
    notify_new_grades BOOLEAN NOT NULL DEFAULT TRUE,
    notify_announcements BOOLEAN NOT NULL DEFAULT TRUE,
    quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    quiet_start TEXT NOT NULL DEFAULT '23:00',
    quiet_end TEXT NOT NULL DEFAULT '07:00',
    calendar_exact_time BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notify_new_tasks BOOLEAN NOT NULL DEFAULT TRUE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notify_reminders BOOLEAN NOT NULL DEFAULT TRUE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notify_deadline_changes BOOLEAN NOT NULL DEFAULT TRUE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notify_new_grades BOOLEAN NOT NULL DEFAULT TRUE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS notify_announcements BOOLEAN NOT NULL DEFAULT TRUE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS quiet_hours_enabled BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS quiet_start TEXT NOT NULL DEFAULT '23:00';`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS quiet_end TEXT NOT NULL DEFAULT '07:00';`,
  `ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS calendar_exact_time BOOLEAN NOT NULL DEFAULT FALSE;`,
  `CREATE TABLE IF NOT EXISTS calendar_feeds (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    encrypted_token TEXT NOT NULL,
    nonce TEXT NOT NULL,
    key_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS push_sub_user_endpoint_idx ON push_subscriptions(user_id, endpoint);`,
  `CREATE INDEX IF NOT EXISTS push_sub_user_id_idx ON push_subscriptions(user_id);`,
  `CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    moodle_discussion_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    message TEXT,
    author TEXT,
    url TEXT,
    posted_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS announcements_user_disc_idx ON announcements(user_id, moodle_discussion_id);`,
  `CREATE INDEX IF NOT EXISTS announcements_user_posted_idx ON announcements(user_id, posted_at);`,
  `CREATE TABLE IF NOT EXISTS course_materials (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    moodle_module_id INTEGER NOT NULL,
    section_name TEXT,
    title TEXT NOT NULL,
    modname TEXT NOT NULL,
    url TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE UNIQUE INDEX IF NOT EXISTS materials_user_mod_idx ON course_materials(user_id, moodle_module_id);`,
  `CREATE INDEX IF NOT EXISTS materials_user_course_idx ON course_materials(user_id, course_id);`,
  `CREATE TABLE IF NOT EXISTS sibangku_connections (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    sso_username TEXT NOT NULL,
    student_name TEXT,
    student_npm TEXT,
    encrypted_session TEXT,
    session_nonce TEXT,
    encrypted_password TEXT,
    password_nonce TEXT,
    key_id TEXT NOT NULL DEFAULT 'v1',
    status TEXT NOT NULL DEFAULT 'connected',
    last_synced_at TIMESTAMPTZ,
    last_sync_result TEXT,
    diagnostics JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_ref TEXT NOT NULL,
    course_name TEXT NOT NULL,
    exam_type TEXT NOT NULL DEFAULT 'Ujian',
    date_label TEXT,
    time_label TEXT,
    start_at TIMESTAMPTZ,
    end_at TIMESTAMPTZ,
    room TEXT,
    building TEXT,
    seat TEXT,
    seat_map_url TEXT,
    notes TEXT,
    notified_h7 BOOLEAN NOT NULL DEFAULT FALSE,
    notified_h3 BOOLEAN NOT NULL DEFAULT FALSE,
    notified_h1 BOOLEAN NOT NULL DEFAULT FALSE,
    notified_soon BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS notified_h7 BOOLEAN NOT NULL DEFAULT FALSE;`,
  `ALTER TABLE exams ADD COLUMN IF NOT EXISTS notified_h3 BOOLEAN NOT NULL DEFAULT FALSE;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS exams_user_source_ref_idx ON exams(user_id, source_ref);`,
  `CREATE INDEX IF NOT EXISTS exams_user_start_at_idx ON exams(user_id, start_at);`,
];

async function initializeSchema(pglite: PGlite) {
  for (const stmt of DDL_STATEMENTS) {
    try {
      await pglite.exec(stmt);
    } catch {}
  }
}
