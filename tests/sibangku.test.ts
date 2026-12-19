import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "crypto";
import { eq } from "drizzle-orm";

const { sendPushMock } = vi.hoisted(() => ({
  sendPushMock: vi.fn(async () => ({ sent: 1, failed: 0, expiredRemoved: 0 })),
}));

vi.mock("@/lib/push/webpush", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/push/webpush")>();
  return {
    ...actual,
    sendPushToUser: sendPushMock,
  };
});

import {
  parseExamDateTime,
  parseSibangkuJadwalHtml,
  parseSeatFromDetailHtml,
} from "@/lib/sibangku/parser";
import { loginSibangkuViaSso } from "@/lib/sibangku/client";
import { buildCalendar } from "@/lib/calendar/ics";
import { getDb } from "@/lib/db";
import { users, exams, tasks } from "@/lib/db/schema";
import { checkAndSendExamNotifications, checkAndSendTaskNotifications } from "@/lib/push/notify-tasks";

describe("SIBANGKU Date & HTML Parser", () => {
  it("parses Indonesian named dates and time ranges in WIB (+07:00)", () => {
    const { startAt, endAt } = parseExamDateTime("Senin, 14 Desember 2026", "08:00 - 10:30 WIB");
    expect(startAt?.toISOString()).toBe("2026-12-14T01:00:00.000Z");
    expect(endAt?.toISOString()).toBe("2026-12-14T03:30:00.000Z");

    const iso = parseExamDateTime("2026-12-15", "13.30 - 15.30");
    expect(iso.startAt?.toISOString()).toBe("2026-12-15T06:30:00.000Z");
    expect(iso.endAt?.toISOString()).toBe("2026-12-15T08:30:00.000Z");
  });

  it("parses standard SIBANGKU DataTables exam schedule HTML with room map link", () => {
    const html = `
      <div>Selamat datang, <strong>Budi Santoso</strong> (2406123456)</div>
      <table id="table_jadwal" class="mu-table stripe">
        <thead>
          <tr>
            <th>No</th>
            <th>Mata Kuliah</th>
            <th>Jenis</th>
            <th>Tanggal</th>
            <th>Jam</th>
            <th>Ruangan</th>
            <th>Gedung</th>
            <th>Nomor Bangku</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>1</td>
            <td>Dasar-Dasar Pemrograman 1</td>
            <td>UAS</td>
            <td>Senin, 14 Desember 2026</td>
            <td>08:00 - 10:00</td>
            <td>A3.53</td>
            <td>Gedung Baru</td>
            <td>B-14</td>
            <td><a href="/ruangan/ruang/A3.53/">Lihat Peta</a></td>
          </tr>
          <tr>
            <td>2</td>
            <td>Kalkulus 1</td>
            <td>UAS</td>
            <td>16/12/2026</td>
            <td>13:00 - 15:00</td>
            <td>2401 (Kursi C-08)</td>
            <td>Gedung Lama</td>
            <td></td>
            <td><a href="/jadwal/detail/99/">Detail</a></td>
          </tr>
        </tbody>
      </table>
    `;

    const parsed = parseSibangkuJadwalHtml(html);
    expect(parsed.studentName).toBe("Budi Santoso");
    expect(parsed.studentNpm).toBe("2406123456");
    expect(parsed.exams).toHaveLength(2);

    expect(parsed.exams[0]).toMatchObject({
      courseName: "Dasar-Dasar Pemrograman 1",
      examType: "UAS",
      room: "A3.53",
      building: "Gedung Baru",
      seat: "B-14",
      seatMapUrl: "https://ujian.cs.ui.ac.id/ruangan/ruang/A3.53/",
    });
    expect(parsed.exams[0].startAt?.toISOString()).toBe("2026-12-14T01:00:00.000Z");

    expect(parsed.exams[1]).toMatchObject({
      courseName: "Kalkulus 1",
      room: "2401",
      seat: "C-08",
      detailUrl: "https://ujian.cs.ui.ac.id/jadwal/detail/99/",
    });
  });

  it("extracts seat numbers from detail HTML by label or student NPM", () => {
    const byLabel = parseSeatFromDetailHtml("<div>Ruangan: A7.15 | Nomor Bangku: D-21 | Gedung Baru</div>");
    expect(byLabel).toEqual({ seat: "D-21", room: "A7.15", building: "Gedung Baru" });

    const byNpm = parseSeatFromDetailHtml('<td title="Kursi E-05">E-05<br/>2406123456</td>', "2406123456");
    expect(byNpm.seat).toBe("E-05");
  });

  it("handles empty SIBANGKU schedule gracefully", () => {
    const parsed = parseSibangkuJadwalHtml("<div class='alert'>Belum ada jadwal ujian untuk semester ini.</div>");
    expect(parsed.exams).toEqual([]);
    expect(parsed.emptyNotice).toBeTruthy();
  });

  it("emits LOCATION and exact exam window in ICS calendar when exactStartAt is set", () => {
    const ics = buildCalendar(
      [
        {
          uid: "exam-1@scele-priority",
          title: "[UAS] DDP 1",
          description: "Ujian: UAS DDP 1",
          date: "2026-12-14",
          exactStartAt: new Date("2026-12-14T01:00:00.000Z"),
          exactDueAt: new Date("2026-12-14T03:00:00.000Z"),
          location: "Ruang A3.53 · Kursi B-14",
          url: "https://ujian.cs.ui.ac.id/ruangan/ruang/A3.53/",
        },
      ],
      new Date("2026-11-30T00:00:00Z"),
      "SCELE Deadlines",
      { mode: "exact" }
    );

    expect(ics).toContain("DTSTART:20261214T010000Z\r\n");
    expect(ics).toContain("DTEND:20261214T030000Z\r\n");
    expect(ics).toContain("LOCATION:Ruang A3.53 · Kursi B-14\r\n");
    expect(ics).toContain("URL:https://ujian.cs.ui.ac.id/ruangan/ruang/A3.53/\r\n");
  });

  it("parses 2-digit hyphenated English/ID dates like 'Jumat, 11-Dec-26'", () => {
    const { startAt, endAt } = parseExamDateTime("Jumat, 11-Dec-26", "08.30 - 11.00");
    expect(startAt?.toISOString()).toBe("2026-12-11T01:30:00.000Z");
    expect(endAt?.toISOString()).toBe("2026-12-11T04:00:00.000Z");
  });

  it("parses live SIBANGKU Bootstrap .card schedule DOM cleanly", () => {
    const html = `
      <div class="pt-4">
        <div class="p-1">
          <div class="text-center">
            <div class="h3 mb-3">Mahasiswa Contoh | <strong>2606123456 </strong></div>
          </div>
          <hr/>
          <h5 class="text-center">Jangan lupa untuk screenshot jadwal kamu :)</h5>
        </div>
        <div class="jumbotron">
          <div class="container">
            <div class="row">
              <div class="col-md-4">
                <div class="card mb-4">
                  <div class="card-header text-left"><strong>DDP 1 C</strong></div>
                  <div class="card-body text-left">
                    <div>Nomor Bangku : <strong>29</strong></div>
                    <div>Ruangan : <strong>Lab A103 - Gedung Baru</strong></div>
                    <div>Hari/Tanggal : <strong>Jumat, 11-Dec-26</strong></div>
                    <div>Waktu : <strong>08.30 - 11.00</strong></div>
                    <hr>
                    <div class="d-flex justify-content-end">
                      <a class='btn btn-primary fw-semibold' href="/ruangan/ruang/Lab%20A103/?no_bangku=29&nama_kelas=DDP 1 C">Lihat Peta</a>
                    </div>
                  </div>
                </div>
              </div>
              <div class="col-md-4">
                <div class="card mb-4">
                  <div class="card-header text-left"><strong>Islam-Fasilkom H</strong></div>
                  <div class="card-body text-left">
                    <div>Nomor Bangku : <strong>35</strong></div>
                    <div>Ruangan : <strong>A2.54 - Gedung Baru</strong></div>
                    <div>Hari/Tanggal : <strong>Senin, 14-Dec-26</strong></div>
                    <div>Waktu : <strong>09.00 - 11.30</strong></div>
                    <hr>
                    <div class="d-flex justify-content-end">
                      <a class='btn btn-primary fw-semibold' href="/ruangan/ruang/A2.54/?no_bangku=35&nama_kelas=Islam-Fasilkom H">Lihat Peta</a>
                    </div>
                  </div>
                </div>
              </div>
              <div class="col-md-4">
                <div class="card mb-4">
                  <div class="card-header text-left"><strong>PSD B</strong></div>
                  <div class="card-body text-left">
                    <div>Nomor Bangku : <strong>24</strong></div>
                    <div>Ruangan : <strong>Lab 1101-1103 - Gedung Lama</strong></div>
                    <div>Hari/Tanggal : <strong>Rabu, 16-Dec-26</strong></div>
                    <div>Waktu : <strong>09.00 - 11.30</strong></div>
                    <hr>
                    <div class="d-flex justify-content-end">
                      <a class='btn btn-primary fw-semibold' href="/ruangan/ruang/Lab%201101-1103/?no_bangku=24&nama_kelas=PSD B">Lihat Peta</a>
                    </div>
                  </div>
                </div>
              </div>
              <div class="col-md-4">
                <div class="card mb-4">
                  <div class="card-header text-left"><strong>MatDis 1-B</strong></div>
                  <div class="card-body text-left">
                    <div>Nomor Bangku : <strong>20</strong></div>
                    <div>Ruangan : <strong>A6.08 - Gedung Baru</strong></div>
                    <div>Hari/Tanggal : <strong>Kamis, 17-Dec-26</strong></div>
                    <div>Waktu : <strong>09.00 - 11.30</strong></div>
                    <hr>
                    <div class="d-flex justify-content-end">
                      <a class='btn btn-primary fw-semibold' href="/ruangan/ruang/A6.08/?no_bangku=20&nama_kelas=MatDis 1-B">Lihat Peta</a>
                    </div>
                  </div>
                </div>
              </div>
              <div class="col-md-4">
                <div class="card mb-4">
                  <div class="card-header text-left"><strong>Kalkulus 1 A</strong></div>
                  <div class="card-body text-left">
                    <div>Nomor Bangku : <strong>27</strong></div>
                    <div>Ruangan : <strong>A1.10 - Gedung Baru</strong></div>
                    <div>Hari/Tanggal : <strong>Jumat, 18-Dec-26</strong></div>
                    <div>Waktu : <strong>08.30 - 11.00</strong></div>
                    <hr>
                    <div class="d-flex justify-content-end">
                      <a class='btn btn-primary fw-semibold' href="/ruangan/ruang/A1.10/?no_bangku=27&nama_kelas=Kalkulus 1 A">Lihat Peta</a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    const parsed = parseSibangkuJadwalHtml(html);
    expect(parsed.studentName).toBe("Mahasiswa Contoh");
    expect(parsed.studentNpm).toBe("2606123456");
    expect(parsed.detectedHeaders).toContain("card-layout");
    expect(parsed.exams).toHaveLength(5);

    expect(parsed.exams[0]).toMatchObject({
      courseName: "DDP 1 C",
      room: "Lab A103",
      building: "Gedung Baru",
      seat: "29",
      dateLabel: "Jumat, 11-Dec-26",
      timeLabel: "08.30 - 11.00",
      seatMapUrl: "https://ujian.cs.ui.ac.id/ruangan/ruang/Lab%20A103/?no_bangku=29&nama_kelas=DDP%201%20C",
    });
    expect(parsed.exams[0].startAt?.toISOString()).toBe("2026-12-11T01:30:00.000Z");
    expect(parsed.exams[0].endAt?.toISOString()).toBe("2026-12-11T04:00:00.000Z");

    expect(parsed.exams[2]).toMatchObject({
      courseName: "PSD B",
      room: "Lab 1101-1103",
      building: "Gedung Lama",
      seat: "24",
    });
    expect(parsed.exams[2].startAt?.toISOString()).toBe("2026-12-16T02:00:00.000Z");
  });
});

function mockResponse(
  body: string | null,
  status: number,
  extraHeaders: Record<string, string> = {},
  setCookies: string[] = []
): Response {
  const headers = new Headers(extraHeaders);
  for (const c of setCookies) {
    headers.append("set-cookie", c);
  }
  return new Response(body, { status, headers });
}

const SAMPLE_CAS_LOGIN_HTML = `
<!DOCTYPE html>
<html><body>
  <form id="fm1" class="login" action="/cas2/login;jsessionid=ABC123?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F" method="post">
    <input id="username" name="username" type="text" value="" />
    <input id="password" name="password" type="password" value="" />
    <input value="LT-100-token" name="lt" type="hidden" />
    <input type="hidden" name="execution" value="e1s1" />
    <input type="hidden" name="_eventId" value="submit" />
  </form>
</body></html>
`;

describe("SIBANGKU SSO CAS 2.0 Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("completes standard CAS login flow and obtains SIBANGKU sessionid", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (url.startsWith("https://sso.ui.ac.id/cas2/login") && !url.includes("jsessionid")) {
        return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, [
          "JSESSIONID=ABC123; Path=/cas2/; Secure; HttpOnly",
        ]);
      }
      if (url.includes("cas2/login;jsessionid=ABC123")) {
        return mockResponse(
          null,
          302,
          { location: "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-1" },
          ["CASTGC=TGT-1; Path=/cas2/; Secure; HttpOnly"]
        );
      }
      if (url === "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-1") {
        return mockResponse(
          null,
          302,
          { location: "/jadwal/" },
          ["sessionid=django_sess_1; Path=/; HttpOnly", "csrftoken=csrf_1; Path=/"]
        );
      }
      if (url === "https://ujian.cs.ui.ac.id/jadwal/") {
        return mockResponse("<html><body>Jadwal</body></html>", 200);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(fetchSpy).toHaveBeenCalled();
    expect(res.success).toBe(true);
    expect(res.sessionCookieHeader).toContain("sessionid=django_sess_1");
  });

  it("handles 200 OK CASTGC interstitial/warning page by following up for a service ticket", async () => {
    let ssoGetCount = 0;
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      const cookieHeader = (init?.headers as Record<string, string>)?.Cookie || "";

      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (url.startsWith("https://sso.ui.ac.id/cas2/login") && (!init?.method || init.method === "GET")) {
        ssoGetCount++;
        if (ssoGetCount === 1) {
          return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, [
            "JSESSIONID=ABC123; Path=/cas2/; Secure; HttpOnly",
          ]);
        }
        expect(cookieHeader).toContain("CASTGC=TGT-2");
        return mockResponse(null, 302, {
          location: "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-2",
        });
      }
      if (init?.method === "POST" && url.includes("sso.ui.ac.id")) {
        return mockResponse("<html><body><h2>Login Berhasil</h2></body></html>", 200, {}, [
          "CASTGC=TGT-2; Path=/cas2/; Secure; HttpOnly",
        ]);
      }
      if (url === "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-2") {
        return mockResponse(null, 302, { location: "/jadwal/" }, ["sessionid=django_sess_2; Path=/"]);
      }
      return mockResponse("<html></html>", 200);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(res.success).toBe(true);
    expect(res.sessionCookieHeader).toContain("sessionid=django_sess_2");
  });

  it("follows multi-hop 302 redirects on sso.ui.ac.id when CASTGC is present", async () => {
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (url.includes("/cas2/login") && (!init?.method || init.method === "GET")) {
        return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, [
          "JSESSIONID=ABC123; Path=/cas2/",
        ]);
      }
      if (init?.method === "POST") {
        return mockResponse(null, 302, { location: "/cas2/consent?execution=e1s2" }, [
          "CASTGC=TGT-3; Path=/cas2/",
        ]);
      }
      if (url === "https://sso.ui.ac.id/cas2/consent?execution=e1s2") {
        return mockResponse(null, 302, {
          location: "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-3",
        });
      }
      if (url === "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-3") {
        return mockResponse(null, 302, { location: "/jadwal/" }, ["sessionid=django_sess_3; Path=/"]);
      }
      return mockResponse("<html></html>", 200);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(res.success).toBe(true);
    expect(res.sessionCookieHeader).toContain("sessionid=django_sess_3");
  });

  it("retries once on CAS 302 session reset without CASTGC and succeeds", async () => {
    let postAttempt = 0;
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (url.includes("/cas2/login") && (!init?.method || init.method === "GET")) {
        return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, [
          "JSESSIONID=ABC123; Path=/cas2/",
        ]);
      }
      if (init?.method === "POST") {
        postAttempt++;
        if (postAttempt === 1) {
          return mockResponse(null, 302, {
            location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
          });
        }
        return mockResponse(
          null,
          302,
          { location: "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-RETRY" },
          ["CASTGC=TGT-R; Path=/cas2/"]
        );
      }
      if (url === "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-RETRY") {
        return mockResponse(null, 302, { location: "/jadwal/" }, ["sessionid=django_sess_retry; Path=/"]);
      }
      return mockResponse("<html></html>", 200);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(postAttempt).toBe(2);
    expect(res.success).toBe(true);
    expect(res.sessionCookieHeader).toContain("sessionid=django_sess_retry");
  });

  it("reports rate-limit cleanly on 403 Akses Ditolak instead of wrong password", async () => {
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (init?.method === "POST") {
        return mockResponse(
          `<div id="msg" class="errors"><h2>Akses Ditolak</h2><h3>Anda telah beberapa kali memasukkan password yang salah dalam waktu yang dekat.</h3></div>`,
          403
        );
      }
      return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, ["JSESSIONID=ABC123; Path=/cas2/"]);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(res.success).toBe(false);
    expect(res.error).toContain("membatasi sementara");
  });

  it("extracts exact CAS status message for wrong password and locked account", async () => {
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (init?.method === "POST") {
        return mockResponse(`<div id="status" class="alert alert-danger form-error">Password salah</div>`, 200);
      }
      return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, ["JSESSIONID=ABC123; Path=/cas2/"]);
    });

    const wrongPass = await loginSibangkuViaSso("budi.santoso", "wrong");
    expect(wrongPass.success).toBe(false);
    expect(wrongPass.error).toContain("Username atau password SSO UI salah");

    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (init?.method === "POST") {
        return mockResponse(`<div id="status" class="alert alert-danger">Akun Anda terkunci sementara</div>`, 200);
      }
      return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, ["JSESSIONID=ABC123; Path=/cas2/"]);
    });

    const locked = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(locked.success).toBe(false);
    expect(locked.error).toContain("Akun Anda terkunci sementara");
  });

  it("upgrades http://ujian.cs.ui.ac.id ticket redirect to https://", async () => {
    const requestedUrls: string[] = [];
    vi.spyOn(global, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : (input as Request).url;
      requestedUrls.push(url);
      if (url === "https://ujian.cs.ui.ac.id/auth/login/") {
        return mockResponse(null, 302, {
          location: "https://sso.ui.ac.id/cas2/login?service=https%3A%2F%2Fujian.cs.ui.ac.id%2Fauth%2Flogin%2F",
        });
      }
      if (init?.method === "POST") {
        return mockResponse(
          null,
          302,
          { location: "http://ujian.cs.ui.ac.id/auth/login/?ticket=ST-4" },
          ["CASTGC=TGT-4; Path=/cas2/"]
        );
      }
      if (url === "https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-4") {
        return mockResponse(null, 302, { location: "/jadwal/" }, ["sessionid=django_sess_4; Path=/"]);
      }
      if (url === "https://ujian.cs.ui.ac.id/jadwal/") {
        return mockResponse("<html><body>Jadwal</body></html>", 200);
      }
      return mockResponse(SAMPLE_CAS_LOGIN_HTML, 200, {}, ["JSESSIONID=ABC123; Path=/cas2/"]);
    });

    const res = await loginSibangkuViaSso("budi.santoso", "secret");
    expect(res.success).toBe(true);
    expect(requestedUrls).toContain("https://ujian.cs.ui.ac.id/auth/login/?ticket=ST-4");
    expect(requestedUrls).not.toContain("http://ujian.cs.ui.ac.id/auth/login/?ticket=ST-4");
  });
});

describe("Exam Study-Prep Reminders & Extra Alarms", () => {
  afterEach(() => {
    sendPushMock.mockClear();
  });

  it("emits extraAlarms (-P3D study reminder) in exact ICS mode and omits them in allday mode", () => {
    const baseEvent = {
      uid: "exam-study@scele-priority",
      title: "[UAS] DDP 1 C",
      description: "Ujian: UAS DDP 1 C",
      date: "2026-12-11",
      exactStartAt: new Date("2026-12-11T01:30:00.000Z"),
      exactDueAt: new Date("2026-12-11T04:00:00.000Z"),
      location: "Ruang Lab A103 · Gedung Baru · Kursi 29",
      extraAlarms: [
        {
          trigger: "-P3D",
          description: "3 hari lagi ujian DDP 1 C — yuk mulai review materi!",
        },
      ],
    };

    const exactIcs = buildCalendar([baseEvent], new Date("2026-11-30T00:00:00Z"), "Jadwal Ujian SIBANGKU", {
      mode: "exact",
    });
    expect(exactIcs).toContain("TRIGGER:-P3D\r\n");
    expect(exactIcs).toContain("TRIGGER:-P1D\r\n");
    expect(exactIcs).toContain("TRIGGER:-PT2H\r\n");
    expect(exactIcs.match(/BEGIN:VALARM/g)).toHaveLength(3);

    const alldayIcs = buildCalendar([baseEvent], new Date("2026-11-30T00:00:00Z"), "SCELE Deadlines", {
      mode: "allday",
    });
    expect(alldayIcs).not.toContain("TRIGGER:-P3D");
    expect(alldayIcs.match(/BEGIN:VALARM/g)).toHaveLength(1);
  });

  it("sends H-7 and H-3 study reminders for upcoming exams and deduplicates subsequent runs", async () => {
    const db = await getDb();
    const userId = `u-exam-notif-${crypto.randomUUID()}`;
    await db.insert(users).values({
      id: userId,
      username: `examuser_${Date.now()}`,
      passwordHash: "hash",
      timezone: "Asia/Jakarta",
    });

    const now = Date.now();
    const h7ExamId = crypto.randomUUID();
    const h3ExamId = crypto.randomUUID();

    await db.insert(exams).values([
      {
        id: h7ExamId,
        userId,
        sourceRef: "sibangku:test-h7",
        courseName: "Kalkulus 1 A",
        examType: "Ujian",
        startAt: new Date(now + 5 * 24 * 60 * 60 * 1000),
        endAt: new Date(now + 5 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
        room: "A1.10",
        seat: "27",
      },
      {
        id: h3ExamId,
        userId,
        sourceRef: "sibangku:test-h3",
        courseName: "DDP 1 C",
        examType: "Ujian",
        startAt: new Date(now + 2 * 24 * 60 * 60 * 1000),
        endAt: new Date(now + 2 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
        room: "Lab A103",
        seat: "29",
      },
    ]);

    await checkAndSendExamNotifications(userId);
    expect(sendPushMock).toHaveBeenCalledTimes(2);

    const titles = sendPushMock.mock.calls.map((c: any[]) => c[1].title);
    const bodies = sendPushMock.mock.calls.map((c: any[]) => c[1].body);
    expect(titles.some((t: string) => t.includes("Kalkulus 1 A") && t.includes("hari lagi"))).toBe(true);
    expect(bodies.some((b: string) => b.includes("nyicil materi"))).toBe(true);
    expect(titles.some((t: string) => t.includes("Jangan lupa belajar!") && t.includes("DDP 1 C"))).toBe(true);

    // Flags should be persisted in DB and second invocation should not send duplicates
    const [h7Row] = await db.select().from(exams).where(eq(exams.id, h7ExamId));
    const [h3Row] = await db.select().from(exams).where(eq(exams.id, h3ExamId));
    expect(h7Row.notifiedH7).toBe(true);
    expect(h3Row.notifiedH3).toBe(true);

    sendPushMock.mockClear();
    await checkAndSendExamNotifications(userId);
    expect(sendPushMock).toHaveBeenCalledTimes(0);
  });

  it("does NOT mark exam reminders as notified when push delivery fails (sent === 0)", async () => {
    const db = await getDb();
    const userId = `u-exam-fail-${crypto.randomUUID()}`;
    await db.insert(users).values({
      id: userId,
      username: `examfail_${Date.now()}`,
      passwordHash: "hash",
      timezone: "Asia/Jakarta",
    });

    const now = Date.now();
    const h7ExamId = crypto.randomUUID();
    const h3ExamId = crypto.randomUUID();

    await db.insert(exams).values([
      {
        id: h7ExamId,
        userId,
        sourceRef: "sibangku:test-fail-h7",
        courseName: "MatDis 1-B",
        examType: "Ujian",
        startAt: new Date(now + 5 * 24 * 60 * 60 * 1000),
        endAt: new Date(now + 5 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
      },
      {
        id: h3ExamId,
        userId,
        sourceRef: "sibangku:test-fail-h3",
        courseName: "PSD B",
        examType: "Ujian",
        startAt: new Date(now + 2 * 24 * 60 * 60 * 1000),
        endAt: new Date(now + 2 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
      },
    ]);

    sendPushMock.mockResolvedValueOnce({ sent: 0, failed: 1, expiredRemoved: 0 });
    sendPushMock.mockResolvedValueOnce({ sent: 0, failed: 1, expiredRemoved: 0 });

    const firstSummary = await checkAndSendExamNotifications(userId, { ignoreQuietHours: true });
    expect(firstSummary.sentCount).toBe(0);

    const [h7Before] = await db.select().from(exams).where(eq(exams.id, h7ExamId));
    const [h3Before] = await db.select().from(exams).where(eq(exams.id, h3ExamId));
    expect(h7Before.notifiedH7).toBe(false);
    expect(h3Before.notifiedH3).toBe(false);

    // Retry once push endpoint succeeds again
    const retrySummary = await checkAndSendExamNotifications(userId, { ignoreQuietHours: true });
    expect(retrySummary.sentCount).toBe(2);

    const [h7After] = await db.select().from(exams).where(eq(exams.id, h7ExamId));
    const [h3After] = await db.select().from(exams).where(eq(exams.id, h3ExamId));
    expect(h7After.notifiedH7).toBe(true);
    expect(h3After.notifiedH3).toBe(true);
  });

  it("bundles 4 active tasks due within 7 days into 1 daily digest push and prevents duplicates", async () => {
    const db = await getDb();
    const userId = `u-task-digest-${crypto.randomUUID()}`;
    await db.insert(users).values({
      id: userId,
      username: `taskdigest_${Date.now()}`,
      passwordHash: "hash",
      timezone: "Asia/Jakarta",
    });

    const now = Date.now();
    const taskIds = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];

    await db.insert(tasks).values([
      {
        id: taskIds[0],
        userId,
        moodleRef: `custom:d1-${taskIds[0]}`,
        type: "custom",
        title: "Lab 5 Python",
        dueAt: new Date(now + 14 * 60 * 60 * 1000),
      },
      {
        id: taskIds[1],
        userId,
        moodleRef: `custom:d2-${taskIds[1]}`,
        type: "custom",
        title: "Resume Paper",
        dueAt: new Date(now + 36 * 60 * 60 * 1000),
      },
      {
        id: taskIds[2],
        userId,
        moodleRef: `custom:d3-${taskIds[2]}`,
        type: "custom",
        title: "Quiz MatDis",
        dueAt: new Date(now + 72 * 60 * 60 * 1000),
      },
      {
        id: taskIds[3],
        userId,
        moodleRef: `custom:d4-${taskIds[3]}`,
        type: "custom",
        title: "Worksheet Kalkulus",
        dueAt: new Date(now + 120 * 60 * 60 * 1000),
      },
    ]);

    const first = await checkAndSendTaskNotifications(userId, {}, { ignoreQuietHours: true });
    expect(first.sentCount).toBe(1);
    expect(sendPushMock).toHaveBeenCalledTimes(1);

    const payload = (sendPushMock.mock.calls[0] as any[])[1];
    expect(payload.title).toContain("Pengingat Harian");
    expect(payload.title).toContain("4 tugas minggu ini");
    expect(payload.tag).toBe("daily-tasks-digest");

    const updatedTasks = await db.select().from(tasks).where(eq(tasks.userId, userId));
    expect(updatedTasks.every((t: any) => Boolean(t.lastNotifiedAt))).toBe(true);

    sendPushMock.mockClear();
    const second = await checkAndSendTaskNotifications(userId, {}, { ignoreQuietHours: true });
    expect(second.sentCount).toBe(0);
    expect(sendPushMock).toHaveBeenCalledTimes(0);
  });

  it("bundles 3+ upcoming exams into 1 exam digest push and only marks flags on delivery", async () => {
    const db = await getDb();
    const userId = `u-exam-digest-${crypto.randomUUID()}`;
    await db.insert(users).values({
      id: userId,
      username: `examdigest_${Date.now()}`,
      passwordHash: "hash",
      timezone: "Asia/Jakarta",
    });

    const now = Date.now();
    const e1 = crypto.randomUUID();
    const e2 = crypto.randomUUID();
    const e3 = crypto.randomUUID();

    await db.insert(exams).values([
      {
        id: e1,
        userId,
        sourceRef: "sibangku:dig-1",
        courseName: "DDP 1 C",
        examType: "UAS",
        startAt: new Date(now + 16 * 60 * 60 * 1000),
        endAt: new Date(now + 18 * 60 * 60 * 1000),
        room: "Lab A103",
      },
      {
        id: e2,
        userId,
        sourceRef: "sibangku:dig-2",
        courseName: "PSD B",
        examType: "UAS",
        startAt: new Date(now + 50 * 60 * 60 * 1000),
        endAt: new Date(now + 52 * 60 * 60 * 1000),
        room: "Lab 1101",
      },
      {
        id: e3,
        userId,
        sourceRef: "sibangku:dig-3",
        courseName: "Kalkulus 1 A",
        examType: "UAS",
        startAt: new Date(now + 5 * 24 * 60 * 60 * 1000),
        endAt: new Date(now + 5 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000),
        room: "A1.10",
      },
    ]);

    // First simulate push failure (sent === 0)
    sendPushMock.mockResolvedValueOnce({ sent: 0, failed: 1, expiredRemoved: 0 });
    const failSummary = await checkAndSendExamNotifications(userId, { ignoreQuietHours: true });
    expect(failSummary.sentCount).toBe(0);
    expect(sendPushMock).toHaveBeenCalledTimes(1);

    const [r1Fail] = await db.select().from(exams).where(eq(exams.id, e1));
    const [r2Fail] = await db.select().from(exams).where(eq(exams.id, e2));
    const [r3Fail] = await db.select().from(exams).where(eq(exams.id, e3));
    expect(r1Fail.notifiedH1).toBe(false);
    expect(r2Fail.notifiedH3).toBe(false);
    expect(r3Fail.notifiedH7).toBe(false);

    // Retry when push succeeds
    sendPushMock.mockClear();
    const okSummary = await checkAndSendExamNotifications(userId, { ignoreQuietHours: true });
    expect(okSummary.sentCount).toBe(1);
    expect(sendPushMock).toHaveBeenCalledTimes(1);

    const payload = (sendPushMock.mock.calls[0] as any[])[1];
    expect(payload.title).toContain("3 ujian minggu ini");
    expect(payload.tag).toBe("exams-digest");

    const [r1Ok] = await db.select().from(exams).where(eq(exams.id, e1));
    const [r2Ok] = await db.select().from(exams).where(eq(exams.id, e2));
    const [r3Ok] = await db.select().from(exams).where(eq(exams.id, e3));
    expect(r1Ok.notifiedH1).toBe(true);
    expect(r2Ok.notifiedH3).toBe(true);
    expect(r3Ok.notifiedH7).toBe(true);
  });
});
