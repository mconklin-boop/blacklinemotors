import { CustomerShell } from "@/components/portal/CustomerShell";
import { Flash, Notice } from "@/components/portal/ui";
import { requireCustomer } from "@/lib/portal/session";
import { loadAgreements, loadInsurance, loadServiceVisits, primaryAgreement } from "@/lib/portal/data";
import { CustomerDashboard } from "@/components/portal/CustomerDashboard";
import { site } from "@/lib/site";
import { ApplicationView } from "@/components/portal/ApplicationView";

// Room for the automatic document review that runs after Submit.
export const maxDuration = 60;

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { customer } = await requireCustomer();

  if (!customer) {
    return (
      <CustomerShell customer={null} title="Your account">
        <Notice tone="warning">
          Your sign-in works, but your account isn&apos;t connected to an agreement yet. Call or
          text {site.phoneDisplay} and we&apos;ll finish setting it up.
        </Notice>
      </CustomerShell>
    );
  }

  if (customer.stage && customer.stage !== "customer") {
    const titles = {
      applicant: "Your application",
      submitted: "Your application",
      approved: "Your vehicle options",
      declined: "Your application",
    } as const;
    return (
      <CustomerShell customer={customer} title={titles[customer.stage]}>
        <Flash params={params} />
        <ApplicationView customer={customer} />
      </CustomerShell>
    );
  }

  const [accounts, insurance] = await Promise.all([
    loadAgreements(customer.id),
    loadInsurance(customer.id),
  ]);
  const account = primaryAgreement(accounts);

  if (!account) {
    return (
      <CustomerShell customer={customer} title="Your account">
        <Notice>
          Your agreement will show here once it&apos;s signed and entered. Questions? Call or text{" "}
          {site.phoneDisplay}.
        </Notice>
      </CustomerShell>
    );
  }

  const visits = await loadServiceVisits(account.agreement.id);
  return (
    <CustomerShell customer={customer} title="Your account">
      <Flash params={params} />
      <CustomerDashboard account={account} insurance={insurance} visits={visits} />
    </CustomerShell>
  );
}
