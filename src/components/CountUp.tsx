"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Animated money counter: eases from the previous value to the new one
 * (from zero on first mount). Honours prefers-reduced-motion by jumping
 * straight to the value.
 */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [display, setDisplay] = useState(0);
  const fromRef = useRef(0);

  useEffect(() => {
    const from = fromRef.current;
    const to = value;
    fromRef.current = to;
    let raf = 0;
    if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      raf = requestAnimationFrame(() => setDisplay(to));
      return () => cancelAnimationFrame(raf);
    }
    const start = performance.now();
    const duration = 700;
    const tick = (t: number) => {
      // Clamp both ends: the rAF timestamp is the frame's start time and
      // can predate the performance.now() captured above, which would
      // otherwise ease to a NEGATIVE progress — and a negative money
      // amount makes formatMoney throw and crashes the page.
      const p = Math.min(1, Math.max(0, (t - start) / duration));
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(Math.round(from + (to - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span>{format(display)}</span>;
}
