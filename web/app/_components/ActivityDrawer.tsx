"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { api } from "@/lib/api";
import LedgerTimeline from "./LedgerTimeline";

// "Activity": the hash-chained ledger, in a drawer that slides in from the right (loaded on open).
export default function ActivityDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [ledger, setLedger] = useState<any>(null);
  const [health, setHealth] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    api("/ledger").then(setLedger).catch((e) => setError(String(e?.message || e)));
    api("/health").then(setHealth).catch(() => {});
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="drawer-scrim" onClick={onClose}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} />
          <motion.aside className="drawer" role="dialog" aria-label="Activity"
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ duration: 0.3, ease: [0.22, 0.61, 0.36, 1] }}>
            <div className="row" style={{ justifyContent: "space-between" }}>
              <h3 style={{ fontSize: 28, fontWeight: 300 }}>Activity</h3>
              <button className="secondary" style={{ padding: "6px 14px", fontSize: 13 }} onClick={onClose}>Close</button>
            </div>
            {error && <p className="red" style={{ fontSize: 14 }}>{error}</p>}
            {ledger ? <LedgerTimeline ledger={ledger} health={health} /> : !error && <p className="muted">Loading…</p>}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
