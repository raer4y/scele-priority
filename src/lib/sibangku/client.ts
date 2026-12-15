import {
  parseSibangkuJadwalHtml,
  parseSeatFromDetailHtml,
  ParsedSibangkuPage,
} from "./parser";

const SSO_BASE = "https://sso.ui.ac.id";
const SIBANGKU_BASE = "https://ujian.cs.ui.ac.id";
const SIBANGKU_SERVICE = `${SIBANGKU_BASE}/auth/login/`;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface SibangkuAuthResult {
  success: boolean;
  sessionCookieHeader?: string;
  error?: string;
}

export interface SibangkuFetchResult {
  success: boolean;
  needsReauth?: boolean;
  page?: ParsedSibangkuPage;
  error?: string;
}

class SimpleCookieJar {
  private cookies = new Map<string, string>();

  constructor(initialHeader?: string) {
    if (initialHeader) {
      for (const pair of initialHeader.split(";")) {
        const idx = pair.indexOf("=");
        if (idx > 0) {
          const name = pair.slice(0, idx).trim();
          const val = pair.slice(idx + 1).trim();
          if (name) this.cookies.set(name, val);
        }
      }
    }
  }

  ingest(headers: Headers) {
    const rawList: string[] =
      typeof (headers as any).getSetCookie === "function"
        ? (headers as any).getSetCookie()
        : headers.get("set-cookie")
        ? [headers.get("set-cookie")!]
        : [];

    for (const raw of rawList) {
      const parts = raw.split(";");
      const firstPart = parts[0] || "";
      const idx = firstPart.indexOf("=");
      if (idx > 0) {
        const name = firstPart.slice(0, idx).trim();
        const val = firstPart.slice(idx + 1).trim();
        const attrText = parts.slice(1).join(";").toLowerCase();
        const isExpired =
          val === "" ||
          val === '""' ||
          /\bmax-age\s*=\s*0\b/i.test(attrText) ||
          /\bexpires\s*=\s*thu,\s*01[- ]jan[- ]1970\b/i.test(attrText);

        if (isExpired) {
          this.cookies.delete(name);
        } else {
          this.cookies.set(name, val);
        }
      }
    }
  }

  toHeader(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
  }

  has(name: string): boolean {
    return this.cookies.has(name);
  }

  hasMatching(re: RegExp): boolean {
    for (const name of this.cookies.keys()) {
      if (re.test(name)) return true;
    }
    return false;
  }

  names(): string[] {
    return Array.from(this.cookies.keys());
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        ...(init.headers || {}),
      },
    });
  } finally {
    clearTimeout(id);
  }
}

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : _;
    });
}

function getAttr(tag: string, attrName: string): string | null {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  if (!m) return null;
  const raw = m[1] ?? m[2] ?? m[3] ?? "";
  return decodeHtmlEntities(raw);
}

export function extractCasForm(
  html: string,
  fallbackAction: string
): { action: string; hiddenFields: Record<string, string> } | null {
  let formHtml: string | null = null;
  const formMatches = html.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  for (const candidate of formMatches) {
    const openTag = candidate.match(/^<form\b[^>]*>/i)?.[0] || "";
    const id = getAttr(openTag, "id");
    const action = getAttr(openTag, "action") || "";
    if (id === "fm1" || /cas2\/login/i.test(action)) {
      formHtml = candidate;
      break;
    }
  }

  if (!formHtml && formMatches.length > 0) {
    formHtml = formMatches[0] ?? null;
  }
  if (!formHtml) return null;

  const openTag = formHtml.match(/^<form\b[^>]*>/i)?.[0] || "";
  const rawAction = getAttr(openTag, "action");
  let action = fallbackAction;
  if (rawAction) {
    if (/^https?:\/\//i.test(rawAction)) {
      action = rawAction;
    } else if (rawAction.startsWith("/")) {
      action = `${SSO_BASE}${rawAction}`;
    } else {
      action = new URL(rawAction, fallbackAction).toString();
    }
  }

  const hiddenFields: Record<string, string> = {};
  const inputTags = formHtml.match(/<input\b[^>]*>/gi) || [];
  for (const tag of inputTags) {
    const type = (getAttr(tag, "type") || "").toLowerCase();
    const name = getAttr(tag, "name");
    if (!name) continue;
    if (type === "hidden" || name === "lt" || name === "execution" || name === "_eventId") {
      hiddenFields[name] = getAttr(tag, "value") ?? "";
    }
  }

  if (!hiddenFields.execution && !hiddenFields.lt) {
    return null;
  }

  return { action, hiddenFields };
}

export function extractSsoErrorMessage(html: string): string | null {
  const patterns = [
    /<div\b[^>]*\bid=["']status["'][^>]*>([\s\S]*?)<\/div>/i,
    /<div\b[^>]*\bid=["']msg["'][^>]*>([\s\S]*?)<\/div>/i,
    /<div\b[^>]*\bclass=["'][^"']*(?:alert-danger|form-error|errors)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i,
    /<span\b[^>]*\bclass=["'][^"']*label-danger[^"']*["'][^>]*>([\s\S]*?)<\/span>/i,
  ];

  for (const pat of patterns) {
    const m = html.match(pat);
    if (m && m[1]) {
      const cleaned = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      if (cleaned) return cleaned;
    }
  }

  return null;
}

export function normalizeSibangkuUrl(url: string): string {
  const trimmed = url.trim();
  const resolved = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.startsWith("/")
    ? `${SIBANGKU_BASE}${trimmed}`
    : `${SIBANGKU_BASE}/${trimmed}`;

  try {
    const parsed = new URL(resolved);
    if (parsed.hostname === "ujian.cs.ui.ac.id" && parsed.protocol === "http:") {
      parsed.protocol = "https:";
      return parsed.toString();
    }
    return parsed.toString();
  } catch {
    return resolved.replace(/^http:\/\/ujian\.cs\.ui\.ac\.id/i, SIBANGKU_BASE);
  }
}

function isSibangkuTicketUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, SIBANGKU_BASE);
    return parsed.hostname === "ujian.cs.ui.ac.id" && parsed.searchParams.has("ticket");
  } catch {
    return /ujian\.cs\.ui\.ac\.id/i.test(rawUrl) && /[?&]ticket=/.test(rawUrl);
  }
}

export function extractTicketRedirectFromHtml(
  html: string
): { url: string; method?: "GET" | "POST"; ticket?: string } | null {
  // 1. CAS postView auto-submit form targeting SIBANGKU with hidden ticket field
  const formMatches = html.match(/<form\b[\s\S]*?<\/form>/gi) || [];
  for (const formHtml of formMatches) {
    const openTag = formHtml.match(/^<form\b[^>]*>/i)?.[0] || "";
    const action = getAttr(openTag, "action") || "";
    if (/^https?:\/\/ujian\.cs\.ui\.ac\.id\//i.test(action)) {
      const inputTags = formHtml.match(/<input\b[^>]*>/gi) || [];
      for (const tag of inputTags) {
        const name = getAttr(tag, "name");
        const val = getAttr(tag, "value");
        if (name === "ticket" && val) {
          const normalizedAction = normalizeSibangkuUrl(action);
          const sep = normalizedAction.includes("?") ? "&" : "?";
          return {
            url: `${normalizedAction}${sep}ticket=${encodeURIComponent(val)}`,
            method: "POST",
            ticket: val,
          };
        }
      }
    }
  }

  // 2. Explicit SIBANGKU ticket URL anywhere in HTML/scripts
  const urlMatch = html.match(/https?:\/\/ujian\.cs\.ui\.ac\.id\/[^\s"'<>]*[?&]ticket=[^\s"'<>]+/i);
  if (urlMatch) {
    return { url: normalizeSibangkuUrl(decodeHtmlEntities(urlMatch[0])), method: "GET" };
  }

  // 3. Meta refresh pointing to SIBANGKU with ticket
  const metaMatches = html.match(/<meta\b[^>]*http-equiv=["']refresh["'][^>]*>/gi) || [];
  for (const meta of metaMatches) {
    const content = getAttr(meta, "content") || "";
    const uMatch = content.match(/\burl\s*=\s*([^\s;]+)/i);
    if (uMatch && isSibangkuTicketUrl(uMatch[1])) {
      return { url: normalizeSibangkuUrl(uMatch[1]), method: "GET" };
    }
  }

  return null;
}

function isSsoUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl, SSO_BASE).hostname === "sso.ui.ac.id";
  } catch {
    return rawUrl.includes("sso.ui.ac.id");
  }
}

function resolveSsoUrl(rawUrl: string, base: string = SSO_BASE): string {
  try {
    return new URL(rawUrl, base).toString();
  } catch {
    return rawUrl.startsWith("http") ? rawUrl : `${SSO_BASE}${rawUrl}`;
  }
}

async function followSsoForTicket(
  startUrl: string,
  ssoJar: SimpleCookieJar,
  maxHops = 5
): Promise<{ ticketUrl: string | null; lastRes: Response | null; lastBody: string }> {
  let nextUrl = startUrl;
  let lastRes: Response | null = null;
  let lastBody = "";

  for (let hop = 0; hop < maxHops; hop++) {
    if (!isSsoUrl(nextUrl)) break;

    const cookie = ssoJar.toHeader();
    const res = await fetchWithTimeout(nextUrl, {
      method: "GET",
      headers: cookie ? { Cookie: cookie } : {},
    });
    ssoJar.ingest(res.headers);
    lastRes = res;

    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      const resolved = loc.startsWith("/") && !loc.startsWith("//") ? `${SSO_BASE}${loc}` : resolveSsoUrl(loc, nextUrl);
      if (isSibangkuTicketUrl(resolved)) {
        return { ticketUrl: normalizeSibangkuUrl(resolved), lastRes: res, lastBody: "" };
      }
      if (isSsoUrl(resolved)) {
        nextUrl = resolved;
        continue;
      }
      break;
    }

    if (res.ok) {
      lastBody = await res.text().catch(() => "");
      const htmlTicket = extractTicketRedirectFromHtml(lastBody);
      if (htmlTicket) {
        return { ticketUrl: htmlTicket.url, lastRes: res, lastBody };
      }
    }
    break;
  }

  return { ticketUrl: null, lastRes, lastBody };
}

async function attemptSsoLogin(
  username: string,
  password: string,
  initialCasLoginUrl: string,
  sibangkuJar: SimpleCookieJar,
  allowResetRetry: boolean
): Promise<SibangkuAuthResult> {
  const ssoJar = new SimpleCookieJar();

  // Step 1: Fetch CAS login form (following up to 3 redirects on sso.ui.ac.id)
  let currentCasUrl = initialCasLoginUrl;
  let getRes: Response | null = null;
  for (let hop = 0; hop < 4; hop++) {
    const cookie = ssoJar.toHeader();
    const res = await fetchWithTimeout(currentCasUrl, {
      method: "GET",
      headers: cookie ? { Cookie: cookie } : {},
    });
    ssoJar.ingest(res.headers);
    getRes = res;

    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      const resolved = resolveSsoUrl(loc, currentCasUrl);
      if (isSsoUrl(resolved)) {
        currentCasUrl = resolved;
        continue;
      }
    }
    break;
  }

  if (!getRes || !getRes.ok) {
    return {
      success: false,
      error: `SSO UI sedang tidak bisa diakses (HTTP ${getRes?.status ?? "unknown"}).`,
    };
  }

  const html = await getRes.text();
  const casForm = extractCasForm(html, currentCasUrl);
  if (!casForm) {
    return { success: false, error: "Format form login SSO UI berubah atau tidak dapat dibaca." };
  }

  // Step 2: POST credentials with all hidden fields intact
  const formBody = new URLSearchParams();
  for (const [k, v] of Object.entries(casForm.hiddenFields)) {
    formBody.set(k, v);
  }
  formBody.set("username", username.trim());
  formBody.set("password", password);
  if (!formBody.has("_eventId") || !formBody.get("_eventId")) {
    formBody.set("_eventId", "submit");
  }

  const ssoCookie = ssoJar.toHeader();
  const postRes = await fetchWithTimeout(casForm.action, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Origin: SSO_BASE,
      Referer: currentCasUrl,
      ...(ssoCookie ? { Cookie: ssoCookie } : {}),
    },
    body: formBody.toString(),
  });
  ssoJar.ingest(postRes.headers);

  // Step 3: Resolve Service Ticket across all CAS success/redirect/error shapes
  let ticketUrl: string | null = null;
  let postBody = "";
  let diagnosticRes: Response = postRes;

  const postLoc = postRes.headers.get("location");
  if (postRes.status >= 300 && postRes.status < 400 && postLoc) {
    const resolvedLoc = resolveSsoUrl(postLoc, casForm.action);
    if (isSibangkuTicketUrl(resolvedLoc)) {
      ticketUrl = normalizeSibangkuUrl(resolvedLoc);
    } else if (isSsoUrl(resolvedLoc)) {
      if (ssoJar.has("CASTGC")) {
        const followed = await followSsoForTicket(resolvedLoc, ssoJar, 5);
        ticketUrl = followed.ticketUrl;
        if (followed.lastRes) diagnosticRes = followed.lastRes;
        if (followed.lastBody) postBody = followed.lastBody;
      } else if (allowResetRetry) {
        // Spring WebFlow session reset without CASTGC: retry once with fresh ssoJar
        return attemptSsoLogin(username, password, initialCasLoginUrl, sibangkuJar, false);
      }
    }
  } else if (postRes.status >= 200 && postRes.status < 300) {
    postBody = await postRes.text().catch(() => "");
    const htmlTicket = extractTicketRedirectFromHtml(postBody);
    if (htmlTicket) {
      ticketUrl = htmlTicket.url;
    } else if (ssoJar.has("CASTGC")) {
      // User already authenticated (CASTGC issued) but CAS rendered an interstitial/success view
      const followed = await followSsoForTicket(initialCasLoginUrl, ssoJar, 4);
      ticketUrl = followed.ticketUrl;
      if (followed.lastRes) diagnosticRes = followed.lastRes;
      if (followed.lastBody) postBody = followed.lastBody;
    }
  }

  if (!ticketUrl) {
    const errBody = postBody || (await diagnosticRes.text().catch(() => ""));

    if (
      diagnosticRes.status === 403 ||
      diagnosticRes.status === 429 ||
      /akses ditolak|beberapa kali memasukkan password|too many/i.test(errBody)
    ) {
      return {
        success: false,
        error: "SSO UI membatasi sementara percobaan login (Akses Ditolak). Tunggu 1–2 menit lalu coba lagi.",
      };
    }

    const ssoMsg = extractSsoErrorMessage(errBody);
    const locHeader = diagnosticRes.headers.get("location");
    let locationHost: string | null = null;
    let locationPath: string | null = null;
    if (locHeader) {
      try {
        const u = new URL(locHeader, SSO_BASE);
        locationHost = u.hostname;
        locationPath = u.pathname;
      } catch {
        locationPath = locHeader.split("?")[0];
      }
    }
    const title = errBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim() || null;

    console.warn("[SIBANGKU SSO] Auth did not yield ticket", {
      status: diagnosticRes.status,
      locationHost,
      locationPath,
      hasCastgc: ssoJar.has("CASTGC"),
      hasJsessionid: ssoJar.has("JSESSIONID"),
      ssoMsg,
      title,
    });

    if (ssoMsg) {
      if (/password salah|invalid credentials|incorrect|cannot be determined to be authentic/i.test(ssoMsg)) {
        return {
          success: false,
          error: "Username atau password SSO UI salah. Pastikan tanpa @ui.ac.id dan periksa huruf besar/kecil password.",
        };
      }
      return { success: false, error: `SSO UI menolak login: ${ssoMsg}` };
    }

    const diagParts: string[] = [];
    if (locationPath) diagParts.push(`redirect: ${locationPath}`);
    if (ssoJar.has("CASTGC")) diagParts.push("CASTGC terbit tanpa ticket");
    const diagSummary = diagParts.length > 0 ? `, ${diagParts.join("; ")}` : "";

    return {
      success: false,
      error: `Login SSO UI gagal (HTTP ${diagnosticRes.status}${diagSummary}). Coba lagi sebentar atau cek status sso.ui.ac.id.`,
    };
  }

  // Step 4: Follow ticket redirect to SIBANGKU to establish Django sessionid cookie
  let nextUrl = normalizeSibangkuUrl(ticketUrl);
  for (let hop = 0; hop < 8; hop++) {
    let parsedNext: URL;
    try {
      parsedNext = new URL(nextUrl, SIBANGKU_BASE);
    } catch {
      break;
    }
    if (parsedNext.hostname !== "ujian.cs.ui.ac.id") break;

    const sibCookie = sibangkuJar.toHeader();
    const hopRes = await fetchWithTimeout(nextUrl, {
      method: "GET",
      headers: sibCookie ? { Cookie: sibCookie } : {},
    });
    sibangkuJar.ingest(hopRes.headers);

    const nextLoc = hopRes.headers.get("location");
    if (hopRes.status >= 300 && hopRes.status < 400 && nextLoc) {
      const resolvedNext = nextLoc.startsWith("http")
        ? nextLoc
        : nextLoc.startsWith("/")
        ? `${SIBANGKU_BASE}${nextLoc}`
        : new URL(nextLoc, nextUrl).toString();

      if (isSsoUrl(resolvedNext)) {
        console.warn("[SIBANGKU SSO] Service ticket rejected by SIBANGKU", {
          hop,
          status: hopRes.status,
        });
        return { success: false, error: "Tiket SSO UI ditolak oleh SIBANGKU." };
      }

      nextUrl = normalizeSibangkuUrl(resolvedNext);
      continue;
    }
    break;
  }

  const cookieHeader = sibangkuJar.toHeader();
  if (!cookieHeader || (!sibangkuJar.has("sessionid") && !sibangkuJar.hasMatching(/session/i))) {
    console.warn("[SIBANGKU SSO] Missing session cookie after ticket exchange", {
      cookieNames: sibangkuJar.names(),
    });
    return {
      success: false,
      error: "SIBANGKU tidak mengembalikan session login. Coba lagi sebentar.",
    };
  }

  return {
    success: true,
    sessionCookieHeader: cookieHeader,
  };
}

/**
 * Authenticates via SSO UI CAS 2.0 to obtain a SIBANGKU Django session cookie.
 */
export async function loginSibangkuViaSso(username: string, password: string): Promise<SibangkuAuthResult> {
  const sibangkuJar = new SimpleCookieJar();

  try {
    // Step 0: Discover exact CAS login URL from SIBANGKU /auth/login/
    let casLoginUrl = `${SSO_BASE}/cas2/login?service=${encodeURIComponent(SIBANGKU_SERVICE)}`;
    try {
      const initRes = await fetchWithTimeout(SIBANGKU_SERVICE, { method: "GET" });
      sibangkuJar.ingest(initRes.headers);
      const initLoc = initRes.headers.get("location");
      if (initRes.status >= 300 && initRes.status < 400 && initLoc) {
        const resolvedInit = new URL(initLoc, SIBANGKU_SERVICE).toString();
        if (isSsoUrl(resolvedInit)) {
          casLoginUrl = resolvedInit;
        }
      }
    } catch {
      // Fallback to default CAS URL if initial probe hits a transient issue
    }

    return await attemptSsoLogin(username, password, casLoginUrl, sibangkuJar, true);
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { success: false, error: "Koneksi ke SSO UI / SIBANGKU timeout. Coba lagi ya." };
    }
    return { success: false, error: err?.message || "Gagal menghubungi SSO UI / SIBANGKU." };
  }
}

/**
 * Fetches & parses the authenticated user's exam schedule & seat assignments from https://ujian.cs.ui.ac.id/jadwal/.
 */
export async function fetchSibangkuSchedule(sessionCookieHeader: string): Promise<SibangkuFetchResult> {
  try {
    const res = await fetchWithTimeout(`${SIBANGKU_BASE}/jadwal/`, {
      method: "GET",
      headers: {
        Cookie: sessionCookieHeader,
      },
    });

    const location = res.headers.get("location") || "";
    if (res.status === 302 && (location.includes("/auth/login") || location.includes("sso.ui.ac.id"))) {
      return { success: false, needsReauth: true, error: "Sesi SIBANGKU sudah habis. Silakan login ulang." };
    }

    if (!res.ok) {
      return { success: false, error: `SIBANGKU mengembalikan HTTP ${res.status}.` };
    }

    const html = await res.text();
    if (/Silahkan login untuk mendapatkan jadwal ujian/i.test(html)) {
      return { success: false, needsReauth: true, error: "Sesi SIBANGKU sudah habis. Silakan login ulang." };
    }

    const parsed = parseSibangkuJadwalHtml(html);

    // Enrich any exam missing a seat number by checking its linked detail/room page (max 8)
    const needsDetail = parsed.exams.filter((e) => !e.seat && e.detailUrl && e.detailUrl.startsWith(SIBANGKU_BASE));
    if (needsDetail.length > 0) {
      await Promise.allSettled(
        needsDetail.slice(0, 8).map(async (exam) => {
          try {
            const detRes = await fetchWithTimeout(
              exam.detailUrl!,
              {
                method: "GET",
                headers: { Cookie: sessionCookieHeader },
              },
              8000
            );
            if (!detRes.ok) return;
            const detHtml = await detRes.text();
            const info = parseSeatFromDetailHtml(detHtml, parsed.studentNpm);
            if (info.seat) exam.seat = info.seat;
            if (!exam.room && info.room) exam.room = info.room;
            if (!exam.building && info.building) exam.building = info.building;
          } catch {
            // ignore individual detail fetch failure
          }
        })
      );
    }

    return {
      success: true,
      page: parsed,
    };
  } catch (err: any) {
    if (err?.name === "AbortError") {
      return { success: false, error: "Koneksi ke SIBANGKU timeout." };
    }
    return { success: false, error: err?.message || "Gagal mengambil jadwal dari SIBANGKU." };
  }
}
