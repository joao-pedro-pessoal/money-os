import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccountsWithState } from "@/actions/accounts";
import { listBankInstitutions } from "@/actions/banking";
import { bankingAllowed } from "@/actions/bankingAccess";
import { textForRequest } from "@/actions/pageLanguage";
import BankPreview from "@/components/BankPreview";
import PhoneIcon from "@/components/PhoneIcon";

/** The owner's private bank preview. To anyone else this address does not exist. */
export default async function BankImportPage() {
  if (!(await bankingAllowed())) notFound();
  const [uiText, institutions, accounts] = await Promise.all([textForRequest(), listBankInstitutions(), listAccountsWithState()]);

  return (
    <div className="space-y-4 max-w-4xl ph-route">
      <div>
        <Link href="/import" className="text-xs text-[var(--accent)]">{uiText("← Import a file instead")}</Link>
        <h1 className="text-lg font-semibold ph-route-title mt-2"><span className="phone-only ph-icon-box"><PhoneIcon name="import" /></span>{uiText("Bank")}</h1>
        <p className="mt-2 text-xs font-medium" style={{ color: "var(--amber)" }}>{uiText("Simulation · fictional data")}</p>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">{uiText("The banks, accounts and movements here are invented. Nothing is sent anywhere, and nothing on this page is saved in Money OS.")}</p>
      </div>
      <BankPreview
        institutions={institutions}
        accounts={accounts.filter(a => a.accountType === "bank").map(a => ({ id: a.id, name: a.name, currency: a.currency }))}
      />
    </div>
  );
}
