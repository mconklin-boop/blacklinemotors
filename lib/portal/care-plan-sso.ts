import { createHash, randomBytes } from "node:crypto";
import { adminClient } from "./supabase";

// One-click sign-in from a Blackline RTO account to the customer's Iron Ridge Care Plan
// account at ironridgeservice.com. Blackline issues a random one-time code (only its
// SHA-256 hash is stored) that expires in 2 minutes; Iron Ridge redeems it server-to-server
// at /api/portal/care-plan-sso, gets the customer's email, and signs them in there.

export const IRON_RIDGE_URL = process.env.IRON_RIDGE_URL || "https://www.ironridgeservice.com";
const TTL_MS = 2 * 60 * 1000;
const hash = (code: string) => createHash("sha256").update(code).digest("hex");

export async function issueCarePlanCode(customerId: string, email: string) {
  const code = randomBytes(32).toString("base64url");
  const { error } = await adminClient()
    .from("care_plan_sso")
    .insert({ code_hash: hash(code), customer_id: customerId, email, expires_at: new Date(Date.now() + TTL_MS).toISOString() });
  if (error) throw new Error(error.message);
  return code;
}

// Single use: marks the code used and returns the customer's email, or null.
export async function redeemCarePlanCode(code: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(code)) return null;
  const { data } = await adminClient()
    .from("care_plan_sso")
    .update({ used_at: new Date().toISOString() })
    .eq("code_hash", hash(code))
    .is("used_at", null)
    .gt("expires_at", new Date().toISOString())
    .select("email, customer_id")
    .maybeSingle();
  return (data as { email: string; customer_id: string } | null) ?? null;
}
