// Small honest labels. A pill says where a value came from; "dim" pills mark fallbacks and mocks.
export function Pill({ children, dim, tone }: { children: React.ReactNode; dim?: boolean; tone?: "amber" | "green" | "red" }) {
  return <span className={`pill ${dim ? "dim" : ""} ${tone ?? ""}`} style={{ fontSize: 12, marginLeft: 6 }}>{children}</span>;
}

/** "fixture" pill when a backend module is mocked, nothing when it is real or unknown. */
export function MockedPill({ health, module }: { health: any; module: string }) {
  return health?.modules?.[module] === "mock" ? <Pill dim>fixture · {module} mocked</Pill> : null;
}
