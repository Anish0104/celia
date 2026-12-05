"use client";
import { useCallback, useEffect, useState, type PointerEvent } from "react";

const clamp = (n: number) => Math.max(-1, Math.min(1, n));

/** Celia's eyes follow the pointer, or the phone's tilt. Put onPointerMove on the page root and give the .cel
 *  element the class "follow" and style {'--ex': fx, '--ey': fy}. centerY is Celia's center as a fraction of the
 *  screen height. Does nothing while `enabled` is false. */
export function useEyeFollow(centerY: number, enabled: boolean) {
  const [fx, setFx] = useState(0);
  const [fy, setFy] = useState(0);

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!enabled) return;
    const r = e.currentTarget.getBoundingClientRect();
    if (!r.width || !r.height) return;
    setFx(clamp(((e.clientX - r.left) / r.width - 0.5) * 2.2));
    setFy(clamp(((e.clientY - r.top) / r.height - centerY) * 2.4));
  }, [enabled, centerY]);

  useEffect(() => {
    if (!enabled) return;
    const onTilt = (e: DeviceOrientationEvent) => {
      if (e.gamma == null || e.beta == null) return;
      setFx(clamp(e.gamma / 30)); setFy(clamp((e.beta - 45) / 30));
    };
    window.addEventListener("deviceorientation", onTilt);
    return () => window.removeEventListener("deviceorientation", onTilt);
  }, [enabled]);

  return { fx, fy, onPointerMove };
}

/** iPhone only sends tilt after the user allows it, and only from a tap. Call this inside a tap handler. */
export function askTiltPermission() {
  try {
    const D = (window as any).DeviceOrientationEvent;
    if (D && typeof D.requestPermission === "function") D.requestPermission().catch(() => {});
  } catch { /* no tilt; the pointer still works */ }
}
