import { NextResponse } from "next/server";
import { redeemCarePlanCode } from "@/lib/portal/care-plan-sso";

export const dynamic = "force-dynamic";

// Called by ironridgeservice.com (server to server) to redeem a one-time Care Plan sign-in code.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown };
  const found = typeof body.code === "string" ? await redeemCarePlanCode(body.code) : null;
  if (!found) return NextResponse.json({ error: "invalid" }, { status: 400 });
  return NextResponse.json({ email: found.email });
}
