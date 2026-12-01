import { NextResponse } from "next/server";
import { requireCustomer } from "@/lib/portal/session";
import { loadAgreements } from "@/lib/portal/data";
import { IRON_RIDGE_URL, issueCarePlanCode } from "@/lib/portal/care-plan-sso";

export const dynamic = "force-dynamic";

// "Iron Ridge Care Plan" link: sends a signed-in RTO customer to their Care Plan account.
export async function GET(req: Request) {
  const { customer } = await requireCustomer();
  if (!customer) return NextResponse.redirect(new URL("/portal", req.url));
  const agreements = await loadAgreements(customer.id);
  if (agreements.length === 0) return NextResponse.redirect(new URL("/portal?careplan=none", req.url));
  try {
    const code = await issueCarePlanCode(customer.id, customer.email.toLowerCase());
    return NextResponse.redirect(`${IRON_RIDGE_URL}/auth/blackline?code=${encodeURIComponent(code)}`);
  } catch (e) {
    console.error("care plan sso", e);
    return NextResponse.redirect(`${IRON_RIDGE_URL}/login`);
  }
}
