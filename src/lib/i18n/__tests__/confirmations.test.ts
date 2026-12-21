import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import english from "../full/en.json";

/**
 * `ConfirmSubmitButton` translates its question, but only if the question is in
 * the catalogs. Fourteen were not, so the one sentence standing between a tap
 * and a deletion was in English whatever the language of the app.
 */
function questions(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : questions(file);
    if (!file.endsWith(".tsx")) return [];
    const found: { file: string; text: string }[] = [];
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText() === "confirmMessage" && node.initializer) {
        let value: ts.Node = node.initializer;
        if (ts.isJsxExpression(value) && value.expression) value = value.expression;
        // Already asked for in the language on screen.
        if (ts.isCallExpression(value) && value.expression.getText() === "uiText") value = value.arguments[0];
        if (ts.isTemplateExpression(value)) {
          found.push({ file, text: value.head.text + value.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join("") });
        } else {
          expect(ts.isStringLiteral(value) || ts.isNoSubstitutionTemplateLiteral(value), `${file}: ${value.getText()}`).toBe(true);
          found.push({ file, text: (value as ts.StringLiteral).text });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
    return found;
  });
}

describe("the question asked before something is removed", () => {
  it("exists in the catalogs, so it can be asked in every language", () => {
    const all = questions("src");
    expect(all.length).toBeGreaterThan(10);
    expect(all.filter(({ text }) => !Object.hasOwn(english, text))).toEqual([]);
  });
});
