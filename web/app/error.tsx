"use client";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="phone" style={{ paddingTop: 48, textAlign: "center" }}>
      <div className="card stack">
        <h1 style={{ fontSize: 32, fontWeight: 300 }}>Something interrupted Celia</h1>
        <p className="muted" style={{ margin: 0, fontSize: 16 }}>
          {error?.message ? "A browser error occurred. Nothing moved." : "A client error occurred. Nothing moved."}
        </p>
        <div className="row" style={{ justifyContent: "center", marginTop: 8 }}>
          <button onClick={() => reset()}>Try again</button>
          <button className="secondary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    </main>
  );
}
