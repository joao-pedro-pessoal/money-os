// Internal: bank authorisations kept sealed. Never a Server Action.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { access, constants, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { bankSealed } from "@/db/schema";
import type { KeepingConfig } from "@/lib/banking/config";
import { BankingProviderError, type BankAccount, type ConsentRef, type Institution } from "@/lib/banking/types";
import { privateKey } from "./bankingTransport";

/**
 * One file per authorisation, in a folder of this computer. A hosted copy has
 * no folder, so there it is one row of `bank_sealed`.
 *
 * Neither reads a bank without the provider's key: what seals them is derived
 * from it, and it lives somewhere else. A new key or a lost file
 * means connecting again, never a way around it.
 */
export interface Kept {
  consent: ConsentRef;
  validUntil: string;
  institution: Institution;
  accounts: BankAccount[];
}

type Place = Pick<KeepingConfig, "store" | "key">;
const NAME = /^([\w-]{32})\.sealed$/;
const SALT = 16, IV = 12, TAG = 16;

const fileOf = (folder: string, id: string) => {
  if (!NAME.test(`${id}.sealed`)) throw new BankingProviderError("authentication_required");
  return path.join(/* turbopackIgnore: true */ folder, `${id}.sealed`);
};

async function sealingKey({ key }: Place, salt: Buffer): Promise<Buffer> {
  const secret = (await privateKey(key)).export({ type: "pkcs8", format: "der" });
  return Buffer.from(hkdfSync("sha256", secret, salt, "moneyos bank authorisation", 32));
}

/** `id` is sealed in with it, so one cannot stand in for another. */
export async function seal(place: Place, id: string, value: unknown): Promise<Buffer> {
  const salt = randomBytes(SALT), iv = randomBytes(IV);
  const cipher = createCipheriv("aes-256-gcm", await sealingKey(place, salt), iv).setAAD(Buffer.from(id));
  const sealed = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([salt, iv, cipher.getAuthTag(), sealed]);
}

/** Altered or sealed with another key: both mean connecting again. */
export async function unseal(place: Place, id: string, bytes: Buffer) {
  const key = await sealingKey(place, bytes.subarray(0, SALT));
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(SALT, SALT + IV), { authTagLength: TAG })
      .setAAD(Buffer.from(id)).setAuthTag(bytes.subarray(SALT + IV, SALT + IV + TAG));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(SALT + IV + TAG)), decipher.final()]).toString("utf8"));
  } catch { throw new BankingProviderError("authentication_required"); }
}

const row = (id: string) => and(eq(bankSealed.id, id), eq(bankSealed.kind, "kept"));

/** Asked before going to the bank, so nobody authorises what cannot be kept. */
export async function requireStore({ store }: Place): Promise<void> {
  if (store === "database") return;
  try {
    if (!path.isAbsolute(store.folder)) throw new Error("relative");
    await mkdir(/* turbopackIgnore: true */ store.folder, { recursive: true, mode: 0o700 });
    await access(/* turbopackIgnore: true */ store.folder, constants.W_OK);
  } catch { throw new BankingProviderError("setup_store"); }
}

export async function keep(place: Place, kept: Kept): Promise<string> {
  await requireStore(place);
  const id = randomBytes(24).toString("base64url"), bytes = await seal(place, id, kept);
  if (place.store === "database") {
    await db.insert(bankSealed).values({ id, kind: "kept", sealed: bytes.toString("base64"), createdAt: new Date() });
    return id;
  }
  const file = fileOf(place.store.folder, id);
  try {
    // Whole or not at all: a half-written file would look like a lost one.
    await writeFile(/* turbopackIgnore: true */ `${file}.new`, bytes, { mode: 0o600 });
    await rename(/* turbopackIgnore: true */ `${file}.new`, file);
  } catch { throw new BankingProviderError("setup_store"); }
  return id;
}

export async function openKept(place: Place, id: string): Promise<Kept> {
  const bytes = place.store === "database"
    ? (await db.select({ sealed: bankSealed.sealed }).from(bankSealed).where(row(id))).map(r => Buffer.from(r.sealed, "base64"))[0]
    : await readFile(/* turbopackIgnore: true */ fileOf(place.store.folder, id)).catch(() => null);
  if (!bytes) throw new BankingProviderError("authentication_required");
  return unseal(place, id, bytes);
}

export async function forget({ store }: Place, id: string): Promise<void> {
  if (store === "database") await db.delete(bankSealed).where(row(id));
  else await rm(/* turbopackIgnore: true */ fileOf(store.folder, id), { force: true });
}

/** What is kept here, and how long ago each was written. */
export async function listKept({ store }: Place): Promise<{ id: string; ageMs: number }[]> {
  if (store === "database") {
    const rows = await db.select({ id: bankSealed.id, at: bankSealed.createdAt }).from(bankSealed).where(eq(bankSealed.kind, "kept"));
    return rows.map(({ id, at }) => ({ id, ageMs: Date.now() - at.getTime() }));
  }
  const { folder } = store;
  const names = await readdir(/* turbopackIgnore: true */ folder).catch(() => [] as string[]);
  const found = await Promise.all(names.map(async name => {
    const id = NAME.exec(name)?.[1];
    const info = id && await stat(/* turbopackIgnore: true */ fileOf(folder, id)).catch(() => null);
    return id && info ? [{ id, ageMs: Date.now() - info.mtimeMs }] : [];
  }));
  return found.flat();
}
