import crypto from "crypto";
import { stripHtml } from "@/lib/format-date";

export interface ParsedSibangkuExam {
  sourceRef: string;
  courseName: string;
  examType: string;
  dateLabel: string | null;
  timeLabel: string | null;
  startAt: Date | null;
  endAt: Date | null;
  room: string | null;
  building: string | null;
  seat: string | null;
  seatMapUrl: string | null;
  detailUrl: string | null;
}

export interface ParsedSibangkuPage {
  studentName: string | null;
  studentNpm: string | null;
  exams: ParsedSibangkuExam[];
  emptyNotice: string | null;
  detectedHeaders: string[];
}

const SIBANGKU_ORIGIN = "https://ujian.cs.ui.ac.id";

const MONTHS_ID: Record<string, number> = {
  januari: 1, january: 1, jan: 1,
  februari: 2, february: 2, feb: 2,
  maret: 3, march: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, june: 6, jun: 6,
  juli: 7, july: 7, jul: 7,
  agustus: 8, august: 8, agu: 8, agt: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11,
  desember: 12, december: 12, des: 12, dec: 12,
};

function cleanCell(html: string): string {
  return stripHtml(html).replace(/\s+/g, " ").trim();
}

function resolveSibangkuUrl(href: string | null | undefined): string | null {
  if (!href) return null;
  const decoded = href
    .replace(/&amp;/gi, "&")
    .trim()
    .replace(/\s+/g, "%20");
  if (!decoded || decoded.startsWith("#") || decoded.startsWith("javascript:")) return null;
  if (/^https?:\/\//i.test(decoded)) return decoded;
  if (decoded.startsWith("/")) return `${SIBANGKU_ORIGIN}${decoded}`;
  return `${SIBANGKU_ORIGIN}/${decoded}`;
}

function extractFirstHref(html: string, preferredPattern?: RegExp): string | null {
  const matches = Array.from(html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>/gi)).map((m) => m[1]);
  if (matches.length === 0) return null;
  if (preferredPattern) {
    const preferred = matches.find((h) => preferredPattern.test(h));
    if (preferred) return resolveSibangkuUrl(preferred);
  }
  return resolveSibangkuUrl(matches[0]);
}

/**
 * Parses Indonesian / ISO exam date + time strings (WIB / UTC+7) into startAt & endAt Date objects.
 */
export function parseExamDateTime(
  dateStr: string | null,
  timeStr: string | null
): { startAt: Date | null; endAt: Date | null } {
  const combined = `${dateStr || ""} ${timeStr || ""}`.trim();
  if (!combined) return { startAt: null, endAt: null };

  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  // 1. ISO: 2026-12-14
  const isoMatch = combined.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (isoMatch) {
    year = parseInt(isoMatch[1], 10);
    month = parseInt(isoMatch[2], 10);
    day = parseInt(isoMatch[3], 10);
  }

  // 2. Named month: "14 Desember 2026", "Senin, 14 Des 2026", or "Jumat, 11-Dec-26"
  if (!year) {
    const namedMatch = combined.match(/\b(\d{1,2})[\s\-/]+([A-Za-z]+)\.?[\s\-/]+(\d{2,4})\b/);
    if (namedMatch) {
      const m = MONTHS_ID[namedMatch[2].toLowerCase()];
      if (m) {
        day = parseInt(namedMatch[1], 10);
        month = m;
        const rawYear = parseInt(namedMatch[3], 10);
        year = rawYear < 100 ? 2000 + rawYear : rawYear;
      }
    }
  }

  // 3. Slash/Dash DD/MM/YYYY, DD-MM-YYYY, or DD/MM/YY
  if (!year) {
    const dmyMatch = combined.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
    if (dmyMatch) {
      day = parseInt(dmyMatch[1], 10);
      month = parseInt(dmyMatch[2], 10);
      const rawYear = parseInt(dmyMatch[3], 10);
      year = rawYear < 100 ? 2000 + rawYear : rawYear;
    }
  }

  if (!year || !month || !day || month < 1 || month > 12 || day < 1 || day > 31) {
    return { startAt: null, endAt: null };
  }

  // Extract time range: "08:00 - 10:00", "08.00 - 10.00", "13:30 s/d 15:30"
  const timeMatches = Array.from(combined.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/g));
  let startH = 8;
  let startM = 0;
  let endH: number | null = null;
  let endM: number | null = null;

  if (timeMatches.length >= 1) {
    startH = parseInt(timeMatches[0][1], 10);
    startM = parseInt(timeMatches[0][2], 10);
  }
  if (timeMatches.length >= 2) {
    endH = parseInt(timeMatches[1][1], 10);
    endM = parseInt(timeMatches[1][2], 10);
  }

  // Build UTC+7 (WIB) instant cleanly
  const pad = (n: number) => String(n).padStart(2, "0");
  const startIso = `${year}-${pad(month)}-${pad(day)}T${pad(startH)}:${pad(startM)}:00+07:00`;
  const startAt = new Date(startIso);
  if (isNaN(startAt.getTime())) return { startAt: null, endAt: null };

  let endAt: Date | null = null;
  if (endH !== null && endM !== null) {
    const endIso = `${year}-${pad(month)}-${pad(day)}T${pad(endH)}:${pad(endM)}:00+07:00`;
    const parsedEnd = new Date(endIso);
    if (!isNaN(parsedEnd.getTime())) endAt = parsedEnd;
  } else {
    endAt = new Date(startAt.getTime() + 2 * 60 * 60 * 1000);
  }

  return { startAt, endAt };
}

function detectExamType(rawType: string | null, courseName: string): string {
  const combined = `${rawType || ""} ${courseName}`.toUpperCase();
  if (/\bUTS\b|TENGAH\s+SEMESTER/.test(combined)) return "UTS";
  if (/\bUAS\b|AKHIR\s+SEMESTER/.test(combined)) return "UAS";
  if (/\bKUIS\b|\bQUIZ\b/.test(combined)) return "Kuis";
  if (rawType && rawType.trim().length > 0 && rawType.trim().length <= 24) return rawType.trim();
  return "Ujian";
}

function buildSourceRef(courseName: string, dateLabel: string | null, timeLabel: string | null, room: string | null): string {
  const key = `${courseName.toLowerCase().trim()}|${(dateLabel || "").toLowerCase().trim()}|${(timeLabel || "").toLowerCase().trim()}|${(room || "").toLowerCase().trim()}`;
  const hash = crypto.createHash("sha256").update(key).digest("hex").slice(0, 16);
  return `sibangku:${hash}`;
}

/**
 * Extracts inner HTML for all `<div class="... className ...">` elements using balanced tag depth.
 */
function extractDivBlocksByClass(html: string, className: string): string[] {
  const blocks: string[] = [];
  const openRe = new RegExp(`<div\\b[^>]*\\bclass=["'][^"']*\\b${className}\\b[^"']*["'][^>]*>`, "gi");
  const divTokenRe = /<div\b[^>]*>|<\/div>/gi;

  let m: RegExpExecArray | null;
  while ((m = openRe.exec(html)) !== null) {
    const innerStart = m.index + m[0].length;
    divTokenRe.lastIndex = innerStart;
    let depth = 1;
    let innerEnd = -1;

    let tok: RegExpExecArray | null;
    while ((tok = divTokenRe.exec(html)) !== null) {
      if (tok[0].toLowerCase().startsWith("</div")) {
        depth--;
        if (depth === 0) {
          innerEnd = tok.index;
          break;
        }
      } else {
        depth++;
      }
    }

    if (innerEnd !== -1) {
      blocks.push(html.slice(innerStart, innerEnd));
      openRe.lastIndex = innerEnd + 6;
    }
  }

  return blocks;
}

function splitRoomAndBuilding(rawRoom: string): { room: string | null; building: string | null } {
  const cleaned = rawRoom.replace(/\s+/g, " ").trim();
  if (!cleaned) return { room: null, building: null };

  const bldgMatch = cleaned.match(/^(.+?)\s+[–-]\s+(Gedung\b.+)$/i);
  if (bldgMatch) {
    return { room: bldgMatch[1].trim(), building: bldgMatch[2].trim() };
  }

  const lastSepIdx = cleaned.lastIndexOf(" - ");
  if (lastSepIdx > 0) {
    const left = cleaned.slice(0, lastSepIdx).trim();
    const right = cleaned.slice(lastSepIdx + 3).trim();
    if (left && right) {
      return { room: left, building: right };
    }
  }

  return { room: cleaned, building: null };
}

/**
 * Parses the authenticated HTML of https://ujian.cs.ui.ac.id/jadwal/ (or similar SIBANGKU views).
 * Supports DataTables / Bootstrap tables with arbitrary column ordering AND card fallback.
 */
export function parseSibangkuJadwalHtml(html: string): ParsedSibangkuPage {
  let studentName: string | null = null;
  let studentNpm: string | null = null;
  const detectedHeaders: string[] = [];

  // Try to detect student NPM (10-digit UI NPM) & Name ("Muhammad Raya Anugerah | <strong>2606888130 </strong>")
  const pipeNameMatch = html.match(/([^<>|\n]{3,70})\s*\|\s*(?:<[^>]*>\s*)*((?:1[89]|2[0-9])\d{8})\b/);
  if (pipeNameMatch) {
    const candName = cleanCell(pipeNameMatch[1]);
    if (candName) studentName = candName;
    studentNpm = pipeNameMatch[2];
  } else {
    const npmMatch = html.match(/\b(1[89]|2[0-9])\d{8}\b/);
    if (npmMatch) studentNpm = npmMatch[0];

    const greetingMatch = html.match(/(?:Halo|Welcome|Selamat\s+datang|Nama)\s*[:,]?\s*<[^>]*>([^<]{3,60})<\//i);
    if (greetingMatch) {
      studentName = cleanCell(greetingMatch[1]);
    }
  }

  // Check for explicit empty state messages
  const plainFull = cleanCell(html);
  let emptyNotice: string | null = null;
  if (/belum\s+ada\s+jadwal|tidak\s+ada\s+jadwal|no\s+data\s+available|jadwal\s+ujian\s+belum\s+tersedia/i.test(plainFull)) {
    emptyNotice = "Belum ada jadwal ujian yang dirilis di SIBANGKU untuk akun kamu saat ini.";
  }

  const exams: ParsedSibangkuExam[] = [];

  // 1. Parse all <table> blocks
  const tableMatches = Array.from(html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi));

  for (const tm of tableMatches) {
    const tableHtml = tm[1];
    const headerRowMatch =
      tableHtml.match(/<thead[^>]*>[\s\S]*?<tr[^>]*>([\s\S]*?)<\/tr>/i) ||
      tableHtml.match(/<tr[^>]*>([\s\S]*?<th[\s\S]*?)<\/tr>/i);

    const headers: string[] = [];
    if (headerRowMatch) {
      const ths = Array.from(headerRowMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi));
      for (const th of ths) {
        const text = cleanCell(th[1]);
        headers.push(text.toLowerCase());
        if (text) detectedHeaders.push(text);
      }
    }

    const findCol = (re: RegExp) => headers.findIndex((h) => re.test(h));
    const colCourse = findCol(/mata\s*kuliah|matkul|course|ujian|nama\s*mk|kelas/);
    const colType = findCol(/jenis|tipe|kategori|type/);
    const colDate = findCol(/tanggal|hari|date/);
    const colTime = findCol(/jam|waktu|sesi|pukul|mulai|time/);
    const colRoom = findCol(/ruang|ruangan|room|lokasi/);
    const colBuilding = findCol(/gedung|building|lantai/);
    const colSeat = findCol(/bangku|kursi|seat|nomor\s*kursi|no\.?\s*bangku|no\.?\s*kursi/);
    const colAction = findCol(/aksi|peta|denah|detail|action|map/);

    const tbodyMatch = tableHtml.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
    const rowsSource = tbodyMatch ? tbodyMatch[1] : tableHtml;
    const rowMatches = Array.from(rowsSource.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi));

    for (const rm of rowMatches) {
      const rowHtml = rm[1];
      if (/<th\b/i.test(rowHtml) && !/<td\b/i.test(rowHtml)) continue;

      const tdMatches = Array.from(rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi));
      if (tdMatches.length < 2) continue;

      const cellsRaw = tdMatches.map((m) => m[1]);
      const cellsText = cellsRaw.map((c) => cleanCell(c));

      if (cellsText.length === 1 || /no\s+data|tidak\s+ada|belum\s+ada/i.test(cellsText.join(" "))) {
        continue;
      }

      if (colCourse === -1 && colDate === -1 && colSeat === -1) {
        continue;
      }

      const getVal = (idx: number) => (idx >= 0 && idx < cellsText.length ? cellsText[idx] || null : null);

      const courseName =
        getVal(colCourse) ||
        cellsText.find((t) => t.length >= 4 && !/^\d+$/.test(t)) ||
        "";
      if (!courseName) continue;

      const rawType = getVal(colType);
      const dateLabel = getVal(colDate);
      const timeLabel = getVal(colTime);
      let room = getVal(colRoom);
      const building = getVal(colBuilding);
      let seat = getVal(colSeat);

      // Handle combined cell like "A3.53 (Kursi 14)" or "2401 / B-12"
      if (room && !seat) {
        const seatInRoom = room.match(/(?:kursi|bangku|seat|no\.?)\s*[:#-]?\s*([A-Z0-9-]+)/i);
        if (seatInRoom) {
          seat = seatInRoom[1];
          room = room.replace(seatInRoom[0], "").replace(/[()\/-]+\s*$/, "").replace(/^\s*[()\/-]+/, "").trim();
        }
      }

      const rowHrefMap = extractFirstHref(rowHtml, /\/ruangan\/|peta|map/i);
      const rowHrefDetail = extractFirstHref(
        colAction >= 0 && cellsRaw[colAction] ? cellsRaw[colAction] : rowHtml,
        /\/jadwal\/|\/bangku\/|\/kursi\/|\/ujian\/|\/ruangan\//i
      );

      const seatMapUrl =
        rowHrefMap ||
        (room && /^[A-Za-z0-9._-]+$/.test(room.trim())
          ? `${SIBANGKU_ORIGIN}/ruangan/ruang/${encodeURIComponent(room.trim())}/`
          : rowHrefDetail);

      const { startAt, endAt } = parseExamDateTime(dateLabel, timeLabel);
      const examType = detectExamType(rawType, courseName);

      exams.push({
        sourceRef: buildSourceRef(courseName, dateLabel, timeLabel, room),
        courseName,
        examType,
        dateLabel,
        timeLabel,
        startAt,
        endAt,
        room,
        building,
        seat,
        seatMapUrl,
        detailUrl: rowHrefDetail,
      });
    }
  }

  // 2. Card-based layout (live SIBANGKU /jadwal/ uses Bootstrap .card with .card-header & .card-body)
  if (exams.length === 0) {
    const cardBlocks = extractDivBlocksByClass(html, "card");
    for (const cardHtml of cardBlocks) {
      const headerHtml = extractDivBlocksByClass(cardHtml, "card-header")[0] ?? "";
      const bodyHtml = extractDivBlocksByClass(cardHtml, "card-body")[0] ?? cardHtml;

      const titleMatch =
        cardHtml.match(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i) ||
        cardHtml.match(/class=["'][^"']*card-title[^"']*["'][^>]*>([\s\S]*?)<\//i);
      const courseName =
        (headerHtml ? cleanCell(headerHtml) : "") ||
        (titleMatch ? cleanCell(titleMatch[1]) : "");
      if (!courseName || courseName.length < 2) continue;

      const lines = bodyHtml
        .split(/<\/(?:div|p|li|tr|h[1-6])>|<br\s*\/?>|<hr\s*\/?>/gi)
        .map((chunk) => cleanCell(chunk))
        .filter(Boolean);

      let seat: string | null = null;
      let room: string | null = null;
      let building: string | null = null;
      let dateLabel: string | null = null;
      let timeLabel: string | null = null;

      for (const line of lines) {
        const seatM = line.match(/^(?:Nomor\s+Bangku|No\.?\s*Bangku|No\.?\s*Kursi|Kursi|Bangku|Seat)\s*[:#\-]\s*(.+)$/i);
        if (seatM && !seat) {
          const val = seatM[1].trim();
          if (val && val !== "-") seat = val;
          continue;
        }

        const roomM = line.match(/^(?:Ruang(?:an)?|Room|Lokasi)\s*[:\-]\s*(.+)$/i);
        if (roomM && !room) {
          const split = splitRoomAndBuilding(roomM[1]);
          room = split.room;
          if (split.building && !building) building = split.building;
          continue;
        }

        const bldgM = line.match(/^Gedung\s*[:\-]\s*(.+)$/i);
        if (bldgM && !building) {
          building = bldgM[1].trim() || null;
          continue;
        }

        const dateM = line.match(/^(?:Hari\s*\/\s*Tanggal|Tanggal|Hari|Date)\s*[:\-]\s*(.+)$/i);
        if (dateM && !dateLabel) {
          dateLabel = dateM[1].trim() || null;
          continue;
        }

        const timeM = line.match(/^(?:Waktu|Jam|Pukul|Sesi|Time)\s*[:\-]\s*(.+)$/i);
        if (timeM && !timeLabel) {
          timeLabel = timeM[1].trim() || null;
          continue;
        }
      }

      if (!timeLabel) {
        const combinedText = lines.join(" ");
        const tm = combinedText.match(/\b([01]?\d|2[0-3])[:.][0-5]\d\s*(?:-|–|s\/d)\s*([01]?\d|2[0-3])[:.][0-5]\d\b/i);
        if (tm) timeLabel = tm[0].trim();
      }

      if (!room && !seat && !dateLabel && !timeLabel) {
        continue;
      }

      const { startAt, endAt } = parseExamDateTime(dateLabel, timeLabel);
      const seatMapUrl =
        extractFirstHref(cardHtml, /\/ruangan\/|peta|map/i) ||
        (room ? `${SIBANGKU_ORIGIN}/ruangan/ruang/${encodeURIComponent(room)}/` : null);
      const detailUrl = extractFirstHref(cardHtml, /\/jadwal\/|\/bangku\/|\/ruangan\//i);

      exams.push({
        sourceRef: buildSourceRef(courseName, dateLabel, timeLabel, room),
        courseName,
        examType: detectExamType(null, courseName),
        dateLabel,
        timeLabel,
        startAt,
        endAt,
        room,
        building,
        seat,
        seatMapUrl,
        detailUrl,
      });
    }

    if (exams.length > 0 && detectedHeaders.length === 0) {
      detectedHeaders.push("card-layout");
    }
  }

  return {
    studentName,
    studentNpm,
    exams,
    emptyNotice: exams.length === 0 ? emptyNotice : null,
    detectedHeaders,
  };
}

/**
 * Extracts a seat number from a SIBANGKU detail/room page if the main table omitted it.
 */
export function parseSeatFromDetailHtml(
  html: string,
  studentNpm?: string | null
): { seat: string | null; room: string | null; building: string | null } {
  const plain = cleanCell(html);

  let seat: string | null = null;
  let room: string | null = null;
  let building: string | null = null;

  const seatMatch = plain.match(
    /(?:Nomor\s+Bangku|No\.?\s*Bangku|No\.?\s*Kursi|Kursi\s+Anda|Bangku\s+Anda|Seat)\s*[:#\-]?\s*([A-Za-z0-9-]{1,12})/i
  );
  if (seatMatch) seat = seatMatch[1].trim();

  if (!seat && studentNpm) {
    // Strip tags but preserve attribute text in case seat is in title/data-seat, and search plain text near NPM
    const escapedNpm = studentNpm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const nearNpm = new RegExp(
      `([A-Z]-?\\d{1,3}|\\d{1,3})\\s*${escapedNpm}|${escapedNpm}\\s*([A-Z]-?\\d{1,3}|\\d{1,3})`,
      "i"
    );
    const mPlain = plain.match(nearNpm);
    if (mPlain) {
      seat = (mPlain[1] || mPlain[2] || "").trim() || null;
    } else {
      const mRaw = html.match(
        new RegExp(`([A-Z]-?\\d{1,3}|\\d{1,3})[\\s\\S]{0,60}${escapedNpm}|${escapedNpm}[\\s\\S]{0,60}([A-Z]-?\\d{1,3}|\\d{1,3})`, "i")
      );
      if (mRaw) seat = (mRaw[1] || mRaw[2] || "").trim() || null;
    }
  }

  const roomMatch = plain.match(/(?:Ruang(?:an)?)\s*[:\-]\s*([A-Za-z0-9.\-]{2,20})/i);
  if (roomMatch) room = roomMatch[1].trim();

  const bldgMatch = plain.match(/(Gedung\s+(?:Baru|Lama|[A-Z0-9]+))/i);
  if (bldgMatch) building = bldgMatch[1].trim();

  return { seat, room, building };
}
