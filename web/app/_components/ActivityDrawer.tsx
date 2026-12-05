"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import LedgerTimeline from "./LedgerTimeline";

// "Activity": the hash-chained ledger, in a drawer that slides in from the right (loaded on open).
export default function ActivityDrawer() {
  const [open, setOpen] = useState(false);
  const [ledger, setLedger] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    api("/ledger").then(setLedger).catch((e) => setError(String(e?.message || e)));
    api("/health").then(setHealth).catch(() => {});
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open]);

  return (
    <>
      <button className="iconbtn" onClick={() => setOpen(true)} aria-haspopup="dialog">Activity</button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="drawer-scrim" onClick={() => setOpen(false)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} />
            <motion.aside className="drawer" role="dialog" aria-label="Activity"
              initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ duration: 0.3, ease: [0.22, 0.61, 0.36, 1] }}>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <h3 style={{ fontSize: 24 }}>Activity</h3>
                <button className="secondary" style={{ padding: "6px 14px", fontSize: 14 }} onClick={() => setOpen(false)}>Close</button>
              </div>
              {error && <p className="red" style={{ fontSize: 15 }}>{error}</p>}
              {ledger ? <LedgerTimeline ledger={ledger} health={health} /> : !error && <p className="muted">Loading…</p>}
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
