const UNSAFE_PATH_CHARS = /[\\\x00-\x1f\x7f]/;

export function safeReturnTo(value: FormDataEntryValue | null): string {
  if (typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//") || UNSAFE_PATH_CHARS.test(value)) return "/";
  return value;
}
