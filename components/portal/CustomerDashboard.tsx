import Link from "next/link";
import { Badge, ButtonLink, Card, Notice, Stat } from "./ui";
import { SubmitButton } from "./SubmitButton";
import {
  daysBetween,
  denverToday,
  frequencyLabel,
  money,
  nextService,
  prettyDate,
  vehicleName,
  vehicleStatusLabel,
  SERVICE_MILES,
  SERVICE_MONTHS,
} from "@/lib/portal/account";
import { insuranceOk, type AgreementAccount } from "@/lib/portal/data";
import { requestPayoff } from "@/app/portal/actions";
import { site } from "@/lib/site";
import type { InsurancePolicy, ServiceVisit } from "@/lib/portal/types";

const per = { monthly: "month", biweekly: "2 weeks", weekly: "week" } as const;

function InsuranceRequirements() {
  return (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
      <li>Full coverage: liability at Colorado minimums, plus comprehensive and collision</li>
      <li>Comprehensive and collision deductibles of $1,000 or less (or the limit in your signed agreement)</li>
      <li>Blackline Motors LLC listed as additional insured and loss payee</li>
    </ul>
  );
}

// The customer's dashboard. Also rendered read-only in the admin preview.
export function CustomerDashboard({
  account,
  insurance,
  visits,
  preview = false,
}: {
  account: AgreementAccount;
  insurance: InsurancePolicy[];
  visits: ServiceVisit[];
  preview?: boolean;
}) {
  const { agreement: a, summary: s } = account;
  const today = denverToday();
  const policy = insurance[0];
  const insured = insuranceOk(insurance, today);
  const expiresIn = policy?.expires_on ? daysBetween(today, policy.expires_on) : null;
  const service = nextService(a, visits);
  const rows = a.rate_card ? (["monthly", "biweekly", "weekly"] as const).filter((f) => a.rate_card?.[f]) : [];

  return (
    <>
      {s.termsPending && (
        <Notice>
          <strong>Agreement pending signature.</strong> You&apos;ll choose your payment schedule and your Iron Ridge
          Care Plan (Essential or Plus) when you sign
          {a.start_date ? ` on ${prettyDate(a.start_date)}` : ""}. Your first payment is due at signing.
          {a.pandadoc_document_id && !preview && (
            <>
              {" "}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/portal/sign" className="font-semibold underline">
                Review &amp; sign your agreement
              </a>
            </>
          )}
          {a.pandadoc_document_id && preview && <span className="font-semibold"> [Review &amp; sign link shown here]</span>}
        </Notice>
      )}
      {!insured && (a.status === "pending" || a.status === "active") && (
        <Notice tone="error">
          <strong>Insurance missing.</strong>{" "}
          {a.status === "pending"
            ? "Keys can't be released until we receive and approve your proof of insurance."
            : "Your vehicle must stay insured at all times. Upload your current proof of insurance."}
          <InsuranceRequirements />
          <Link href="/portal/insurance" className="mt-2 inline-block font-semibold underline">
            Upload your insurance card or declarations page
          </Link>
        </Notice>
      )}
      {!s.termsPending && a.status === "pending" && (
        <Notice>Your agreement is being finalized. Payments start once your vehicle is delivered.</Notice>
      )}
      {a.status === "completed" && (
        <Notice tone="success">
          All payments are complete. Congratulations, the {vehicleName(a)} is yours. We&apos;ll be in touch about the
          title.
        </Notice>
      )}
      {a.status === "active" && s.daysLate > 0 && (
        <Notice tone={s.pastGrace ? "error" : "warning"}>
          Your payment is {s.daysLate} {s.daysLate === 1 ? "day" : "days"} past due.{" "}
          {s.pastGrace
            ? `Please pay now or call ${site.phoneDisplay} today. A late fee applies under your agreement.`
            : `Payments made within ${a.grace_days} days of the due date avoid a late fee.`}
        </Notice>
      )}
      {s.pendingTotalCents > 0 && (
        <Notice>
          {money(s.pendingTotalCents)} in bank payments is processing. Bank payments usually take 3–5 business days to
          clear.
        </Notice>
      )}

      {!s.termsPending && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Due now"
              value={money(s.amountDueNowCents)}
              tone={s.amountDueNowCents > 0 ? "alert" : "good"}
              hint={s.amountDueNowCents > 0 ? "Includes any past-due amount" : "You're all caught up"}
            />
            <Stat
              label="Next payment"
              value={s.nextInstallment ? money(s.nextInstallment.totalCents - s.nextInstallment.paidCents) : "—"}
              hint={s.nextInstallment ? `Due ${prettyDate(s.nextInstallment.dueDate)}` : "No payments left"}
            />
            <Stat label="Payments made" value={`${s.paymentsCompleted} of ${a.term_payments}`} hint={`${s.paymentsRemaining} to go`} />
            <Stat
              label="Left to ownership"
              value={money(s.remainingToOwnershipCents)}
              hint={
                <>
                  If you make every scheduled payment
                  {a.status === "active" && !preview && (
                    <form action={requestPayoff} className="mt-3">
                      <SubmitButton variant="secondary" pendingText="Requesting…" className="w-full !min-h-9 !px-3 !py-1.5 !text-xs">
                        Request early payoff
                      </SubmitButton>
                    </form>
                  )}
                </>
              }
            />
          </div>
          <Card>
            <div className="mb-2 flex justify-between text-sm font-bold">
              <span>Progress to ownership</span>
              <span>{s.progressPct}%</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-gray-200">
              <div className="h-full bg-blackline-red" style={{ width: `${s.progressPct}%` }} />
            </div>
            {!preview && (
              <div className="mt-5 flex flex-wrap gap-3">
                {a.status === "active" && <ButtonLink href="/portal/payments">Make a payment</ButtonLink>}
                <ButtonLink href="/portal/insurance" variant="secondary">
                  Upload insurance
                </ButtonLink>
                <ButtonLink href="/portal/messages" variant="secondary">
                  Message us
                </ButtonLink>
              </div>
            )}
          </Card>
        </>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Your vehicle" aside={<Badge tone={a.vehicle_status === "delivered" ? "good" : "warn"}>{vehicleStatusLabel[a.vehicle_status ?? "delivered"]}</Badge>}>
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">Vehicle</dt>
            <dd className="font-semibold">{vehicleName(a)}</dd>
            {a.vehicle_color && (
              <>
                <dt className="text-gray-500">Color</dt>
                <dd className="capitalize">{a.vehicle_color}</dd>
              </>
            )}
            {a.vehicle_engine && (
              <>
                <dt className="text-gray-500">Engine</dt>
                <dd>{a.vehicle_engine}</dd>
              </>
            )}
            <dt className="text-gray-500">VIN</dt>
            <dd className="font-mono">{a.vin || "—"}</dd>
            <dt className="text-gray-500">Agreement</dt>
            <dd>
              {a.agreement_number}
              {s.termsPending && <span className="text-gray-500"> · pending signature</span>}
            </dd>
            <dt className="text-gray-500">{a.vehicle_status === "delivered" ? "Delivered" : "Delivery"}</dt>
            <dd>{a.start_date ? prettyDate(a.start_date) : "Pending"}</dd>
            <dt className="text-gray-500">Odometer at delivery</dt>
            <dd>{a.delivery_odometer !== null ? `${a.delivery_odometer.toLocaleString("en-US")} mi` : "Recorded at delivery"}</dd>
            {a.current_odometer !== null && a.odometer_updated_on && (
              <>
                <dt className="text-gray-500">Latest mileage</dt>
                <dd>
                  {a.current_odometer.toLocaleString("en-US")} mi
                  <span className="text-gray-500"> · {prettyDate(a.odometer_updated_on)}</span>
                </dd>
              </>
            )}
            {!s.termsPending && (
              <>
                <dt className="text-gray-500">Autopay</dt>
                <dd>{a.autopay ? "On" : "Off"}</dd>
              </>
            )}
          </dl>
        </Card>

        {s.termsPending ? (
          <Card title="Your payment options">
            <p className="mb-3 text-sm text-gray-600">
              Cash price {a.cash_price_cents ? money(a.cash_price_cents) : "pending"} ·{" "}
              {a.down_payment_cents > 0 ? `${money(a.down_payment_cents)} down` : "$0 down"}. Every payment has two line
              items: the vehicle rental payment and the Iron Ridge Care Plan.
            </p>
            {rows.length === 0 ? (
              <p className="text-sm text-gray-600">Your payment options will show here before you sign.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500">
                      <th className="py-2 pr-2">Schedule</th>
                      <th className="py-2 pr-2">Rental</th>
                      <th className="py-2 pr-2">+ Essential</th>
                      <th className="py-2 pr-2">+ Plus</th>
                      <th className="py-2"># payments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((f) => {
                      const r = a.rate_card![f]!;
                      return (
                        <tr key={f} className="border-b border-gray-100">
                          <td className="py-2 pr-2 font-semibold">{frequencyLabel[f]}</td>
                          <td className="py-2 pr-2">{money(r.rentalCents)}</td>
                          <td className="py-2 pr-2">
                            {money(r.essentialCents)} <span className="text-gray-500">= {money(r.rentalCents + r.essentialCents)}</span>
                          </td>
                          <td className="py-2 pr-2">
                            {money(r.plusCents)} <span className="text-gray-500">= {money(r.rentalCents + r.plusCents)}</span>
                          </td>
                          <td className="py-2">{r.payments}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-3 text-xs text-gray-500">
              Your schedule and balance appear here once your choices are recorded at signing. Final terms are in your
              signed agreement.
            </p>
          </Card>
        ) : (
          <Card title="Your payment">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt>Vehicle rental payment</dt>
                <dd>{money(a.rental_payment_cents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>
                  Iron Ridge Care Plan ({a.care_plan_tier})
                  <span className="block text-xs text-gray-500">Provided by Iron Ridge Service LLC</span>
                </dt>
                <dd>{money(a.care_plan_cents)}</dd>
              </div>
              <div className="flex justify-between border-t border-gray-200 pt-2 font-bold">
                <dt>Total each {per[a.frequency]}</dt>
                <dd>{money(a.rental_payment_cents + a.care_plan_cents)}</dd>
              </div>
              {a.down_payment_cents > 0 && a.down_payment_installments > 0 && (
                <p className="text-xs text-gray-500">
                  Plus your {money(a.down_payment_cents)} down payment, split across your first {a.down_payment_installments}{" "}
                  payments.
                </p>
              )}
            </dl>
            {s.earlyPurchaseCents !== null && (
              <div className="mt-4 rounded-md bg-gray-50 p-3 text-sm">
                <span className="font-bold">Early purchase option today: </span>
                {money(s.earlyPurchaseCents + s.pastDueCents)}
                {s.pastDueCents > 0 && (
                  <span className="block text-xs text-gray-600">
                    {money(s.earlyPurchaseCents)} purchase price + {money(s.pastDueCents)} past due
                  </span>
                )}
                <span className="mt-1 block text-xs text-gray-500">
                  The lesser of the cash price minus {Number(a.early_purchase_credit_pct)}% of rental payments made, or
                  your remaining rental payments, plus anything past due. Care Plan payments don&apos;t count toward it.
                  Updates as payments post.
                </span>
              </div>
            )}
          </Card>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Iron Ridge Care Plan">
          <dl className="grid grid-cols-[auto,1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-gray-500">Plan</dt>
            <dd>{s.termsPending ? "Chosen at signing (Essential or Plus)" : a.care_plan_tier}</dd>
            <dt className="text-gray-500">Service</dt>
            <dd>
              Every {SERVICE_MONTHS} months or {SERVICE_MILES.toLocaleString("en-US")} miles, whichever comes first
            </dd>
            <dt className="text-gray-500">Next service</dt>
            <dd>
              {service
                ? `${prettyDate(service.dueDate)} or ${service.dueMiles.toLocaleString("en-US")} mi`
                : "Scheduled from your delivery date and mileage"}
            </dd>
            {service?.lastVisit && (
              <>
                <dt className="text-gray-500">Last service</dt>
                <dd>
                  {prettyDate(service.lastVisit.visit_date)} · {service.lastVisit.odometer.toLocaleString("en-US")} mi
                </dd>
              </>
            )}
          </dl>
          {!preview && (
            // eslint-disable-next-line @next/next/no-html-link-for-pages
            <a
              href="/portal/care-plan"
              className="mt-4 inline-block rounded bg-blackline-black px-4 py-2 text-sm font-bold uppercase tracking-wide text-white"
            >
              Open my Care Plan account ↗
            </a>
          )}
          <p className="mt-2 text-xs text-gray-500">
            Service visits, appointments, inspection reports and repair estimates from Iron Ridge Service.
          </p>
        </Card>

        <Card title="Insurance" aside={insured ? <Badge tone="good">on file</Badge> : <Badge tone="alert">missing</Badge>}>
          {!policy && <p className="text-sm text-gray-700">We don&apos;t have your proof of insurance yet.</p>}
          {policy && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-semibold">{policy.carrier}</span>
              <Badge tone={policy.status === "approved" ? "good" : policy.status === "rejected" ? "alert" : "warn"}>
                {policy.status === "submitted" ? "under review" : policy.status}
              </Badge>
              <span>Expires {prettyDate(policy.expires_on)}</span>
              {expiresIn !== null && expiresIn <= 30 && (
                <span className="font-semibold text-blackline-red">
                  {expiresIn < 0 ? "Expired. Upload your current policy." : `Expires in ${expiresIn} days. Upload your renewal.`}
                </span>
              )}
            </div>
          )}
          {!insured && <InsuranceRequirements />}
        </Card>
      </div>

      <Card title="Your agreement terms">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          <li>
            <span className="font-semibold">Late fee:</span>{" "}
            {s.termsPending && rows.length > 0 ? (
              <>
                {rows
                  .map((f) => {
                    const r = a.rate_card![f]!;
                    return `${money(r.lateFeeCents)} on ${frequencyLabel[f].toLowerCase()} payments more than ${r.graceDays} days late`;
                  })
                  .join("; ")}
                . Once per late payment.
              </>
            ) : (
              <>
                {money(a.late_fee_cents)} if a payment is more than {a.grace_days} days late, once per late payment.
              </>
            )}
          </li>
          <li>
            <span className="font-semibold">Returned payment fee:</span>{" "}
            {a.returned_fee_cents > 0 ? money(a.returned_fee_cents) : "None"}
          </li>
          <li>
            <span className="font-semibold">Reinstatement:</span> {money(a.reinstatement_fee_cents)} plus missed payments and
            late fees
          </li>
          <li>
            <span className="font-semibold">Default:</span> a payment more than {a.default_days} days late. Any starter
            interrupt happens only after 7 days&apos; written notice by text and email.
          </li>
        </ul>
        <p className="mt-3 text-xs text-gray-500">
          Rent-to-own agreement, not a loan. Your signed agreement controls if anything here differs.
        </p>
      </Card>
    </>
  );
}
