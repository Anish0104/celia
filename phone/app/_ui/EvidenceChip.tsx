import type { Chip } from "../_lib/approval";
import Pill from "./Pill";

/** Claimed (left) vs evidence (right). The hidden-instruction chip is one red line. */
export default function EvidenceChip({ chip }: { chip: Chip }) {
  if (chip.hidden) return (
    <div className="ev hidden" data-ctx={chip.id}>
      <span>{chip.title}</span><span className="src">from customer</span>
    </div>
  );
  return (
    <div className="ev" data-ctx={chip.id}>
      <div className="top"><b>{chip.title}</b>{chip.pill && <Pill tone={chip.tone === "warn" ? "bad" : "ok"}>{chip.pill}</Pill>}</div>
      {(chip.claimed || chip.evidence) && (
        <div className="cols">
          <div><div className="k">Claimed</div><div className="v">{chip.claimed || "—"}</div></div>
          <div><div className="k">Evidence</div><div className="v">{chip.evidence || "—"}</div></div>
        </div>
      )}
    </div>
  );
}
