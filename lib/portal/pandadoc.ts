import { money } from "./account";
import { optionName } from "./applications";
import { VEHICLE_CLASSES, isVehicleClass, rateCard } from "./pricing";
import type { Customer, PortalDocument, VehicleOption } from "./types";

// PandaDoc REST calls for the "Blackline Motors – RTO Packet (v5)" template.
// Env: PANDADOC_API_KEY (required), PANDADOC_TEMPLATE_ID, PANDADOC_FOLDER_ID.

const API = "https://api.pandadoc.com/public/v1";
const TEMPLATE = process.env.PANDADOC_TEMPLATE_ID || "7CV3gqsyavTfuyyF2cESYm";
const FOLDER = process.env.PANDADOC_FOLDER_ID || "QQ7ndgSSCky7vgBHPoYFLj";
// Signing order (Michael, 11/30/2026): Michael reviews and signs first for Blackline and
// Iron Ridge (in parallel), then the packet goes to the customer.
const BLACKLINE_SIGNER = { email: "mike@blacklinemotorsco.com", first_name: "Michael", last_name: "Conklin", role: "Blackline Motors LLC", signing_order: 1 };
const IRON_RIDGE_SIGNER = { email: "mike@ironridgeservice.com", first_name: "Michael", last_name: "Conklin", role: "Iron Ridge Service LLC", signing_order: 1 };

// Michael confirmed the v5 template (weekly / every-2-weeks / monthly choice and
// Colorado fees) on 2026-11-30. Packets are still DRAFTS only: he reviews and sends.
export const TEMPLATE_CONFIRMED = true; // confirmed by Michael 2026-11-30

export function pandadocEnabled() {
  return Boolean(process.env.PANDADOC_API_KEY) && TEMPLATE_CONFIRMED;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `API-Key ${process.env.PANDADOC_API_KEY}`,
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`PandaDoc ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? {} : await res.json()) as T;
}

export type Purchase = {
  vin: string;
  odometer: string;
  color?: string;
  engine?: string;
  damage?: string;
  deliveryDate: string; // YYYY-MM-DD
  firstDueDate: string; // YYYY-MM-DD
  condition: Partial<Record<"Exterior" | "Interior" | "Tires" | "Brakes" | "Keys" | "WarningLights" | "OilChange" | "RepairsMade", string>>;
};

const usd = (cents: number | null | undefined) => (cents === null || cents === undefined ? "" : money(cents));

function prettyLongDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
}
function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
function addMonths(iso: string, months: number) {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(d, last));
  return dt.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export type GpsInfo = { device?: string | null; serial?: string | null; installedOn?: string | null; installedBy?: string | null };

export function buildTokens(
  customer: Customer,
  o: VehicleOption,
  docs: PortalDocument[],
  purchase?: Purchase,
  gps?: GpsInfo,
) {
  const term = o.term_payments ?? 24;
  const rental = o.rental_cents ?? Math.max(0, o.payment_cents - (o.care_essential_cents ?? 0));
  const ess = o.care_essential_cents ?? 0;
  const plus = o.care_plus_cents ?? ess;
  const rentalTotal = rental * term;
  const down = o.down_payment_cents ?? 0;
  const cls = isVehicleClass(o.vehicle_class) ? VEHICLE_CLASSES[o.vehicle_class].label : "";
  const has = (kind: string) => docs.some((d) => d.kind === kind);
  const address = [customer.address_line1, customer.address_line2, customer.city, [customer.state, customer.zip].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");

  const t: Record<string, string> = {
    "Lessee.Name": customer.full_name,
    "Lessee.Email": customer.email,
    "Lessee.Phone": customer.phone ?? "",
    "Lessee.Address": address,
    "Lessee.Employer": customer.application.employer ?? "",
    "Vehicle.Description": optionName(o),
    "Vehicle.Class": cls,
    "Vehicle.CashPrice": usd(o.cash_price_cents),
    "Vehicle.DownPayment": usd(down),
    "Vehicle.AuctionSource": o.source ?? "",
    "Vehicle.AuctionLot": o.lot ?? "",
    "Rental.Monthly": usd(rental),
    "Rental.Total": usd(rentalTotal),
    "Rental.OverCash": usd(rentalTotal - (o.cash_price_cents ?? 0)),
    "CarePlan.Essential": usd(ess),
    "CarePlan.Plus": usd(plus),
    "CarePlan.EssentialTotal": usd(ess * term),
    "CarePlan.PlusTotal": usd(plus * term),
    "Payment.Essential": usd(rental + ess),
    "Payment.Plus": usd(rental + plus),
    "Total.Essential": usd(rentalTotal + ess * term),
    "Total.Plus": usd(rentalTotal + plus * term),
    "DueAtSigning.Essential": usd(rental + ess + down),
    "DueAtSigning.Plus": usd(rental + plus + down),
    "Term.Monthly": String(term),
    "Office.Decision": customer.decided_at ? "Approved" : "",
    "Office.DocumentsProvided": [
      `Driver's license ${has("license") ? "✓" : "—"}`,
      `Pay stubs ${has("income") ? "✓" : "—"}`,
      `Proof of address ${has("residence") ? "✓" : "—"}`,
      "Proof of full-coverage insurance: pending (required before delivery)",
    ].join(" · "),
  };
  // Every-2-weeks and weekly choices (Brandon-style rate card).
  const card = rateCard(rental, ess, plus, term);
  for (const [f, key] of [["biweekly", "Biweekly"], ["weekly", "Weekly"]] as const) {
    const r = card[f]!;
    const rTotal = r.rentalCents * r.payments;
    Object.assign(t, {
      [`Term.${key}`]: String(r.payments),
      [`Rental.${key}`]: usd(r.rentalCents),
      [`Rental.Total${key}`]: usd(rTotal),
      [`Rental.OverCash${key}`]: usd(rTotal - (o.cash_price_cents ?? 0)),
      [`CarePlan.Essential${key}`]: usd(r.essentialCents),
      [`CarePlan.Plus${key}`]: usd(r.plusCents),
      [`Payment.Essential${key}`]: usd(r.rentalCents + r.essentialCents),
      [`Payment.Plus${key}`]: usd(r.rentalCents + r.plusCents),
      [`Total.Essential${key}`]: usd((r.rentalCents + r.essentialCents) * r.payments),
      [`Total.Plus${key}`]: usd((r.rentalCents + r.plusCents) * r.payments),
    });
  }
  if (purchase) {
    Object.assign(t, {
      "Vehicle.VIN": purchase.vin,
      "Vehicle.Odometer": purchase.odometer,
      "Vehicle.Color": purchase.color ?? "",
      "Vehicle.Engine": purchase.engine ?? "",
      "Vehicle.Damage": purchase.damage ?? "",
      "Delivery.Date": prettyLongDate(purchase.deliveryDate),
      "Payment.FirstDueDate": prettyLongDate(purchase.firstDueDate),
      "Payment.DueDay": ordinal(Number(purchase.firstDueDate.slice(8, 10))), // template reads "the [Payment.DueDay] of each month"
      "Payment.FinalDate": prettyLongDate(addMonths(purchase.firstDueDate, term - 1)),
      "Payment.FinalDateBiweekly": prettyLongDate(addDays(purchase.firstDueDate, 14 * (card.biweekly!.payments - 1))),
      "Payment.FinalDateWeekly": prettyLongDate(addDays(purchase.firstDueDate, 7 * (card.weekly!.payments - 1))),
    });
    for (const [k, v] of Object.entries(purchase.condition)) if (v) t[`Condition.${k}`] = v;
  }
  if (gps?.device) t["GPS.Device"] = gps.device;
  if (gps?.serial) t["GPS.Serial"] = gps.serial;
  if (gps?.installedOn) t["GPS.InstallDate"] = prettyLongDate(gps.installedOn);
  if (gps?.installedBy) t["GPS.InstalledBy"] = gps.installedBy;
  // Leave any token without a recorded value blank. Never guess.
  return Object.entries(t)
    .filter(([, value]) => value !== "")
    .map(([name, value]) => ({ name, value }));
}

function splitName(full: string) {
  const parts = full.trim().split(/\s+/);
  return { first_name: parts[0] ?? full, last_name: parts.slice(1).join(" ") || "-" };
}

export async function createDraft(customer: Customer, o: VehicleOption, docs: PortalDocument[], purchase?: Purchase) {
  const doc = await call<{ id: string; status: string }>("/documents", {
    method: "POST",
    body: JSON.stringify({
      name: `${customer.full_name} – RTO Packet – ${optionName(o)}`,
      template_uuid: TEMPLATE,
      folder_uuid: FOLDER,
      recipients: [
        BLACKLINE_SIGNER,
        IRON_RIDGE_SIGNER,
        { email: customer.email, ...splitName(customer.full_name), role: "Lessee", signing_order: 2 },
      ],
      tokens: buildTokens(customer, o, docs, purchase),
      metadata: { portal_customer_id: customer.id, portal_option_id: o.id },
      tags: ["blackline-portal"],
    }),
  });
  return doc.id;
}

export async function waitForDraft(id: string, tries = 10) {
  for (let i = 0; i < tries; i++) {
    const s = await call<{ status: string }>(`/documents/${id}`);
    if (s.status === "document.draft") return true;
    if (s.status !== "document.uploaded") return false;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

export async function updateTokens(id: string, tokens: { name: string; value: string }[]) {
  await call(`/documents/${id}`, { method: "PATCH", body: JSON.stringify({ tokens }) });
}

export async function sendDocument(id: string, firstName: string) {
  await call(`/documents/${id}/send`, {
    method: "POST",
    body: JSON.stringify({
      subject: "Your Blackline Motors rent-to-own agreement",
      message: `Hi ${firstName}, here is your rent-to-own agreement packet from Blackline Motors. Please review every page, choose your Care Plan (Essential or Plus), and sign. Questions? Call or text 720-614-8248.`,
      silent: false,
    }),
  });
}

// Status of a PandaDoc document ("document.draft", "document.sent", "document.completed", ...).
export async function documentStatus(id: string) {
  const d = await call<{ status: string }>(`/documents/${id}`);
  return d.status;
}

// Statuses in which a recipient can open and sign the document.
export const SIGNABLE = new Set(["document.sent", "document.viewed", "document.waiting_approval", "document.approved", "document.waiting_pay"]);

// One-hour signing session for a recipient of a document Michael has already sent.
// The customer signs inside PandaDoc's secure page; nothing is sent by the portal.
export async function signingLink(id: string, recipientEmail: string) {
  const s = await call<{ id: string }>(`/documents/${id}/session`, {
    method: "POST",
    body: JSON.stringify({ recipient: recipientEmail, lifetime: 3600 }),
  });
  return `https://app.pandadoc.com/s/${s.id}`;
}

export const pandadocUrl = (id: string) => `https://app.pandadoc.com/a/#/documents/${id}`;
