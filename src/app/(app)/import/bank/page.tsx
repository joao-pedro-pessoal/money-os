import Link from "next/link";
import { notFound } from "next/navigation";
import { listAccountsWithState } from "@/actions/accounts";
import { listBankConnections, listBankInstitutions } from "@/actions/banking";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { isTestLedger } from "@/actions/bankingImport";
import { textForRequest } from "@/actions/pageLanguage";
import BankPreview from "@/components/BankPreview";
import PhoneIcon from "@/components/PhoneIcon";
import { BANK_RETURN_PATH, keepsConnections } from "@/lib/banking/config";

/** The owner's private bank preview. To anyone else this address does not exist. */
export default async function BankImportPage() {
  if (!(await bankingAllowed())) notFound();
  const [uiText, config, banks, accounts, canImport, connections] = await Promise.all([textForRequest(), bankingHere(), listBankInstitutions(), listAccountsWithState(), isTestLedger(), listBankConnections()]);
  const canKeep = canImport && keepsConnections(config);
  const returnAddress = config?.provider === "enable_banking" ? config.origin + BANK_RETURN_PATH : null;

  return (
    <div className="space-y-4 max-w-4xl ph-route">
      <div>
        <Link href="/import" className="text-xs text-[var(--accent)]">{uiText("← Import a file instead")}</Link>
        <h1 className="text-lg font-semibold ph-route-title mt-2"><span className="phone-only ph-icon-box"><PhoneIcon name="import" /></span>{uiText("Bank")}</h1>
        <p className="mt-2 text-xs font-medium" style={{ color: "var(--amber)" }}>{returnAddress ? uiText("Enable Banking · test environment") : uiText("Simulation · fictional data")}</p>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">
          {returnAddress ? uiText("These are the test banks of Enable Banking, with test accounts.") : uiText("The banks, accounts and movements here are invented. Nothing is sent anywhere.")}{" "}
          {canImport ? uiText("What you import goes only to this test database.") : uiText("Nothing on this page is saved in Money OS.")}{" "}
          {canKeep ? uiText("A connection that does not import by itself is forgotten after 15 minutes.") : uiText("The connection is forgotten after 15 minutes.")}
        </p>
      </div>
      <BankPreview
        institutions={banks.ok ? banks.institutions : []}
        failed={banks.ok ? null : banks.reason}
        returnAddress={returnAddress}
        connections={connections}
        canKeep={canKeep}
        accounts={accounts.filter(a => a.accountType === "bank").map(a => ({ id: a.id, name: a.name, currency: a.currency }))}
      />
    </div>
  );
}
