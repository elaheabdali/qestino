import { NextResponse } from "next/server";
import { canTransition, validateApplicationForSubmit } from "@/lib/credit";
import { getOrCreateDraft, requireApiRole, serializeApplication, touch } from "@/server/credit";
import { enforceRateLimit } from "@/server/rate-limit";

/**
 * Submit a completed draft: draft -> submitted.
 * Completeness is re-validated on the server (never trust the wizard):
 * every step valid + national card and payslip uploaded.
 */
export async function POST() {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  // A credit application is a once-in-a-while act: 5 submissions per
  // hour per user (Phase 9 rate limit) blocks scripted resubmission
  // without ever touching an honest applicant.
  const limited = enforceRateLimit(`credit-submit:${auth.session.userId}`, 5, 60 * 60_000);
  if (limited) return limited;
  const app = await getOrCreateDraft(auth.session);
  if (!canTransition(app.status, "submitted")) {
    return NextResponse.json({ error: "invalid_state", status: app.status }, { status: 409 });
  }
  const errors = validateApplicationForSubmit(app);
  if (errors.length > 0) {
    return NextResponse.json({ error: "incomplete", errors }, { status: 422 });
  }
  app.status = "submitted";
  app.submittedAt = new Date().toISOString();
  await touch(app);
  return NextResponse.json({ application: serializeApplication(app) });
}
