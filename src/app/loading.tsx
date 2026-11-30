import Navigation from "@/components/Navigation";

export default function Loading() {
  return (
    <div>
      <Navigation />

      <main className="app-container">
        {/* Title skeleton */}
        <div style={{ marginBottom: "1.5rem" }}>
          <div className="skeleton" style={{ width: "12rem", height: "2rem", marginBottom: "0.5rem" }} />
          <div className="skeleton" style={{ width: "22rem", height: "1rem" }} />
        </div>

        {/* Metric cards skeleton */}
        <div className="stat-grid" style={{ marginBottom: "1.5rem" }}>
          <div className="stat-card" style={{ gap: "0.5rem" }}>
            <div className="skeleton" style={{ width: "6rem", height: "0.85rem" }} />
            <div className="skeleton" style={{ width: "4rem", height: "1.75rem" }} />
            <div className="skeleton" style={{ width: "8rem", height: "0.75rem" }} />
          </div>
          <div className="stat-card" style={{ gap: "0.5rem" }}>
            <div className="skeleton" style={{ width: "6rem", height: "0.85rem" }} />
            <div className="skeleton" style={{ width: "4rem", height: "1.75rem" }} />
            <div className="skeleton" style={{ width: "8rem", height: "0.75rem" }} />
          </div>
          <div className="stat-card" style={{ gap: "0.5rem" }}>
            <div className="skeleton" style={{ width: "6rem", height: "0.85rem" }} />
            <div className="skeleton" style={{ width: "4rem", height: "1.75rem" }} />
            <div className="skeleton" style={{ width: "8rem", height: "0.75rem" }} />
          </div>
        </div>

        {/* Table skeleton */}
        <div className="card" style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "1rem" }}>
          <div className="skeleton" style={{ width: "100%", height: "2.5rem" }} />
          <div className="skeleton" style={{ width: "100%", height: "2rem" }} />
          <div className="skeleton" style={{ width: "100%", height: "2rem" }} />
          <div className="skeleton" style={{ width: "100%", height: "2rem" }} />
        </div>
      </main>
    </div>
  );
}
