import { describe, it, expect } from "vitest";
import { calculatePriority } from "@/lib/priority/engine";

describe("Priority Engine", () => {
  it("scenario 5: ranks task due in 3h higher than task due in 5 days with 3x weight", () => {
    // Task A: due in 3h, weight 10%
    const taskA = calculatePriority({
      hoursLeft: 3,
      gradeWeight: 10,
      effort: "M",
      coursePriority: "normal",
    });

    // Task B: due in 5 days (120h), weight 30%
    const taskB = calculatePriority({
      hoursLeft: 120,
      gradeWeight: 30,
      effort: "M",
      coursePriority: "normal",
    });

    // Expect task A to rank higher due to urgency
    expect(taskA.score).toBeGreaterThan(taskB.score);
    expect(taskA.reason).toContain("Due in 3h");
    expect(taskB.reason).toContain("Due in 5d");
  });

  it("scenario 6: overdue task that accepts late submission receives overdue boost", () => {
    const overdueAcceptsLate = calculatePriority({
      hoursLeft: -2,
      isOverdue: true,
      acceptsLate: true,
      effort: "M",
      coursePriority: "normal",
    });

    const overdueNoLate = calculatePriority({
      hoursLeft: -2,
      isOverdue: true,
      acceptsLate: false,
      effort: "M",
      coursePriority: "normal",
    });

    expect(overdueAcceptsLate.overdueBoost).toBe(15);
    expect(overdueNoLate.overdueBoost).toBe(0);
    expect(overdueAcceptsLate.score).toBeGreaterThan(overdueNoLate.score);
    expect(overdueAcceptsLate.reason).toContain("Overdue (accepts late)");
  });

  it("handles course priority boosts correctly", () => {
    const high = calculatePriority({ hoursLeft: 48, coursePriority: "high" });
    const normal = calculatePriority({ hoursLeft: 48, coursePriority: "normal" });
    const low = calculatePriority({ hoursLeft: 48, coursePriority: "low" });

    expect(high.score).toBeGreaterThan(normal.score);
    expect(normal.score).toBeGreaterThan(low.score);
    expect(high.reason).toContain("course priority high");
    expect(low.reason).toContain("course priority low");
  });

  it("clamps urgency between 0 and 50", () => {
    const immediate = calculatePriority({ hoursLeft: 0 });
    const longFuture = calculatePriority({ hoursLeft: 1000 });

    expect(immediate.urgency).toBe(50);
    expect(longFuture.urgency).toBe(0);
  });
});
