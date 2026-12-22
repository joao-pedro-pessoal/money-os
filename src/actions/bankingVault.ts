// Internal: bank authorisations kept on this computer, sealed. Never a Server Action.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { access, constants, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { KeepingConfig } from "@/lib/banking/config";
import { BankingProviderError, type BankAccount, type ConsentRef, type Institution } from "@/lib/banking/types";
import { privateKey } from "./bankingTransport";

/**
 * One file per authorisation, in a folder of this computer.
 *
 * The database holds only the file's name, so a copy of the database reads no
 * bank, and neither do these files without the provider's key: what seals them
 * is derived from it, and it lives somewhere else. A new key or a lost file
 * means connecting again, never a way around it.
 */
export interface Kept {
  consent: ConsentRef;
  validUntil: string;
  institution: Institution;
  accounts: BankAccount[];
}

type Place = Pick<KeepingConfig, "storePath" | "keyPath">;
const NAME = /^([\w-]{32})\.sealed$/;
const SALT = 16, IV = 12, TAG = 16;

const fileOf = (place: Place, id: string) => {
  if (!NAME.test(`${id}.sealed`)) throw new BankingProviderError("authentication_required");
  return path.join(/* turbopackIgnore: true */ place.storePath, `${id}.sealed`);
};

async function sealingKey(place: Place, salt: Buffer): Promise<Buffer> {
  const secret = (await privateKey(place.keyPath)).export({ type: "pkcs8", format: "der" });
  return Buffer.from(hkdfSync("sha256", secret, salt, "moneyos bank authorisation", 32));
}

/** Asked before going to the bank, so nobody authorises what cannot be kept. */
export async function requireStore(place: Place): Promise<void> {
  try {
    if (!path.isAbsolute(place.storePath)) throw new Error("relative");
    await mkdir(/* turbopackIgnore: true */ place.storePath, { recursive: true, mode: 0o700 });
    await access(/* turbopackIgnore: true */ place.storePath, constants.W_OK);
  } catch { throw new BankingProviderError("setup_store"); }
}

export async function keep(place: Place, kept: Kept): Promise<string> {
  await requireStore(place);
  const id = randomBytes(24).toString("base64url"), salt = randomBytes(SALT), iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", await sealingKey(place, salt), iv).setAAD(Buffer.from(id));
  const sealed = Buffer.concat([cipher.update(JSON.stringify(kept), "utf8"), cipher.final()]);
  const file = fileOf(place, id);
  try {
    // Whole or not at all: a half-written file would look like a lost one.
    await writeFile(/* turbopackIgnore: true */ `${file}.new`, Buffer.concat([salt, iv, cipher.getAuthTag(), sealed]), { mode: 0o600 });
    await rename(/* turbopackIgnore: true */ `${file}.new`, file);
  } catch { throw new BankingProviderError("setup_store"); }
  return id;
}

/** Missing, altered or sealed with another key: all mean connecting again. */
export async function openKept(place: Place, id: string): Promise<Kept> {
  const file = fileOf(place, id);
  const bytes = await readFile(/* turbopackIgnore: true */ file).catch(() => null);
  if (!bytes) throw new BankingProviderError("authentication_required");
  const key = await sealingKey(place, bytes.subarray(0, SALT));
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(SALT, SALT + IV), { authTagLength: TAG })
      .setAAD(Buffer.from(id)).setAuthTag(bytes.subarray(SALT + IV, SALT + IV + TAG));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(SALT + IV + TAG)), decipher.final()]).toString("utf8"));
  } catch { throw new BankingProviderError("authentication_required"); }
}

export const forget = (place: Place, id: string) => rm(/* turbopackIgnore: true */ fileOf(place, id), { force: true });

/** What is kept here, and how long ago each was written. */
export async function listKept(place: Place): Promise<{ id: string; ageMs: number }[]> {
  const names = await readdir(/* turbopackIgnore: true */ place.storePath).catch(() => [] as string[]);
  const found = await Promise.all(names.map(async name => {
    const id = NAME.exec(name)?.[1];
    const info = id && await stat(/* turbopackIgnore: true */ fileOf(place, id)).catch(() => null);
    return id && info ? [{ id, ageMs: Date.now() - info.mtimeMs }] : [];
  }));
  return found.flat();
}
