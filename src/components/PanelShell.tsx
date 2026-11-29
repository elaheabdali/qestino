"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

export function StatCard({ label, value, note, index = 0 }: { label: string; value: string; note: string; index?: number }) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: reduceMotion ? 0 : index * 0.07, duration: 0.3 }}
      className="rounded-3xl border border-border bg-surface p-5"
    >
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-2 text-2xl font-bold">{value}</p>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </motion.div>
  );
}

export function PanelShell({
  title,
  subtitle,
  sidebar,
  header,
  children,
}: {
  title: string;
  subtitle: string;
  sidebar: ReactNode;
  header: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:min-h-screen md:w-64 md:border-b-0 md:border-e">
        <div className="p-4">{sidebar}</div>
      </aside>
      <main className="flex-1 p-4 md:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="mt-1 text-sm text-muted">{subtitle}</p>
          </div>
          {header}
        </div>
        <div className="mt-6">{children}</div>
      </main>
    </div>
  );
}
