/** On every screen: nothing here moves real money. */
export default function SandboxTag({ mock }: { mock?: boolean | null }) {
  return <span className="sandbox">SANDBOX{mock ? " · MOCK" : ""}</span>;
}
