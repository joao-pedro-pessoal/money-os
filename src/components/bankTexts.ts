import type { ConnectionProblem } from "@/lib/banking/automatic";
import type { BankingFailure } from "@/lib/banking/types";

/** What went wrong with a bank, and what the person can do. */
export const FAILURES: Record<BankingFailure, string> = {
  refused: "Access was refused at the bank. Nothing was connected.",
  expired: "This bank connection has expired. Connect again to read the account.",
  authentication_required: "The bank needs you to sign in again. Start the connection again.",
  unavailable: "The bank is not answering. Try again later.",
  rate_limited: "The bank is limiting requests. Wait before trying again; it can take several hours.",
  period: "The bank does not give movements for this period.",
  uncertain: "The answer was lost on the way, so access may have been given. Check it at your bank or at Enable Banking, and remove it there.",
  setup_key: "The Enable Banking key file could not be used. Check its location, that it is outside the Money OS folder and that only you can read it.",
  setup_application: "Enable Banking did not accept this application. Check the application ID and that it is active.",
  setup_environment: "This Enable Banking application is not a test one. Only the Sandbox environment is allowed here.",
  setup_redirect: "This return address is not registered in the Enable Banking application. Add it there exactly as shown:",
  setup_store: "This copy of Money OS has nowhere to keep the connection, so it cannot read by itself.",
};

/** The same for a reading made when the app was opened. */
export const PROBLEMS: Record<ConnectionProblem, string> = {
  ...FAILURES,
  setup_redirect: "The return address is no longer registered in the Enable Banking application.",
  incomplete: "The bank sent only part of the movements, so none was imported. It tries again next time.",
  gap: "Too long passed since the last reading. Read the account now and import what is missing.",
  changed: "Something here changed during the reading, so nothing was imported. It tries again next time.",
  account: "This account can no longer receive movements from the bank.",
};
