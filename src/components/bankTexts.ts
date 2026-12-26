import type { ImportBlock, ImportOutcome } from "@/actions/bankingImport";
import type { ConnectionProblem } from "@/lib/banking/automatic";
import type { IncompleteReason, ReviewReason } from "@/lib/banking/reading";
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
  setup_secret: "The Enable Banking key in the site's settings could not be used. Paste the whole contents of the .pem file there again.",
  setup_application: "Enable Banking did not accept this application. Check the application ID and that it is active.",
  setup_environment: "This Enable Banking application is not a test one. Only the Sandbox environment is allowed here.",
  setup_production: "This Enable Banking application is a test one. A real bank needs a Production application.",
  setup_redirect: "This return address is not registered in the Enable Banking application. Add it there exactly as shown:",
  setup_store: "This copy of Money OS has nowhere to keep the connection, so it cannot read by itself.",
};

/** The same for a reading made when the app was opened. */
export const PROBLEMS: Record<ConnectionProblem, string> = {
  ...FAILURES,
  setup_redirect: "The return address is no longer registered in the Enable Banking application.",
  incomplete: "The bank sent only part of the movements, so none was imported. It tries again next time.",
  gap: "Too long passed since the last reading. Review the account to bring in what is missing.",
  changed: "Something here changed during the reading, so nothing was imported. It tries again next time.",
  account: "This account can no longer receive movements from the bank.",
};

/** Why what was read cannot be saved. */
export const BLOCKED: Record<ImportBlock, string> = {
  real_ledger: "Importing is only possible in the test copy with its own database, so test movements never mix with your own.",
  incomplete: "An incomplete reading cannot be imported. Read the account again.",
  no_identity: "The bank did not identify this account in a lasting way, so a repeat could not be recognised. It cannot be imported.",
  account_kind: "Only a bank account that holds just money can receive these movements.",
  not_euro: "For now only accounts in euros can receive these movements.",
  other_sync: "This account already receives data from another connection, so nothing is imported into it.",
  no_balance: "The bank did not say the balance, so the account cannot be made from here. Add it by hand in Accounts and choose it here.",
};

export const REFUSED: Record<Extract<ImportOutcome, { ok: false }>["reason"] | BankingFailure, string> = {
  ...FAILURES,
  ...BLOCKED,
  changed: "Something changed here in the meantime, so nothing was saved. The list is up to date again: check it and save.",
  undone: "This import was undone. Read the account again to import it.",
  nothing: "There is nothing to import with these choices.",
};

export const INCOMPLETE: Record<IncompleteReason, string> = {
  page_failed: "The bank stopped answering before the end of the list.",
  repeated_page: "The bank repeated a page, so the rest could not be read.",
  too_many: "There are more movements than can be read at once.",
  unreadable: "Some of the bank's answer could not be read.",
};

/** Why a movement was set aside by the reading itself. */
export const UNCLEAR: Record<ReviewReason, string> = {
  unknown_status: "Unknown status",
  other_currency: "In another currency",
  no_date: "No booking date",
  conflicting_reference: "Same reference, different details",
  possible_repeat: "May be listed twice",
};

export const NOT_REVOKED = "Disconnected here, but the bank did not confirm. Remove the access at your bank too.";
/** Back from the bank with no answer: the sign-in was left halfway, or took too long. */
export const NOT_FINISHED = "The sign-in at the bank was not finished, so nothing was connected. Choose the bank to start again.";
export const UNREACHABLE = "Could not reach Money OS. Try again.";
