import type { ReactNode } from "react";

/** The signature divider: title left, mono meta right, 1.5px ink rule under. */
export default function SectionHeader({ title, meta, id }: { title: ReactNode; meta?: ReactNode; id?: string }) {
  return <div className="sec" id={id}><h2>{title}</h2>{meta != null && <span className="mono">{meta}</span>}</div>;
}
