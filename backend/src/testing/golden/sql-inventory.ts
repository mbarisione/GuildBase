import ts from "typescript";

/**
 * Static SQL inventory of the new .ts side, read by the inventory tests. The old .mjs side is frozen in
 * `oracles/sql.json`, which was written with this same reader (`language: "js"`) from the old files.
 *
 * Both sides are read the same way, so that a difference in the result is a difference in the SQL and never in
 * the extraction:
 *  - a statement is a string literal, a template literal or a `+` concatenation of those whose text starts with
 *    an SQL keyword; nested literals inside a statement are part of it, not statements of their own;
 *  - `const NAME = <literal>` declarations are substituted into `${NAME}` (declarations whose value is fully
 *    static are resolved in file order, so `LEASE` built from `DB_NOW` resolves too); anything else stays in the
 *    text as `${source of the expression}`;
 *  - `externals` supplies the values of constants a file imports instead of declaring;
 *  - the first argument of every `guard(...)` call is a statement fragment on its own (the booking guards), and
 *    is recorded as `guard: <condition>`;
 *  - whitespace runs collapse to one space.
 */
/** Module namespaces are accepted as they are; only their string and number exports are used. */
export type SqlConstants = Readonly<Record<string, unknown>>;

const SQL_START = /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|WITH|PRAGMA|BEGIN|COMMIT|ROLLBACK|DROP|ALTER|REPLACE)\b/i;

export const normalizeSql = (sql: string): string => sql.replace(/\s+/g, " ").trim();

type Text = { text: string; resolved: boolean };

export function sqlInventory(code: string, language: "js" | "ts", externals: SqlConstants = {}): string[] {
  const file = ts.createSourceFile(
    language === "js" ? "old.mjs" : "new.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    language === "js" ? ts.ScriptKind.JS : ts.ScriptKind.TS,
  );
  const env = new Map<string, string>(
    Object.entries(externals).flatMap(([name, value]) =>
      typeof value === "string" || typeof value === "number" ? [[name, String(value)] as [string, string]] : [],
    ),
  );

  const textOf = (node: ts.Expression): Text | null => {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node))
      return textOf(node.expression);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return { text: node.text, resolved: true };
    if (ts.isNumericLiteral(node)) return { text: String(Number(node.text)), resolved: true };
    if (ts.isIdentifier(node)) {
      const value = env.get(node.text);
      return value === undefined ? null : { text: value, resolved: true };
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      const left = textOf(node.left);
      const right = textOf(node.right);
      return left && right ? { text: left.text + right.text, resolved: left.resolved && right.resolved } : null;
    }
    if (ts.isTemplateExpression(node)) {
      let text = node.head.text;
      let resolved = true;
      for (const span of node.templateSpans) {
        const inner = textOf(span.expression);
        if (inner) {
          text += inner.text;
          resolved &&= inner.resolved;
        } else {
          text += "${" + normalizeSql(span.expression.getText(file)) + "}";
          resolved = false;
        }
        text += span.literal.text;
      }
      return { text, resolved };
    }
    return null;
  };

  // Constants declared in the file, in source order; only fully static values are substituted.
  const declare = (node: ts.Node): void => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isVariableDeclarationList(node.parent) &&
      node.parent.flags & ts.NodeFlags.Const
    ) {
      const value = textOf(node.initializer);
      if (value?.resolved && !env.has(node.name.text)) env.set(node.name.text, value.text);
    }
    ts.forEachChild(node, declare);
  };
  declare(file);

  const found: string[] = [];
  const isGuard = (call: ts.CallExpression): boolean =>
    (ts.isIdentifier(call.expression) && call.expression.text === "guard") ||
    (ts.isPropertyAccessExpression(call.expression) && call.expression.name.text === "guard");
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && isGuard(node) && node.arguments[0]) {
      const condition = textOf(node.arguments[0]);
      if (condition) found.push("guard: " + normalizeSql(condition.text));
    }
    if (ts.isExpression(node)) {
      const value =
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateExpression(node) ||
        (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
          ? textOf(node)
          : null;
      if (value && SQL_START.test(value.text)) {
        found.push(normalizeSql(value.text));
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

export const uniqueSorted = (statements: readonly string[]): string[] => [...new Set(statements)].sort();

/** The `[string, string, ...]` rows of a top-level `const NAME = [[...], ...]` table, read without evaluating it. */
export function stringTable(code: string, name: string): string[][] {
  const file = ts.createSourceFile("table.ts", code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let rows: string[][] | undefined;
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name && node.initializer) {
      let initializer: ts.Expression = node.initializer;
      while (ts.isAsExpression(initializer)) initializer = initializer.expression;
      if (ts.isArrayLiteralExpression(initializer))
        rows = initializer.elements.map((row) => {
          if (!ts.isArrayLiteralExpression(row)) throw new Error(`${name}: every row must be an array literal`);
          return row.elements.map((cell) => {
            if (!ts.isStringLiteral(cell)) throw new Error(`${name}: every cell must be a string literal`);
            return cell.text;
          });
        });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (!rows) throw new Error(`no top-level table named ${name}`);
  return rows;
}
