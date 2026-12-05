import SubmitQr from "./SubmitQr";

// Presenter controls, only with ?demo=1. Acts 2, 4 and 5 live on their own pages.
export default function DemoBar({ busy, onReset, steps }: {
  busy: boolean; onReset: () => void; steps: { label: string; run?: () => void; href?: string; disabled?: boolean }[];
}) {
  return (
    <div className="demobar">
      <b className="amber" style={{ fontSize: 13 }}>DEMO</b>
      <button className="danger" onClick={onReset} disabled={busy}>Reset</button>
      {steps.map((s) => s.href
        ? <a key={s.label} href={s.href}><button className="secondary">{s.label}</button></a>
        : <button key={s.label} className="secondary" onClick={s.run} disabled={busy || s.disabled}>{s.label}</button>)}
      <SubmitQr />
    </div>
  );
}
