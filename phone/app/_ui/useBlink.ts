"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/** [blinking, blink]: blink() closes Celia's eyes for 180 ms (add the class "blinknow" to .cel while true). */
export function useBlink(): [boolean, () => void] {
  const [blinking, setBlinking] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blink = useCallback(() => {
    if (t.current) clearTimeout(t.current);
    setBlinking(true);
    t.current = setTimeout(() => setBlinking(false), 180);
  }, []);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return [blinking, blink];
}
