// Internal server helper, deliberately not a callable "use server" module.
import { OWNER_USER_ID } from "@/db/schema";
import { actingAs } from "@/db/acting";
import { currentUserId } from "./session";

/** Whether this request is the owner's: whoever runs the site, and nobody else. */
export async function isOwner(): Promise<boolean> {
  const named = actingAs();
  if (named !== undefined) return named === OWNER_USER_ID;
  return (await currentUserId(OWNER_USER_ID)) !== null;
}
