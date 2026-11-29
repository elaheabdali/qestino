"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/**
 * Page transition (Phase 8): every route under [locale] — panels and
 * public pages alike — fades in with a soft 8px rise over 180ms.
 * template.tsx re-mounts on each navigation, which is what makes the
 * transition run per page. Disabled under prefers-reduced-motion.
 */
export default function Template({ children }: { children: ReactNode }) {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) return <>{children}</>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}
