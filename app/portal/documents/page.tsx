import { FileText } from "lucide-react";
import { CustomerShell } from "@/components/portal/CustomerShell";
import { Card, Notice } from "@/components/portal/ui";
import { requireCustomer } from "@/lib/portal/session";
import { loadAgreements, loadDocuments, primaryAgreement } from "@/lib/portal/data";
import { prettyDate } from "@/lib/portal/account";
import { site } from "@/lib/site";

const SIGN_MESSAGES: Record<string, string> = {
  notready: "Your agreement isn't ready to sign yet. We'll let you know as soon as it is.",
  signed: "Your agreement is signed. Your signed copy will appear here shortly.",
  unavailable: "Online signing isn't available right now. Call or text 720-614-8248.",
  error: "We couldn't open your agreement. Please try again, or call or text 720-614-8248.",
};

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<{ sign?: string }> }) {
  const { sign } = await searchParams;
  const { customer } = await requireCustomer();
  const docs = customer ? await loadDocuments(customer.id) : [];
  const account = customer ? primaryAgreement(await loadAgreements(customer.id)) : null;
  // Until the signed packet is uploaded and linked to the agreement, say so plainly.
  const signed = account ? docs.some((d) => d.agreement_id === account.agreement.id) : true;

  return (
    <CustomerShell customer={customer} title="Documents">
      {sign && SIGN_MESSAGES[sign] && <Notice>{SIGN_MESSAGES[sign]}</Notice>}
      {account && !signed && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="flex items-center gap-3 text-sm">
              <FileText size={20} className="text-gray-400" />
              <span>
                <span className="block font-semibold">Rent-to-own agreement {account.agreement.agreement_number}</span>
                <span className="text-gray-600">Agreement pending signature. Your signed copy will appear here.</span>
              </span>
            </p>
            {account.agreement.pandadoc_document_id && (
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a
                href="/portal/sign"
                className="rounded bg-blackline-red px-4 py-2 text-sm font-bold uppercase tracking-wide text-white"
              >
                Review &amp; sign
              </a>
            )}
          </div>
        </Card>
      )}
      {docs.length === 0 ? (
        account && !signed ? null : (
        <Notice>
          Your signed agreement and other documents will appear here. Need a copy now? Email{" "}
          {site.accountsEmail}.
        </Notice>
        )
      ) : (
        <Card>
          <ul className="divide-y divide-gray-100">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="flex items-center gap-3">
                  <FileText size={20} className="text-blackline-red" />
                  <span>
                    <span className="block font-semibold">{d.title}</span>
                    <span className="text-xs text-gray-500">Added {prettyDate(d.created_at)}</span>
                  </span>
                </span>
                {/* Route handler returns a short-lived download link. */}
                {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                <a
                  href={`/portal/documents/${d.id}`}
                  className="text-sm font-bold uppercase tracking-wide text-blackline-red underline"
                >
                  Open
                </a>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </CustomerShell>
  );
}
