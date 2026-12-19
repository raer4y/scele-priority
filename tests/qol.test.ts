import { describe, it, expect } from "vitest";
import {
  formatDeadline,
  formatRelativeCountdown,
  formatDeadlineShift,
  parseDeviceLabel,
  stripHtml,
} from "@/lib/format-date";
import { isInQuietHours } from "@/lib/push/webpush";
import { buildCalendar } from "@/lib/calendar/ics";
import { diffGradeItems } from "@/lib/scele/grade-diff";

describe("QOL Date & Device Utilities", () => {
  it("formats deadlines into clean Indonesian human-readable strings", () => {
    // 2026-11-12T16:59:00Z -> 2026-11-12 23:59 Asia/Jakarta (Thursday / Kam)
    const formatted = formatDeadline(new Date("2026-11-12T16:59:00Z"), "Asia/Jakarta");
    expect(formatted).toBe("Kam, 12 Nov · 23:59");
  });

  it("computes relative countdown tones correctly", () => {
    const now = new Date("2026-11-12T00:00:00Z").getTime();
    expect(formatRelativeCountdown(new Date(now + 3 * 3600 * 1000), now)).toEqual({
      label: "3j lagi",
      tone: "red",
    });
    expect(formatRelativeCountdown(new Date(now + 48 * 3600 * 1000), now)).toEqual({
      label: "2h lagi",
      tone: "orange",
    });
    expect(formatRelativeCountdown(new Date(now + 10 * 24 * 3600 * 1000), now)).toEqual({
      label: "10h lagi",
      tone: "neutral",
    });
  });

  it("detects extended and moved-earlier deadlines within 72h", () => {
    const now = new Date("2026-11-12T10:00:00Z").getTime();
    const extended = formatDeadlineShift(
      new Date("2026-11-14T16:00:00Z"),
      new Date("2026-11-16T16:00:00Z"),
      new Date("2026-11-12T08:00:00Z"),
      now
    );
    expect(extended).toEqual({ label: "Diperpanjang +2h", extended: true });

    const earlier = formatDeadlineShift(
      new Date("2026-11-16T16:00:00Z"),
      new Date("2026-11-15T16:00:00Z"),
      new Date("2026-11-12T08:00:00Z"),
      now
    );
    expect(earlier).toEqual({ label: "Dimajukan -1h", extended: false });
  });

  it("parses device labels cleanly from user agent strings", () => {
    expect(
      parseDeviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1")
    ).toBe("iPhone · Safari / PWA");
    expect(
      parseDeviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36")
    ).toBe("Windows · Chrome");
  });

  it("strips Moodle HTML cleanly", () => {
    expect(stripHtml("<p>Kerjakan soal <b>1-5</b>.<br/>Upload PDF.</p>")).toBe("Kerjakan soal 1-5.\nUpload PDF.");
  });
});

describe("Push Quiet Hours", () => {
  it("handles overnight quiet hours (23:00 - 07:00 WIB)", () => {
    // 17:00 UTC = 00:00 WIB (inside quiet hours)
    expect(isInQuietHours(true, "23:00", "07:00", "Asia/Jakarta", new Date("2026-11-12T17:00:00Z"))).toBe(true);
    // 03:00 UTC = 10:00 WIB (outside quiet hours)
    expect(isInQuietHours(true, "23:00", "07:00", "Asia/Jakarta", new Date("2026-11-12T03:00:00Z"))).toBe(false);
    // Disabled always returns false
    expect(isInQuietHours(false, "23:00", "07:00", "Asia/Jakarta", new Date("2026-11-12T17:00:00Z"))).toBe(false);
  });
});

describe("Smarter Exact-Time ICS Calendar", () => {
  it("emits exact timestamps, URL, and double alarms when mode is exact", () => {
    const ics = buildCalendar(
      [
        {
          uid: "t1@scele-priority",
          title: "Due: Lab 4",
          description: "Course: DDP 1",
          date: "2026-11-12",
          exactDueAt: new Date("2026-11-12T16:55:00.000Z"),
          url: "https://scele.cs.ui.ac.id/mod/assign/view.php?id=999",
        },
      ],
      new Date("2026-11-01T00:00:00Z"),
      "SCELE Deadlines",
      { mode: "exact" }
    );

    expect(ics).toContain("DTSTART:20261112T162500Z\r\n");
    expect(ics).toContain("DTEND:20261112T165500Z\r\n");
    expect(ics).toContain("URL:https://scele.cs.ui.ac.id/mod/assign/view.php?id=999\r\n");
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(2);
    expect(ics).toContain("TRIGGER:-P1D\r\n");
    expect(ics).toContain("TRIGGER:-PT2H\r\n");
  });
});

describe("SCELE Grade Diffing (New & Updated Grades)", () => {
  const courseMeta = {
    courseId: "c-1",
    courseName: "Dasar-Dasar Pemrograman 1",
    courseNickname: "DDP 1",
    courseMuted: false,
  };

  it("detects new mod grades, new manual grades (UTS/UAS), and revised grades while ignoring placeholders and totals", () => {
    const prevItems = [
      { id: 1, itemtype: "mod", itemname: "Lab 1", gradeformatted: "90.00" },
      { id: 2, itemtype: "mod", itemname: "Lab 2", gradeformatted: "-" },
      { id: 3, itemtype: "mod", itemname: "TP 1", gradeformatted: "75.00" },
      { id: 4, itemtype: "manual", itemname: "UTS", gradeformatted: "-" },
      { id: 99, itemtype: "course", itemname: "Course total", gradeformatted: "82.50" },
    ];

    const nextItems = [
      { id: 1, itemtype: "mod", itemname: "Lab 1", gradeformatted: "90.00" }, // unchanged
      { id: 2, itemtype: "mod", itemname: "Lab 2", gradeformatted: "95.00" }, // newly released mod
      { id: 3, itemtype: "mod", itemname: "TP 1", gradeformatted: "88.00" }, // updated mod
      { id: 4, itemtype: "manual", itemname: "UTS", gradeformatted: "84.50" }, // newly released manual exam grade
      { id: 5, itemtype: "manual", itemname: "UAS", gradeformatted: "–" }, // placeholder
      { id: 99, itemtype: "course", itemname: "Course total", gradeformatted: "89.38" }, // ignored total
    ];

    const alerts = diffGradeItems(prevItems, nextItems, courseMeta);
    expect(alerts).toEqual([
      {
        ...courseMeta,
        itemName: "Lab 2",
        gradeFormatted: "95.00",
        isUpdate: false,
      },
      {
        ...courseMeta,
        itemName: "TP 1",
        gradeFormatted: "88.00",
        previousGrade: "75.00",
        isUpdate: true,
      },
      {
        ...courseMeta,
        itemName: "UTS",
        gradeFormatted: "84.50",
        isUpdate: false,
      },
    ]);
  });
});
