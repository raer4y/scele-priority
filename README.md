# SCELE Priority

A cleaner way to keep up with Fasilkom UI deadlines, grades, and exam seating without clicking through 15 Moodle course pages.

Live app: **[scele-checking.vercel.app](https://scele-checking.vercel.app)**

---

## Why I built this

Checking SCELE manually for upcoming assignments, quizzes, random deadline extensions, updated grades, and then separately logging into SIBANGKU before exams gets annoying fast. SCELE Priority pulls everything into one fast dashboard, scores what actually needs attention first, and pushes reminders before things slip.

## What's inside

- **SCELE Moodle Sync** — Connects using your Moodle mobile/API token (encrypted at rest with AES-256-GCM) to pull assignments, quizzes, course announcements, and direct submission/attempt links instead of just course homepages.
- **Priority Dashboard & 14-Day Timeline** — Ranks open tasks by urgency and type, supports pinning, snoozing, subtasks, personal notes, custom manual tasks, dark/light themes, and a `⌘K` / `/` command palette across tasks, materials, and announcements.
- **Grades Viewer & Change Alerts** — Tracks your course grades locally so you get notified when new assignment/exam scores drop or when an existing grade gets updated.
- **SIBANGKU Exam Seating Sync** — Logs in to `ujian.cs.ui.ac.id` via SSO UI CAS 2.0 to pull exam schedules, rooms, buildings, seat numbers, seat-map links, and CARLOK shortcuts onto the `/exams` tab.
- **Web Push Reminders (PWA)** — Installable on iOS/Android/Desktop with H-7 to H-1 task reminders, H-7/H-3 study-prep nudges and H-1/2h exam alerts, course mute toggles, and configurable quiet hours.
- **One-Click Calendar Sync (`.ics`)** — Private calendar feed for Apple Calendar, Google Calendar, and Outlook (with exact deadline times, H-3/H-1/2h alarms, room/seat info, and one-click `.ics` / Google Calendar export on `/exams`).

## Stack

- **Framework:** Next.js 15 (App Router), React 19, TypeScript
- **Database:** Drizzle ORM — Neon Postgres in production, embedded `@electric-sql/pglite` for zero-config local dev & tests
- **Auth & Crypto:** Argon2id password hashing, HTTP-only session cookies, AES-256-GCM token/session encryption, one-time recovery codes
- **Notifications & Sync:** Web Push (`web-push`), Vercel Cron (`sin1` region)
- **Tests:** Vitest (`73` unit & integration tests)

## Running locally

You don't need Docker or a remote Postgres instance to run it locally. When `DATABASE_URL` is left empty, the app automatically initializes an embedded PGlite database inside `.pglite/`.

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Set up environment variables**

   ```bash
   cp .env.example .env.local
   ```

   Update `AUTH_SECRET` and `TOKEN_ENCRYPTION_KEY` (64 hex chars) in `.env.local` if you're using it beyond quick local testing.

3. **Start the dev server**

   ```bash
   npm run dev
   ```

   Open [http://localhost:3000](http://localhost:3000).

## Checks & tests

```bash
npm run typecheck
npm test
npm run build
```

## Environment variables

| Variable | Required in Dev | Production Notes |
| --- | --- | --- |
| `DATABASE_URL` | No (uses `.pglite/`) | Neon Postgres connection string (`postgresql://...`) |
| `AUTH_SECRET` | Yes | Random 32+ byte secret for session signing |
| `TOKEN_ENCRYPTION_KEY` | Yes | 64-character hex string (32 bytes for AES-256-GCM) |
| `TOKEN_ENCRYPTION_KEY_ID` | No (`v1`) | Key rotation identifier |
| `SCELE_BASE_URL` | No | Defaults to `https://scele.cs.ui.ac.id` |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | For Push | Generated VAPID public key |
| `VAPID_PRIVATE_KEY` | For Push | Matching VAPID private key |
| `VAPID_SUBJECT` | For Push | Contact `mailto:` or site URL |
| `UPSTASH_REDIS_REST_URL` | No | Redis URL for distributed rate limiting |
| `UPSTASH_REDIS_REST_TOKEN` | No | Redis REST token |
| `CRON_SECRET` | No | Bearer token checked by `/api/cron/sync` |
