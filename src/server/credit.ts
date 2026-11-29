import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { canTransition, type CreditApplication, type CreditStatus } from "@/lib/credit";
import { getSession, type Session } from "./auth";
import { notifyCreditDecision } from "./notifications";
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
export async function getOrCreateDraft(session: Session): Promise<CreditApplication> {
  const existing = await store.getCreditApplicationByUser(session.userId);
  if (existing) return existing;
  const draft = emptyApplication(session.userId, session.phone);
  await store.saveCreditApplication(draft);
  return draft;
}

export async function touch(app: CreditApplication): Promise<CreditApplication> {
  app.updatedAt = new Date().toISOString();
  await store.saveCreditApplication(app);
  return app;
}

/** Public shape for the customer: the full application (documents included). */
export function serializeApplication(app: CreditApplication) {
  return { ...app, documents: app.documents.map((d) => ({ ...d })) };
}

export type CreditDecisionError = "not_found" | "invalid_state";

export class CreditDecisionException extends Error {
  readonly code: CreditDecisionError;
  constructor(code: CreditDecisionError) {
    super(code);
    this.name = "CreditDecisionException";
    this.code = code;
  }
}

/**
 * Admin decision on an application (Phase 6: moved here from the route
 * so the flow is testable and the notification lives next to the work).
 * Approve: status -> approved and the limit lands on the user record.
 * Reject: a reason is mandatory (enforced by the route's schema).
 * Either way the customer is notified in the same flow.
 */
export async function decideCreditApplication(input: {
  adminId: string;
  applicationId: string;
  action: "approve" | "reject";
  creditLimit?: number;
  reason?: string;
}): Promise<CreditApplication> {
  const app = await store.getCreditApplication(input.applicationId);
  if (!app) throw new CreditDecisionException("not_found");

  const target: CreditStatus = input.action === "approve" ? "approved" : "rejected";
  // A decision straight from the queue (status submitted) passes through
  // under_review first, so the state machine has no skipped states.
  if (app.status === "submitted" && canTransition(app.status, "under_review")) {
    app.status = "under_review";
  }
  if (!canTransition(app.status, target)) {
    throw new CreditDecisionException("invalid_state");
  }

  app.status = target;
  app.adminDecision = {
    creditLimit: input.action === "approve" ? input.creditLimit : undefined,
    reason: input.action === "reject" ? input.reason : undefined,
    decidedBy: input.adminId,
    decidedAt: new Date().toISOString(),
  };
  if (input.action === "approve" && input.creditLimit !== undefined) {
    await store.setUserCreditLimit(app.userId, input.creditLimit);
  }
  await touch(app);
  await notifyCreditDecision(
    app.userId,
    app.id,
    input.action === "approve",
    input.action === "approve" ? (input.creditLimit ?? 0) : (input.reason ?? ""),
  );
  return app;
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
