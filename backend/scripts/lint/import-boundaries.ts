import path from "node:path";
import type { Rule } from "eslint";
import { checkImport, SRC_DIR } from "./import-policy.ts";

interface WithSource {
  readonly source?: { readonly value?: unknown } | null;
}

interface LiteralNode {
  readonly type: string;
  readonly value?: unknown;
  readonly quasis?: readonly unknown[];
  readonly expressions?: readonly unknown[];
  readonly literal?: LiteralNode;
}

const literalText = (node: LiteralNode | null | undefined): string | null | undefined => {
  if (!node) return undefined;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TSLiteralType") return literalText(node.literal);
  if (node.type === "TemplateLiteral" && node.expressions?.length === 0) {
    const [quasi] = node.quasis as readonly { value: { cooked: string } }[];
    return quasi?.value.cooked;
  }
  return null;
};

export const importBoundaries: Rule.RuleModule = {
  meta: {
    type: "problem",
    schema: [],
    messages: { forbidden: "{{ reason }}" },
  },
  create(context) {
    const relative = path.relative(SRC_DIR, context.filename).split(path.sep).join("/");
    const report = (node: Rule.Node, specifier: string | null) => {
      const reason = checkImport({ from: relative, specifier });
      if (reason) context.report({ node, messageId: "forbidden", data: { reason } });
    };
    const fromSource = (node: Rule.Node & WithSource) => {
      if (typeof node.source?.value === "string") report(node, node.source.value);
    };
    return {
      ImportDeclaration: fromSource,
      ExportAllDeclaration: fromSource,
      ExportNamedDeclaration: fromSource,
      ImportExpression: (node) => report(node, literalText(node.source as unknown as LiteralNode) ?? null),
      TSImportType: (node: Rule.Node) =>
        report(node, literalText((node as unknown as { argument: LiteralNode }).argument) ?? null),
      TSExternalModuleReference: (node: Rule.Node) =>
        report(node, literalText((node as unknown as { expression: LiteralNode }).expression) ?? null),
    };
  },
};

export const importBoundariesPlugin = { rules: { "import-boundaries": importBoundaries } };
