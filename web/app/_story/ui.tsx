"use client";
import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import { animate, motion, useInView, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { usd } from "@/lib/api";
import { Check, Cross } from "../_components/Icons";
import type { SectionId } from "./stage";

const EASE = [0.22, 0.61, 0.36, 1] as const;
const DRAW = { duration: 0.6, ease: "easeOut" } as const;

/** A story section: the bracket label, then the statement and one body paragraph on the left and
 *  the section's live card, framed by two vertical lines, on the right (stacked on phones). */
export function Section({ id, label, title, more, mark, lede, children }: {
  id: SectionId; label: string; title: string; more?: string; mark?: string; lede?: ReactNode; children?: ReactNode;
}) {
  return (
    <section id={id} className="section" aria-labelledby={`${id}-h`}>
      <Bracket>{label}</Bracket>
      <div className="act">
        <div className="act-text">
          <Reveal id={`${id}-h`} text={title} more={more} mark={mark} />
          {lede && <FadeUp><p className="lede">{lede}</p></FadeUp>}
        </div>
        {children && <Framed><div className="stack-lg">{children}</div></Framed>}
      </div>
    </section>
  );
}

/** A big statement whose words go from unread grey to ink, in reading order, as it scrolls up the
 *  screen (fully ink once its top reaches 40% from the top). `pre` words start already ink.
 *  `mark` highlights 1-2 consecutive words with a soft marker background. */
export function Reveal({ text, more, mark, as = "h2", className = "statement", id, pre = 0 }: {
  text: string; more?: string; mark?: string; as?: ElementType; className?: string; id?: string; pre?: number;
}) {
  const ref = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.95", "start 0.4"] });
  const words = (more ? `${text} ${more}` : text).split(/\s+/);
  const n = Math.max(1, words.length - pre);
  const markRange = (() => {
    if (!mark) return null;
    const m = mark.trim().split(/\s+/);
    for (let i = 0; i <= words.length - m.length; i++) {
      if (m.every((mw, j) => words[i + j].toLowerCase() === mw.toLowerCase())) return [i, i + m.length - 1] as const;
    }
    return null;
  })();
  const El = as;
  return (
    <El ref={ref} id={id} className={`${className} reveal`}>
      {words.map((w, i) => {
        const k = i - pre;
        const hl = markRange ? i >= markRange[0] && i <= markRange[1] : false;
        const inner = k < 0 || reduced ? <span className="w">{w}</span> : <Word p={scrollYProgress} from={k / n} to={(k + 1) / n}>{w}</Word>;
        return (
          <span key={i}>
            {hl ? <span className="hl-mark">{inner}</span> : inner}
            {i < words.length - 1 ? " " : ""}
          </span>
        );
      })}
    </El>
  );
}

function Word({ p, from, to, children }: { p: MotionValue<number>; from: number; to: number; children: string }) {
  const k = useTransform(p, [from, to], [0, 1]);
  return <motion.span className="w" style={{ ["--k" as any]: k }}>{children}</motion.span>;
}

/** Section label in an open bracket: a thin line under it that turns up at both ends. */
export function Bracket({ children }: { children: ReactNode }) {
  return (
    <div className="bracket">
      <div className="bracket-in">
        {children}
        <motion.span aria-hidden className="bracket-line" initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }}
          viewport={{ once: true }} transition={DRAW} />
      </div>
    </div>
  );
}

/** A live card between two vertical lines that run from its top down past it. */
export function Framed({ children }: { children: ReactNode }) {
  return (
    <div className="framed">
      {(["l", "r"] as const).map((s) => (
        <motion.span key={s} aria-hidden className={`frame-line ${s}`} initial={{ scaleY: 0 }} whileInView={{ scaleY: 1 }}
          viewport={{ once: true }} transition={DRAW} />
      ))}
      <div className="card">{children}</div>
    </div>
  );
}

/** Body text: fades up 12px once when it first enters. */
export function FadeUp({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.45, ease: EASE, delay }}>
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

/** A status row: allowed (green, check), needs you (outlined), blocked (red outline, cross). */
export function Status({ tone, children, sub, className }: { tone: "ok" | "ask" | "bad"; children: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <motion.div className={`status ${tone}${className ? ` ${className}` : ""}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }}>
      {tone === "ok" && <Check />}
      {tone === "bad" && <Cross />}
      <div className="st-t">
        {children}
        {sub && <small>{sub}</small>}
      </div>
    </motion.div>
  );
}

/** Loads only once the element is near the viewport (keeps first paint light). */
export function useNear<T extends Element>(margin = "300px") {
  const ref = useRef<T>(null);
  const near = useInView(ref, { once: true, margin: margin as any });
  return [ref, near] as const;
}
