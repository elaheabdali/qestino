import type { ReactNode } from "react";
import { PanelHeader } from "@/components/PanelHeader";
import { PanelSidebar } from "@/components/PanelSidebar";
import type { Session } from "@/server/auth";
import type { Role } from "@/server/store";

/**
 * Panel chrome shared by all role layouts: sidebar + header.
 * Pages render their own heading inside <main>, so child routes
 * (credit wizard, admin queue, …) slot in without layout changes.
 */
export function PanelLayout({ session, role, children }: { session: Session; role: Role; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col md:flex-row">
      <aside className="border-b border-border bg-surface md:min-h-screen md:w-64 md:border-b-0 md:border-e">
        <div className="p-4 md:sticky md:top-0 md:h-screen">
          <PanelSidebar role={role} phone={session.phone} />
        </div>
      </aside>
      <main className="flex-1 p-4 md:p-8">
        <div className="flex flex-wrap items-start justify-end gap-3">
          <PanelHeader phone={session.phone} role={session.role} />
        </div>
        <div className="mt-4">{children}</div>
      </main>
    </div>
  );
}
