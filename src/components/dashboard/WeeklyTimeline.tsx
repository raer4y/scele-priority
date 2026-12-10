"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { DashboardExamItem, DashboardTaskItem } from "./types";

interface WeeklyTimelineProps {
  tasks: DashboardTaskItem[];
  exams?: DashboardExamItem[];
  timezone: string;
  onSelectTask: (task: DashboardTaskItem) => void;
}

type TimelineFilter = "all" | "tasks" | "exams";

type TimelineEntry =
  | { kind: "task"; sortMs: number; timeLabel: string; task: DashboardTaskItem }
  | { kind: "exam"; sortMs: number; timeLabel: string; exam: DashboardExamItem };

interface TimelineDay {
  index: number;
  key: string;
  wd: string;
  dayNum: number;
  mon: string;
  isMonthStart: boolean;
  isMonday: boolean;
  weekIndex: number;
  isToday: boolean;
  label: string;
  items: TimelineEntry[];
  taskCount: number;
  examCount: number;
  dotColors: string[];
}

type SpineSegment =
  | { kind: "day"; day: TimelineDay }
  | {
      kind: "gap";
      gapId: string;
      days: TimelineDay[];
      rangeLabel: string;
    };

const DAY_NAMES_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const EXAM_ACCENT = "#af52de";

function localDayKey(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function formatTimeHHMM(dateInput: Date | string | null | undefined, timeZone: string): string {
  if (!dateInput) return "";
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const h = map.hour === "24" ? "00" : map.hour || "00";
    const m = map.minute || "00";
    return `${h}:${m}`;
  } catch {
    return "";
  }
}

function buildSubmissionUrl(task: DashboardTaskItem): string | null {
  if (!task.externalUrl) return null;
  if (task.externalUrl.includes("/mod/assign/view.php") && !task.submitted) {
    const sep = task.externalUrl.includes("?") ? "&" : "?";
    return `${task.externalUrl}${sep}action=editsubmission`;
  }
  return task.externalUrl;
}

export default function WeeklyTimeline({
  tasks,
  exams = [],
  timezone,
  onSelectTask,
}: WeeklyTimelineProps) {
  const [filter, setFilter] = useState<TimelineFilter>("all");
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [expandedGaps, setExpandedGaps] = useState<Record<string, boolean>>({});
  const [nowTimeLabel, setNowTimeLabel] = useState<string>("");

  useEffect(() => {
    setNowTimeLabel(formatTimeHHMM(new Date(), timezone));
    const timer = setInterval(() => {
      setNowTimeLabel(formatTimeHHMM(new Date(), timezone));
    }, 60000);
    return () => clearInterval(timer);
  }, [timezone]);

  const { days, hasExamsInRange } = useMemo(() => {
    const now = new Date();
    const todayKey = localDayKey(now, timezone);
    const todayUtc = new Date(`${todayKey}T00:00:00Z`);

    let maxOffset = 13; // Minimum 14 days (0..13)
    const entriesByDay = new Map<string, TimelineEntry[]>();

    const considerKey = (key: string) => {
      const targetUtc = new Date(`${key}T00:00:00Z`);
      const diffDays = Math.round((targetUtc.getTime() - todayUtc.getTime()) / (24 * 60 * 60 * 1000));
      if (diffDays >= 0 && diffDays <= 29 && diffDays > maxOffset) {
        maxOffset = diffDays;
      }
      return diffDays;
    };

    let anyExamInRange = false;

    for (const ex of exams) {
      if (!ex.startAt) continue;
      const start = new Date(ex.startAt);
      if (isNaN(start.getTime())) continue;
      const key = localDayKey(start, timezone);
      const diff = considerKey(key);
      if (diff < 0 || diff > 29) continue;

      anyExamInRange = true;
      if (filter === "tasks") continue;

      const startStr = formatTimeHHMM(start, timezone);
      const endStr = ex.endAt ? formatTimeHHMM(ex.endAt, timezone) : "";
      const timeLabel = endStr ? `${startStr} – ${endStr}` : startStr;

      const list = entriesByDay.get(key) || [];
      list.push({
        kind: "exam",
        sortMs: start.getTime(),
        timeLabel,
        exam: ex,
      });
      entriesByDay.set(key, list);
    }

    if (filter !== "exams") {
      for (const t of tasks) {
        if (!t.dueAt) continue;
        const due = new Date(t.dueAt);
        if (isNaN(due.getTime())) continue;
        const key = localDayKey(due, timezone);
        const diff = considerKey(key);
        if (diff < 0 || diff > 29) continue;

        const list = entriesByDay.get(key) || [];
        list.push({
          kind: "task",
          sortMs: due.getTime(),
          timeLabel: formatTimeHHMM(due, timezone),
          task: t,
        });
        entriesByDay.set(key, list);
      }
    }

    const totalDays = maxOffset + 1;
    const builtDays: TimelineDay[] = [];
    let currentWeek = 0;

    for (let i = 0; i < totalDays; i++) {
      const utcDay = new Date(todayUtc.getTime() + i * 24 * 60 * 60 * 1000);
      const key = utcDay.toISOString().slice(0, 10);
      const [, m, dayNum] = key.split("-").map((n) => parseInt(n, 10));
      const dow = utcDay.getUTCDay();
      const wd = DAY_NAMES_ID[dow];
      const mon = MONTH_NAMES_ID[m - 1];
      const isMonday = dow === 1;
      if (i > 0 && isMonday) currentWeek++;

      const items = (entriesByDay.get(key) || []).sort((a, b) => a.sortMs - b.sortMs);
      const examCount = items.filter((it) => it.kind === "exam").length;
      const taskCount = items.length - examCount;

      const dotColors = items.slice(0, 4).map((it) =>
        it.kind === "exam" ? EXAM_ACCENT : it.task.courseColor
      );

      builtDays.push({
        index: i,
        key,
        wd,
        dayNum,
        mon,
        isMonthStart: dayNum === 1,
        isMonday,
        weekIndex: currentWeek,
        isToday: i === 0,
        label:
          i === 0
            ? `Hari Ini · ${wd}, ${dayNum} ${mon}`
            : i === 1
            ? `Besok · ${wd}, ${dayNum} ${mon}`
            : `${wd}, ${dayNum} ${mon}`,
        items,
        taskCount,
        examCount,
        dotColors,
      });
    }

    return { days: builtDays, hasExamsInRange: anyExamInRange };
  }, [tasks, exams, timezone, filter]);

  // Build compressed spine segments: Today is always shown; runs of consecutive empty days collapse into a gap row
  const { spineSegments, dayToGapId } = useMemo(() => {
    const segments: SpineSegment[] = [];
    const gapLookup = new Map<string, string>();

    let i = 0;
    while (i < days.length) {
      const day = days[i];
      if (day.isToday || day.items.length > 0) {
        segments.push({ kind: "day", day });
        i++;
        continue;
      }

      const emptyRun: TimelineDay[] = [];
      while (i < days.length && !days[i].isToday && days[i].items.length === 0) {
        emptyRun.push(days[i]);
        i++;
      }

      const first = emptyRun[0];
      const last = emptyRun[emptyRun.length - 1];
      const gapId = `gap-${first.key}`;
      for (const d of emptyRun) {
        gapLookup.set(d.key, gapId);
      }

      const rangeLabel =
        emptyRun.length === 1
          ? `${first.wd}, ${first.dayNum} ${first.mon}`
          : first.mon === last.mon
          ? `${first.wd} ${first.dayNum} – ${last.wd} ${last.dayNum} ${last.mon}`
          : `${first.wd} ${first.dayNum} ${first.mon} – ${last.wd} ${last.dayNum} ${last.mon}`;

      segments.push({
        kind: "gap",
        gapId,
        days: emptyRun,
        rangeLabel,
      });
    }

    return { spineSegments: segments, dayToGapId: gapLookup };
  }, [days]);

  const effectiveFilter: TimelineFilter = !hasExamsInRange && filter === "exams" ? "all" : filter;

  function handleSelectScrubDay(dayKey: string) {
    setSelectedDayKey(dayKey);
    const gapId = dayToGapId.get(dayKey);
    if (gapId && !expandedGaps[gapId]) {
      setExpandedGaps((prev) => ({ ...prev, [gapId]: true }));
    }

    requestAnimationFrame(() => {
      setTimeout(() => {
        const el = document.getElementById(`timeline-day-${dayKey}`);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 30);
    });
  }

  function formatWeekHeading(weekIdx: number): string {
    if (weekIdx === 0) return "Minggu Ini";
    if (weekIdx === 1) return "Minggu Depan";
    return `${weekIdx} Minggu Lagi`;
  }

  let lastRenderedWeek = -1;

  return (
    <div style={{ marginTop: "0.75rem" }}>
      {/* Compact filter bar (only when there are exams in timeline range) */}
      {hasExamsInRange && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "0.55rem" }}>
          <div className="segmented-control" style={{ padding: "2px" }}>
            {(
              [
                ["all", "Semua"],
                ["tasks", "Tugas"],
                ["exams", "Ujian"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`segmented-btn ${effectiveFilter === val ? "active" : ""}`}
                style={{ fontSize: "0.78rem", padding: "0.28rem 0.7rem" }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Part 1: Horizontal Mini Date Scrubber */}
      <div className="timeline-scrubber" role="navigation" aria-label="Navigasi tanggal timeline">
        {days.map((day) => {
          const isSelected = selectedDayKey === day.key || (!selectedDayKey && day.isToday);
          const hasAny = day.items.length > 0;
          const isBusy = day.items.length >= 2;
          return (
            <button
              key={day.key}
              type="button"
              onClick={() => handleSelectScrubDay(day.key)}
              className={`timeline-scrub-pill ${isSelected ? "active" : ""} ${day.isToday ? "today" : ""} ${day.examCount > 0 ? "has-exam" : ""}`}
              title={day.label}
            >
              {(day.isToday || day.isMonthStart) && (
                <span className="timeline-scrub-month">{day.mon}</span>
              )}
              <span className="timeline-scrub-wd">{day.wd}</span>
              <span className="timeline-scrub-num">{day.dayNum}</span>
              <span className="timeline-scrub-dots" aria-hidden="true">
                {hasAny ? (
                  day.dotColors.map((col, idx) => (
                    <span
                      key={idx}
                      className={`timeline-scrub-dot ${isBusy ? "busy" : ""}`}
                      style={{ backgroundColor: col }}
                    />
                  ))
                ) : (
                  <span className="timeline-scrub-dot empty" />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Part 2: Vertical Chronological Spine */}
      <div className="timeline-spine">
        {spineSegments.map((seg) => {
          if (seg.kind === "gap") {
            const isExpanded = Boolean(expandedGaps[seg.gapId]);

            if (!isExpanded) {
              return (
                <div key={seg.gapId} className="timeline-row timeline-row-gap">
                  <div className="timeline-rail-col">
                    <span className="timeline-node gap" />
                  </div>
                  <div className="timeline-content-col">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGaps((prev) => ({ ...prev, [seg.gapId]: true }))
                      }
                      className="timeline-gap-btn"
                    >
                      <span>
                        {seg.days.length} hari senggang · {seg.rangeLabel}
                      </span>
                      <span className="timeline-gap-chevron">Tampilkan ▾</span>
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div key={seg.gapId} className="timeline-gap-expanded">
                <div className="timeline-row timeline-row-gap">
                  <div className="timeline-rail-col">
                    <span className="timeline-node gap" />
                  </div>
                  <div className="timeline-content-col">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedGaps((prev) => ({ ...prev, [seg.gapId]: false }))
                      }
                      className="timeline-gap-btn"
                    >
                      <span>
                        {seg.days.length} hari senggang · {seg.rangeLabel}
                      </span>
                      <span className="timeline-gap-chevron">Ringkas ▴</span>
                    </button>
                  </div>
                </div>

                {seg.days.map((day) => {
                  const showWeekDivider = day.weekIndex !== lastRenderedWeek;
                  if (showWeekDivider) lastRenderedWeek = day.weekIndex;
                  const isHighlighted = selectedDayKey === day.key;

                  return (
                    <div key={day.key}>
                      {showWeekDivider && day.weekIndex > 0 && (
                        <div className="timeline-week-divider">
                          <span>{formatWeekHeading(day.weekIndex)}</span>
                        </div>
                      )}
                      <div
                        id={`timeline-day-${day.key}`}
                        className={`timeline-row ${isHighlighted ? "selected" : ""}`}
                      >
                        <div className="timeline-rail-col">
                          <span className="timeline-node empty" />
                        </div>
                        <div className="timeline-content-col">
                          <div className="timeline-day-panel empty">
                            <div className="timeline-day-bar">
                              <span className="timeline-day-title">{day.label}</span>
                              <span className="muted" style={{ fontSize: "0.75rem" }}>
                                Kosong
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          }

          const day = seg.day;
          const showWeekDivider = day.weekIndex !== lastRenderedWeek;
          if (showWeekDivider) lastRenderedWeek = day.weekIndex;

          const totalCount = day.items.length;
          const isCollision =
            (day.examCount > 0 && day.taskCount > 0) || totalCount >= 2;
          const isCritical = totalCount >= 3 || (day.examCount > 0 && day.taskCount >= 2);
          const isHighlighted = selectedDayKey === day.key;

          const summaryBits: string[] = [];
          if (day.examCount > 0) summaryBits.push(`${day.examCount} ujian`);
          if (day.taskCount > 0) summaryBits.push(`${day.taskCount} tugas`);
          const countPillLabel = summaryBits.join(" · ");

          const countPillTone = isCritical
            ? "pill-red"
            : isCollision
            ? "pill-orange"
            : day.examCount > 0
            ? "pill-purple"
            : "pill-neutral";

          const nodeClass = [
            "timeline-node",
            day.isToday ? "today" : "",
            isCritical
              ? "critical"
              : isCollision
              ? "busy"
              : day.examCount > 0
              ? "has-exam"
              : totalCount === 0
              ? "empty"
              : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div key={day.key}>
              {showWeekDivider && (
                <div className="timeline-week-divider">
                  <span>{formatWeekHeading(day.weekIndex)}</span>
                </div>
              )}

              <div
                id={`timeline-day-${day.key}`}
                className={`timeline-row ${day.isToday ? "is-today" : ""} ${isHighlighted ? "selected" : ""}`}
              >
                <div className="timeline-rail-col">
                  <span className={nodeClass} />
                </div>

                <div className="timeline-content-col">
                  <div
                    className={`timeline-day-panel ${day.isToday ? "today" : ""} ${
                      isCritical ? "critical" : isCollision ? "busy" : ""
                    }`}
                  >
                    <div className="timeline-day-bar">
                      <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                        <span className="timeline-day-title">{day.label}</span>
                        {day.isToday && nowTimeLabel && (
                          <span className="timeline-now-chip">Sekarang · {nowTimeLabel}</span>
                        )}
                      </div>

                      {totalCount > 0 ? (
                        <span className={`pill ${countPillTone}`} style={{ fontSize: "0.72rem" }}>
                          {countPillLabel}
                        </span>
                      ) : (
                        <span className="muted" style={{ fontSize: "0.75rem" }}>
                          Kosong
                        </span>
                      )}
                    </div>

                    {totalCount > 0 && (
                      <div className="timeline-events-list">
                        {day.items.map((entry) => {
                          if (entry.kind === "exam") {
                            const ex = entry.exam;
                            const locText = [
                              ex.room ? `Ruang ${ex.room}` : null,
                              ex.building || null,
                              ex.seat ? `Kursi ${ex.seat}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ");

                            return (
                              <div key={`exam-${ex.id}`} className="timeline-event-card exam">
                                <span
                                  className="timeline-event-bar"
                                  style={{ backgroundColor: EXAM_ACCENT }}
                                />
                                <div className="timeline-event-time">
                                  {entry.timeLabel || "Ujian"}
                                </div>
                                <div className="timeline-event-body">
                                  <div className="timeline-event-top">
                                    <span className="pill pill-purple" style={{ fontSize: "0.68rem" }}>
                                      {ex.examType}
                                    </span>
                                    <span className="timeline-event-title">{ex.courseName}</span>
                                  </div>
                                  <div className="timeline-event-meta">
                                    {locText || "Cek ruangan & kursi di SIBANGKU"}
                                  </div>
                                </div>
                                <div className="timeline-event-actions">
                                  {ex.seatMapUrl && (
                                    <a
                                      href={ex.seatMapUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="timeline-mini-link"
                                    >
                                      Peta Kursi ↗
                                    </a>
                                  )}
                                  <Link href="/exams" className="timeline-mini-link">
                                    Detail
                                  </Link>
                                </div>
                              </div>
                            );
                          }

                          const t = entry.task;
                          const submitUrl = buildSubmissionUrl(t);

                          return (
                            <div
                              key={`task-${t.id}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => onSelectTask(t)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  onSelectTask(t);
                                }
                              }}
                              className="timeline-event-card task"
                            >
                              <span
                                className="timeline-event-bar"
                                style={{ backgroundColor: t.courseColor }}
                              />
                              <div className="timeline-event-time">
                                {entry.timeLabel || "--:--"}
                              </div>
                              <div className="timeline-event-body">
                                <div className="timeline-event-top">
                                  <span className="timeline-event-title">{t.title}</span>
                                  {t.pinned && (
                                    <span className="pill pill-blue" style={{ fontSize: "0.66rem" }}>
                                      Pinned
                                    </span>
                                  )}
                                  {t.inProgress && (
                                    <span className="pill pill-blue" style={{ fontSize: "0.66rem" }}>
                                      Working
                                    </span>
                                  )}
                                  {t.type === "quiz" && (
                                    <span className="pill pill-purple" style={{ fontSize: "0.66rem" }}>
                                      Quiz
                                    </span>
                                  )}
                                </div>
                                <div className="timeline-event-meta">{t.courseDisplayName}</div>
                              </div>
                              {submitUrl && (
                                <div className="timeline-event-actions">
                                  <a
                                    href={submitUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="ext-link-icon"
                                    title={
                                      t.type === "custom"
                                        ? "Buka Link"
                                        : submitUrl.includes("/mod/assign/view.php")
                                        ? "Langsung ke halaman submit tugas di SCELE"
                                        : "Buka tugas di SCELE"
                                    }
                                  >
                                    ↗
                                  </a>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
