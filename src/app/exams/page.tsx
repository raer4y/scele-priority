import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { sibangkuConnections, exams } from "@/lib/db/schema";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import Navigation from "@/components/Navigation";
import { getFeedToken, saveFeed } from "@/lib/calendar/feed";
import ExamsClient, { ExamViewItem, SibangkuConnectionSummary } from "./ExamsClient";

export default async function ExamsPage() {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }

  const db = await getDb();
  const [connList, examRows, existingToken] = await Promise.all([
    db.select().from(sibangkuConnections).where(eq(sibangkuConnections.userId, user.id)),
    db.select().from(exams).where(eq(exams.userId, user.id)),
    getFeedToken(user.id),
  ]);

  const feedToken = existingToken ?? (await saveFeed(user.id));
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "localhost:3000";
  const protocol = /^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https";
  const feedUrl = feedToken ? `${protocol}://${host}/api/calendar/${feedToken}` : null;

  const rawConn = connList[0];
  const connection: SibangkuConnectionSummary | null = rawConn
    ? {
        ssoUsername: rawConn.ssoUsername,
        studentName: rawConn.studentName ?? null,
        studentNpm: rawConn.studentNpm ?? null,
        status: rawConn.status,
        hasSavedCredentials: Boolean(rawConn.encryptedPassword && rawConn.passwordNonce),
        lastSyncedAt: rawConn.lastSyncedAt ? new Date(rawConn.lastSyncedAt).toISOString() : null,
        lastSyncResult: rawConn.lastSyncResult ?? null,
      }
    : null;

  const formattedExams: ExamViewItem[] = examRows
    .map((ex: any) => ({
      id: ex.id,
      sourceRef: ex.sourceRef,
      courseName: ex.courseName,
      examType: ex.examType,
      dateLabel: ex.dateLabel ?? null,
      timeLabel: ex.timeLabel ?? null,
      startAt: ex.startAt ? new Date(ex.startAt).toISOString() : null,
      endAt: ex.endAt ? new Date(ex.endAt).toISOString() : null,
      room: ex.room ?? null,
      building: ex.building ?? null,
      seat: ex.seat ?? null,
      seatMapUrl: ex.seatMapUrl ?? null,
      notes: ex.notes ?? null,
    }))
    .sort((a: ExamViewItem, b: ExamViewItem) => {
      const da = a.startAt ? new Date(a.startAt).getTime() : 9999999999999;
      const dbTime = b.startAt ? new Date(b.startAt).getTime() : 9999999999999;
      if (da !== dbTime) return da - dbTime;
      return a.courseName.localeCompare(b.courseName);
    });

  return (
    <div>
      <Navigation />

      <main className="app-container">
        <div style={{ marginBottom: "1.5rem" }}>
          <h1>Exams &amp; Bangku Ujian</h1>
          <p className="muted" style={{ margin: 0 }}>
            Sinkronkan jadwal ujian, ruangan, nomor kursi, dan peta tempat duduk langsung dari{" "}
            <a href="https://ujian.cs.ui.ac.id/" target="_blank" rel="noopener noreferrer">
              SIBANGKU CS UI ↗
            </a>
            .
          </p>
        </div>

        <ExamsClient
          initialConnection={connection}
          initialExams={formattedExams}
          timezone={user.timezone}
          feedUrl={feedUrl}
        />
      </main>
    </div>
  );
}
