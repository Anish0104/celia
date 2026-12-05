import type { ReactNode } from "react";

export type PillTone = "need" | "ok" | "bad" | "ink" | undefined;
export default function Pill({ tone, children, className = "" }: { tone?: PillTone; children: ReactNode; className?: string }) {
  return <span className={`pill${tone ? ` ${tone}` : ""}${className ? ` ${className}` : ""}`}>{children}</span>;
}
