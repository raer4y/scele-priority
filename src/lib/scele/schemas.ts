import { z } from "zod";

// 1. core_webservice_get_site_info
export const SiteInfoSchema = z.object({
  sitename: z.string(),
  username: z.string(),
  firstname: z.string(),
  lastname: z.string(),
  fullname: z.string(),
  lang: z.string().optional(),
  userid: z.number(),
  userpictureurl: z.string().optional(),
  functions: z.array(z.object({ name: z.string() })).optional(),
});
export type SiteInfo = z.infer<typeof SiteInfoSchema>;

// 2. core_enrol_get_users_courses
export const CourseSchema = z.object({
  id: z.number(),
  shortname: z.string(),
  fullname: z.string(),
  displayname: z.string().optional(),
  enrolledusercount: z.number().optional(),
  idnumber: z.string().optional(),
  visible: z.number().optional(),
  summary: z.string().optional(),
  startdate: z.number().optional(),
  enddate: z.number().optional(),
});
export const EnrolledCoursesSchema = z.array(CourseSchema);
export type EnrolledCourse = z.infer<typeof CourseSchema>;

// 3. core_calendar_get_action_events_by_timesort
export const CalendarActionEventsSchema = z.object({
  events: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      description: z.string().optional(),
      url: z.string().optional(),
      course: z.object({
        id: z.number(),
        fullname: z.string().optional(),
      }).optional(),
      timesort: z.number(),
      timestart: z.number().optional(),
      action: z.object({
        name: z.string().optional(),
        url: z.string().optional(),
        actionable: z.boolean().optional(),
      }).optional(),
      isactionevent: z.boolean().optional(),
      modulename: z.string().optional(),
      instance: z.number().optional(),
      eventcompleted: z.boolean().optional(),
    })
  ),
  firstid: z.number().optional(),
  lastid: z.number().optional(),
});
export type CalendarActionEvents = z.infer<typeof CalendarActionEventsSchema>;

// 4. mod_assign_get_assignments
export const AssignmentAttachmentSchema = z.object({
  filename: z.string(),
  fileurl: z.string(),
  filesize: z.number().optional(),
  mimetype: z.string().optional(),
}).passthrough();

export const AssignmentItemSchema = z.object({
  id: z.coerce.number(),
  cmid: z.coerce.number().optional(),
  course: z.coerce.number(),
  name: z.string(),
  intro: z.string().optional(),
  introattachments: z.array(AssignmentAttachmentSchema).optional(),
  duedate: z.coerce.number(),
  cutoffdate: z.coerce.number().optional(),
  allowsubmissionsfromdate: z.coerce.number().optional(),
  gradingduedate: z.coerce.number().optional(),
}).passthrough();
export const AssignmentsResponseSchema = z.object({
  courses: z.array(
    z.object({
      id: z.number(),
      fullname: z.string().optional(),
      assignments: z.array(AssignmentItemSchema),
    })
  ),
  warnings: z.array(z.any()).optional(),
});
export type AssignmentsResponse = z.infer<typeof AssignmentsResponseSchema>;

// 5. mod_assign_get_submission_status
export const SubmissionStatusResponseSchema = z.object({
  lastattempt: z.object({
    submission: z.object({
      id: z.number(),
      status: z.string(), // "submitted", "draft", "new"
      timemodified: z.number().optional(),
    }).optional(),
    teamsubmission: z.object({
      id: z.number(),
      status: z.string(),
    }).optional(),
    gradingstatus: z.string().optional(), // "graded", "notgraded"
  }).optional(),
  feedback: z.object({
    grade: z.object({
      grade: z.string().optional(),
    }).optional(),
  }).optional(),
  warnings: z.array(z.any()).optional(),
});
export type SubmissionStatusResponse = z.infer<typeof SubmissionStatusResponseSchema>;

// 6. gradereport_overview_get_course_grades
export const OverviewCourseGradesSchema = z.object({
  grades: z.array(
    z.object({
      courseid: z.number(),
      grade: z.string(),
      rawgrade: z.string().optional(),
      rank: z.number().optional(),
    })
  ),
  warnings: z.array(z.any()).optional(),
});
export type OverviewCourseGrades = z.infer<typeof OverviewCourseGradesSchema>;

// 7. gradereport_user_get_grade_items
export const GradeItemSchema = z.object({
  id: z.number(),
  itemname: z.string().nullable().optional(),
  itemtype: z.string().optional(), // course, mod, category
  itemmodule: z.string().nullable().optional(),
  iteminstance: z.number().nullable().optional(),
  gradeformatted: z.string().nullable().optional(),
  graderaw: z.number().nullable().optional(),
  grademin: z.number().nullable().optional(),
  grademax: z.number().nullable().optional(),
  percentageformatted: z.string().nullable().optional(),
  weightformatted: z.string().nullable().optional(),
  weightraw: z.number().nullable().optional(),
  gradedategraded: z.number().nullable().optional(),
  gradedatesubmitted: z.number().nullable().optional(),
  feedback: z.string().nullable().optional(),
  feedbackformat: z.number().nullable().optional(),
}).passthrough();
export const UserGradeReportSchema = z.object({
  usergrades: z.array(
    z.object({
      courseid: z.number(),
      gradeitems: z.array(GradeItemSchema),
    })
  ),
  warnings: z.array(z.any()).optional(),
});
export type UserGradeReport = z.infer<typeof UserGradeReportSchema>;

// 8. mod_quiz_get_quizzes_by_courses
export const QuizItemSchema = z.object({
  id: z.coerce.number(),
  course: z.coerce.number(),
  coursemodule: z.coerce.number().optional(),
  name: z.string(),
  intro: z.string().optional(),
  timeopen: z.coerce.number().optional(),
  timeclose: z.coerce.number().optional(),
  timelimit: z.coerce.number().optional(), // seconds
}).passthrough();
export const QuizzesByCoursesSchema = z.object({
  quizzes: z.array(QuizItemSchema),
  warnings: z.array(z.any()).optional(),
});

// 9. mod_quiz_get_user_attempts
export const QuizAttemptsResponseSchema = z.object({
  attempts: z.array(
    z.object({
      id: z.number(),
      quiz: z.number().optional(),
      state: z.string().optional(), // "finished", "inprogress", "abandoned"
      timefinish: z.number().optional(),
    }).passthrough()
  ),
  warnings: z.array(z.any()).optional(),
});

// 10. mod_forum_get_forums_by_courses
export const ForumItemSchema = z.object({
  id: z.number(),
  course: z.number(),
  type: z.string(), // "news" for Announcements
  name: z.string(),
  cmid: z.number().optional(),
}).passthrough();
export const ForumsByCoursesSchema = z.array(ForumItemSchema);

// 11. mod_forum_get_forum_discussions
export const ForumDiscussionSchema = z.object({
  id: z.number(),
  discussion: z.number().optional(),
  name: z.string(),
  subject: z.string().optional(),
  message: z.string().optional(),
  userfullname: z.string().optional(),
  timemodified: z.number().optional(),
  created: z.number().optional(),
}).passthrough();
export const ForumDiscussionsResponseSchema = z.object({
  discussions: z.array(ForumDiscussionSchema),
  warnings: z.array(z.any()).optional(),
});

// 12. core_course_get_contents
export const CourseModuleContentSchema = z.object({
  id: z.coerce.number(),
  instance: z.coerce.number().optional(),
  name: z.string(),
  modname: z.string(),
  url: z.string().optional(),
  contents: z.array(
    z.object({
      type: z.string().optional(),
      filename: z.string().optional(),
      fileurl: z.string().optional(),
    }).passthrough()
  ).optional(),
}).passthrough();
export const CourseSectionSchema = z.object({
  id: z.number(),
  name: z.string(),
  modules: z.array(CourseModuleContentSchema).optional(),
}).passthrough();
export const CourseContentsSchema = z.array(CourseSectionSchema);

// Moodle error response schema
export const MoodleErrorSchema = z.object({
  error: z.string().optional(),
  errorcode: z.string().optional(),
  message: z.string().optional(),
  exception: z.string().optional(),
});
