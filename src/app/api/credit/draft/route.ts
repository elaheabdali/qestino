import { NextResponse } from "next/server";
import { z } from "zod";
import { getOrCreateDraft, requireApiRole, serializeApplication, touch } from "@/server/credit";

const draftSchema = z.object({
  currentStep: z.number().int().min(0).max(3).optional(),
  fullName: z.string().max(120).optional(),
  nationalId: z.string().max(10).optional(),
  birthDate: z.string().max(20).optional(),
  jobType: z.enum(["employee", "self_employed", "retired", "other", ""]).optional(),
  employer: z.string().max(120).optional(),
  monthlyIncome: z.number().int().min(0).max(10_000_000_000).optional(),
  workExperienceYears: z.number().int().min(0).max(60).optional(),
  requestedAmount: z.number().int().min(0).max(10_000_000_000).optional(),
});

/** The customer's own application (created as an empty draft on first access). */
export async function GET() {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const app = await getOrCreateDraft(auth.session);
  return NextResponse.json({ application: serializeApplication(app) });
}

/** Save/resume the draft. Only the owner, only while it is still a draft. */
export async function PUT(req: Request) {
  const auth = await requireApiRole("customer");
  if ("response" in auth) return auth.response;
  const parsed = draftSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const app = await getOrCreateDraft(auth.session);
  if (app.status !== "draft") {
    return NextResponse.json({ error: "not_editable", status: app.status }, { status: 409 });
  }
  Object.assign(app, parsed.data);
  await touch(app);
  return NextResponse.json({ application: serializeApplication(app) });
}
