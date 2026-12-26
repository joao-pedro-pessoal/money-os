import { notFound } from "next/navigation";
import { listBankConnections, listBankInstitutions, listBankTargets } from "@/actions/banking";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { ledgerAccepts } from "@/actions/bankingImport";
import BankConnect from "@/components/BankConnect";
import { BANK_RETURN_PATH, keepsConnections } from "@/lib/banking/config";

/** Reading a slow bank is an action of this page. */
export const maxDuration = 300;

/** Connecting a bank step by step, or `?review=` one that waits for answers. Only for the owner. */
export default async function BankConnectPage({ searchParams }: { searchParams: Promise<{ review?: string }> }) {
  if (!(await bankingAllowed())) notFound();
  const { review } = await searchParams;
  const [config, banks, targets, canImport, connections] = await Promise.all([bankingHere(), review ? null : listBankInstitutions(), listBankTargets(), ledgerAccepts(), review ? listBankConnections() : []]);
  const reviewing = connections.find(c => c.id === review);
  if (review && !reviewing) notFound();

  return (
    <BankConnect
      institutions={banks?.ok ? banks.institutions : []}
      failed={banks && !banks.ok ? banks.reason : null}
      targets={targets}
      canImport={canImport}
      canKeep={canImport && keepsConnections(config)}
      returnAddress={config?.provider === "enable_banking" ? config.origin + BANK_RETURN_PATH : null}
      realBanks={config?.environment === "restricted"}
      reviewing={reviewing ? { id: reviewing.id, account: reviewing.account } : null}
    />
  );
}
