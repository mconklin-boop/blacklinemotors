import { Badge, Card, Label, Table, inputClass } from "./ui";
import { SubmitButton } from "./SubmitButton";
import { denverToday, frequencyLabel, money, nextService, prettyDate } from "@/lib/portal/account";
import { addServiceVisit, recordSigningChoices, saveVehicleDetails } from "@/app/portal/admin/delivery-actions";
import type { Agreement, ServiceVisit } from "@/lib/portal/types";

export function SigningChoicesCard({ customerId, a }: { customerId: string; a: Agreement }) {
  const rows = (["monthly", "biweekly", "weekly"] as const).filter((f) => a.rate_card?.[f]);
  return (
    <Card title="Signing choices" aside={<Badge tone="warn">pending signature</Badge>}>
      <p className="mb-4 text-sm text-gray-600">
        No payment schedule exists until the customer&apos;s payment frequency and Care Plan tier are recorded. Enter
        them from the signed packet. The rate card below comes from this agreement.
      </p>
      {rows.length > 0 && (
        <div className="mb-5">
          <Table head={["Schedule", "Rental", "Essential", "Plus", "Payments", "Late fee"]}>
            {rows.map((f) => {
              const r = a.rate_card![f]!;
              return (
                <tr key={f}>
                  <td className="px-2 py-2 font-semibold">{frequencyLabel[f]}</td>
                  <td className="px-2 py-2">{money(r.rentalCents)}</td>
                  <td className="px-2 py-2">{money(r.essentialCents)} = {money(r.rentalCents + r.essentialCents)}</td>
                  <td className="px-2 py-2">{money(r.plusCents)} = {money(r.rentalCents + r.plusCents)}</td>
                  <td className="px-2 py-2">{r.payments}</td>
                  <td className="px-2 py-2">{money(r.lateFeeCents)} after {r.graceDays} days</td>
                </tr>
              );
            })}
          </Table>
        </div>
      )}
      <form action={recordSigningChoices} className="grid gap-4 sm:grid-cols-4 sm:items-end">
        <input type="hidden" name="customer_id" value={customerId} />
        <input type="hidden" name="agreement_id" value={a.id} />
        <Label text="Payment schedule *">
          <select name="frequency" required defaultValue="" className={inputClass}>
            <option value="" disabled>Choose…</option>
            {rows.map((f) => (
              <option key={f} value={f}>{frequencyLabel[f]}</option>
            ))}
          </select>
        </Label>
        <Label text="Care Plan tier *">
          <select name="care_plan_tier" required defaultValue="" className={inputClass}>
            <option value="" disabled>Choose…</option>
            <option>Essential</option>
            <option>Plus</option>
          </select>
        </Label>
        <Label text="First payment due *">
          <input name="first_due_date" type="date" required defaultValue={a.first_due_date} className={inputClass} />
        </Label>
        <SubmitButton pendingText="Saving…">Record & build schedule</SubmitButton>
      </form>
    </Card>
  );
}

export function VehicleDetailsCard({ customerId, a }: { customerId: string; a: Agreement }) {
  return (
    <Card title="Vehicle, delivery & GPS (admin only)">
      <form action={saveVehicleDetails} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <input type="hidden" name="customer_id" value={customerId} />
        <input type="hidden" name="agreement_id" value={a.id} />
        <Label text="Vehicle status">
          <select name="vehicle_status" defaultValue={a.vehicle_status} className={inputClass}>
            <option value="sourcing">Being sourced</option>
            <option value="reconditioning">Reconditioning</option>
            <option value="ready">Ready for delivery</option>
            <option value="delivered">Delivered</option>
          </select>
        </Label>
        <Label text="Ready for delivery on">
          <input name="ready_on" type="date" defaultValue={a.ready_on ?? ""} className={inputClass} />
        </Label>
        <Label text="Color">
          <input name="vehicle_color" defaultValue={a.vehicle_color ?? ""} className={inputClass} />
        </Label>
        <Label text="Engine / transmission">
          <input name="vehicle_engine" defaultValue={a.vehicle_engine ?? ""} className={inputClass} />
        </Label>
        <Label text="Odometer at delivery" hint="Leave blank until delivery">
          <input name="delivery_odometer" inputMode="numeric" defaultValue={a.delivery_odometer ?? ""} className={inputClass} />
        </Label>
        <Label text="Source">
          <input name="source" defaultValue={a.source ?? ""} placeholder="Copart via AutoBidMaster" className={inputClass} />
        </Label>
        <Label text="Lot #">
          <input name="source_lot" defaultValue={a.source_lot ?? ""} className={inputClass} />
        </Label>
        <div />
        <Label text="GPS device">
          <input name="gps_device" defaultValue={a.gps_device ?? ""} className={inputClass} />
        </Label>
        <Label text="GPS serial">
          <input name="gps_serial" defaultValue={a.gps_serial ?? ""} className={inputClass} />
        </Label>
        <Label text="GPS installed by">
          <input name="gps_installed_by" defaultValue={a.gps_installed_by ?? ""} className={inputClass} />
        </Label>
        <Label text="GPS installed on">
          <input name="gps_installed_on" type="date" defaultValue={a.gps_installed_on ?? ""} className={inputClass} />
        </Label>
        <Label text="PandaDoc agreement" hint="Document ID or link. The customer's Review & sign button opens it once you send it from PandaDoc">
          <input name="pandadoc_document_id" defaultValue={a.pandadoc_document_id ?? ""} className={inputClass} />
        </Label>
        <div className="sm:col-span-2 lg:col-span-4">
          <SubmitButton pendingText="Saving…">Save vehicle details</SubmitButton>
          <p className="mt-2 text-xs text-gray-500">
            Source, lot and GPS stay admin-only. The customer sees the vehicle, color, engine, status and delivery
            mileage.
          </p>
        </div>
      </form>
    </Card>
  );
}

export function ServiceVisitsCard({ customerId, a, visits }: { customerId: string; a: Agreement; visits: ServiceVisit[] }) {
  const next = nextService(a, visits);
  return (
    <Card
      title={`Care Plan service (${a.terms_confirmed ? a.care_plan_tier : "tier chosen at signing"})`}
      aside={
        next ? (
          <span className="text-sm">
            Next due <strong>{prettyDate(next.dueDate)}</strong> or <strong>{next.dueMiles.toLocaleString("en-US")} mi</strong>
          </span>
        ) : (
          <span className="text-sm text-gray-500">Starts at delivery (needs delivery date and odometer)</span>
        )
      }
    >
      {visits.length > 0 && (
        <div className="mb-5">
          <Table head={["Date", "Odometer", "Services", "By"]}>
            {visits.map((v) => (
              <tr key={v.id}>
                <td className="px-2 py-2">{prettyDate(v.visit_date)}</td>
                <td className="px-2 py-2">{v.odometer.toLocaleString("en-US")}</td>
                <td className="px-2 py-2">{v.services ?? "—"}</td>
                <td className="px-2 py-2">{v.performed_by}</td>
              </tr>
            ))}
          </Table>
        </div>
      )}
      <form action={addServiceVisit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <input type="hidden" name="customer_id" value={customerId} />
        <input type="hidden" name="agreement_id" value={a.id} />
        <Label text="Visit date *">
          <input name="visit_date" type="date" required defaultValue={denverToday()} className={inputClass} />
        </Label>
        <Label text="Odometer (from inspection) *">
          <input name="odometer" inputMode="numeric" required className={inputClass} />
        </Label>
        <div className="lg:col-span-2">
          <Label text="Services done">
            <input name="services" placeholder="Oil & filter, rotation, inspection" className={inputClass} />
          </Label>
        </div>
        <Label text="Performed by">
          <input name="performed_by" defaultValue="Iron Ridge Service" className={inputClass} />
        </Label>
        <div className="sm:col-span-2 lg:col-span-5">
          <SubmitButton variant="secondary" pendingText="Saving…">Close service visit</SubmitButton>
          <span className="ml-3 text-xs text-gray-500">The odometer updates the customer&apos;s mileage in the portal.</span>
        </div>
      </form>
    </Card>
  );
}
