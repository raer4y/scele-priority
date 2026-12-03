export const COURSE_COLOR_PALETTE = [
  "#0071e3", // Apple Blue
  "#ff9500", // Orange
  "#34c759", // Green
  "#af52de", // Purple
  "#ff2d55", // Pink
  "#5ac8fa", // Sky
  "#ffcc00", // Yellow
  "#ff3b30", // Red
] as const;

export function getDefaultCourseColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return COURSE_COLOR_PALETTE[hash % COURSE_COLOR_PALETTE.length];
}

export function stripHtml(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const DAY_NAMES_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const MONTH_NAMES_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/**
 * Formats a date into clean readable form: "Kam, 12 Nov · 23:59"
 */
export function formatDeadline(dateInput: Date | string | null | undefined, timeZone = "Asia/Jakarta"): string {
  if (!dateInput) return "No deadline";
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return "No deadline";

  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);

    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;

    const wdMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    const dayIdx = wdMap[map.weekday] ?? 0;
    const monthIdx = Math.max(0, Math.min(11, parseInt(map.month || "1", 10) - 1));
    const hour = map.hour === "24" ? "00" : map.hour;

    return `${DAY_NAMES_ID[dayIdx]}, ${map.day} ${MONTH_NAMES_ID[monthIdx]} · ${hour}:${map.minute}`;
  } catch {
    return d.toLocaleString("en-GB");
  }
}

export function formatShortDate(dateInput: Date | string | null | undefined, timeZone = "Asia/Jakarta"): string {
  if (!dateInput) return "";
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const monthIdx = Math.max(0, Math.min(11, parseInt(map.month || "1", 10) - 1));
    const hour = map.hour === "24" ? "00" : map.hour;
    return `${map.day} ${MONTH_NAMES_ID[monthIdx]} ${hour}:${map.minute}`;
  } catch {
    return d.toLocaleDateString();
  }
}

export function formatRelativeCountdown(
  dateInput: Date | string | null | undefined,
  nowMs: number = Date.now()
): { label: string; tone: "red" | "orange" | "neutral" } | null {
  if (!dateInput) return null;
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return null;

  const diffMs = d.getTime() - nowMs;
  const diffHours = diffMs / (1000 * 60 * 60);

  if (diffMs <= 0) {
    const pastHours = Math.abs(diffHours);
    if (pastHours < 24) {
      return { label: `Lewat ${Math.max(1, Math.round(pastHours))}j`, tone: "red" };
    }
    return { label: `Lewat ${Math.round(pastHours / 24)}h`, tone: "red" };
  }

  if (diffHours < 1) {
    const mins = Math.max(1, Math.round(diffMs / 60000));
    return { label: `${mins}m lagi`, tone: "red" };
  }
  if (diffHours < 24) {
    return { label: `${Math.round(diffHours)}j lagi`, tone: diffHours <= 6 ? "red" : "orange" };
  }
  const days = Math.round(diffHours / 24);
  if (days <= 3) {
    return { label: `${days}h lagi`, tone: "orange" };
  }
  return { label: `${days}h lagi`, tone: "neutral" };
}

export function formatDeadlineShift(
  previousDueAt: Date | string | null | undefined,
  currentDueAt: Date | string | null | undefined,
  dueChangedAt: Date | string | null | undefined,
  nowMs: number = Date.now()
): { label: string; extended: boolean } | null {
  if (!previousDueAt || !currentDueAt || !dueChangedAt) return null;
  const changedMs = new Date(dueChangedAt).getTime();
  // Show shift badge for 72 hours
  if (nowMs - changedMs > 72 * 60 * 60 * 1000) return null;

  const prevMs = new Date(previousDueAt).getTime();
  const currMs = new Date(currentDueAt).getTime();
  const diffHours = (currMs - prevMs) / (1000 * 60 * 60);
  if (Math.abs(diffHours) < 1) return null;

  const absHours = Math.abs(diffHours);
  const delta = absHours >= 24 ? `${Math.round(absHours / 24)}h` : `${Math.round(absHours)}j`;
  if (diffHours > 0) {
    return { label: `Diperpanjang +${delta}`, extended: true };
  }
  return { label: `Dimajukan -${delta}`, extended: false };
}

export function parseDeviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return "Unknown Device";
  const ua = userAgent;

  let os = "Device";
  if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Macintosh|Mac OS/i.test(ua)) os = "Mac";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = /iPhone|iPad/i.test(ua) ? "Safari / PWA" : "Safari";

  return `${os} · ${browser}`;
}
