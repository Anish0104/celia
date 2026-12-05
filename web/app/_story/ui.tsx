"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion, useInView, useReducedMotion } from "framer-motion";
import { usd } from "@/lib/api";
import type { SectionId } from "./stage";

const EASE = [0.22, 0.61, 0.36, 1] as const;

/** A story section: eyebrow, headline, lede, then content; fades in and rises 16px once. */
export function Section({ id, eyebrow, title, lede, alt, children }: {
  id: SectionId; eyebrow?: string; title: ReactNode; lede?: ReactNode; alt?: boolean; children?: ReactNode;
}) {
  return (
    <section id={id} className={`section ${alt ? "alt" : ""}`} aria-labelledby={`${id}-h`}>
      <Rise>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2 id={`${id}-h`} className="headline">{title}</h2>
        {lede && <p className="lede">{lede}</p>}
      </Rise>
      {children && <Rise delay={0.08}><div style={{ marginTop: 40 }} className="stack-lg">{children}</div></Rise>}
    </section>
  );
}

export function Rise({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.35, ease: EASE, delay }}>
      {children}
    </motion.div>
  );
}

/** A number that counts up when it first appears (or changes). Shows the final value under reduced motion. */
export function CountUp({ value, format = usd }: { value: number; format?: (n: number) => string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(reduced ? value : 0);
  const from = useRef(0);
  useEffect(() => {
    if (reduced) { setShown(value); return; }
    if (!inView) return;
    const c = animate(from.current, value, { duration: 0.9, ease: EASE, onUpdate: (v) => setShown(v) });
    from.current = value;
    return () => c.stop();
  }, [value, inView, reduced]);
  return <span ref={ref} style={{ fontVariantNumeric: "tabular-nums" }} aria-label={format(value)}>{format(Math.round(shown))}</span>;
}

export function Status({ tone, children, sub }: { tone: "ok" | "ask" | "bad"; children: ReactNode; sub?: ReactNode }) {
  return (
    <motion.div className={`status ${tone}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
      {children}
      {sub && <small>{sub}</small>}
    </motion.div>
  );
}

/** Loads only once the element is near the viewport (keeps first paint light). */
export function useNear<T extends Element>(margin = "300px") {
  const ref = useRef<T>(null);
  const near = useInView(ref, { once: true, margin: margin as any });
  return [ref, near] as const;
}
