/** The lime line: top to bottom of the content in 700 ms (CSS animation, transform only). */
export default function Sweep({ run }: { run: number | null }) {
  return run === null ? null : <div key={run} className="sweep" aria-hidden="true" />;
}
