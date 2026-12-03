export const TIMEZONE_OPTIONS = [
  { value: "Asia/Jakarta", label: "Asia/Jakarta (WIB)" },
  { value: "Asia/Makassar", label: "Asia/Makassar (WITA)" },
  { value: "Asia/Jayapura", label: "Asia/Jayapura (WIT)" },
  { value: "UTC", label: "UTC" },
] as const;

export function isSupportedTimezone(value: string): boolean {
  return TIMEZONE_OPTIONS.some((option) => option.value === value);
}
