import {
  SiteInfoSchema,
  EnrolledCoursesSchema,
  CalendarActionEventsSchema,
  AssignmentsResponseSchema,
  SubmissionStatusResponseSchema,
  OverviewCourseGradesSchema,
  UserGradeReportSchema,
  QuizzesByCoursesSchema,
  QuizAttemptsResponseSchema,
  ForumsByCoursesSchema,
  ForumDiscussionsResponseSchema,
  CourseContentsSchema,
  MoodleErrorSchema,
} from "./schemas";

export interface MoodleCallResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  isDenied?: boolean;
}

export class SceleClient {
  private token: string;
  public readonly baseUrl: string;

  constructor(token: string) {
    this.token = token;
    // Hard-coded default with fallback to env, never user-supplied (SSRF defense)
    this.baseUrl = process.env.SCELE_BASE_URL || "https://scele.cs.ui.ac.id";
  }

  private async callMoodle<T>(
    wsFunction: string,
    params: Record<string, any> = {},
    schemaValidator: { parse: (val: any) => T }
  ): Promise<MoodleCallResult<T>> {
    const endpoint = `${this.baseUrl}/webservice/rest/server.php`;

    const formData = new URLSearchParams();
    formData.append("wstoken", this.token);
    formData.append("wsfunction", wsFunction);
    formData.append("moodlewsrestformat", "json");

    // Flatten nested params if any
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) {
        value.forEach((val, idx) => {
          if (typeof val === "object" && val !== null) {
            for (const [subKey, subVal] of Object.entries(val)) {
              formData.append(`${key}[${idx}][${subKey}]`, String(subVal));
            }
          } else {
            formData.append(`${key}[${idx}]`, String(val));
          }
        });
      } else if (typeof value === "object" && value !== null) {
        for (const [subKey, subVal] of Object.entries(value)) {
          formData.append(`${key}[${subKey}]`, String(subVal));
        }
      } else {
        formData.append(key, String(value));
      }
    }

    let retries = 0;
    const maxRetries = 2;

    while (retries <= maxRetries) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000); // 10 second timeout

        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: formData.toString(),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          if (response.status >= 500 && retries < maxRetries) {
            retries++;
            await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, retries)));
            continue;
          }
          return { success: false, error: `HTTP ${response.status} ${response.statusText}` };
        }

        const json = await response.json();

        // Check if Moodle returned an error object
        if (json && typeof json === "object" && ("error" in json || "exception" in json || "errorcode" in json)) {
          const moodleErr = MoodleErrorSchema.safeParse(json);
          const errorMsg = moodleErr.success
            ? moodleErr.data.message || moodleErr.data.error || moodleErr.data.errorcode || "Moodle error"
            : "Unknown Moodle error";

          const isDenied =
            json.errorcode === "accessexception" ||
            json.errorcode === "nopermissions" ||
            json.errorcode === "accessdenied" ||
            errorMsg.toLowerCase().includes("access denied") ||
            errorMsg.toLowerCase().includes("no permission");

          return { success: false, error: errorMsg, isDenied };
        }

        // Validate response shape with Zod schema
        const parsed = schemaValidator.parse(json);
        return { success: true, data: parsed };
      } catch (err: any) {
        if (err.name === "AbortError") {
          return { success: false, error: "Request timed out after 10s" };
        }
        if (retries < maxRetries) {
          retries++;
          await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, retries)));
          continue;
        }
        return { success: false, error: err.message || "Failed to communicate with SCELE" };
      }
    }

    return { success: false, error: "Exceeded max retries" };
  }

  async getSiteInfo() {
    return this.callMoodle("core_webservice_get_site_info", {}, SiteInfoSchema);
  }

  async getUsersCourses(userId: number) {
    return this.callMoodle("core_enrol_get_users_courses", { userid: userId }, EnrolledCoursesSchema);
  }

  async getActionEvents() {
    return this.callMoodle("core_calendar_get_action_events_by_timesort", {}, CalendarActionEventsSchema);
  }

  async getAssignments(courseIds: number[]) {
    return this.callMoodle("mod_assign_get_assignments", { courseids: courseIds }, AssignmentsResponseSchema);
  }

  async getSubmissionStatus(assignId: number) {
    return this.callMoodle("mod_assign_get_submission_status", { assignid: assignId }, SubmissionStatusResponseSchema);
  }

  async getOverviewCourseGrades() {
    return this.callMoodle("gradereport_overview_get_course_grades", {}, OverviewCourseGradesSchema);
  }

  async getUserGradeItems(courseId: number, userId: number) {
    return this.callMoodle("gradereport_user_get_grade_items", { courseid: courseId, userid: userId }, UserGradeReportSchema);
  }

  async getQuizzesByCourses(courseIds: number[]) {
    return this.callMoodle("mod_quiz_get_quizzes_by_courses", { courseids: courseIds }, QuizzesByCoursesSchema);
  }

  async getQuizUserAttempts(quizId: number, userId: number) {
    return this.callMoodle(
      "mod_quiz_get_user_attempts",
      { quizid: quizId, userid: userId, status: "finished" },
      QuizAttemptsResponseSchema
    );
  }

  async getForumsByCourses(courseIds: number[]) {
    return this.callMoodle("mod_forum_get_forums_by_courses", { courseids: courseIds }, ForumsByCoursesSchema);
  }

  async getForumDiscussions(forumId: number) {
    return this.callMoodle(
      "mod_forum_get_forum_discussions",
      { forumid: forumId, sortorder: 1, page: 0, perpage: 5 },
      ForumDiscussionsResponseSchema
    );
  }

  async getCourseContents(courseId: number) {
    return this.callMoodle("core_course_get_contents", { courseid: courseId }, CourseContentsSchema);
  }
}
