/**
 * A key as it leaves a settings form, put back as the file had it. The form can
 * lose the line breaks, write them as "\n", or keep quotes around the text;
 * someone can also copy the middle without its first and last lines. Only the
 * layout is mended: whether it is a key is still for the reader of keys to say.
 */
export function restorePem(text: string): string {
  const plain = text.replace(/\\r|\\n/g, "\n").replace(/["'\uFEFF]/g, "").trim();
  const [, kind, body] = /-----BEGIN ([A-Z ]*PRIVATE KEY)-----([\s\S]*?)-----END \1-----/.exec(plain) ?? [undefined, "PRIVATE KEY", plain];
  const lines = body.replace(/\s+/g, "").match(/.{1,64}/g) ?? [];
  return [`-----BEGIN ${kind}-----`, ...lines, `-----END ${kind}-----`, ""].join("\n");
}
