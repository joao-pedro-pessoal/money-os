import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { restorePem } from "../pem";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const wanted = privateKey.export({ type: "pkcs8", format: "der" });

// The published site refused Jhonny's real key: only an untouched paste worked.
describe.each(["pkcs8", "pkcs1"] as const)("a pasted %s key", type => {
  const file = privateKey.export({ type, format: "pem" }) as string;
  it.each([
    ["untouched", file],
    ["Windows line ends", file.replace(/\n/g, "\r\n")],
    ["line breaks lost", file.replace(/\n/g, "")],
    ["line breaks turned into spaces", file.replace(/\n/g, " ")],
    ["line breaks written out", file.replace(/\n/g, "\\n")],
    ["Windows line breaks written out", file.replace(/\n/g, "\\r\\n")],
    ["in quotes", `"${file}"`],
    ["a byte order mark and blank lines around", `\uFEFF\n\n  ${file}\n\n`],
  ])("%s", (_, text) => {
    expect(createPrivateKey(restorePem(text)).export({ type: "pkcs8", format: "der" })).toEqual(wanted);
  });
});

it("reads the middle alone, as Enable Banking writes its files", () => {
  const file = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const middle = file.trim().split("\n").slice(1, -1).join("\n");
  expect(createPrivateKey(restorePem(middle)).export({ type: "pkcs8", format: "der" })).toEqual(wanted);
});

it("does not make a key out of what is not one", () => {
  const file = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
  for (const text of ["", "not a key", "app.pem", file.slice(0, 900), publicKey]) expect(() => createPrivateKey(restorePem(text)), text.slice(0, 20)).toThrow();
});
