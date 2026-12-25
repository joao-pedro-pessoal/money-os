import { notFound } from "next/navigation";
import { listBankConnections, listBankInstitutions, listBankTargets } from "@/actions/banking";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { isTestLedger } from "@/actions/bankingImport";
import BankConnect from "@/components/BankConnect";
import { BANK_RETURN_PATH, keepsConnections } from "@/lib/banking/config";

/** Connecting a bank step by step, or `?review=` one that waits for answers. Only for the owner of a private copy. */
export default async function BankConnectPage({ searchParams }: { searchParams: Promise<{ review?: string }> }) {
  if (!(await bankingAllowed())) notFound();
  const { review } = await searchParams;
  const [config, banks, targets, canImport, connections] = await Promise.all([bankingHere(), review ? null : listBankInstitutions(), listBankTargets(), isTestLedger(), review ? listBankConnections() : []]);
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
      reviewing={reviewing ? { id: reviewing.id, account: reviewing.account } : null}
    />
  );
}
