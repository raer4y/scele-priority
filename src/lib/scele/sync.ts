import { getDb } from "@/lib/db";
import {
  sceleConnections,
  courses,
  tasks,
  gradesCache,
  userPreferences,
  announcements,
  courseMaterials,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/token";
import { SceleClient } from "./client";
import {
  checkAndSendTaskNotifications,
  NotificationBatch,
  NewTaskAlert,
  DeadlineChangeAlert,
  NewGradeAlert,
  NewAnnouncementAlert,
} from "@/lib/push/notify-tasks";
import { getDefaultCourseColor, stripHtml } from "@/lib/format-date";
import { diffGradeItems } from "./grade-diff";
import { eq } from "drizzle-orm";
import crypto from "crypto";

export interface SyncOptions {
  sendPush?: boolean;
  skipMaterials?: boolean;
}

export interface SyncResult {
  success: boolean;
  message: string;
  diagnostics?: Record<string, "ok" | "denied">;
  notificationBatch?: NotificationBatch;
}

const userSyncLocks = new Set<string>();

export function isOldTerm(courseName: string): boolean {
  const match = courseName.match(/(?:Gasal|Genap|Pendek)\s+(\d{4})\/(\d{4})/i);
  if (!match) return false;
  const startYear = parseInt(match[1], 10);
  const currentYear = new Date().getFullYear();
  return startYear < currentYear;
}

function hasValidGrade(grade: string | null | undefined): boolean {
  if (!grade) return false;
  const trimmed = grade.trim().toLowerCase();
  return (
    trimmed !== "" &&
    trimmed !== "-" &&
    trimmed !== "–" &&
    trimmed !== "—" &&
    trimmed !== "null" &&
    trimmed !== "n/a"
  );
}

function normalizeTitle(str: string): string {
  return str
    .toLowerCase()
    .replace(/\s+(is due|closes|opens|due)$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Full fast sync:
 * 1. Sync courses
 * 2. In parallel for visible courses: course contents (for exact activity URLs + materials),
 *    assignments, quizzes, and calendar action events
 * 3. Resolve exact /mod/<type>/view.php?id=<cmid> URLs for EVERY task
 * 4. Sync grades (diffing for new grade push alerts) and news forum announcements
 * 5. Dispatch humanized push notifications
 */
export async function syncUserData(userId: string, options: SyncOptions = {}): Promise<SyncResult> {
  if (userSyncLocks.has(userId)) {
    return { success: false, message: "Sync is already in progress for this account." };
  }

  userSyncLocks.add(userId);

  try {
    const db = await getDb();

    // 1. Fetch connection
    const connList = await db
      .select()
      .from(sceleConnections)
      .where(eq(sceleConnections.userId, userId));

    if (connList.length === 0) {
      return { success: false, message: "No SCELE connection found. Please connect your SCELE key in Settings." };
    }

    const conn = connList[0];
    if (conn.status === "needs_reauth") {
      return { success: false, message: "SCELE key needs re-authorization. Please update your key in Settings." };
    }

    let token = "";
    try {
      token = decryptToken(conn.encryptedToken, conn.nonce, userId);
    } catch {
      return { success: false, message: "Failed to decrypt token. Key may have rotated." };
    }

    const client = new SceleClient(token);
    const baseUrl = client.baseUrl;
    const diagnostics: Record<string, "ok" | "denied"> = {};

    // 2. Test site info
    const siteInfoRes = await client.getSiteInfo();
    if (!siteInfoRes.success) {
      diagnostics["core_webservice_get_site_info"] = siteInfoRes.isDenied ? "denied" : "ok";
      if (siteInfoRes.error?.toLowerCase().includes("invalid token") || siteInfoRes.isDenied) {
        await db
          .update(sceleConnections)
          .set({ status: "needs_reauth", lastSyncResult: "Token invalid or expired", updatedAt: new Date() })
          .where(eq(sceleConnections.userId, userId));
        return { success: false, message: "Invalid or expired SCELE token. Please re-enter your key in Settings." };
      }
      return { success: false, message: `SCELE is unreachable: ${siteInfoRes.error}` };
    }
    diagnostics["core_webservice_get_site_info"] = "ok";

    // 3. Sync courses
    const coursesRes = await client.getUsersCourses(conn.moodleUserId);
    diagnostics["core_enrol_get_users_courses"] = coursesRes.isDenied ? "denied" : "ok";

    if (!coursesRes.success || !coursesRes.data) {
      return { success: false, message: `Failed to fetch enrolled courses: ${coursesRes.error}`, diagnostics };
    }

    const enrolledCourses = coursesRes.data;
    const prefsList = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId));
    const includeOlder = prefsList[0]?.includeOlderTerms ?? false;

    const existingCourses = await db.select().from(courses).where(eq(courses.userId, userId));
    const courseMap = new Map<number, typeof existingCourses[0]>();
    for (const ec of existingCourses) {
      courseMap.set(ec.moodleCourseId, ec);
    }

    for (const mc of enrolledCourses) {
      const existing = courseMap.get(mc.id);
      const oldTerm = isOldTerm(mc.fullname);
      const startDate = mc.startdate ? new Date(mc.startdate * 1000) : null;
      const endDate = mc.enddate ? new Date(mc.enddate * 1000) : null;

      if (!existing) {
        const defaultVisible = includeOlder ? true : !oldTerm;
        const newCourseId = crypto.randomUUID();
        const color = getDefaultCourseColor(mc.fullname);
        await db.insert(courses).values({
          id: newCourseId,
          userId,
          moodleCourseId: mc.id,
          name: mc.fullname,
          color,
          term: oldTerm ? "Past Term" : "Current Term",
          visible: defaultVisible,
          muted: false,
          priority: "normal",
          startDate,
          endDate,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        courseMap.set(mc.id, {
          id: newCourseId,
          userId,
          moodleCourseId: mc.id,
          name: mc.fullname,
          nickname: null,
          color,
          term: oldTerm ? "Past Term" : "Current Term",
          visible: defaultVisible,
          muted: false,
          priority: "normal",
          startDate,
          endDate,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      } else {
        await db
          .update(courses)
          .set({
            name: mc.fullname,
            color: existing.color || getDefaultCourseColor(mc.fullname),
            startDate,
            endDate,
            updatedAt: new Date(),
          })
          .where(eq(courses.id, existing.id));
      }
    }

    const visibleCourses = Array.from(courseMap.values()).filter((c) => c.visible !== false);
    const visibleMoodleIds = visibleCourses.map((c) => c.moodleCourseId);

    const isInitialSync = !conn.lastSyncedAt;
    const newlyCreatedTasks: NewTaskAlert[] = [];
    const deadlineChanges: DeadlineChangeAlert[] = [];
    const newGrades: NewGradeAlert[] = [];
    const newAnnouncements: NewAnnouncementAlert[] = [];

    const existingTasks = await db.select().from(tasks).where(eq(tasks.userId, userId));
    const existingTaskMap = new Map<string, typeof existingTasks[0]>();
    for (const et of existingTasks) {
      existingTaskMap.set(et.moodleRef, et);
    }

    // 4. Fetch course contents (for exact module URLs & materials), assignments, quizzes, and calendar events in parallel!
    const moduleUrlByInstance = new Map<string, string>(); // `${modname}:${instance}` -> exact URL
    const moduleUrlByName = new Map<string, string>(); // `${moodleCourseId}:${modname}:${normName}` -> exact URL
    const moduleUrlByAnyName = new Map<string, string>(); // `${moodleCourseId}:${normName}` -> exact URL
    const materialMods = new Set(["resource", "url", "folder", "page"]);

    const [assignRes, quizRes, eventsRes] = await Promise.all([
      visibleMoodleIds.length > 0 ? client.getAssignments(visibleMoodleIds) : Promise.resolve({ success: false, isDenied: false, data: undefined }),
      visibleMoodleIds.length > 0 ? client.getQuizzesByCourses(visibleMoodleIds) : Promise.resolve({ success: false, isDenied: false, data: undefined }),
      client.getActionEvents(),
      // Fetch course contents for visible courses to populate exact activity links AND materials
      Promise.allSettled(
        visibleCourses.map(async (dbCourse) => {
          try {
            const contentsRes = await client.getCourseContents(dbCourse.moodleCourseId);
            if (!contentsRes.success || !contentsRes.data) return;

            for (const section of contentsRes.data) {
              if (!Array.isArray(section.modules)) continue;
              for (const mod of section.modules) {
                const modUrl =
                  mod.url ||
                  (mod.id && mod.modname ? `${baseUrl}/mod/${mod.modname}/view.php?id=${mod.id}` : null);

                if (modUrl && mod.modname) {
                  if (mod.instance) {
                    moduleUrlByInstance.set(`${mod.modname}:${mod.instance}`, modUrl);
                  }
                  const norm = normalizeTitle(mod.name);
                  if (norm) {
                    moduleUrlByName.set(`${dbCourse.moodleCourseId}:${mod.modname}:${norm}`, modUrl);
                    if (!moduleUrlByAnyName.has(`${dbCourse.moodleCourseId}:${norm}`)) {
                      moduleUrlByAnyName.set(`${dbCourse.moodleCourseId}:${norm}`, modUrl);
                    }
                  }
                }

                // Index course materials for quick search
                if (!options.skipMaterials && materialMods.has(mod.modname) && modUrl) {
                  await db
                    .insert(courseMaterials)
                    .values({
                      id: crypto.randomUUID(),
                      userId,
                      courseId: dbCourse.id,
                      moodleModuleId: mod.id,
                      sectionName: section.name || null,
                      title: mod.name,
                      modname: mod.modname,
                      url: modUrl,
                      updatedAt: new Date(),
                    })
                    .onConflictDoUpdate({
                      target: [courseMaterials.userId, courseMaterials.moodleModuleId],
                      set: {
                        sectionName: section.name || null,
                        title: mod.name,
                        modname: mod.modname,
                        url: modUrl,
                        updatedAt: new Date(),
                      },
                    });
                }
              }
            }
          } catch {
            // non-fatal
          }
        })
      ),
    ]);

    diagnostics["core_course_get_contents"] = "ok";
    diagnostics["mod_assign_get_assignments"] = assignRes.isDenied ? "denied" : "ok";
    diagnostics["mod_quiz_get_quizzes_by_courses"] = quizRes.isDenied ? "denied" : "ok";
    diagnostics["core_calendar_get_action_events_by_timesort"] = eventsRes.isDenied ? "denied" : "ok";

    const syncedModuleInstances = new Set<string>();
    const now = Date.now();

    // 5. Process Assignments (with exact activity URL resolution!)
    if (assignRes.success && assignRes.data) {
      const assignmentList: { assign: any; dbCourse: any }[] = [];
      for (const courseAssign of assignRes.data.courses) {
        const dbCourse = courseMap.get(courseAssign.id);
        if (!dbCourse) continue;
        for (const assign of courseAssign.assignments) {
          assignmentList.push({ assign, dbCourse });
          syncedModuleInstances.add(`assign:${assign.id}`);
        }
      }

      // Only fetch submission statuses for recent/future assignments (or ones never checked) to keep sync < 3s
      const toCheckStatus = assignmentList.filter(({ assign }) => {
        const existing = existingTaskMap.get(`assign:${assign.id}`);
        if (!existing) return true;
        if (existing.submitted && existing.graded) return false;
        const dueMs = assign.duedate > 0 ? assign.duedate * 1000 : null;
        if (dueMs && now - dueMs > 45 * 24 * 60 * 60 * 1000 && existing.archivedState !== "none") {
          return false;
        }
        return true;
      });

      const submissionMap = new Map<number, { isSubmitted: boolean; isGraded: boolean }>();
      const batchSize = 10;
      for (let i = 0; i < toCheckStatus.length; i += batchSize) {
        const chunk = toCheckStatus.slice(i, i + batchSize);
        await Promise.allSettled(
          chunk.map(async ({ assign }) => {
            try {
              const subStatusRes = await client.getSubmissionStatus(assign.id);
              if (subStatusRes.success && subStatusRes.data) {
                const lastAttempt = subStatusRes.data.lastattempt;
                const isSubmitted =
                  lastAttempt?.submission?.status === "submitted" ||
                  lastAttempt?.teamsubmission?.status === "submitted";
                const isGraded = lastAttempt?.gradingstatus === "graded";
                submissionMap.set(assign.id, { isSubmitted: Boolean(isSubmitted), isGraded: Boolean(isGraded) });
              }
            } catch {
              // Ignore single assignment status failure
            }
          })
        );
      }
      diagnostics["mod_assign_get_submission_status"] = "ok";

      for (const { assign, dbCourse } of assignmentList) {
        const moodleRef = `assign:${assign.id}`;
        const dueAt = assign.duedate > 0 ? new Date(assign.duedate * 1000) : null;
        const cutoffAt = assign.cutoffdate && assign.cutoffdate > 0 ? new Date(assign.cutoffdate * 1000) : null;
        const acceptsLate = cutoffAt ? cutoffAt > (dueAt || new Date()) : false;

        // Multi-layer exact assignment URL resolution (always hits /mod/assign/view.php?id=<cmid>)
        const normName = normalizeTitle(assign.name);
        const externalUrl =
          (assign.cmid && assign.cmid > 0 ? `${baseUrl}/mod/assign/view.php?id=${assign.cmid}` : null) ||
          moduleUrlByInstance.get(`assign:${assign.id}`) ||
          moduleUrlByName.get(`${dbCourse.moodleCourseId}:assign:${normName}`) ||
          moduleUrlByAnyName.get(`${dbCourse.moodleCourseId}:${normName}`) ||
          `${baseUrl}/course/view.php?id=${dbCourse.moodleCourseId}`;

        const description = assign.intro ? stripHtml(assign.intro) : null;
        const attachments =
          Array.isArray(assign.introattachments) && assign.introattachments.length > 0
            ? assign.introattachments.map((a: any) => ({
                filename: a.filename,
                fileurl: a.fileurl,
                filesize: a.filesize,
              }))
            : null;

        const existingTask = existingTaskMap.get(moodleRef);
        const subInfo = submissionMap.get(assign.id);
        const isSubmitted = subInfo ? subInfo.isSubmitted : existingTask?.submitted ?? false;
        const isGraded = subInfo ? subInfo.isGraded : existingTask?.graded ?? false;

        const isOverdue14Days = dueAt && now - dueAt.getTime() > 14 * 24 * 60 * 60 * 1000 && !isSubmitted;
        const autoArchived = isSubmitted || isGraded || isOverdue14Days;

        if (!existingTask) {
          const newTaskId = crypto.randomUUID();
          if (!autoArchived && !isInitialSync && dbCourse.visible !== false) {
            newlyCreatedTasks.push({
              id: newTaskId,
              title: assign.name,
              courseName: dbCourse.name,
              courseNickname: dbCourse.nickname,
              courseMuted: dbCourse.muted,
              dueAt,
            });
          }
          await db.insert(tasks).values({
            id: newTaskId,
            userId,
            courseId: dbCourse.id,
            moodleRef,
            type: "assign",
            title: assign.name,
            dueAt,
            cutoffAt,
            externalUrl,
            description,
            attachments,
            submitted: isSubmitted,
            graded: isGraded,
            archivedState: autoArchived ? "auto" : "none",
            effort: "M",
            acceptsLate,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        } else {
          const newArchivedState =
            existingTask.archivedState === "manual"
              ? "manual"
              : autoArchived
              ? "auto"
              : "none";

          let previousDueAt = existingTask.previousDueAt;
          let dueChangedAt = existingTask.dueChangedAt;
          if (existingTask.dueAt && dueAt) {
            const oldMs = new Date(existingTask.dueAt).getTime();
            const newMs = dueAt.getTime();
            if (Math.abs(newMs - oldMs) >= 60 * 60 * 1000) {
              previousDueAt = new Date(existingTask.dueAt);
              dueChangedAt = new Date();
              if (!isSubmitted && newArchivedState === "none" && dbCourse.visible !== false) {
                deadlineChanges.push({
                  id: existingTask.id,
                  title: assign.name,
                  courseName: dbCourse.name,
                  courseNickname: dbCourse.nickname,
                  courseMuted: dbCourse.muted,
                  previousDueAt: new Date(existingTask.dueAt),
                  newDueAt: dueAt,
                });
              }
            }
          }

          const sameDue =
            (existingTask.dueAt ? new Date(existingTask.dueAt).getTime() : null) ===
            (dueAt ? dueAt.getTime() : null);
          const sameCutoff =
            (existingTask.cutoffAt ? new Date(existingTask.cutoffAt).getTime() : null) ===
            (cutoffAt ? cutoffAt.getTime() : null);
          if (
            existingTask.title === assign.name &&
            sameDue &&
            sameCutoff &&
            existingTask.externalUrl === externalUrl &&
            existingTask.submitted === isSubmitted &&
            existingTask.graded === isGraded &&
            existingTask.acceptsLate === acceptsLate &&
            existingTask.archivedState === newArchivedState
          ) {
            continue;
          }

          await db
            .update(tasks)
            .set({
              title: assign.name,
              dueAt,
              cutoffAt,
              previousDueAt,
              dueChangedAt,
              externalUrl,
              description,
              attachments,
              submitted: isSubmitted,
              graded: isGraded,
              acceptsLate,
              archivedState: newArchivedState,
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, existingTask.id));
        }
      }
    }

    // 6. Process Quizzes (with exact /mod/quiz/view.php?id=<cmid> URL resolution)
    if (quizRes.success && quizRes.data) {
      const relevantQuizzes = quizRes.data.quizzes.filter((q) => {
        if (!q.timeclose || q.timeclose <= 0) return false;
        return q.timeclose * 1000 > now - 30 * 24 * 60 * 60 * 1000;
      });

      for (const q of relevantQuizzes) {
        syncedModuleInstances.add(`quiz:${q.id}`);
      }

      const quizAttemptMap = new Map<number, boolean>();
      for (let i = 0; i < relevantQuizzes.length; i += 10) {
        const chunk = relevantQuizzes.slice(i, i + 10);
        await Promise.allSettled(
          chunk.map(async (q) => {
            try {
              const attRes = await client.getQuizUserAttempts(q.id, conn.moodleUserId);
              if (attRes.success && attRes.data) {
                const finished = attRes.data.attempts.some((a) => a.state === "finished");
                quizAttemptMap.set(q.id, finished);
              }
            } catch {
              // ignore
            }
          })
        );
      }

      for (const q of relevantQuizzes) {
        const dbCourse = courseMap.get(q.course);
        if (!dbCourse) continue;

        const moodleRef = `quiz:${q.id}`;
        const dueAt = q.timeclose && q.timeclose > 0 ? new Date(q.timeclose * 1000) : null;
        const isSubmitted = quizAttemptMap.get(q.id) || false;
        const timeLimitMinutes = q.timelimit && q.timelimit > 0 ? Math.round(q.timelimit / 60) : null;

        const normName = normalizeTitle(q.name);
        const externalUrl =
          (q.coursemodule && q.coursemodule > 0 ? `${baseUrl}/mod/quiz/view.php?id=${q.coursemodule}` : null) ||
          moduleUrlByInstance.get(`quiz:${q.id}`) ||
          moduleUrlByName.get(`${dbCourse.moodleCourseId}:quiz:${normName}`) ||
          moduleUrlByAnyName.get(`${dbCourse.moodleCourseId}:${normName}`) ||
          `${baseUrl}/course/view.php?id=${dbCourse.moodleCourseId}`;

        const description = q.intro ? stripHtml(q.intro) : null;
        const isOverdue14Days = dueAt && now - dueAt.getTime() > 14 * 24 * 60 * 60 * 1000 && !isSubmitted;
        const autoArchived = isSubmitted || isOverdue14Days;

        const existingQuiz = existingTaskMap.get(moodleRef);
        if (!existingQuiz) {
          const newTaskId = crypto.randomUUID();
          if (!autoArchived && !isInitialSync) {
            newlyCreatedTasks.push({
              id: newTaskId,
              title: q.name,
              courseName: dbCourse.name,
              courseNickname: dbCourse.nickname,
              courseMuted: dbCourse.muted,
              dueAt,
            });
          }
          await db.insert(tasks).values({
            id: newTaskId,
            userId,
            courseId: dbCourse.id,
            moodleRef,
            type: "quiz",
            title: q.name,
            dueAt,
            externalUrl,
            description,
            timeLimitMinutes,
            submitted: isSubmitted,
            archivedState: autoArchived ? "auto" : "none",
            effort: "S",
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        } else {
          const newArchivedState =
            existingQuiz.archivedState === "manual"
              ? "manual"
              : autoArchived
              ? "auto"
              : "none";

          let previousDueAt = existingQuiz.previousDueAt;
          let dueChangedAt = existingQuiz.dueChangedAt;
          if (existingQuiz.dueAt && dueAt) {
            const oldMs = new Date(existingQuiz.dueAt).getTime();
            if (Math.abs(dueAt.getTime() - oldMs) >= 60 * 60 * 1000) {
              previousDueAt = new Date(existingQuiz.dueAt);
              dueChangedAt = new Date();
              if (!isSubmitted && newArchivedState === "none") {
                deadlineChanges.push({
                  id: existingQuiz.id,
                  title: q.name,
                  courseName: dbCourse.name,
                  courseNickname: dbCourse.nickname,
                  courseMuted: dbCourse.muted,
                  previousDueAt: new Date(existingQuiz.dueAt),
                  newDueAt: dueAt,
                });
              }
            }
          }

          const sameQuizDue =
            (existingQuiz.dueAt ? new Date(existingQuiz.dueAt).getTime() : null) ===
            (dueAt ? dueAt.getTime() : null);
          if (
            existingQuiz.title === q.name &&
            sameQuizDue &&
            existingQuiz.externalUrl === externalUrl &&
            existingQuiz.submitted === isSubmitted &&
            existingQuiz.archivedState === newArchivedState &&
            (existingQuiz.timeLimitMinutes ?? null) === timeLimitMinutes
          ) {
            continue;
          }

          await db
            .update(tasks)
            .set({
              title: q.name,
              dueAt,
              previousDueAt,
              dueChangedAt,
              externalUrl,
              description,
              timeLimitMinutes,
              submitted: isSubmitted,
              archivedState: newArchivedState,
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, existingQuiz.id));
        }
      }
    }

    // 7. Process Deduplicated Calendar Action Events (with exact activity URL resolution!)
    if (eventsRes.success && eventsRes.data) {
      for (const ev of eventsRes.data.events) {
        if (!ev.course?.id) continue;
        const dbCourse = courseMap.get(ev.course.id);
        if (!dbCourse) continue;

        if (ev.modulename && ev.instance && syncedModuleInstances.has(`${ev.modulename}:${ev.instance}`)) {
          const dupTask = existingTaskMap.get(`event:${ev.id}`);
          if (dupTask) {
            await db.delete(tasks).where(eq(tasks.id, dupTask.id));
          }
          continue;
        }

        const moodleRef = `event:${ev.id}`;
        const dueAt = ev.timesort > 0 ? new Date(ev.timesort * 1000) : null;
        const isSubmitted = ev.eventcompleted === true;
        const normName = normalizeTitle(ev.name);

        const actionUrl = ev.action?.url && ev.action.url.includes("/mod/") ? ev.action.url : null;
        const directEvUrl = ev.url && ev.url.includes("/mod/") ? ev.url : null;
        const externalUrl =
          actionUrl ||
          directEvUrl ||
          (ev.modulename && ev.instance ? moduleUrlByInstance.get(`${ev.modulename}:${ev.instance}`) : null) ||
          (ev.modulename ? moduleUrlByName.get(`${dbCourse.moodleCourseId}:${ev.modulename}:${normName}`) : null) ||
          moduleUrlByAnyName.get(`${dbCourse.moodleCourseId}:${normName}`) ||
          ev.action?.url ||
          ev.url ||
          `${baseUrl}/course/view.php?id=${dbCourse.moodleCourseId}`;

        const description = ev.description ? stripHtml(ev.description) : null;
        const existingEventTask = existingTaskMap.get(moodleRef);

        if (!existingEventTask) {
          await db.insert(tasks).values({
            id: crypto.randomUUID(),
            userId,
            courseId: dbCourse.id,
            moodleRef,
            type: ev.modulename || "event",
            title: ev.name,
            dueAt,
            externalUrl,
            description,
            submitted: isSubmitted,
            archivedState: isSubmitted ? "auto" : "none",
            createdAt: new Date(),
            updatedAt: new Date(),
          });
        } else {
          const nextEventArchived =
            existingEventTask.archivedState === "manual" ? "manual" : isSubmitted ? "auto" : "none";
          const sameEventDue =
            (existingEventTask.dueAt ? new Date(existingEventTask.dueAt).getTime() : null) ===
            (dueAt ? dueAt.getTime() : null);
          if (
            existingEventTask.title === ev.name &&
            sameEventDue &&
            existingEventTask.externalUrl === externalUrl &&
            existingEventTask.submitted === isSubmitted &&
            existingEventTask.archivedState === nextEventArchived
          ) {
            continue;
          }

          await db
            .update(tasks)
            .set({
              title: ev.name,
              dueAt,
              externalUrl,
              description,
              submitted: isSubmitted,
              archivedState: nextEventArchived,
              updatedAt: new Date(),
            })
            .where(eq(tasks.id, existingEventTask.id));
        }
      }
    }

    // 8. Sync Grades + News Forum Announcements in parallel
    const existingGrades = await db.select().from(gradesCache).where(eq(gradesCache.userId, userId));
    const existingGradeByCourse = new Map<string, any[]>();
    for (const eg of existingGrades) {
      if (Array.isArray(eg.payload)) {
        existingGradeByCourse.set(eg.courseId, eg.payload as any[]);
      }
    }

    await Promise.all([
      Promise.allSettled(
        visibleCourses.map(async (dbCourse) => {
          try {
            const res = await client.getUserGradeItems(dbCourse.moodleCourseId, conn.moodleUserId);
            if (res.success && res.data && res.data.usergrades.length > 0) {
              const items = res.data.usergrades[0].gradeitems;
              const courseTotal = items.find((i: any) => i.itemtype === "course")?.gradeformatted || null;

              const prevItems = existingGradeByCourse.get(dbCourse.id);
              if (prevItems && !isInitialSync) {
                const diffed = diffGradeItems(prevItems, items, {
                  courseId: dbCourse.id,
                  courseName: dbCourse.name,
                  courseNickname: dbCourse.nickname,
                  courseMuted: dbCourse.muted,
                });
                newGrades.push(...diffed);
              }

              await db
                .insert(gradesCache)
                .values({
                  id: crypto.randomUUID(),
                  userId,
                  courseId: dbCourse.id,
                  courseTotal,
                  payload: items,
                  fetchedAt: new Date(),
                })
                .onConflictDoUpdate({
                  target: [gradesCache.userId, gradesCache.courseId],
                  set: { courseTotal, payload: items, fetchedAt: new Date() },
                });
            }
          } catch {
            // ignore
          }
        })
      ),
      (async () => {
        if (visibleMoodleIds.length === 0) return;
        try {
          const forumsRes = await client.getForumsByCourses(visibleMoodleIds);
          diagnostics["mod_forum_get_forums_by_courses"] = forumsRes.isDenied ? "denied" : "ok";
          if (!forumsRes.success || !forumsRes.data) return;

          const newsForums = forumsRes.data.filter(
            (f) => f.type === "news" || /announcement|pengumuman/i.test(f.name)
          );
          const existingAnns = await db
            .select({ moodleDiscussionId: announcements.moodleDiscussionId })
            .from(announcements)
            .where(eq(announcements.userId, userId));
          const existingDiscIds = new Set(existingAnns.map((a: any) => a.moodleDiscussionId));

          await Promise.allSettled(
            newsForums.map(async (forum) => {
              const dbCourse = courseMap.get(forum.course);
              if (!dbCourse) return;
              const discRes = await client.getForumDiscussions(forum.id);
              if (!discRes.success || !discRes.data) return;

              for (const d of discRes.data.discussions) {
                const discId = d.discussion ?? d.id;
                const postedMs = (d.created || d.timemodified || 0) * 1000;
                const postedAt = postedMs > 0 ? new Date(postedMs) : new Date();
                const title = d.subject || d.name;
                const message = d.message ? stripHtml(d.message).slice(0, 800) : null;
                const url = `${baseUrl}/mod/forum/discuss.php?d=${discId}`;

                if (!existingDiscIds.has(discId)) {
                  await db
                    .insert(announcements)
                    .values({
                      id: crypto.randomUUID(),
                      userId,
                      courseId: dbCourse.id,
                      moodleDiscussionId: discId,
                      title,
                      message,
                      author: d.userfullname || null,
                      url,
                      postedAt,
                      createdAt: new Date(),
                    })
                    .onConflictDoNothing();

                  if (!isInitialSync && now - postedAt.getTime() <= 7 * 24 * 60 * 60 * 1000) {
                    newAnnouncements.push({
                      courseName: dbCourse.name,
                      courseNickname: dbCourse.nickname,
                      courseMuted: dbCourse.muted,
                      title,
                      url,
                    });
                  }
                }
              }
            })
          );
        } catch {
          // non-fatal
        }
      })(),
    ]);
    diagnostics["gradereport_user_get_grade_items"] = "ok";

    // Update connection status
    await db
      .update(sceleConnections)
      .set({
        lastSyncedAt: new Date(),
        lastSyncResult: "Success",
        diagnostics,
        updatedAt: new Date(),
      })
      .where(eq(sceleConnections.userId, userId));

    const notificationBatch: NotificationBatch = {
      newTasks: newlyCreatedTasks,
      deadlineChanges,
      newGrades,
      newAnnouncements,
    };

    // 9. Dispatch humanized push notifications only when explicitly requested (e.g. cron)
    if (options.sendPush) {
      try {
        await checkAndSendTaskNotifications(userId, notificationBatch);
      } catch (pushErr) {
        console.error("Push notification dispatch error during sync:", pushErr);
      }
    }

    return {
      success: true,
      message: "Sync completed successfully.",
      diagnostics,
      notificationBatch,
    };
  } finally {
    userSyncLocks.delete(userId);
  }
}
