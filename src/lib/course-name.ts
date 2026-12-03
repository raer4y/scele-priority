/**
 * Cleans verbose academic semester prefixes and suffixes from Moodle course titles.
 * E.g. "[Reg] 2026-2027 Gasal Pengantar Sistem Dijital (A,B,C)" -> "Pengantar Sistem Dijital (A,B,C)"
 * E.g. "[Reg] Kalkulus 1 (A,B,C,D,E,F,G,H) Gasal 2026/2027" -> "Kalkulus 1 (A,B,C,D,E,F,G,H)"
 */
export function cleanCourseName(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .replace(/^\[(Reg|Par|Ext|IUP|KKI)\]\s*/i, "")
    .replace(/\b\d{4}[-/]\d{4}\s+(Gasal|Genap|Pendek)\b/gi, "")
    .replace(/\b(Gasal|Genap|Pendek)\s+\d{4}[-/]\d{4}\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
