import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/portal/AdminShell";
import { Card, Notice } from "@/components/portal/ui";
import { CustomerDashboard } from "@/components/portal/CustomerDashboard";
import { requireAdmin } from "@/lib/portal/session";
import { adminClient } from "@/lib/portal/supabase";
import { loadAgreements, loadDocuments, loadInsurance, loadServiceVisits, primaryAgreement } from "@/lib/portal/data";
import type { Customer } from "@/lib/portal/types";

// Read-only view of exactly what the customer sees on their dashboard and Documents tab.
export default async function CustomerPreview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const { data } = await adminClient().from("customers").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const customer = data as Customer;
  const [accounts, insurance, docs] = await Promise.all([loadAgreements(id), loadInsurance(id), loadDocuments(id)]);
  const account = primaryAgreement(accounts);
  const visits = account ? await loadServiceVisits(account.agreement.id) : [];
  const signed = account ? docs.some((d) => d.agreement_id === account.agreement.id) : false;

  return (
    <AdminShell title={`Customer view: ${customer.full_name}`}>
      <Notice tone="warning">
        Preview only. This is what {customer.full_name.split(" ")[0]} sees after signing in. Buttons are hidden here.{" "}
        <Link href={`/portal/admin/customers/${id}`} className="font-bold underline">
          Back to admin
        </Link>
      </Notice>
      <div className="space-y-6 rounded-lg border-4 border-dashed border-gray-300 p-4">
        <h2 className="text-2xl font-bold">Welcome, {customer.full_name.split(" ")[0]}</h2>
        {account ? (
          <CustomerDashboard account={account} insurance={insurance} visits={visits} preview />
        ) : (
          <Notice>Your agreement will show here once it&apos;s signed and entered.</Notice>
        )}
        <Card title="Documents tab">
          {account && !signed ? (
            <p className="text-sm">
              <strong>Rent-to-own agreement {account.agreement.agreement_number}</strong> · Agreement pending signature.
              Your signed copy will appear here.
            </p>
          ) : docs.length ? (
            <ul className="list-disc pl-5 text-sm">
              {docs.map((d) => (
                <li key={d.id}>{d.title}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-600">No documents yet.</p>
          )}
        </Card>
      </div>
    </AdminShell>
  );
}
