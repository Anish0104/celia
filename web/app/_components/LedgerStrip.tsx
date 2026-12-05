import { Pill } from "./labels";

// The hash-chained ledger: green blocks, red from the first bad sequence number.
export default function LedgerStrip({ ledger, health }: { ledger: any; health: any }) {
  if (!ledger) return null;
  const real = health?.modules?.ledger === "real";
  const bad = ledger.verify?.first_bad_seq;
  return (
    <div className="card">
      <div className="label">Ledger
        {real ? <Pill>MongoDB</Pill> : <Pill dim>fixture · ledger mocked</Pill>}
        {ledger.verify?.ok ? <Pill tone="green">chain verified</Pill> : <Pill tone="red">chain broken at #{bad}</Pill>}
      </div>
      <div className="chain" style={{ marginTop: 8 }}>
        {(ledger.events || []).map((e: any) => (
          <div key={e.seq} className={`block ${bad && e.seq >= bad ? "bad" : ""}`}>
            #{e.seq} {e.type}<br /><span className="mono" style={{ opacity: .7 }}>{(e.hash || "").slice(0, 10)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
