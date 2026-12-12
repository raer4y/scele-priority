import { stripHtml } from "@/lib/format-date";
import type { NewGradeAlert } from "@/lib/push/notify-tasks";

function cleanValidGrade(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = stripHtml(String(raw)).trim();
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    lower === "-" ||
    lower === "–" ||
    lower === "—" ||
    lower === "null" ||
    lower === "n/a"
  ) {
    return null;
  }
  return cleaned;
}

/**
 * Compares previous vs incoming SCELE gradebook items and returns alerts for both
 * newly released grades and revised/updated grades across `mod` and `manual` items.
 */
export function diffGradeItems(
  prevItems: any[],
  nextItems: any[],
  courseMeta: {
    courseId: string;
    courseName: string;
    courseNickname?: string | null;
    courseMuted?: boolean;
  }
): NewGradeAlert[] {
  const alerts: NewGradeAlert[] = [];
  const allowedTypes = new Set(["mod", "manual"]);

  const prevGradedMap = new Map<number, string>();
  for (const pi of prevItems) {
    if (!pi || typeof pi.id !== "number" || !allowedTypes.has(pi.itemtype)) continue;
    const val = cleanValidGrade(pi.gradeformatted);
    if (val) {
      prevGradedMap.set(pi.id, val);
    }
  }

  for (const item of nextItems) {
    if (!item || typeof item.id !== "number" || !allowedTypes.has(item.itemtype)) continue;
    const itemName = item.itemname ? stripHtml(String(item.itemname)).trim() : "";
    if (!itemName) continue;

    const currVal = cleanValidGrade(item.gradeformatted);
    if (!currVal) continue;

    const prevVal = prevGradedMap.get(item.id);
    if (!prevVal) {
      alerts.push({
        ...courseMeta,
        itemName,
        gradeFormatted: currVal,
        isUpdate: false,
      });
    } else if (prevVal !== currVal) {
      alerts.push({
        ...courseMeta,
        itemName,
        gradeFormatted: currVal,
        previousGrade: prevVal,
        isUpdate: true,
      });
    }
  }

  return alerts;
}
