// server-side: the backend URL (Railway when deployed), not exposed to the browser
const BACKEND = (process.env.BACKEND_URL || "http://localhost:8000").replace(/\/+$/, "");

export async function GET() {
  try {
    const r = await fetch(`${BACKEND}/intents/latest`, {
      cache: "no-store",
      headers: { "ngrok-skip-browser-warning": "true" },
    });
    // Convert 404 (no pending intent) to 204 so polling /approve produces no browser 404 console errors.
    if (r.status === 404 || r.status === 204) return new Response(null, { status: 204 });
    const text = await r.text();
    return new Response(text, {
      status: r.status,
      headers: { "Content-Type": r.headers.get("content-type") || "application/json" },
    });
  } catch {
    return Response.json({ detail: "Backend offline" }, { status: 503 });
  }
}
