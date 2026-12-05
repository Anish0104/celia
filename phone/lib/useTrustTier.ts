"use client";
import { useEffect, useState } from "react";
import { api } from "./api";

/** Celia's sprout size on any page: the live trust tier from GET /trust (null until it loads). */
export function useTrustTier(): number | null {
  const [tier, setTier] = useState<number | null>(null);
  useEffect(() => { api("/trust").then((t) => setTier(typeof t?.tier === "number" ? t.tier : null)).catch(() => {}); }, []);
  return tier;
}
