import { NextResponse } from "next/server";
import { requireCustomer } from "@/lib/portal/session";
import { loadAgreements, primaryAgreement } from "@/lib/portal/data";
import { SIGNABLE, documentStatus, signingLink } from "@/lib/portal/pandadoc";

export const dynamic = "force-dynamic";

// "Review & sign" from the customer portal. Opens a private PandaDoc signing
// session for the logged-in customer's own agreement, but only after Michael
// has reviewed and sent it from PandaDoc. The portal never sends documents.
export async function GET(req: Request) {
  const back = (state: string) => NextResponse.redirect(new URL(`/portal/documents?sign=${state}`, req.url));
  const { customer } = await requireCustomer();
  if (!customer || !process.env.PANDADOC_API_KEY) return back("unavailable");
  const account = primaryAgreement(await loadAgreements(customer.id));
  const docId = account?.agreement.pandadoc_document_id;
  if (!docId) return back("notready");
  try {
    const status = await documentStatus(docId);
    if (status === "document.completed") return back("signed");
    if (!SIGNABLE.has(status)) return back("notready");
    return NextResponse.redirect(await signingLink(docId, customer.email));
  } catch (e) {
    console.error("portal sign", e);
    return back("error");
  }
}
