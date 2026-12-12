"use client";

import { useRouter } from "next/navigation";

interface CourseOption {
  id: string;
  name: string;
}

export default function GradesCourseFilter({
  courses,
  currentCourseId,
}: {
  courses: CourseOption[];
  currentCourseId?: string;
}) {
  const router = useRouter();

  function handleChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const val = e.target.value;
    if (val === "all") {
      router.push("/grades");
    } else {
      router.push(`/grades?courseId=${encodeURIComponent(val)}`);
    }
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem", flexWrap: "wrap" }}>
      <label htmlFor="courseFilterSelect" style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-secondary)" }}>
        Filter by course:
      </label>
      <select
        id="courseFilterSelect"
        value={currentCourseId || "all"}
        onChange={handleChange}
        style={{ width: "auto", maxWidth: "100%", minWidth: "14rem", minHeight: "44px", padding: "0.55rem 0.75rem", fontSize: "16px" }}
      >
        <option value="all">All Selected Courses ({courses.length})</option>
        {courses.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}
