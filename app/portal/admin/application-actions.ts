"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/portal/session";
import { adminClient } from "@/lib/portal/supabase";
import { prettyDate, toCents } from "@/lib/portal/account";
import { loadDocuments } from "@/lib/portal/data";
import { buildTokens, createDraft, pandadocEnabled, pandadocUrl, updateTokens, type Purchase } from "@/lib/portal/pandadoc";
import { optionName, postAutoMessage, prettyDateTime } from "@/lib/portal/applications";
import { offerDrafts } from "@/lib/portal/offers";
import { FEES, VEHICLE_CLASSES, rateCard } from "@/lib/portal/pricing";
import { sendMail } from "@/lib/mailer";
import { site } from "@/lib/site";
import type { Customer, VehicleOption } from "@/lib/portal/types";

const q = encodeURIComponent;
const back = (customerId: string, key: "ok" | "error", msg: string): never =>
  redirect(`/portal/admin/customers/${customerId}?${key}=${q(msg)}#application`);

async function baseUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "www.blacklinemotorsco.com";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

function str(formData: FormData, key: string) {
  return String(formData.get(key) ?? "").trim();
}

async function loadCustomer(id: string) {
  const { data } = await adminClient().from("customers").select("*").eq("id", id).maybeSingle();
  return data as Customer | null;
}

// ---------- decision ----------

export async function decideApplication(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "customer_id");
  const decision = str(formData, "decision");
  const note = str(formData, "note").slice(0, 1000) || null;
  const customer = await loadCustomer(id);
  if (!customer) back(id, "error", "Customer not found.");
  const c = customer!;

  const stage =
    decision === "approve" ? "approved" : decision === "decline" ? "declined" : decision === "more_info" ? "applicant" : null;
  if (!stage) back(id, "error", "Pick a decision.");
  if (stage === "applicant" && !note) back(id, "error", "Say what else you need so the applicant knows.");

  const { error } = await adminClient()
    .from("customers")
    .update({ stage, decision_note: note, decided_at: new Date().toISOString() })
    .eq("id", id);
  if (error) back(id, "error", error.message);

  const first = c.full_name.split(" ")[0];
  const portal = `${await baseUrl()}/portal`;
  const text = {
    approved: {
      subject: "You're approved for rent-to-own",
      msg: `Good news: you're approved for rent-to-own.${note ? ` ${note}` : ""} We're finding vehicle options for you now. They'll show up in your portal, and you'll have 24 hours to pick one.`,
    },
    declined: {
      subject: "Your Blackline Motors application",
      msg: `We're not able to approve your application right now.${note ? ` ${note}` : ""} If something changes, send us a message or call or text ${site.phoneDisplay}.`,
    },
    applicant: {
      subject: "We need a little more for your application",
      msg: `We need a little more before we can decide: ${note} Please upload it in your portal and submit again.`,
    },
  }[stage as "approved" | "declined" | "applicant"];

  await postAutoMessage(id, text.msg);
  const sent = await sendMail({
    to: c.email,
    fromName: site.name,
    subject: text.subject,
    text: `Hi ${first},\n\n${text.msg}\n\nYour portal: ${portal}\n\nBlackline Motors\n${site.phoneDisplay}`,
  });
  back(
    id,
    "ok",
    `Decision saved (${stage === "applicant" ? "more info requested" : stage}).${sent ? ` Emailed ${c.email}.` : " Email didn't send; they'll see it in the portal."}`,
  );
}

// ---------- vehicle options ----------

function safeName(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/-+/g, "-").slice(-80);
}

export async function createOptionPhotoUpload(fileName: string, customerId?: string) {
  await requireAdmin();
  if (!customerId) return { error: "Missing customer." };
  const path = `customers/${customerId}/options/${Date.now()}-${safeName(fileName)}`;
  const { data, error } = await adminClient().storage.from("portal").createSignedUploadUrl(path);
  if (error || !data) return { error: "Upload is unavailable right now." };
  return { path: data.path, token: data.token };
}

const optionSchema = z.object({
  vehicle_year: z.coerce.number().int().min(1950).max(2100).optional(),
  vehicle_make: z.string().trim().min(1).max(40),
  vehicle_model: z.string().trim().min(1).max(60),
  vehicle_trim: z.string().trim().max(60).optional(),
  mileage: z.coerce.number().int().min(0).max(2_000_000).optional(),
  frequency: z.enum(["monthly", "biweekly", "weekly"]),
  vehicle_class: z.enum(["car", "v8", "diesel"]),
  term_payments: z.coerce.number().int().min(1).max(520).optional(),
  care_plan_note: z.string().trim().max(120).optional(),
  description: z.string().trim().max(2000).optional(),
});

export async function addVehicleOption(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "customer_id");
  const raw = Object.fromEntries(
    [...formData.entries()].filter(([, v]) => typeof v === "string" && v.trim() !== ""),
  );
  const parsed = optionSchema.safeParse(raw);
  const payment = toCents(formData.get("payment"));
  const down = toCents(formData.get("down_payment") || "0");
  const cash = formData.get("cash_price") ? toCents(formData.get("cash_price")) : null;
  if (!parsed.success || !(payment > 0) || !(down >= 0) || (cash !== null && !(cash > 0))) {
    back(id, "error", "Add the make, model, vehicle class and payment amount (numbers only for dollars).");
  }
  // The payment entered is the full amount the customer pays, with the
  // required Essential Care Plan included (like Brandon: $561 rent + $39 = $600).
  const cls = VEHICLE_CLASSES[parsed.data!.vehicle_class];
  const rental = payment - cls.essentialCents;
  if (rental <= 0) back(id, "error", `Payment must be more than the $${cls.essentialCents / 100} Essential Care Plan.`);
  const photo = str(formData, "storage_path");
  if (photo && !photo.startsWith(`customers/${id}/options/`)) back(id, "error", "Photo upload failed.");
  const d = parsed.data!;
  const { error } = await adminClient()
    .from("vehicle_options")
    .insert({
      customer_id: id,
      status: "draft",
      vehicle_year: d.vehicle_year ?? null,
      vehicle_make: d.vehicle_make,
      vehicle_model: d.vehicle_model,
      vehicle_trim: d.vehicle_trim ?? null,
      mileage: d.mileage ?? null,
      photo_path: photo || null,
      description: d.description ?? null,
      cash_price_cents: cash,
      down_payment_cents: down,
      payment_cents: payment,
      frequency: d.frequency,
      term_payments: d.term_payments ?? null,
      vehicle_class: d.vehicle_class,
      rental_cents: rental,
      care_essential_cents: cls.essentialCents,
      care_plus_cents: cls.plusCents,
      care_plan_note:
        d.care_plan_note ??
        `Iron Ridge Care Plan Essential included ($${cls.essentialCents / 100}/mo); Plus available for $${(cls.plusCents - cls.essentialCents) / 100}/mo more`,
    });
  if (error) back(id, "error", error.message);
  back(id, "ok", "Option saved as a draft. Add more, then click Send options.");
}

export async function sendOptions(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "customer_id");
  const customer = await loadCustomer(id);
  if (!customer || customer.stage !== "approved") back(id, "error", "Approve the application before sending options.");
  const r = await offerDrafts(customer!, await baseUrl());
  if (r.error) back(id, "error", r.error);
  if (!r.count) back(id, "error", "There are no draft options to send.");
  back(
    id,
    "ok",
    `${r.count} option${r.count === 1 ? "" : "s"} sent. They expire ${prettyDateTime(r.expires.toISOString())}.${r.emailed ? "" : " The email didn't send; they'll see them in the portal."}`,
  );
}

export async function removeOption(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "customer_id");
  const optionId = str(formData, "option_id");
  const db = adminClient();
  const { data } = await db
    .from("vehicle_options")
    .select("status, photo_path")
    .eq("id", optionId)
    .eq("customer_id", id)
    .maybeSingle();
  if (!data) back(id, "error", "Option not found.");
  if (data!.status === "draft") {
    if (data!.photo_path) await db.storage.from("portal").remove([data!.photo_path]);
    await db.from("vehicle_options").delete().eq("id", optionId);
    back(id, "ok", "Draft deleted.");
  }
  if (data!.status === "offered") {
    await db.from("vehicle_options").update({ status: "withdrawn" }).eq("id", optionId);
    back(id, "ok", "Option withdrawn. The customer can no longer pick it.");
  }
  back(id, "error", "That option can't be changed now.");
}

// ---------- after purchase: fill and send the PandaDoc packet ----------

const purchaseSchema = z.object({
  option_id: z.string().uuid(),
  agreement_number: z.string().trim().min(3).max(40),
  vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN must be 17 characters"),
  odometer: z.string().trim().min(1).max(20),
  color: z.string().trim().max(40).optional(),
  engine: z.string().trim().max(80).optional(),
  damage: z.string().trim().max(200).optional(),
  delivery_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  first_due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
const CONDITION_KEYS = ["Exterior", "Interior", "Tires", "Brakes", "Keys", "WarningLights", "OilChange", "RepairsMade"] as const;

export async function finalizePurchase(formData: FormData) {
  await requireAdmin();
  const id = str(formData, "customer_id");
  const raw = Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string" && v.trim() !== ""));
  const parsed = purchaseSchema.safeParse(raw);
  if (!parsed.success) back(id, "error", parsed.error.issues[0]?.message ?? "Check the purchase details.");
  const d = parsed.data!;
  const customer = await loadCustomer(id);
  const db = adminClient();
  const { data: o } = await db.from("vehicle_options").select("*").eq("id", d.option_id).eq("customer_id", id).maybeSingle();
  const option = o as VehicleOption | null;
  if (!customer || !option || option.status !== "selected") back(id, "error", "No picked vehicle found.");

  if (!option!.care_essential_cents || !option!.rental_cents || !option!.vehicle_class) {
    back(id, "error", "This option has no Care Plan split or vehicle class, so the contract would be wrong. Withdraw it, add it again with a vehicle class, and have the customer pick it.");
  }

  const purchase: Purchase = {
    vin: d.vin,
    odometer: d.odometer,
    color: d.color,
    engine: d.engine,
    damage: d.damage,
    deliveryDate: d.delivery_date,
    firstDueDate: d.first_due_date,
    condition: Object.fromEntries(CONDITION_KEYS.map((k) => [k, str(formData, `cond_${k}`)])),
  };

  // 1. Portal agreement (pending until delivery), so payments and documents work.
  const opt = option!;
  const { error: agErr } = await db.from("agreements").insert({
    customer_id: id,
    agreement_number: d.agreement_number,
    status: "pending",
    vehicle_year: opt.vehicle_year,
    vehicle_make: opt.vehicle_make,
    vehicle_model: opt.vehicle_model,
    vehicle_trim: opt.vehicle_trim,
    vin: d.vin,
    start_date: d.delivery_date,
    first_due_date: d.first_due_date,
    frequency: opt.frequency,
    term_payments: opt.term_payments ?? 24,
    rental_payment_cents: opt.rental_cents ?? opt.payment_cents - (opt.care_essential_cents ?? 0),
    care_plan_tier: "Essential",
    care_plan_cents: opt.care_essential_cents ?? 0,
    down_payment_cents: opt.down_payment_cents,
    cash_price_cents: opt.cash_price_cents,
    // Schedule and Care Plan are chosen at signing; record them under "Signing choices".
    terms_confirmed: false,
    rate_card: rateCard(
      opt.rental_cents ?? opt.payment_cents - (opt.care_essential_cents ?? 0),
      opt.care_essential_cents ?? 0,
      opt.care_plus_cents ?? opt.care_essential_cents ?? 0,
      opt.term_payments ?? 24,
    ),
    late_fee_cents: 500,
    grace_days: 5,
    default_days: FEES.defaultDays,
    reinstatement_fee_cents: FEES.reinstatementCents,
    returned_fee_cents: FEES.returnedCents,
    notes: "Created from the portal after purchase. Payment schedule and Care Plan are chosen at signing.",
  });
  if (agErr) back(id, "error", `Agreement not saved: ${agErr.message}`);
  await db.from("vehicle_options").update({ vin: d.vin }).eq("id", opt.id);

  // 2. PandaDoc packet: fill the draft (or create it) as a DRAFT only.
  // Michael reviews every packet in PandaDoc and sends it himself.
  let pdNote = "";
  if (pandadocEnabled()) {
    try {
      const docs = await loadDocuments(id);
      let docId = opt.pandadoc_document_id;
      if (docId) {
        await updateTokens(docId, buildTokens(customer!, opt, docs, purchase));
      } else {
        docId = await createDraft(customer!, opt, docs, purchase);
      }
      await db.from("vehicle_options").update({ pandadoc_document_id: docId, pandadoc_status: "draft" }).eq("id", opt.id);
      // Link the packet to the agreement so the customer's "Review & sign" opens it after Michael sends it.
      await db.from("agreements").update({ pandadoc_document_id: docId }).eq("agreement_number", d.agreement_number);
      pdNote = ` PandaDoc draft ready for your review: ${pandadocUrl(docId)}`;
    } catch (err) {
      await db
        .from("vehicle_options")
        .update({ pandadoc_status: `error: ${err instanceof Error ? err.message.slice(0, 200) : "unknown"}` })
        .eq("id", opt.id);
      pdNote = ` PandaDoc draft wasn't created (${err instanceof Error ? err.message.slice(0, 120) : "error"}).`;
    }
  } else {
    pdNote = " No PandaDoc packet created: waiting on the updated v5 template.";
  }

  await db.from("customers").update({ stage: "customer" }).eq("id", id);
  await postAutoMessage(
    id,
    `Your ${optionName(opt)} is secured. We're preparing your agreement packet for signing. Delivery is planned for ${prettyDate(d.delivery_date)}. You'll need full-coverage insurance with Blackline Motors LLC listed before delivery; upload it under Insurance.`,
  );
  redirect(`/portal/admin/customers/${id}?ok=${q(`Agreement ${d.agreement_number} created.${pdNote}`)}`);
}
