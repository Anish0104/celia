import { usd } from "@/lib/api";
import { MockedPill, Pill } from "./labels";

// Act 3: earned limit (GET /trust) vs what the winning plan asks for (the Decision).
export default function TrustCard({ trust, decision, health }: { trust: any; decision: any; health: any }) {
  if (!trust) return null;
  const winner = decision?.ideas?.find((i: any) => i.idea_id === decision.winner_id);
  const requested = decision?.trust?.requested_cents;
  const needsHuman = requested != null && requested > trust.limit_cents;
  return (
    <div className="card">
      <div className="label">Act 3 · Trust <MockedPill health={health} module="trust" />
        {trust.n_outcomes ? <Pill>replay on held-out data · {trust.n_outcomes} outcomes</Pill> : null}
      </div>
      <div className="row" style={{ gap: 28, margin: "6px 0" }}>
        <div><div className="label">Earned limit</div><div className="big">{usd(trust.limit_cents)}</div></div>
        {requested != null && <div><div className="label">Requested</div><div className="big">{usd(requested)}</div></div>}
      </div>
      {winner && (
        <p style={{ margin: "6px 0" }}>
          Plan: {winner.label} · {winner.terms.installments} × {usd(winner.terms.amount_each_cents)}
          <MockedPill health={health} module="decision" />
        </p>
      )}
      {decision?.abstain && <p className="amber">The engine abstained: {decision.abstain_reason}. Pick a plan on Futures.</p>}
      {requested != null && (needsHuman
        ? <p className="amber" style={{ fontSize: 24, fontWeight: 700, margin: "8px 0 0" }}>Over my earned limit, I need you.</p>
        : <p className="green" style={{ fontSize: 22, margin: "8px 0 0" }}>Within my earned limit.</p>)}
    </div>
  );
}
