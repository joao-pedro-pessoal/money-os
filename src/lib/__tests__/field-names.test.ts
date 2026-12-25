import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * A field has a name, not only an example inside it.
 *
 * The audit of 25 December 2026 found about 130 fields a screen reader
 * announced as "edit text" and nothing else: a placeholder is an example, and a
 * list with none has not even that. A field is named by a label around it, by
 * an id a label points at, or by `aria-label`.
 */
function unnamedFields(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node, insideLabel: boolean) => {
    if (ts.isJsxOpeningLikeElement(node) && ["input", "select", "textarea"].includes(node.tagName.getText(source))) {
      const attributes = node.attributes.properties;
      const names = attributes.map(a => ts.isJsxAttribute(a) ? a.name.getText(source) : "...");
      const type = attributes.find(a => ts.isJsxAttribute(a) && a.name.getText(source) === "type")?.getText(source) ?? "";
      const named = insideLabel || names.some(n => ["aria-label", "aria-labelledby", "aria-hidden", "id", "..."].includes(n));
      if (!named && !/"(hidden|submit)"/.test(type)) {
        found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}`);
      }
    }
    const label = insideLabel || (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "label");
    ts.forEachChild(node, child => visit(child, label));
  };
  visit(source, false);
  return found;
}

describe("every field has a name", () => {
  it("in every page and component", () => {
    const files = ["src/app", "src/components"].flatMap(dir =>
      readdirSync(dir, { recursive: true, encoding: "utf8" }).filter(f => f.endsWith(".tsx") && !f.includes("__tests__")).map(f => join(dir, f)));
    expect(files.length).toBeGreaterThan(100);
    expect(files.flatMap(unnamedFields)).toEqual([]);
  });
});
