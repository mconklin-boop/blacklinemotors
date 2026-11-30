"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/portal/session";
import { adminClient } from "@/lib/portal/supabase";
import { denverToday } from "@/lib/portal/account";
import type { Agreement } from "@/lib/portal/types";

const q = encodeURIComponent;
const back = (customerId: string, key: "ok" | "error", msg: string, hash = ""): never =>
  redirect(`/portal/admin/customers/${customerId}?${key}=${q(msg)}${hash}`);

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function loadAgreement(id: string, customerId: string) {
  const { data } = await adminClient()
    .from("agreements")
    .select("*")
    .eq("id", id)
    .eq("customer_id", customerId)
    .maybeSingle();
  return data as Agreement | null;
}

// ---------- signing choices: frequency + Care Plan tier ----------

export async function recordSigningChoices(formData: FormData) {
  await requireAdmin();
  const customerId = str(formData, "customer_id");
  const a = await loadAgreement(str(formData, "agreement_id"), customerId);
  const frequency = str(formData, "frequency") as "monthly" | "biweekly" | "weekly";
  const tier = str(formData, "care_plan_tier");
  const firstDue = str(formData, "first_due_date");
  if (!a) back(customerId, "error", "Agreement not found.");
  const row = a!.rate_card?.[frequency];
  if (!row) back(customerId, "error", "That payment schedule isn't on this agreement's rate card.");
  if (tier !== "Essential" && tier !== "Plus") back(customerId, "error", "Choose Essential or Plus.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDue)) back(customerId, "error", "Enter the first payment date.");

  const { error } = await adminClient()
    .from("agreements")
    .update({
      frequency,
      term_payments: row!.payments,
      rental_payment_cents: row!.rentalCents,
      care_plan_tier: tier,
      care_plan_cents: tier === "Plus" ? row!.plusCents : row!.essentialCents,
      late_fee_cents: row!.lateFeeCents,
      grace_days: row!.graceDays,
      first_due_date: firstDue,
      terms_confirmed: true,
    })
    .eq("id", a!.id);
  if (error) back(customerId, "error", error.message);
  back(customerId, "ok", "Signing choices recorded. The payment schedule is now built.");
}

// ---------- vehicle, delivery and GPS (admin) ----------

const optInt = z.preprocess((v) => (v === "" || v === null ? null : Number(String(v).replace(/[,\s]/g, ""))), z.number().int().min(0).max(2_000_000).nullable());
const optDate = z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable());
const optText = (max: number) => z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(max).nullable());

const vehicleSchema = z.object({
  vehicle_status: z.enum(["sourcing", "reconditioning", "ready", "delivered"]),
  ready_on: optDate,
  vehicle_color: optText(40),
  vehicle_engine: optText(80),
  delivery_odometer: optInt,
  source: optText(60),
  source_lot: optText(40),
  gps_device: optText(60),
  gps_serial: optText(60),
  gps_installed_by: optText(80),
  gps_installed_on: optDate,
  pandadoc_document_id: z
    .string()
    .trim()
    .transform((v) => v.replace(/^.*documents\//, "").replace(/[/?#].*$/, ""))
    .refine((v) => v === "" || /^[A-Za-z0-9]{10,40}$/.test(v))
    .transform((v) => v || null),
});

export async function saveVehicleDetails(formData: FormData) {
  await requireAdmin();
  const customerId = str(formData, "customer_id");
  const a = await loadAgreement(str(formData, "agreement_id"), customerId);
  if (!a) back(customerId, "error", "Agreement not found.");
  const parsed = vehicleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) back(customerId, "error", "Check the vehicle details (dates and numbers).");
  const d = parsed.data!;
  const update: Record<string, unknown> = { ...d };
  // The delivery reading is also the starting mileage until a service visit updates it.
  if (d.delivery_odometer !== null && (a!.current_odometer === null || a!.delivery_odometer === a!.current_odometer)) {
    update.current_odometer = d.delivery_odometer;
    update.odometer_updated_on = a!.start_date ?? denverToday();
  }
  const { error } = await adminClient().from("agreements").update(update).eq("id", a!.id);
  if (error) back(customerId, "error", error.message);
  back(customerId, "ok", "Vehicle details saved.");
}

// ---------- Care Plan service visits ----------

export async function addServiceVisit(formData: FormData) {
  await requireAdmin();
  const customerId = str(formData, "customer_id");
  const a = await loadAgreement(str(formData, "agreement_id"), customerId);
  if (!a) back(customerId, "error", "Agreement not found.");
  const visitDate = str(formData, "visit_date");
  const odometer = Number(str(formData, "odometer").replace(/[,\s]/g, ""));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate)) back(customerId, "error", "Enter the visit date.");
  if (!Number.isInteger(odometer) || odometer <= 0) {
    back(customerId, "error", "The odometer reading is required to close a service visit.");
  }
  if (a!.current_odometer !== null && odometer < a!.current_odometer) {
    back(customerId, "error", `Odometer ${odometer.toLocaleString("en-US")} is lower than the last reading (${a!.current_odometer.toLocaleString("en-US")}). Check it.`);
  }
  const db = adminClient();
  const { error } = await db.from("service_visits").insert({
    agreement_id: a!.id,
    visit_date: visitDate,
    odometer,
    services: str(formData, "services") || null,
    performed_by: str(formData, "performed_by") || "Iron Ridge Service",
  });
  if (error) back(customerId, "error", error.message);
  await db.from("agreements").update({ current_odometer: odometer, odometer_updated_on: visitDate }).eq("id", a!.id);
  back(customerId, "ok", `Service visit saved. Mileage updated to ${odometer.toLocaleString("en-US")}.`);
}

// ---------- delete a customer (test accounts, abandoned applicants) ----------

async function listAll(prefix: string): Promise<string[]> {
  const storage = adminClient().storage.from("portal");
  const { data } = await storage.list(prefix, { limit: 1000 });
  const out: string[] = [];
  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`;
    // Folders come back without an id.
    if (item.id === null) out.push(...(await listAll(path)));
    else out.push(path);
  }
  return out;
}

export async function deleteCustomer(formData: FormData) {
  await requireAdmin();
  const customerId = str(formData, "customer_id");
  if (str(formData, "confirm") !== "DELETE") back(customerId, "error", 'Type DELETE to confirm.');
  const db = adminClient();
  const files = await listAll(`customers/${customerId}`);
  for (let i = 0; i < files.length; i += 100) {
    await db.storage.from("portal").remove(files.slice(i, i + 100));
  }
  // Removing the login removes the customer and everything tied to them.
  const { error } = await db.auth.admin.deleteUser(customerId);
  if (error) back(customerId, "error", error.message);
  redirect(`/portal/admin?ok=${q(`Customer deleted (${files.length} file${files.length === 1 ? "" : "s"} removed).`)}`);
}
