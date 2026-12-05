import Celia, { type Mood } from "../_components/Celia";

// Celia's moods and sprout stages, side by side (a reference sheet for the team; no API data).
const MOODS: { mood: Mood; when: string }[] = [
  { mood: "idle", when: "Waiting, nothing to do" },
  { mood: "thinking", when: "Reading an email, testing plans" },
  { mood: "asking", when: "Over her limit: needs your OK" },
  { mood: "blocked", when: "Policy or a gate said no" },
  { mood: "signed", when: "The CFO signed with Face ID" },
  { mood: "sleepy", when: "Sample data, or no backend" },
];
const TIERS = ["Tier 0 · seed", "Tier 1 · sprout", "Tier 2 · three leaves", "Tier 3+ · flower"];

export default function CeliaSheet() {
  return (
    <div className="dash">
      <h2>Meet Celia</h2>
      <p className="muted" style={{ marginTop: 0 }}>Her mood follows what she is doing; her sprout grows with the trust she has earned.</p>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {MOODS.map(({ mood, when }) => (
          <div key={mood} className="card" style={{ textAlign: "center" }}>
            <div style={{ display: "grid", placeItems: "center" }}><Celia mood={mood} tier={2} size={190} /></div>
            <h3 style={{ margin: "8px 0 2px", textTransform: "capitalize" }}>{mood}</h3>
            <div className="muted" style={{ fontSize: 15 }}>{when}</div>
          </div>
        ))}
      </div>
      <h3 style={{ marginTop: 28 }}>The sprout grows with trust</h3>
      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        {TIERS.map((label, t) => (
          <div key={t} className="card" style={{ textAlign: "center" }}>
            <div style={{ display: "grid", placeItems: "center" }}><Celia tier={t} size={160} /></div>
            <div className="muted" style={{ fontSize: 15, marginTop: 6 }}>{label}</div>
          </div>
        ))}
        <div className="card" style={{ textAlign: "center" }}>
          <div style={{ display: "grid", placeItems: "center" }}><Celia tier={2} size={160} dropLeaf mood="sleepy" /></div>
          <div className="muted" style={{ fontSize: 15, marginTop: 6 }}>Big miss: a leaf falls</div>
        </div>
      </div>
    </div>
  );
}
