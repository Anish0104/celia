import { Pill } from "./labels";

// News and memory for the case. "You.com" / "Cognee" only when the backend says the data came from
// them; otherwise "fixture".
export default function ContextPanel({ ctx }: { ctx: any }) {
  if (!ctx) return null;
  const news = ctx.news || [];
  const cognee = ctx.memory_source === "cognee";
  return (
    <div style={{ marginTop: 14 }}>
      <div className="label">News {news.length} items
        <Pill dim={!news.some((n: any) => n.source === "you.com")}>
          {news.some((n: any) => n.source === "you.com") ? "You.com" : "fixture"}
        </Pill>
        {news.some((n: any) => n.kind === "industry") && <Pill tone="amber">industry</Pill>}
      </div>
      {news.some((n: any) => n.kind === "industry") && (
        <p className="muted" style={{ fontSize: 14, margin: "4px 0" }}>Industry news: this demo customer is fictional.</p>
      )}
      {news.map((n: any, i: number) => (
        <p key={i} style={{ margin: "4px 0", fontSize: 17 }}>
          <a href={n.url} target="_blank" rel="noreferrer">{n.title}</a>
          {n.published && <span className="muted" style={{ fontSize: 13, marginLeft: 6 }}>{n.published}</span>}
        </p>
      ))}
      <div className="label" style={{ marginTop: 12 }}>Memory <Pill dim={!cognee}>{cognee ? "Cognee" : "fixture"}</Pill></div>
      {(ctx.memory || []).map((m: string, i: number) => (
        <p key={i} className="muted" style={{ margin: "4px 0", fontSize: 16 }}>· {m}</p>
      ))}
    </div>
  );
}
