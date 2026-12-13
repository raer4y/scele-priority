import { getDb } from "@/lib/db";
import { tasks, courses, users, userPreferences, exams } from "@/lib/db/schema";
import { sendPushToUser, isInQuietHours } from "./webpush";
import { eq, and, inArray } from "drizzle-orm";
import { cleanCourseName } from "@/lib/course-name";
import { formatShortDate } from "@/lib/format-date";

export interface NewTaskAlert {
  id: string;
  title: string;
  courseName: string;
  courseNickname?: string | null;
  courseMuted?: boolean;
  dueAt?: Date | null;
}

export interface DeadlineChangeAlert {
  id: string;
  title: string;
  courseName: string;
  courseNickname?: string | null;
  courseMuted?: boolean;
  previousDueAt: Date;
  newDueAt: Date;
}

export interface NewGradeAlert {
  courseId: string;
  courseName: string;
  courseNickname?: string | null;
  courseMuted?: boolean;
  itemName: string;
  gradeFormatted: string;
  previousGrade?: string | null;
  isUpdate?: boolean;
}

export interface NewAnnouncementAlert {
  courseName: string;
  courseNickname?: string | null;
  courseMuted?: boolean;
  title: string;
  url?: string | null;
}

export interface NotificationBatch {
  newTasks?: NewTaskAlert[];
  deadlineChanges?: DeadlineChangeAlert[];
  newGrades?: NewGradeAlert[];
  newAnnouncements?: NewAnnouncementAlert[];
}

export interface NotifyDispatchSummary {
  sentCount: number;
  skippedReason?: string;
}

export interface NotifyDispatchOptions {
  ignoreQuietHours?: boolean;
}

function shortCourse(name: string, nickname?: string | null): string {
  if (nickname && nickname.trim().length > 0) return nickname.trim();
  return cleanCourseName(name);
}

/**
 * Checks user preferences & quiet hours, then dispatches humanized Indonesian push notifications:
 * 1. Newly created tasks from SCELE
 * 2. Deadline shifted (extended or moved earlier)
 * 3. Newly released or revised grades
 * 4. New course announcements
 * 5. Daily countdown reminders from H-7 down to H-1 (throttled to at most once every 18h per task)
 */
export async function checkAndSendTaskNotifications(
  userId: string,
  batchOrNewTasks: NotificationBatch | NewTaskAlert[] = {},
  options: NotifyDispatchOptions = {}
): Promise<NotifyDispatchSummary> {
  const batch: NotificationBatch = Array.isArray(batchOrNewTasks)
    ? { newTasks: batchOrNewTasks }
    : batchOrNewTasks;

  const db = await getDb();

  // Load user timezone & notification preferences
  const [userRow] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId));
  const timeZone = userRow?.timezone || "Asia/Jakarta";

  const [prefRow] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId));
  const prefs = {
    notifyNewTasks: prefRow?.notifyNewTasks ?? true,
    notifyReminders: prefRow?.notifyReminders ?? true,
    notifyDeadlineChanges: prefRow?.notifyDeadlineChanges ?? true,
    notifyNewGrades: prefRow?.notifyNewGrades ?? true,
    notifyAnnouncements: prefRow?.notifyAnnouncements ?? true,
    quietHoursEnabled: prefRow?.quietHoursEnabled ?? false,
    quietStart: prefRow?.quietStart ?? "23:00",
    quietEnd: prefRow?.quietEnd ?? "07:00",
  };

  // Respect quiet hours unless explicitly bypassed (e.g. manual Check Now)
  if (!options.ignoreQuietHours && isInQuietHours(prefs.quietHoursEnabled, prefs.quietStart, prefs.quietEnd, timeZone)) {
    return { sentCount: 0, skippedReason: "quiet_hours" };
  }

  let sentCount = 0;

  // 1. Newly detected assignments / quizzes
  const newTasks = (batch.newTasks ?? []).filter((t) => !t.courseMuted);
  if (prefs.notifyNewTasks && newTasks.length > 0) {
    if (newTasks.length <= 2) {
      for (const t of newTasks) {
        const cLabel = shortCourse(t.courseName, t.courseNickname);
        const dueSuffix = t.dueAt ? ` Deadline ${formatShortDate(t.dueAt, timeZone)}.` : "";
        try {
          const res = await sendPushToUser(userId, {
            title: `Tugas baru nih — ${cLabel}`,
            body: `"${t.title}" baru muncul di SCELE.${dueSuffix} Cek dulu biar nggak kaget nanti!`,
            url: `/?task=${t.id}`,
            tag: `new-task-${t.id}`,
          });
          if (res.sent > 0) sentCount++;
        } catch (err) {
          console.error("Failed to send new task alert:", err);
        }
      }
    } else {
      try {
        const res = await sendPushToUser(userId, {
          title: `${newTasks.length} tugas baru di SCELE`,
          body: `"${newTasks[0].title}", "${newTasks[1].title}", +${newTasks.length - 2} lainnya. Cek dulu biar nggak kaget!`,
          url: "/",
          tag: "new-tasks-batch",
        });
        if (res.sent > 0) sentCount++;
      } catch (err) {
        console.error("Failed to send bundled new tasks alert:", err);
      }
    }
  }

  // 2. Deadline shifted (extended or moved earlier)
  if (prefs.notifyDeadlineChanges && batch.deadlineChanges?.length) {
    for (const dc of batch.deadlineChanges) {
      if (dc.courseMuted) continue;
      const cLabel = shortCourse(dc.courseName, dc.courseNickname);
      const diffHours = (dc.newDueAt.getTime() - dc.previousDueAt.getTime()) / (1000 * 60 * 60);
      const absHours = Math.abs(diffHours);
      const deltaLabel = absHours >= 24 ? `${Math.round(absHours / 24)} hari` : `${Math.round(absHours)} jam`;
      const newDueStr = formatShortDate(dc.newDueAt, timeZone);

      const isExtended = diffHours > 0;
      const title = isExtended
        ? `Deadline diperpanjang — ${cLabel}`
        : `Eh, deadline dimajukan! — ${cLabel}`;
      const body = isExtended
        ? `Lumayan! "${dc.title}" mundur ${deltaLabel} jadi ${newDueStr}.`
        : `Hati-hati, "${dc.title}" maju ${deltaLabel} jadi ${newDueStr}.`;

      try {
        const res = await sendPushToUser(userId, {
          title,
          body,
          url: `/?task=${dc.id}`,
          tag: `due-change-${dc.id}`,
        });
        if (res.sent > 0) sentCount++;
      } catch (err) {
        console.error("Failed to send deadline change alert:", err);
      }
    }
  }

  // 3. New or updated grades released
  const newGrades = (batch.newGrades ?? []).filter((g) => !g.courseMuted);
  if (prefs.notifyNewGrades && newGrades.length > 0) {
    if (newGrades.length <= 2) {
      for (const g of newGrades) {
        const cLabel = shortCourse(g.courseName, g.courseNickname);
        const isUpdate = Boolean(g.isUpdate && g.previousGrade);
        try {
          const res = await sendPushToUser(userId, {
            title: isUpdate ? `Nilai diupdate — ${cLabel}` : `Nilai baru keluar — ${cLabel}`,
            body: isUpdate
              ? `${g.itemName} berubah dari ${g.previousGrade} jadi ${g.gradeFormatted}. Cek detailnya di tab Grades!`
              : `${g.itemName} udah dinilai: ${g.gradeFormatted}. Cek detailnya di tab Grades!`,
            url: `/grades?courseId=${g.courseId}`,
            tag: isUpdate
              ? `grade-upd-${g.courseId}-${g.itemName.slice(0, 16)}`
              : `grade-${g.courseId}-${g.itemName.slice(0, 16)}`,
          });
          if (res.sent > 0) sentCount++;
        } catch (err) {
          console.error("Failed to send new grade alert:", err);
        }
      }
    } else {
      try {
        const res = await sendPushToUser(userId, {
          title: `${newGrades.length} nilai baru/diupdate di SCELE`,
          body: `${newGrades[0].itemName} (${newGrades[0].gradeFormatted}) & ${newGrades.length - 1} lainnya. Cek tab Grades!`,
          url: "/grades",
          tag: "grades-batch",
        });
        if (res.sent > 0) sentCount++;
      } catch (err) {
        console.error("Failed to send bundled grades alert:", err);
      }
    }
  }

  // 4. New lecturer announcements
  const newAnnouncements = (batch.newAnnouncements ?? []).filter((a) => !a.courseMuted);
  if (prefs.notifyAnnouncements && newAnnouncements.length > 0) {
    if (newAnnouncements.length <= 2) {
      for (const a of newAnnouncements) {
        const cLabel = shortCourse(a.courseName, a.courseNickname);
        try {
          const res = await sendPushToUser(userId, {
            title: `Pengumuman baru — ${cLabel}`,
            body: a.title,
            url: "/#announcements",
            tag: `ann-${a.title.slice(0, 20)}`,
          });
          if (res.sent > 0) sentCount++;
        } catch (err) {
          console.error("Failed to send announcement alert:", err);
        }
      }
    } else {
      try {
        const res = await sendPushToUser(userId, {
          title: `${newAnnouncements.length} pengumuman baru di SCELE`,
          body: `"${newAnnouncements[0].title}" & ${newAnnouncements.length - 1} lainnya. Cek di Dashboard!`,
          url: "/#announcements",
          tag: "ann-batch",
        });
        if (res.sent > 0) sentCount++;
      } catch (err) {
        console.error("Failed to send bundled announcements alert:", err);
      }
    }
  }

  // 5. Daily countdown reminders from H-7 down to H-1 (including custom tasks without a course)
  if (!prefs.notifyReminders) {
    return { sentCount, skippedReason: "reminders_disabled" };
  }

  const activeTasks = await db
    .select({
      id: tasks.id,
      title: tasks.title,
      dueAt: tasks.dueAt,
      lastNotifiedAt: tasks.lastNotifiedAt,
      snoozedUntil: tasks.snoozedUntil,
      courseName: courses.name,
      courseNickname: courses.nickname,
      courseVisible: courses.visible,
      courseMuted: courses.muted,
    })
    .from(tasks)
    .leftJoin(courses, eq(tasks.courseId, courses.id))
    .where(
      and(
        eq(tasks.userId, userId),
        eq(tasks.submitted, false),
        eq(tasks.archivedState, "none")
      )
    );

  const now = Date.now();
  const eligibleTasks: Array<{
    task: typeof activeTasks[number];
    hoursLeft: number;
    daysLeft: number;
    cLabel: string;
  }> = [];

  for (const t of activeTasks) {
    if (!t.dueAt) continue;
    // Skip hidden or muted courses (custom tasks have courseVisible === null, so allow them)
    if (t.courseVisible === false || t.courseMuted === true) continue;
    // Skip currently snoozed tasks
    if (t.snoozedUntil && new Date(t.snoozedUntil).getTime() > now) continue;

    const dueTime = new Date(t.dueAt).getTime();
    const hoursLeft = (dueTime - now) / (1000 * 60 * 60);

    // Skip overdue or >7d tasks
    if (hoursLeft <= 0 || hoursLeft > 7 * 24) continue;

    const lastNotifiedMs = t.lastNotifiedAt ? new Date(t.lastNotifiedAt).getTime() : 0;
    const hoursSinceLastNotified = (now - lastNotifiedMs) / (1000 * 60 * 60);

    // Allow an extra urgent nudge if crossing into <= 6 hours, otherwise throttle 18h
    const isSuperUrgentWindow = hoursLeft <= 6 && hoursSinceLastNotified >= 5;
    if (hoursSinceLastNotified < 18 && !isSuperUrgentWindow) {
      continue;
    }

    const cLabel = t.courseName ? shortCourse(t.courseName, t.courseNickname) : "Personal";
    const daysLeft = Math.ceil(hoursLeft / 24);
    eligibleTasks.push({ task: t, hoursLeft, daysLeft, cLabel });
  }

  eligibleTasks.sort((a, b) => a.hoursLeft - b.hoursLeft);

  const superUrgent = eligibleTasks.filter((x) => x.hoursLeft <= 6);
  const regular = eligibleTasks.filter((x) => x.hoursLeft > 6);

  // 5a. Super urgent tasks (<= 6h): keep individual if 1-2, bundle if 3+
  if (superUrgent.length > 0 && superUrgent.length <= 2) {
    for (const item of superUrgent) {
      const roundedHours = Math.max(1, Math.round(item.hoursLeft));
      try {
        const pushRes = await sendPushToUser(userId, {
          title: `Mepet banget! ${roundedHours} jam lagi · ${item.cLabel}`,
          body: `"${item.task.title}" bentar lagi tutup. Jangan sampai lupa submit ya!`,
          url: `/?task=${item.task.id}`,
          tag: `daily-reminder-${item.task.id}`,
        });
        if (pushRes.sent > 0) {
          sentCount++;
          await db
            .update(tasks)
            .set({ lastNotifiedAt: new Date(), updatedAt: new Date() })
            .where(eq(tasks.id, item.task.id));
        }
      } catch (err) {
        console.error(`Failed to send urgent reminder for task ${item.task.id}:`, err);
      }
    }
  } else if (superUrgent.length >= 3) {
    try {
      const pushRes = await sendPushToUser(userId, {
        title: `Mepet banget! ${superUrgent.length} tugas <6 jam lagi`,
        body: `"${superUrgent[0].task.title}", "${superUrgent[1].task.title}", +${superUrgent.length - 2} lainnya. Jangan lupa submit!`,
        url: "/",
        tag: "urgent-tasks-digest",
      });
      if (pushRes.sent > 0) {
        sentCount++;
        const nowDate = new Date();
        await db
          .update(tasks)
          .set({ lastNotifiedAt: nowDate, updatedAt: nowDate })
          .where(inArray(tasks.id, superUrgent.map((x) => x.task.id)));
      }
    } catch (err) {
      console.error("Failed to send bundled urgent task reminders:", err);
    }
  }

  // 5b. Regular daily reminders (> 6h .. 7d): 1 individual or 2+ bundled daily digest
  if (regular.length === 1) {
    const item = regular[0];
    let title = "";
    let body = "";
    if (item.hoursLeft <= 24) {
      const roundedHours = Math.max(1, Math.round(item.hoursLeft));
      title = `Besok deadline · ${item.cLabel}`;
      body = `"${item.task.title}" tinggal ${roundedHours} jam lagi. Semangat, sikat hari ini!`;
    } else if (item.daysLeft <= 3) {
      title = `Tinggal ${item.daysLeft} hari lagi · ${item.cLabel}`;
      body = `Yuk mulai garap "${item.task.title}" biar nggak mepet nanti.`;
    } else {
      title = `Heads up, ${item.daysLeft} hari lagi · ${item.cLabel}`;
      body = `Masih lumayan santai, tapi boleh banget dicicil nih: "${item.task.title}".`;
    }

    try {
      const pushRes = await sendPushToUser(userId, {
        title,
        body,
        url: `/?task=${item.task.id}`,
        tag: `daily-reminder-${item.task.id}`,
      });
      if (pushRes.sent > 0) {
        sentCount++;
        await db
          .update(tasks)
          .set({ lastNotifiedAt: new Date(), updatedAt: new Date() })
          .where(eq(tasks.id, item.task.id));
      }
    } catch (err) {
      console.error(`Failed to send daily reminder for task ${item.task.id}:`, err);
    }
  } else if (regular.length >= 2) {
    const dueSoonCount = regular.filter((x) => x.hoursLeft <= 24).length;
    const title =
      dueSoonCount > 0
        ? `Pengingat Harian · ${dueSoonCount} deadline besok (${regular.length} tugas minggu ini)`
        : `Pengingat Harian · ${regular.length} tugas minggu ini`;
    const preview = regular
      .slice(0, 2)
      .map(
        (x) =>
          `"${x.task.title}" (${x.cLabel}, ${
            x.hoursLeft <= 24 ? `${Math.max(1, Math.round(x.hoursLeft))}j lagi` : `${x.daysLeft}h lagi`
          })`
      )
      .join(", ");
    const body =
      regular.length > 2
        ? `${preview}, +${regular.length - 2} lainnya. Yuk dicicil!`
        : `${preview}. Yuk dicicil!`;

    try {
      const pushRes = await sendPushToUser(userId, {
        title,
        body,
        url: "/",
        tag: "daily-tasks-digest",
      });
      if (pushRes.sent > 0) {
        sentCount++;
        const nowDate = new Date();
        await db
          .update(tasks)
          .set({ lastNotifiedAt: nowDate, updatedAt: nowDate })
          .where(inArray(tasks.id, regular.map((x) => x.task.id)));
      }
    } catch (err) {
      console.error("Failed to send bundled daily task digest:", err);
    }
  }

  // Also check upcoming exam reminders
  const examSummary = await checkAndSendExamNotifications(userId, options);
  sentCount += examSummary.sentCount;

  return { sentCount };
}

/**
 * Dispatches H-7/H-3 study-prep reminders plus H-1 and ~2h-before exam reminders with room and seat number.
 */
export async function checkAndSendExamNotifications(
  userId: string,
  options: NotifyDispatchOptions = {}
): Promise<NotifyDispatchSummary> {
  const db = await getDb();
  const [userRow] = await db.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId));
  const timeZone = userRow?.timezone || "Asia/Jakarta";

  const [prefRow] = await db.select().from(userPreferences).where(eq(userPreferences.userId, userId));
  if (prefRow?.notifyReminders === false) {
    return { sentCount: 0, skippedReason: "reminders_disabled" };
  }
  if (
    !options.ignoreQuietHours &&
    isInQuietHours(
      prefRow?.quietHoursEnabled ?? false,
      prefRow?.quietStart ?? "23:00",
      prefRow?.quietEnd ?? "07:00",
      timeZone
    )
  ) {
    return { sentCount: 0, skippedReason: "quiet_hours" };
  }

  const examRows = await db.select().from(exams).where(eq(exams.userId, userId));
  const now = Date.now();
  let sentCount = 0;

  type StudyExamStage = "h1" | "h3" | "h7";
  const studyBatch: Array<{
    ex: typeof examRows[number];
    stage: StudyExamStage;
    hoursLeft: number;
    daysLeft: number;
    dateShort: string;
    timeStr: string;
    roomSeatPart: string;
  }> = [];

  for (const ex of examRows) {
    if (!ex.startAt) continue;
    const startMs = new Date(ex.startAt).getTime();
    const hoursLeft = (startMs - now) / (1000 * 60 * 60);
    if (hoursLeft <= 0) continue;

    const daysLeft = Math.max(1, Math.ceil(hoursLeft / 24));
    const dateShort = formatShortDate(ex.startAt, timeZone);
    const timeStr = dateShort.split(" ").pop() || "";
    const locBits = [
      ex.room ? `Ruang ${ex.room}` : null,
      ex.seat ? `Kursi ${ex.seat}` : null,
    ].filter(Boolean);
    const roomSeatPart = locBits.length > 0 ? ` di ${locBits.join(", ")}` : "";

    if (hoursLeft <= 2.5 && !ex.notifiedSoon) {
      // Imminent (<2.5h) reminders always stay individual with exact room & seat
      try {
        const res = await sendPushToUser(userId, {
          title: `Bentar lagi ujian! — ${ex.courseName}`,
          body: `Mulai jam ${timeStr}${roomSeatPart}. Cek lagi ruangannya & bawa KTM ya. Semangat!`,
          url: "/exams",
          tag: `exam-soon-${ex.id}`,
        });
        if (res.sent > 0) {
          sentCount++;
          await db.update(exams).set({ notifiedSoon: true, updatedAt: new Date() }).where(eq(exams.id, ex.id));
        }
      } catch (err) {
        console.error(`Failed to send soon reminder for exam ${ex.id}:`, err);
      }
    } else if (hoursLeft <= 24 && hoursLeft > 2.5 && !ex.notifiedH1) {
      studyBatch.push({ ex, stage: "h1", hoursLeft, daysLeft, dateShort, timeStr, roomSeatPart });
    } else if (hoursLeft <= 3 * 24 && hoursLeft > 24 && !ex.notifiedH3) {
      studyBatch.push({ ex, stage: "h3", hoursLeft, daysLeft, dateShort, timeStr, roomSeatPart });
    } else if (hoursLeft <= 7 * 24 && hoursLeft > 3 * 24 && !ex.notifiedH7) {
      studyBatch.push({ ex, stage: "h7", hoursLeft, daysLeft, dateShort, timeStr, roomSeatPart });
    }
  }

  studyBatch.sort((a, b) => a.hoursLeft - b.hoursLeft);

  if (studyBatch.length > 0 && studyBatch.length <= 2) {
    for (const item of studyBatch) {
      const { ex, stage, daysLeft, dateShort, timeStr, roomSeatPart } = item;
      const title =
        stage === "h1"
          ? `Besok ujian nih — ${ex.courseName}`
          : stage === "h3"
          ? `Jangan lupa belajar! H-${daysLeft} ${ex.courseName}`
          : `Ujian ${daysLeft} hari lagi — ${ex.courseName}`;
      const body =
        stage === "h1"
          ? `Mulai jam ${timeStr}${roomSeatPart}. Review tipis-tipis, tidur cukup, & jangan lupa siapin KTM!`
          : stage === "h3"
          ? `Tinggal ${daysLeft} hari lagi nih — pas banget buat review rangkuman & latihan soal. Jadwal ${dateShort}${roomSeatPart}.`
          : `Yuk mulai nyicil materi ${ex.courseName} pelan-pelan biar nggak SKS nanti! Jadwal ${dateShort}${roomSeatPart}.`;
      const tag = `exam-${stage}-${ex.id}`;
      const flagUpdate =
        stage === "h1"
          ? { notifiedH1: true, updatedAt: new Date() }
          : stage === "h3"
          ? { notifiedH3: true, updatedAt: new Date() }
          : { notifiedH7: true, updatedAt: new Date() };

      try {
        const res = await sendPushToUser(userId, { title, body, url: "/exams", tag });
        if (res.sent > 0) {
          sentCount++;
          await db.update(exams).set(flagUpdate).where(eq(exams.id, ex.id));
        }
      } catch (err) {
        console.error(`Failed to send ${stage} reminder for exam ${ex.id}:`, err);
      }
    }
  } else if (studyBatch.length >= 3) {
    const preview = studyBatch
      .slice(0, 2)
      .map((item) => {
        const roomShort = item.ex.room ? ` · R.${item.ex.room}` : "";
        return `${item.ex.courseName} (${item.stage === "h1" ? "besok" : `H-${item.daysLeft}`}${roomShort})`;
      })
      .join(", ");

    try {
      const res = await sendPushToUser(userId, {
        title: `Jadwal Ujian · ${studyBatch.length} ujian minggu ini`,
        body: `${preview}, +${studyBatch.length - 2} lainnya. Yuk nyicil materi!`,
        url: "/exams",
        tag: "exams-digest",
      });
      if (res.sent > 0) {
        sentCount++;
        const nowDate = new Date();
        for (const item of studyBatch) {
          const flagUpdate =
            item.stage === "h1"
              ? { notifiedH1: true, updatedAt: nowDate }
              : item.stage === "h3"
              ? { notifiedH3: true, updatedAt: nowDate }
              : { notifiedH7: true, updatedAt: nowDate };
          await db.update(exams).set(flagUpdate).where(eq(exams.id, item.ex.id));
        }
      }
    } catch (err) {
      console.error("Failed to send bundled exam study reminders:", err);
    }
  }

  return { sentCount };
}
