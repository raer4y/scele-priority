import Navigation from "@/components/Navigation";

export default function GradesLoading() {
  return (
    <div>
      <Navigation />

      <main className="app-container">
        {/* Header skeleton */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: "1rem", marginBottom: "1.5rem" }}>
          <div>
            <div className="skeleton" style={{ width: "10rem", height: "2rem", marginBottom: "0.5rem" }} />
            <div className="skeleton" style={{ width: "24rem", maxWidth: "100%", height: "1rem" }} />
          </div>

          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
            <div className="skeleton" style={{ width: "8rem", height: "2.25rem", borderRadius: "var(--radius-sm)" }} />
            <div className="skeleton" style={{ width: "6.5rem", height: "2.25rem", borderRadius: "var(--radius-sm)" }} />
          </div>
        </div>

        {/* Filter skeleton */}
        <div className="card" style={{ marginBottom: "1.5rem", padding: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <div className="skeleton" style={{ width: "7rem", height: "1rem" }} />
            <div className="skeleton" style={{ width: "14rem", height: "2.25rem", borderRadius: "var(--radius-sm)" }} />
          </div>
        </div>

        {/* Course card skeleton 1 */}
        <div className="card" style={{ marginBottom: "1.5rem", padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <div>
              <div className="skeleton" style={{ width: "16rem", maxWidth: "80%", height: "1.5rem", marginBottom: "0.4rem" }} />
              <div className="skeleton" style={{ width: "10rem", height: "0.85rem" }} />
            </div>
            <div className="skeleton" style={{ width: "5rem", height: "1.75rem", borderRadius: "9999px" }} />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div className="skeleton" style={{ width: "100%", height: "2.5rem" }} />
            <div className="skeleton" style={{ width: "100%", height: "2.25rem" }} />
            <div className="skeleton" style={{ width: "100%", height: "2.25rem" }} />
          </div>
        </div>

        {/* Course card skeleton 2 */}
        <div className="card" style={{ marginBottom: "1.5rem", padding: "1.25rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
            <div>
              <div className="skeleton" style={{ width: "14rem", maxWidth: "80%", height: "1.5rem", marginBottom: "0.4rem" }} />
              <div className="skeleton" style={{ width: "9rem", height: "0.85rem" }} />
            </div>
            <div className="skeleton" style={{ width: "5rem", height: "1.75rem", borderRadius: "9999px" }} />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div className="skeleton" style={{ width: "100%", height: "2.5rem" }} />
            <div className="skeleton" style={{ width: "100%", height: "2.25rem" }} />
          </div>
        </div>
      </main>
    </div>
  );
}
