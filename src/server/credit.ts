import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { CreditApplication } from "@/lib/credit";
import { getSession, type Session } from "./auth";
import { store, type Role } from "./store";

/**
 * Server-side credit-application service.
 * Routes stay thin: session/role checks and all state changes go
 * through here and through the DataStore interface, so the Prisma
 * implementation in a later phase replaces only the store.
 */

export async function requireApiRole(
  role: Role,
): Promise<{ session: Session } | { response: NextResponse }> {
  const session = await getSession();
  if (!session) {
    return { response: NextResponse.json({ error: "unauthorized" }, { status: 401 }) };
  }
  if (session.role !== role) {
    return { response: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  }
  return { session };
}

export function emptyApplication(userId: string, phone: string): CreditApplication {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    userId,
    phone,
    status: "draft",
    currentStep: 0,
    fullName: "",
    nationalId: "",
    birthDate: "",
    jobType: "",
    employer: "",
    monthlyIncome: 0,
    workExperienceYears: 0,
    requestedAmount: 0,
    documents: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** The signed-in customer's application, creating an empty draft on first access. */
export function getOrCreateDraft(session: Session): CreditApplication {
  const existing = store.getCreditApplicationByUser(session.userId);
  if (existing) return existing;
  const draft = emptyApplication(session.userId, session.phone);
  store.saveCreditApplication(draft);
  return draft;
}

export function touch(app: CreditApplication): CreditApplication {
  app.updatedAt = new Date().toISOString();
  store.saveCreditApplication(app);
  return app;
}

/** Public shape for the customer: the full application (documents included). */
export function serializeApplication(app: CreditApplication) {
  return { ...app, documents: app.documents.map((d) => ({ ...d })) };
}

/** Admin list shape: document payloads stripped, only metadata + count. */
export function serializeApplicationSummary(app: CreditApplication) {
  const { documents, ...rest } = app;
  return {
    ...rest,
    documentCount: documents.length,
    documentKinds: documents.map((d) => d.kind),
  };
}
