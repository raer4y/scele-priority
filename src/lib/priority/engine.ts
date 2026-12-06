export interface PriorityInputs {
  hoursLeft: number;
  gradeWeight?: number | null; // 0-100 percentage
  effort?: "S" | "M" | "L" | "XL"; // default M
  coursePriority?: "low" | "normal" | "high"; // default normal
  isOverdue?: boolean;
  acceptsLate?: boolean;
}

export interface PriorityResult {
  score: number;
  reason: string;
  urgency: number;
  weight: number;
  effort: number;
  courseBoost: number;
  overdueBoost: number;
}

export const PRIORITY_CONFIG = {
  urgencyScale: 50,
  urgencyHalfLifeHours: 48,
  defaultWeight: 10,
  maxWeightScore: 25,
  effortScores: {
    S: 2,
    M: 5,
    L: 8,
    XL: 10,
  },
  courseBoosts: {
    low: 0,
    normal: 5,
    high: 10,
  },
  overdueBoost: 15,
};

/**
 * Pure deterministic scoring function for assignment priority.
 * score = urgency + weight + effort + course_boost + overdue_boost
 */
export function calculatePriority(inputs: PriorityInputs): PriorityResult {
  // 1. Urgency (0-50): 50 * exp(-hours_left / 48), clamped to 0-50.
  let urgency = 0;
  if (inputs.hoursLeft <= 0) {
    // If due or overdue, urgency hits maximum
    urgency = PRIORITY_CONFIG.urgencyScale;
  } else {
    urgency = Math.round(
      PRIORITY_CONFIG.urgencyScale * Math.exp(-inputs.hoursLeft / PRIORITY_CONFIG.urgencyHalfLifeHours)
    );
    urgency = Math.max(0, Math.min(PRIORITY_CONFIG.urgencyScale, urgency));
  }

  // 2. Weight (0-25): scaled share of course grade or default 10
  let weight = PRIORITY_CONFIG.defaultWeight;
  if (typeof inputs.gradeWeight === "number" && !isNaN(inputs.gradeWeight) && inputs.gradeWeight >= 0) {
    // scale from 0-100 to 0-25
    weight = Math.round((Math.min(inputs.gradeWeight, 100) / 100) * PRIORITY_CONFIG.maxWeightScore);
  }

  // 3. Effort (0-10): S=2, M=5, L=8, XL=10
  const effortLevel = inputs.effort || "M";
  const effort = PRIORITY_CONFIG.effortScores[effortLevel] ?? PRIORITY_CONFIG.effortScores.M;

  // 4. Course Boost (0-10): low=0, normal=5, high=10
  const courseLevel = inputs.coursePriority || "normal";
  const courseBoost = PRIORITY_CONFIG.courseBoosts[courseLevel] ?? PRIORITY_CONFIG.courseBoosts.normal;

  // 5. Overdue boost (0 or 15): applied to overdue items that still accept late submissions
  let overdueBoost = 0;
  if (inputs.isOverdue && inputs.acceptsLate) {
    overdueBoost = PRIORITY_CONFIG.overdueBoost;
  }

  const score = urgency + weight + effort + courseBoost + overdueBoost;

  // Build one-line explanation string
  const reasonParts: string[] = [];
  if (inputs.hoursLeft <= 0) {
    if (inputs.isOverdue && inputs.acceptsLate) {
      reasonParts.push("Overdue (accepts late)");
    } else {
      reasonParts.push("Due now");
    }
  } else if (inputs.hoursLeft < 24) {
    reasonParts.push(`Due in ${Math.round(inputs.hoursLeft)}h`);
  } else {
    const days = Math.round(inputs.hoursLeft / 24);
    reasonParts.push(`Due in ${days}d`);
  }

  if (typeof inputs.gradeWeight === "number" && inputs.gradeWeight > 0) {
    reasonParts.push(`worth ${inputs.gradeWeight}%`);
  }

  if (inputs.coursePriority === "high") {
    reasonParts.push("course priority high");
  } else if (inputs.coursePriority === "low") {
    reasonParts.push("course priority low");
  }

  const reason = reasonParts.join(" · ");

  return {
    score,
    reason: reason || "Normal priority",
    urgency,
    weight,
    effort,
    courseBoost,
    overdueBoost,
  };
}
