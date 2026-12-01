import { pgTable, text, timestamp, boolean, integer, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";

// 1. Users table
export const users = pgTable("users", {
  id: text("id").primaryKey(), // uuid
  username: text("username").notNull().unique(), // case-insensitive username
  passwordHash: text("password_hash").notNull(),
  timezone: text("timezone").notNull().default("Asia/Jakarta"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 2. Sessions table (Database sessions, revocable)
export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(), // session token
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  userAgent: text("user_agent"),
  ipAddress: text("ip_address"),
  rememberMe: boolean("remember_me").notNull().default(false),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("sessions_user_id_idx").on(table.userId),
]);

// 3. Recovery codes (8 single-use codes generated at signup)
export const recoveryCodes = pgTable("recovery_codes", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("recovery_codes_user_id_idx").on(table.userId),
]);

// 4. SCELE Connections
export const sceleConnections = pgTable("scele_connections", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  moodleUserId: integer("moodle_user_id").notNull(),
  moodleFullName: text("moodle_full_name"),
  moodleSiteName: text("moodle_site_name"),
  encryptedToken: text("encrypted_token").notNull(),
  nonce: text("nonce").notNull(),
  keyId: text("key_id").notNull(),
  status: text("status").notNull().default("connected"), // connected | needs_reauth | error
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastSyncResult: text("last_sync_result"),
  diagnostics: jsonb("diagnostics"), // record of function permissions/statuses: { [fnName]: "ok" | "denied" }
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 5. Courses
export const courses = pgTable("courses", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  moodleCourseId: integer("moodle_course_id").notNull(),
  name: text("name").notNull(),
  nickname: text("nickname"),
  color: text("color"),
  term: text("term"),
  visible: boolean("visible").notNull().default(true),
  muted: boolean("muted").notNull().default(false),
  priority: text("priority").notNull().default("normal"), // low | normal | high
  startDate: timestamp("start_date", { withTimezone: true }),
  endDate: timestamp("end_date", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("courses_user_moodle_idx").on(table.userId, table.moodleCourseId),
]);

// 6. Tasks
export const tasks = pgTable("tasks", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").references(() => courses.id, { onDelete: "cascade" }), // nullable for custom personal tasks
  moodleRef: text("moodle_ref").notNull(), // e.g. "assign:123", "quiz:45", "event:456", "custom:<uuid>"
  type: text("type").notNull().default("assign"), // assign | quiz | event | custom
  title: text("title").notNull(),
  dueAt: timestamp("due_at", { withTimezone: true }),
  cutoffAt: timestamp("cutoff_at", { withTimezone: true }),
  previousDueAt: timestamp("previous_due_at", { withTimezone: true }),
  dueChangedAt: timestamp("due_changed_at", { withTimezone: true }),
  externalUrl: text("external_url"),
  description: text("description"),
  attachments: jsonb("attachments"), // Array<{ filename: string; fileurl: string; filesize?: number }>
  notes: text("notes"),
  subtasks: jsonb("subtasks"), // Array<{ id: string; text: string; done: boolean }>
  inProgress: boolean("in_progress").notNull().default(false),
  timeLimitMinutes: integer("time_limit_minutes"),
  submitted: boolean("submitted").notNull().default(false),
  graded: boolean("graded").notNull().default(false),
  gradeWeight: integer("grade_weight"), // share of course grade 0-100 or null if unknown
  archivedState: text("archived_state").notNull().default("none"), // auto | manual | none
  pinned: boolean("pinned").notNull().default(false),
  snoozedUntil: timestamp("snoozed_until", { withTimezone: true }),
  effort: text("effort").notNull().default("M"), // S | M | L | XL
  acceptsLate: boolean("accepts_late").notNull().default(false),
  notifiedH7: boolean("notified_h7").notNull().default(false),
  notifiedH1: boolean("notified_h1").notNull().default(false),
  lastNotifiedAt: timestamp("last_notified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("tasks_user_moodle_ref_idx").on(table.userId, table.moodleRef),
  index("tasks_user_due_at_idx").on(table.userId, table.dueAt),
]);

// 7. Grades Cache
export const gradesCache = pgTable("grades_cache", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  courseTotal: text("course_total"),
  payload: jsonb("payload").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("grades_cache_user_course_idx").on(table.userId, table.courseId),
]);

// 8. Audit Log
export const auditLog = pgTable("audit_log", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  action: text("action").notNull(), // login, logout, key_import, key_remove, password_change, etc.
  details: text("details"),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("audit_log_user_id_idx").on(table.userId),
]);

// 9. User Settings / Options
export const userPreferences = pgTable("user_preferences", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  includeOlderTerms: boolean("include_older_terms").notNull().default(false),
  notifyNewTasks: boolean("notify_new_tasks").notNull().default(true),
  notifyReminders: boolean("notify_reminders").notNull().default(true),
  notifyDeadlineChanges: boolean("notify_deadline_changes").notNull().default(true),
  notifyNewGrades: boolean("notify_new_grades").notNull().default(true),
  notifyAnnouncements: boolean("notify_announcements").notNull().default(true),
  quietHoursEnabled: boolean("quiet_hours_enabled").notNull().default(false),
  quietStart: text("quiet_start").notNull().default("23:00"),
  quietEnd: text("quiet_end").notNull().default("07:00"),
  calendarExactTime: boolean("calendar_exact_time").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 10. Calendar feed (private subscribable ICS link, one per user)
export const calendarFeeds = pgTable("calendar_feeds", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(), // SHA-256 of the feed token, used for lookup
  encryptedToken: text("encrypted_token").notNull(),
  nonce: text("nonce").notNull(),
  keyId: text("key_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 11. Push Subscriptions (Web Push API / PWA)
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("push_sub_user_endpoint_idx").on(table.userId, table.endpoint),
  index("push_sub_user_id_idx").on(table.userId),
]);

// 12. Course Announcements (SCELE News Forums)
export const announcements = pgTable("announcements", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  moodleDiscussionId: integer("moodle_discussion_id").notNull(),
  title: text("title").notNull(),
  message: text("message"),
  author: text("author"),
  url: text("url"),
  postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("announcements_user_disc_idx").on(table.userId, table.moodleDiscussionId),
  index("announcements_user_posted_idx").on(table.userId, table.postedAt),
]);

// 13. Course Materials (Quick Search across slides/PDFs/links)
export const courseMaterials = pgTable("course_materials", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  courseId: text("course_id").notNull().references(() => courses.id, { onDelete: "cascade" }),
  moodleModuleId: integer("moodle_module_id").notNull(),
  sectionName: text("section_name"),
  title: text("title").notNull(),
  modname: text("modname").notNull(),
  url: text("url").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("materials_user_mod_idx").on(table.userId, table.moodleModuleId),
  index("materials_user_course_idx").on(table.userId, table.courseId),
]);

// 14. SIBANGKU (ujian.cs.ui.ac.id) Connections
export const sibangkuConnections = pgTable("sibangku_connections", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }).unique(),
  ssoUsername: text("sso_username").notNull(),
  studentName: text("student_name"),
  studentNpm: text("student_npm"),
  encryptedSession: text("encrypted_session"),
  sessionNonce: text("session_nonce"),
  encryptedPassword: text("encrypted_password"),
  passwordNonce: text("password_nonce"),
  keyId: text("key_id").notNull().default("v1"),
  status: text("status").notNull().default("connected"), // connected | needs_reauth | error
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastSyncResult: text("last_sync_result"),
  diagnostics: jsonb("diagnostics"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// 15. Exam Schedule & Seat Assignments (from SIBANGKU or manual)
export const exams = pgTable("exams", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sourceRef: text("source_ref").notNull(), // sibangku:<hash> | manual:<uuid>
  courseName: text("course_name").notNull(),
  examType: text("exam_type").notNull().default("Ujian"), // UTS | UAS | Kuis | Ujian
  dateLabel: text("date_label"),
  timeLabel: text("time_label"),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  room: text("room"),
  building: text("building"),
  seat: text("seat"),
  seatMapUrl: text("seat_map_url"),
  notes: text("notes"),
  notifiedH7: boolean("notified_h7").notNull().default(false),
  notifiedH3: boolean("notified_h3").notNull().default(false),
  notifiedH1: boolean("notified_h1").notNull().default(false),
  notifiedSoon: boolean("notified_soon").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("exams_user_source_ref_idx").on(table.userId, table.sourceRef),
  index("exams_user_start_at_idx").on(table.userId, table.startAt),
]);
