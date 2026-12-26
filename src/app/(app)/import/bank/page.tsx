import { notFound } from "next/navigation";
import { listBankConnections, listBankHistory } from "@/actions/banking";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { textForRequest } from "@/actions/pageLanguage";
import Banks from "@/components/Banks";

/** The owner's connected banks. To anyone else this address does not exist. */
export default async function BanksPage() {
  if (!(await bankingAllowed())) notFound();
  const [uiText, config, connections, history] = await Promise.all([textForRequest(), bankingHere(), listBankConnections(), listBankHistory()]);
  return <Banks connections={connections} history={history} testing={config?.environment === "restricted" ? null : config?.provider === "fixture" ? uiText("Simulation · fictional data") : uiText("Test environment")} />;
}
