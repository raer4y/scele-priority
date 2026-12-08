"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  DashboardTaskItem,
  DashboardCourse,
  DashboardAnnouncement,
  DashboardMaterial,
  DashboardExamItem,
} from "./types";
import TaskDetailDrawer from "./TaskDetailDrawer";
import AddTaskModal from "./AddTaskModal";
import CommandPalette from "./CommandPalette";
import WeeklyTimeline from "./WeeklyTimeline";
import {
  formatDeadline,
  formatRelativeCountdown,
  formatDeadlineShift,
  formatShortDate,
} from "@/lib/format-date";

interface DashboardClientProps {
  initialTasks: DashboardTaskItem[];
  courses: DashboardCourse[];
  announcements: DashboardAnnouncement[];
  materials: DashboardMaterial[];
  exams?: DashboardExamItem[];
  timezone: string;
  hasConnection: boolean;
  initialOpenTaskId?: string | null;
}

interface ToastState {
  message: string;
  undoTaskId?: string;
  undoAction?: "restore" | "unsnooze";
}

export default function DashboardClient({
  initialTasks,
  courses,
  announcements,
  materials,
  exams = [],
  timezone,
  hasConnection,
  initialOpenTaskId,
}: DashboardClientProps) {
  const router = useRouter();
  const [taskItems, setTaskItems] = useState<DashboardTaskItem[]>(initialTasks);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("all");
  const [viewMode, setViewMode] = useState<"list" | "timeline">("list");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(initialOpenTaskId || null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [showAnnouncements, setShowAnnouncements] = useState(true);
  const [snoozeMenuTaskId, setSnoozeMenuTaskId] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [isOffline, setIsOffline] = useState(false);

  // Pull-to-refresh state (iOS standalone PWA ergonomics)
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullSyncing, setIsPullSyncing] = useState(false);
  const pullStartYRef = useRef<number | null>(null);

  // Remember last task opened externally in SCELE so we auto-check on return
  const lastOpenedTaskIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync local state when server re-renders
  useEffect(() => {
    setTaskItems(initialTasks);
  }, [initialTasks]);

  // Offline / online listener
  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOffline(!navigator.onLine);
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
  }, []);

  const showToast = useCallback((next: ToastState) => {
    setToast(next);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 5000);
  }, []);

  // Re-filter active tasks by course selection
  const visibleTasks = useMemo(() => {
    return taskItems.filter((t) => {
      if (t.archivedState !== "none" || t.submitted) return false;
      if (selectedCourseId === "personal") return t.courseId === null;
      if (selectedCourseId !== "all") return t.courseId === selectedCourseId;
      return true;
    });
  }, [taskItems, selectedCourseId]);

  const snoozedTasks = useMemo(
    () =>
      visibleTasks.filter(
        (t) => t.snoozedUntil && new Date(t.snoozedUntil).getTime() > Date.now()
      ),
    [visibleTasks]
  );

  const activeUnsnoozed = useMemo(
    () =>
      visibleTasks.filter(
        (t) => !t.snoozedUntil || new Date(t.snoozedUntil).getTime() <= Date.now()
      ),
    [visibleTasks]
  );

  // Recompute buckets dynamically after optimistic actions (pin / unpin / effort)
  const { doNow, thisWeek, later, missed } = useMemo(() => {
    const nowMs = Date.now();
    const weekList: DashboardTaskItem[] = [];
    const laterList: DashboardTaskItem[] = [];
    const missedList: DashboardTaskItem[] = [];

    for (const t of activeUnsnoozed) {
      if (t.bucket === "missed") {
        missedList.push(t);
        continue;
      }
      const dueMs = t.dueAt ? new Date(t.dueAt).getTime() : null;
      const hoursLeft = dueMs ? (dueMs - nowMs) / (1000 * 60 * 60) : 9999;
      if (hoursLeft <= 7 * 24) {
        weekList.push(t);
      } else {
        laterList.push(t);
      }
    }

    const sorter = (a: DashboardTaskItem, b: DashboardTaskItem) => {
      const scoreA = a.pinned ? a.score + 1000 : a.score;
      const scoreB = b.pinned ? b.score + 1000 : b.score;
      if (scoreB !== scoreA) return scoreB - scoreA;
      const dueA = a.dueAt ? new Date(a.dueAt).getTime() : 9999999999999;
      const dueB = b.dueAt ? new Date(b.dueAt).getTime() : 9999999999999;
      if (dueA !== dueB) return dueA - dueB;
      return a.title.localeCompare(b.title);
    };

    weekList.sort(sorter);
    laterList.sort(sorter);
    missedList.sort(sorter);

    const urgentThisWeek = weekList.filter(
      (x) =>
        x.pinned ||
        (x.dueAt && new Date(x.dueAt).getTime() - nowMs <= 3 * 24 * 60 * 60 * 1000)
    );
    const pinnedLater = laterList.filter((x) => x.pinned);
    const pool = [...pinnedLater, ...urgentThisWeek];
    const doNowList = (pool.length > 0 ? pool : weekList.slice(0, 2))
      .sort(sorter)
      .slice(0, 3);
    const doNowIds = new Set(doNowList.map((x) => x.id));

    return {
      doNow: doNowList,
      thisWeek: weekList.filter((x) => !doNowIds.has(x.id)),
      later: laterList.filter((x) => !doNowIds.has(x.id)),
      missed: missedList,
    };
  }, [activeUnsnoozed]);

  const flatOrderedTasks = useMemo(
    () => [...doNow, ...thisWeek, ...later, ...missed],
    [doNow, thisWeek, later, missed]
  );

  // Set PWA Home Screen App Badge (iOS 16.4+ & desktop PWAs)
  useEffect(() => {
    if (typeof navigator === "undefined") return;
    const nav = navigator as any;
    if (typeof nav.setAppBadge === "function") {
      if (doNow.length > 0) {
        nav.setAppBadge(doNow.length).catch(() => {});
      } else if (typeof nav.clearAppBadge === "function") {
        nav.clearAppBadge().catch(() => {});
      }
    }
  }, [doNow.length]);

  const selectedTask = useMemo(
    () => taskItems.find((t) => t.id === selectedTaskId) || null,
    [taskItems, selectedTaskId]
  );

  // Optimistic task action handler
  const handleAction = useCallback(
    async (taskId: string, action: string, extra: Record<string, any> = {}) => {
      setSnoozeMenuTaskId(null);

      // Optimistic state update
      setTaskItems((prev) => {
        if (action === "delete") {
          return prev.filter((t) => t.id !== taskId);
        }
        return prev.map((t) => {
          if (t.id !== taskId) return t;
          switch (action) {
            case "pin":
              return { ...t, pinned: !t.pinned };
            case "in_progress":
              return { ...t, inProgress: !t.inProgress };
            case "archive":
              return { ...t, archivedState: "manual" };
            case "restore":
              return { ...t, archivedState: "none", snoozedUntil: null };
            case "snooze": {
              const ms = extra.hours
                ? Number(extra.hours) * 3600 * 1000
                : Number(extra.days || 1) * 24 * 3600 * 1000;
              return { ...t, snoozedUntil: new Date(Date.now() + ms).toISOString() };
            }
            case "unsnooze":
              return { ...t, snoozedUntil: null };
            case "effort":
              return { ...t, effort: extra.effort || t.effort };
            case "notes":
              return { ...t, notes: extra.notes ?? t.notes };
            case "subtasks":
              return { ...t, subtasks: extra.subtasks ?? t.subtasks };
            default:
              return t;
          }
        });
      });

      if (action === "archive") {
        showToast({ message: "Tugas diarsipkan", undoTaskId: taskId, undoAction: "restore" });
      } else if (action === "snooze") {
        const label = extra.hours ? `${extra.hours} jam` : `${extra.days || 1} hari`;
        showToast({ message: `Di-snooze ${label}`, undoTaskId: taskId, undoAction: "unsnooze" });
      } else if (action === "unsnooze") {
        showToast({ message: "Tugas dikembalikan ke daftar aktif" });
      } else if (action === "delete") {
        showToast({ message: "Tugas manual dihapus" });
      }

      try {
        const res = await fetch("/api/tasks/action", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ taskId, action, ...extra }),
        });
        if (!res.ok) {
          router.refresh();
        }
      } catch {
        showToast({ message: "Gagal menyimpan — cek koneksi internet." });
        router.refresh();
      }
    },
    [router, showToast]
  );

  // Single-task instant refresh from SCELE
  const handleRefreshSingle = useCallback(
    async (taskId: string) => {
      setRefreshingId(taskId);
      try {
        const res = await fetch("/api/tasks/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ taskId }),
        });
        const data = await res.json();
        if (res.ok && data.submitted) {
          setTaskItems((prev) =>
            prev.map((t) =>
              t.id === taskId ? { ...t, submitted: true, archivedState: "auto" } : t
            )
          );
          if (selectedTaskId === taskId) setSelectedTaskId(null);
          showToast({ message: "Mantap! Tugas terdeteksi sudah di-submit di SCELE ✓" });
        } else if (res.ok) {
          showToast({ message: "Status dicek: belum ter-submit di SCELE." });
        } else {
          showToast({ message: data.error || "Gagal cek status." });
        }
      } catch {
        showToast({ message: "Gagal menghubungi server SCELE." });
      } finally {
        setRefreshingId(null);
      }
    },
    [selectedTaskId, showToast]
  );

  // Auto-check task status when returning from SCELE tab/app
  useEffect(() => {
    const onVisChange = () => {
      if (document.visibilityState === "visible" && lastOpenedTaskIdRef.current) {
        const idToCheck = lastOpenedTaskIdRef.current;
        lastOpenedTaskIdRef.current = null;
        const found = taskItems.find((t) => t.id === idToCheck);
        if (
          found &&
          !found.submitted &&
          found.type !== "custom" &&
          (found.moodleRef.startsWith("assign:") || found.moodleRef.startsWith("quiz:"))
        ) {
          handleRefreshSingle(idToCheck);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => document.removeEventListener("visibilitychange", onVisChange);
  }, [taskItems, handleRefreshSingle]);

  const handleOpenExternal = useCallback((task: DashboardTaskItem) => {
    if (task.type !== "custom") {
      lastOpenedTaskIdRef.current = task.id;
    }
  }, []);

  // Trigger full SCELE sync
  const triggerFullSync = useCallback(async () => {
    if (!hasConnection || isPullSyncing) return;
    setIsPullSyncing(true);
    showToast({ message: "Menyinkronkan SCELE..." });
    try {
      const res = await fetch("/api/scele/sync", { method: "POST" });
      if (res.ok) {
        showToast({ message: "Sync selesai ✓" });
        router.refresh();
      } else {
        showToast({ message: "Sync gagal — coba lagi sebentar." });
      }
    } catch {
      showToast({ message: "Koneksi gagal saat sync." });
    } finally {
      setIsPullSyncing(false);
    }
  }, [hasConnection, isPullSyncing, router, showToast]);

  // Pull-to-refresh touch listeners (mobile / iOS PWA)
  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      if (window.scrollY <= 2 && e.touches.length === 1 && !selectedTaskId && !isAddModalOpen && !isCmdOpen) {
        pullStartYRef.current = e.touches[0].clientY;
      } else {
        pullStartYRef.current = null;
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (pullStartYRef.current === null) return;
      const dy = e.touches[0].clientY - pullStartYRef.current;
      if (dy > 10 && window.scrollY <= 2) {
        setPullDistance(Math.min(90, dy * 0.55));
      } else if (dy <= 0) {
        setPullDistance(0);
      }
    };
    const onTouchEnd = () => {
      if (pullStartYRef.current === null) return;
      pullStartYRef.current = null;
      if (pullDistance >= 60 && hasConnection) {
        triggerFullSync();
      }
      setPullDistance(0);
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [pullDistance, hasConnection, triggerFullSync, selectedTaskId, isAddModalOpen, isCmdOpen]);

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      // Cmd/Ctrl + K always opens Command Palette
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsCmdOpen((prev) => !prev);
        return;
      }

      if (isTyping || isAddModalOpen || isCmdOpen || selectedTaskId) return;

      const key = e.key.toLowerCase();
      if (e.key === "/") {
        e.preventDefault();
        setIsCmdOpen(true);
      } else if (e.key === "?") {
        e.preventDefault();
        setIsShortcutsOpen((prev) => !prev);
      } else if (key === "n") {
        e.preventDefault();
        setIsAddModalOpen(true);
      } else if (key === "r" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        triggerFullSync();
      } else if (key === "j") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.min(flatOrderedTasks.length - 1, prev + 1));
      } else if (key === "k") {
        e.preventDefault();
        setFocusedIndex((prev) => Math.max(0, prev - 1));
      } else if (focusedIndex >= 0 && flatOrderedTasks[focusedIndex]) {
        const targetTask = flatOrderedTasks[focusedIndex];
        if (e.key === "Enter") {
          e.preventDefault();
          setSelectedTaskId(targetTask.id);
        } else if (key === "o" && targetTask.externalUrl) {
          e.preventDefault();
          handleOpenExternal(targetTask);
          window.open(targetTask.externalUrl, "_blank", "noopener,noreferrer");
        } else if (key === "p") {
          e.preventDefault();
          handleAction(targetTask.id, "pin");
        } else if (key === "s") {
          e.preventDefault();
          handleAction(targetTask.id, "snooze", { days: 1 });
        } else if (key === "e") {
          e.preventDefault();
          handleAction(targetTask.id, "archive");
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isAddModalOpen,
    isCmdOpen,
    selectedTaskId,
    flatOrderedTasks,
    focusedIndex,
    triggerFullSync,
    handleAction,
    handleOpenExternal,
  ]);

  // Close snooze menu on outside click
  useEffect(() => {
    if (!snoozeMenuTaskId) return;
    const close = () => setSnoozeMenuTaskId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [snoozeMenuTaskId]);

  const hasCustomPersonalTasks = useMemo(
    () => taskItems.some((t) => t.courseId === null && t.archivedState === "none" && !t.submitted),
    [taskItems]
  );

  // Courses that actually have tasks or are visible
  const filterCourses = useMemo(
    () => courses.filter((c) => c.visible),
    [courses]
  );

  const renderTaskSection = (
    list: DashboardTaskItem[],
    options: { isDoNow?: boolean; isMissed?: boolean; indexOffset: number }
  ) => (
    <>
      {/* Desktop Table View */}
      <div className="table-container desktop-only">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Course</th>
              <th>Due</th>
              <th style={{ textAlign: "right" }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.map((task, idx) => {
              const globalIdx = options.indexOffset + idx;
              const isFocused = focusedIndex === globalIdx;
              const countdown = formatRelativeCountdown(task.dueAt);
              const shift = formatDeadlineShift(task.previousDueAt, task.dueAt, task.dueChangedAt);
              const subTotal = task.subtasks?.length || 0;
              const subDone = task.subtasks?.filter((s) => s.done).length || 0;
              const canRefresh =
                task.type !== "custom" &&
                (task.moodleRef.startsWith("assign:") || task.moodleRef.startsWith("quiz:"));

              return (
                <tr
                  key={task.id}
                  className={isFocused ? "row-focused" : ""}
                  style={{ cursor: "pointer" }}
                  onClick={() => setSelectedTaskId(task.id)}
                >
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      {task.inProgress && (
                        <span
                          className="status-dot pulsing"
                          title="In Progress"
                          style={{ backgroundColor: "var(--accent-color)" }}
                        />
                      )}
                      <span style={{ fontWeight: 600 }}>{task.title}</span>
                      {task.externalUrl && (
                        <a
                          href={
                            task.externalUrl.includes("/mod/assign/view.php") && !task.submitted
                              ? `${task.externalUrl}${task.externalUrl.includes("?") ? "&" : "?"}action=editsubmission`
                              : task.externalUrl
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenExternal(task);
                          }}
                          className="ext-link-icon"
                          title={
                            task.type === "custom"
                              ? "Buka Link"
                              : task.externalUrl.includes("/mod/assign/view.php")
                              ? "Langsung ke halaman submit tugas di SCELE"
                              : "Buka tugas di SCELE"
                          }
                        >
                          ↗
                        </a>
                      )}
                      {task.pinned && <span className="pill pill-blue">Pinned</span>}
                      {task.inProgress && <span className="pill pill-blue">Working</span>}
                      {options.isDoNow && !task.pinned && !task.inProgress && (
                        <span className="pill pill-orange">Priority</span>
                      )}
                      {task.type === "quiz" && (
                        <span className="pill pill-purple">
                          Quiz{task.timeLimitMinutes ? ` · ${task.timeLimitMinutes}m` : ""}
                        </span>
                      )}
                      {task.type === "custom" && <span className="pill pill-neutral">Manual</span>}
                      {shift && (
                        <span className={`pill ${shift.extended ? "pill-green" : "pill-red"}`}>
                          {shift.label}
                        </span>
                      )}
                      <span className="pill pill-neutral">{task.effort}</span>
                      {subTotal > 0 && (
                        <span className="muted" style={{ fontSize: "0.75rem" }}>
                          ☑ {subDone}/{subTotal}
                        </span>
                      )}
                    </div>
                  </td>

                  <td
                    style={{ color: "var(--text-secondary)", fontSize: "0.85rem" }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                      <span className="course-dot" style={{ backgroundColor: task.courseColor }} />
                      {task.courseUrl ? (
                        <a
                          href={task.courseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: "var(--text-secondary)" }}
                        >
                          {task.courseDisplayName}
                        </a>
                      ) : (
                        <span>{task.courseDisplayName}</span>
                      )}
                    </div>
                  </td>

                  <td style={{ fontSize: "0.84rem", whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                      <span>{formatDeadline(task.dueAt, timezone)}</span>
                      {countdown && (
                        <span
                          className={`pill pill-${
                            countdown.tone === "red"
                              ? "red"
                              : countdown.tone === "orange"
                              ? "orange"
                              : "neutral"
                          }`}
                          style={{ fontSize: "0.72rem" }}
                        >
                          {countdown.label}
                        </span>
                      )}
                    </div>
                  </td>

                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="action-group" style={{ justifyContent: "flex-end", position: "relative" }}>
                      {canRefresh && (
                        <button
                          type="button"
                          onClick={() => handleRefreshSingle(task.id)}
                          disabled={refreshingId === task.id}
                          className="btn-ghost"
                          title="Cek status submit di SCELE"
                          style={{ padding: "0.25rem 0.45rem" }}
                        >
                          {refreshingId === task.id ? "…" : "↻"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAction(task.id, "in_progress")}
                        className="btn-ghost"
                        title={task.inProgress ? "Hapus status Working" : "Tandai sedang dikerjakan"}
                      >
                        {task.inProgress ? "Stop" : "Work"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAction(task.id, "pin")}
                        className="btn-ghost"
                        title={task.pinned ? "Unpin task" : "Pin task"}
                      >
                        {task.pinned ? "Unpin" : "Pin"}
                      </button>

                      {/* Snooze Dropdown */}
                      <div style={{ position: "relative" }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSnoozeMenuTaskId(snoozeMenuTaskId === task.id ? null : task.id);
                          }}
                          className="btn-ghost"
                          title="Snooze task"
                        >
                          Snooze ▾
                        </button>
                        {snoozeMenuTaskId === task.id && (
                          <div className="snooze-popover" onClick={(e) => e.stopPropagation()}>
                            <button type="button" onClick={() => handleAction(task.id, "snooze", { hours: 6 })}>
                              6 jam lagi
                            </button>
                            <button type="button" onClick={() => handleAction(task.id, "snooze", { days: 1 })}>
                              Besok (1 hari)
                            </button>
                            <button type="button" onClick={() => handleAction(task.id, "snooze", { days: 3 })}>
                              3 hari lagi
                            </button>
                            <button type="button" onClick={() => handleAction(task.id, "snooze", { days: 7 })}>
                              Minggu depan (7h)
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleAction(task.id, "archive")}
                        className="btn-ghost"
                        style={{ color: "var(--system-green)" }}
                        title="Tandai selesai / arsipkan"
                      >
                        Done ✓
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Native Card View */}
      <div className="mobile-only mobile-task-list">
        {list.map((task) => {
          const countdown = formatRelativeCountdown(task.dueAt);
          const shift = formatDeadlineShift(task.previousDueAt, task.dueAt, task.dueChangedAt);
          const canRefresh =
            task.type !== "custom" &&
            (task.moodleRef.startsWith("assign:") || task.moodleRef.startsWith("quiz:"));

          return (
            <div
              key={task.id}
              className="mobile-task-card"
              onClick={() => setSelectedTaskId(task.id)}
            >
              <div className="mobile-task-top">
                <div className="mobile-task-badges">
                  {task.pinned && <span className="pill pill-blue">★ Pinned</span>}
                  {task.inProgress && <span className="pill pill-blue">● Working</span>}
                  {options.isDoNow && !task.pinned && !task.inProgress && (
                    <span className="pill pill-orange">Priority</span>
                  )}
                  {task.type === "quiz" && (
                    <span className="pill pill-purple">
                      Quiz{task.timeLimitMinutes ? ` · ${task.timeLimitMinutes}m` : ""}
                    </span>
                  )}
                  {shift && (
                    <span className={`pill ${shift.extended ? "pill-green" : "pill-red"}`}>
                      {shift.label}
                    </span>
                  )}
                  <span className="pill pill-neutral">{task.effort}</span>
                </div>
                {countdown && (
                  <span
                    className={`pill pill-${
                      countdown.tone === "red"
                        ? "red"
                        : countdown.tone === "orange"
                        ? "orange"
                        : "neutral"
                    }`}
                    style={{ fontSize: "0.72rem" }}
                  >
                    {countdown.label}
                  </span>
                )}
              </div>

              <div className="mobile-task-title" style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "0.5rem" }}>
                <span>{task.title}</span>
                {task.externalUrl && (
                  <a
                    href={
                      task.externalUrl.includes("/mod/assign/view.php") && !task.submitted
                        ? `${task.externalUrl}${task.externalUrl.includes("?") ? "&" : "?"}action=editsubmission`
                        : task.externalUrl
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenExternal(task);
                    }}
                    className="ext-link-icon"
                    style={{ flexShrink: 0 }}
                    aria-label="Open task submission in SCELE"
                  >
                    ↗
                  </a>
                )}
              </div>

              <div className="mobile-task-course" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                <span className="mobile-course-tag" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                  <span className="course-dot" style={{ backgroundColor: task.courseColor }} />
                  {task.courseDisplayName}
                </span>
                <span className="mobile-task-due">{formatDeadline(task.dueAt, timezone)}</span>
              </div>

              <div className="mobile-task-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => handleAction(task.id, "in_progress")}
                  className="mobile-action-btn"
                  style={{ flex: 1, color: task.inProgress ? "var(--accent-color)" : undefined }}
                >
                  {task.inProgress ? "● Working" : "Work"}
                </button>
                {canRefresh ? (
                  <button
                    type="button"
                    onClick={() => handleRefreshSingle(task.id)}
                    disabled={refreshingId === task.id}
                    className="mobile-action-btn"
                    style={{ flex: 1 }}
                  >
                    {refreshingId === task.id ? "Cek..." : "↻ Cek"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleAction(task.id, "pin")}
                    className="mobile-action-btn"
                    style={{ flex: 1 }}
                  >
                    {task.pinned ? "Unpin" : "Pin"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAction(task.id, "snooze", { days: 1 })}
                  className="mobile-action-btn"
                  style={{ flex: 1 }}
                >
                  Snooze
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(task.id, "archive")}
                  className="mobile-action-btn mobile-action-btn-success"
                  style={{ flex: 1 }}
                >
                  Done ✓
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );

  return (
    <div>
      {/* Pull-to-Refresh Indicator */}
      {(pullDistance > 0 || isPullSyncing) && (
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            height: isPullSyncing ? "36px" : `${Math.round(pullDistance * 0.6)}px`,
            overflow: "hidden",
            transition: isPullSyncing ? "height 0.2s ease" : "none",
            fontSize: "0.8rem",
            color: "var(--accent-color)",
            fontWeight: 600,
          }}
        >
          {isPullSyncing
            ? "↻ Menyinkronkan SCELE..."
            : pullDistance >= 60
            ? "↑ Lepas untuk Sync SCELE"
            : "↓ Tarik untuk Sync SCELE"}
        </div>
      )}

      {/* Offline Banner */}
      {isOffline && (
        <div className="glass-banner" style={{ borderLeft: "3px solid var(--system-orange)", marginBottom: "1rem" }}>
          <span>📡 Kamu sedang offline — menampilkan snapshot terakhir dari cache.</span>
        </div>
      )}

      {/* Summary Strip + Controls Toolbar */}
      <div className="dashboard-toolbar">
        <div className="summary-strip">
          <span className="summary-chip">
            <strong style={{ color: doNow.length > 0 ? "var(--system-orange)" : "var(--system-green)" }}>
              {doNow.length}
            </strong>{" "}
            Do Now
          </span>
          <span className="summary-sep">·</span>
          <span className="summary-chip">
            <strong>{thisWeek.length}</strong> This Week
          </span>
          <span className="summary-sep">·</span>
          <span className="summary-chip">
            <strong>{later.length}</strong> Later
          </span>
          {snoozedTasks.length > 0 && (
            <>
              <span className="summary-sep">·</span>
              <button
                type="button"
                onClick={() => setShowSnoozed((prev) => !prev)}
                className="btn-ghost"
                style={{ padding: "0.1rem 0.4rem", fontSize: "0.8rem" }}
              >
                😴 {snoozedTasks.length} Snoozed
              </button>
            </>
          )}
        </div>

        <div className="toolbar-actions">
          <button
            type="button"
            onClick={() => setIsCmdOpen(true)}
            className="btn-secondary search-trigger-btn"
            title="Cari tugas & materi kuliah (Cmd+K atau /)"
          >
            <span>🔍 Cari...</span>
            <kbd className="desktop-only kbd-hint">⌘K</kbd>
          </button>

          <div className="segmented-control">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`segmented-btn ${viewMode === "list" ? "active" : ""}`}
            >
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode("timeline")}
              className={`segmented-btn ${viewMode === "timeline" ? "active" : ""}`}
            >
              Timeline
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="btn-primary"
            style={{ fontSize: "0.84rem", padding: "0.42rem 0.85rem", minHeight: "36px" }}
          >
            + Tugas
          </button>

          <button
            type="button"
            onClick={() => setIsShortcutsOpen(true)}
            className="btn-ghost desktop-only"
            title="Keyboard shortcuts (?)"
            style={{ fontSize: "0.82rem", padding: "0.3rem 0.55rem" }}
          >
            ?
          </button>
        </div>
      </div>

      {/* Course Filter Pills */}
      {(filterCourses.length > 0 || hasCustomPersonalTasks) && (
        <div className="course-filter-bar">
          <button
            type="button"
            onClick={() => setSelectedCourseId("all")}
            className={`filter-pill ${selectedCourseId === "all" ? "active" : ""}`}
          >
            Semua Matkul
          </button>
          {filterCourses.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedCourseId(selectedCourseId === c.id ? "all" : c.id)}
              className={`filter-pill ${selectedCourseId === c.id ? "active" : ""}`}
            >
              <span className="course-dot" style={{ backgroundColor: c.color }} />
              <span>{c.displayName}</span>
            </button>
          ))}
          {hasCustomPersonalTasks && (
            <button
              type="button"
              onClick={() => setSelectedCourseId(selectedCourseId === "personal" ? "all" : "personal")}
              className={`filter-pill ${selectedCourseId === "personal" ? "active" : ""}`}
            >
              <span className="course-dot" style={{ backgroundColor: "#86868b" }} />
              <span>Personal</span>
            </button>
          )}
        </div>
      )}

      {/* Main Content: List View vs Weekly Timeline View */}
      {viewMode === "timeline" ? (
        <WeeklyTimeline
          tasks={activeUnsnoozed}
          exams={exams}
          timezone={timezone}
          onSelectTask={(t) => setSelectedTaskId(t.id)}
        />
      ) : (
        <>
          {/* 1. Do now */}
          <h2>Do now</h2>
          {doNow.length === 0 ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>
                Nothing due immediately. You are all caught up.
              </p>
            </div>
          ) : (
            renderTaskSection(doNow, { isDoNow: true, indexOffset: 0 })
          )}

          {/* 2. This week */}
          <h2>This week</h2>
          {thisWeek.length === 0 ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>
                {doNow.length > 0
                  ? "All tasks due this week are prioritized in Do now above."
                  : "No tasks due this week."}
              </p>
            </div>
          ) : (
            renderTaskSection(thisWeek, { indexOffset: doNow.length })
          )}

          {/* 3. Later */}
          <h2>Later</h2>
          {later.length === 0 ? (
            <div className="card">
              <p className="muted" style={{ margin: 0 }}>No later tasks.</p>
            </div>
          ) : (
            renderTaskSection(later, { indexOffset: doNow.length + thisWeek.length })
          )}

          {/* 4. Missed */}
          {missed.length > 0 && (
            <>
              <h2>Missed</h2>
              {renderTaskSection(missed, {
                isMissed: true,
                indexOffset: doNow.length + thisWeek.length + later.length,
              })}
            </>
          )}
        </>
      )}

      {/* Collapsible Snoozed Section */}
      {snoozedTasks.length > 0 && (
        <div style={{ marginTop: "1.75rem" }}>
          <button
            type="button"
            onClick={() => setShowSnoozed((prev) => !prev)}
            className="section-collapse-btn"
          >
            <span>😴 Snoozed ({snoozedTasks.length})</span>
            <span>{showSnoozed ? "▾" : "▸"}</span>
          </button>

          {showSnoozed && (
            <div className="card" style={{ padding: "0.75rem 1rem", marginTop: "0.5rem" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                {snoozedTasks.map((t) => (
                  <div
                    key={t.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                      flexWrap: "wrap",
                      paddingBottom: "0.5rem",
                      borderBottom: "1px solid var(--border-subtle)",
                    }}
                  >
                    <div
                      style={{ cursor: "pointer", flex: 1, minWidth: "180px" }}
                      onClick={() => setSelectedTaskId(t.id)}
                    >
                      <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t.title}</div>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        {t.courseDisplayName} · Muncul lagi {formatShortDate(t.snoozedUntil, timezone)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAction(t.id, "unsnooze")}
                      className="btn-secondary"
                      style={{ fontSize: "0.78rem", padding: "0.3rem 0.7rem" }}
                    >
                      Unsnooze
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Course Announcements Feed (#17) */}
      {announcements.length > 0 && (
        <div id="announcements" style={{ marginTop: "2rem" }}>
          <button
            type="button"
            onClick={() => setShowAnnouncements((prev) => !prev)}
            className="section-collapse-btn"
          >
            <span>📢 Pengumuman Dosen Terbaru ({announcements.length})</span>
            <span>{showAnnouncements ? "▾" : "▸"}</span>
          </button>

          {showAnnouncements && (
            <div className="announcements-list" style={{ marginTop: "0.65rem" }}>
              {announcements.slice(0, 6).map((a) => (
                <a
                  key={a.id}
                  href={a.url || "#"}
                  target={a.url ? "_blank" : undefined}
                  rel={a.url ? "noopener noreferrer" : undefined}
                  className="announcement-card"
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.3rem" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem", fontSize: "0.78rem", fontWeight: 600, color: "var(--text-secondary)" }}>
                      <span className="course-dot" style={{ backgroundColor: a.courseColor }} />
                      {a.courseDisplayName}
                    </span>
                    <span className="muted" style={{ fontSize: "0.74rem" }}>
                      {formatShortDate(a.postedAt, timezone)}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: "0.92rem", color: "var(--text-primary)", marginBottom: "0.2rem" }}>
                    {a.title}
                  </div>
                  {a.message && (
                    <p className="muted" style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                      {a.message}
                    </p>
                  )}
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      <div style={{ marginTop: "2.25rem", textAlign: "center" }}>
        <Link href="/archived" className="btn btn-ghost">
          View Archived &amp; Snoozed items →
        </Link>
      </div>

      {/* Modals & Drawers */}
      <TaskDetailDrawer
        task={selectedTask}
        timezone={timezone}
        onClose={() => setSelectedTaskId(null)}
        onAction={handleAction}
        onRefreshSingle={handleRefreshSingle}
        onOpenExternal={handleOpenExternal}
        refreshingId={refreshingId}
      />

      <AddTaskModal
        isOpen={isAddModalOpen}
        courses={filterCourses}
        onClose={() => setIsAddModalOpen(false)}
        onCreated={() => {
          showToast({ message: "Tugas manual ditambahkan ✓" });
          router.refresh();
        }}
      />

      <CommandPalette
        isOpen={isCmdOpen}
        onClose={() => setIsCmdOpen(false)}
        tasks={activeUnsnoozed}
        materials={materials}
        announcements={announcements}
        timezone={timezone}
        onSelectTask={(t) => setSelectedTaskId(t.id)}
        onTriggerSync={triggerFullSync}
        onOpenAddTask={() => setIsAddModalOpen(true)}
      />

      {/* Keyboard Shortcuts Help Modal */}
      {isShortcutsOpen && (
        <div role="dialog" aria-modal="true" className="modal-overlay" onClick={() => setIsShortcutsOpen(false)}>
          <div className="card modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: "24rem", width: "100%", margin: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.85rem" }}>
              <h3 style={{ margin: 0 }}>Keyboard Shortcuts</h3>
              <button type="button" onClick={() => setIsShortcutsOpen(false)} className="btn-ghost">✕</button>
            </div>
            <div className="shortcuts-list">
              {[
                ["⌘K / /", "Cari tugas & materi kuliah"],
                ["N", "Tambah tugas manual"],
                ["R", "Sync SCELE sekarang"],
                ["J / K", "Pilih tugas atas / bawah"],
                ["Enter", "Buka detail tugas terpilih"],
                ["O", "Buka tugas terpilih di SCELE"],
                ["P", "Pin / Unpin tugas terpilih"],
                ["S", "Snooze 1 hari tugas terpilih"],
                ["E", "Tandai selesai (Archive)"],
              ].map(([k, desc]) => (
                <div key={k} className="shortcut-row">
                  <span style={{ fontSize: "0.85rem" }}>{desc}</span>
                  <kbd className="kbd-hint">{k}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Floating Undo Toast */}
      {toast && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.undoTaskId && toast.undoAction && (
            <button
              type="button"
              onClick={() => {
                const id = toast.undoTaskId!;
                const act = toast.undoAction!;
                setToast(null);
                handleAction(id, act);
              }}
              className="undo-toast-btn"
            >
              Undo
            </button>
          )}
        </div>
      )}
    </div>
  );
}
