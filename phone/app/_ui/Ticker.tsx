export interface TickerItem { text: string; dir?: "up" | "dn" }

/** Ink strip, scrolls left in a 26 s loop. The content is doubled so the loop is seamless; the
 *  aria-label carries the plain sentence and the moving copy is hidden from screen readers. */
export default function Ticker({ items, sentence }: { items: TickerItem[]; sentence: string }) {
  const one = items.map((it, n) => <span key={n} className={it.dir || undefined}>{it.text}</span>);
  return (
    <div className="ticker" role="marquee" aria-label={sentence}>
      <div className="t" aria-hidden="true">{one}{items.map((it, n) => <span key={`b${n}`} className={it.dir || undefined}>{it.text}</span>)}</div>
    </div>
  );
}
