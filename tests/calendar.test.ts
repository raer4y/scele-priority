import { describe, it, expect } from "vitest";
import { buildCalendar, escapeText, foldLine, formatUtc } from "@/lib/calendar/ics";
import { generateFeedToken, hashFeedToken, toFeedEvents, type FeedTaskRow } from "@/lib/calendar/feed";

describe("escapeText", () => {
  it("escapes backslashes, semicolons, commas and newlines", () => {
    expect(escapeText("a\\b;c,d\ne")).toBe("a\\\\b\\;c\\,d\\ne");
  });
});

describe("foldLine", () => {
  it("keeps every physical line within 75 octets", () => {
    const folded = foldLine("x".repeat(200));
    for (const line of folded.split("\r\n")) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
  });

  it("unfolds back to the original text", () => {
    const original = "Due: Ünïcödé assignment ".repeat(10);
    expect(foldLine(original).replace(/\r\n /g, "")).toBe(original);
  });

  it("counts multi-byte characters as octets and never splits one", () => {
    const folded = foldLine("é".repeat(100));
    const lines = folded.split("\r\n");
    for (const line of lines) {
      expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    }
    expect(lines.map((line, i) => (i === 0 ? line : line.slice(1))).join("")).toBe("é".repeat(100));
  });
});

describe("formatUtc", () => {
  it("formats as basic UTC date-time", () => {
    expect(formatUtc(new Date("2026-10-11T09:05:03.000Z"))).toBe("20261011T090503Z");
  });
});

describe("buildCalendar", () => {
  const now = new Date("2026-10-01T00:00:00Z");

  it("builds an all-day event on the due date with one day-before reminder", () => {
    const ics = buildCalendar(
      [{ uid: "t1@scele-priority", title: "Due: Essay", description: "Course: Math", date: "2026-10-12" }],
      now,
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261012\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20261013\r\n");
    expect(ics).not.toContain("DTSTART:");
    expect(ics.match(/BEGIN:VALARM/g)).toHaveLength(1);
    expect(ics).toContain("TRIGGER:-P1D\r\n");
  });

  it("rolls the all-day end date over month and year boundaries", () => {
    const ics = buildCalendar(
      [{ uid: "t3@scele-priority", title: "Due: Exam", description: "Course: Math", date: "2026-12-31" }],
      now,
    );
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
  });

  it("escapes event text", () => {
    const ics = buildCalendar(
      [{ uid: "t2@scele-priority", title: "Due: Quiz; part 1, final", description: "Course: A\nB", date: "2026-10-12" }],
      now,
    );
    expect(ics).toContain("SUMMARY:Due: Quiz\\; part 1\\, final\r\n");
    expect(ics).toContain("DESCRIPTION:Course: A\\nB\r\n");
  });

  it("returns a valid empty calendar when there are no events", () => {
    const ics = buildCalendar([], now);
    expect(ics).not.toContain("BEGIN:VEVENT");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("toFeedEvents", () => {
  const base: FeedTaskRow = {
    id: "a",
    title: "Essay",
    dueAt: new Date("2026-10-12T10:00:00Z"),
    archivedState: "none",
    submitted: false,
    courseName: "Math",
    timezone: "Asia/Jakarta",
  };

  it("keeps open tasks with a due date as all-day events", () => {
    expect(toFeedEvents([base])).toEqual([
      { uid: "a@scele-priority", title: "Due: Essay", description: "Course: Math", date: "2026-10-12" },
    ]);
  });

  it("dates the event in the user's timezone", () => {
    const [event] = toFeedEvents([{ ...base, dueAt: new Date("2026-10-12T17:30:00Z") }]);
    expect(event.date).toBe("2026-10-13");
  });

  it("drops archived, submitted and undated tasks", () => {
    const events = toFeedEvents([
      { ...base, id: "b", archivedState: "manual" },
      { ...base, id: "c", archivedState: "auto" },
      { ...base, id: "d", submitted: true },
      { ...base, id: "e", dueAt: null },
    ]);
    expect(events).toEqual([]);
  });
});

describe("feed tokens", () => {
  it("generates unique URL-safe tokens", () => {
    const first = generateFeedToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(generateFeedToken()).not.toBe(first);
  });

  it("hashes to a SHA-256 hex digest used for lookup", () => {
    expect(hashFeedToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hashFeedToken("abd")).not.toBe(hashFeedToken("abc"));
  });
});
