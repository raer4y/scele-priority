export interface TaskAttachment {
  filename: string;
  fileurl: string;
  filesize?: number;
}

export interface SubtaskItem {
  id: string;
  text: string;
  done: boolean;
}

export interface DashboardCourse {
  id: string;
  moodleCourseId: number;
  name: string;
  displayName: string;
  nickname: string | null;
  color: string;
  priority: string;
  visible: boolean;
  muted: boolean;
  sceleUrl: string;
}

export interface DashboardTaskItem {
  id: string;
  courseId: string | null;
  courseName: string;
  courseDisplayName: string;
  courseColor: string;
  courseUrl: string | null;
  type: string; // assign | quiz | event | custom
  moodleRef: string;
  title: string;
  dueAt: string | null;
  cutoffAt: string | null;
  previousDueAt: string | null;
  dueChangedAt: string | null;
  externalUrl: string | null;
  description: string | null;
  attachments: TaskAttachment[];
  notes: string | null;
  subtasks: SubtaskItem[];
  inProgress: boolean;
  timeLimitMinutes: number | null;
  submitted: boolean;
  graded: boolean;
  archivedState: string;
  pinned: boolean;
  snoozedUntil: string | null;
  effort: "S" | "M" | "L" | "XL";
  acceptsLate: boolean;
  score: number;
  reason: string;
  isOverdue: boolean;
  bucket: "doNow" | "thisWeek" | "later" | "missed" | "snoozed";
}

export interface DashboardAnnouncement {
  id: string;
  courseId: string;
  courseDisplayName: string;
  courseColor: string;
  title: string;
  message: string | null;
  author: string | null;
  url: string | null;
  postedAt: string;
}

export interface DashboardMaterial {
  id: string;
  courseId: string;
  courseDisplayName: string;
  courseColor: string;
  sectionName: string | null;
  title: string;
  modname: string;
  url: string;
}

export interface DashboardExamItem {
  id: string;
  courseName: string;
  examType: string;
  startAt: string | null;
  endAt: string | null;
  room: string | null;
  building: string | null;
  seat: string | null;
  seatMapUrl: string | null;
}
