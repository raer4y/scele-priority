export interface CalendarEvent {
  uid: string;
  title: string;
  description: string;
  date: string;
  exactStartAt?: Date;
  exactDueAt?: Date;
  url?: string;
  location?: string;
  extraAlarms?: Array<{ trigger: string; description: string }>;
}

export interface BuildCalendarOptions {
  mode?: "allday" | "exact";
}

const MAX_LINE_OCTETS = 75;

function toDateValue(isoDate: string): string {
  return isoDate.replace(/-/g, "");
}

function nextDate(isoDate: string): string {
  const next = new Date(`${isoDate}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

export function foldLine(line: string): string {
  const parts: string[] = [];
  let current = "";
  let currentOctets = 0;
  for (const char of line) {
    const octets = Buffer.byteLength(char, "utf8");
    const limit = parts.length === 0 ? MAX_LINE_OCTETS : MAX_LINE_OCTETS - 1;
    if (currentOctets + octets > limit) {
      parts.push(current);
      current = "";
      currentOctets = 0;
    }
    current += char;
    currentOctets += octets;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

export function formatUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

export function buildCalendar(
  events: CalendarEvent[],
  now: Date,
  calendarName = "SCELE Deadlines",
  options: BuildCalendarOptions = {}
): string {
  const stamp = formatUtc(now);
  const useExact = options.mode === "exact";

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SCELE Priority//Deadlines//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    "X-PUBLISHED-TTL:PT1H",
  ];

  for (const event of events) {
    const eventLines = [
      "BEGIN:VEVENT",
      `UID:${event.uid}`,
      `DTSTAMP:${stamp}`,
    ];

    if (useExact && event.exactDueAt) {
      // Use exactStartAt when provided (e.g. exams), else 30-min block ending at deadline
      const start = event.exactStartAt || new Date(event.exactDueAt.getTime() - 30 * 60 * 1000);
      eventLines.push(
        `DTSTART:${formatUtc(start)}`,
        `DTEND:${formatUtc(event.exactDueAt)}`
      );
    } else {
      eventLines.push(
        `DTSTART;VALUE=DATE:${toDateValue(event.date)}`,
        `DTEND;VALUE=DATE:${toDateValue(nextDate(event.date))}`
      );
    }

    eventLines.push(
      `SUMMARY:${escapeText(event.title)}`,
      `DESCRIPTION:${escapeText(event.description)}`,
    );

    if (event.location) {
      eventLines.push(`LOCATION:${escapeText(event.location)}`);
    }

    if (event.url) {
      eventLines.push(`URL:${event.url}`);
    }

    eventLines.push(
      "STATUS:CONFIRMED",
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(event.title)}`,
      "TRIGGER:-P1D",
      "END:VALARM",
    );

    if (useExact) {
      if (event.extraAlarms?.length) {
        for (const alarm of event.extraAlarms) {
          eventLines.push(
            "BEGIN:VALARM",
            "ACTION:DISPLAY",
            `DESCRIPTION:${escapeText(alarm.description)}`,
            `TRIGGER:${alarm.trigger}`,
            "END:VALARM",
          );
        }
      }
      eventLines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(event.title)} (2 hours left)`,
        "TRIGGER:-PT2H",
        "END:VALARM",
      );
    }

    eventLines.push("END:VEVENT");
    lines.push(...eventLines);
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
