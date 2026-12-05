import type { ReactNode } from "react";

// Small, quiet honesty labels: where a value came from ("fixture", "sandbox", "replay", ...).
export function Pill({ children, tone }: { children: ReactNode; tone?: "amber" | "green" | "red" | "accent"; dim?: boolean }) {
  return <span className={`pill ${tone ?? ""}`}>{children}</span>;
}

/** "fixture" pill when a backend module is mocked, nothing when it is real or unknown. */
export function MockedPill({ health, module }: { health: any; module: string }) {
  return health?.modules?.[module] === "mock" ? <Pill>fixture</Pill> : null;
}

/** A hash as "fingerprint ✓" with the full value on hover. */
export function Fingerprint({ hash, ok = true }: { hash?: string; ok?: boolean }) {
  return <span className={`fingerprint ${ok ? "" : "red"}`} title={hash}>{ok ? "fingerprint ✓" : "fingerprint ✗"}</span>;
}
