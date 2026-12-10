import fs from "node:fs";
import { sqlInventory, type SqlConstants } from "./sql-inventory.ts";

/** A new-side file that owns statements of an old module. */
export interface SqlOwner {
  readonly file: URL;
  /** Values of constants the file imports instead of declaring (see sql-inventory.ts). */
  readonly externals?: SqlConstants;
}

/**
 * Every deviation from "the same statements, byte for byte" has to be listed here, with the reason. A rule that
 * no statement needs any more is itself reported, so the lists cannot silently rot.
 */
export interface SqlParityRules {
  /** Applied to the OLD statements before comparing: names of local variables that are not part of the SQL. */
  readonly renames?: readonly { from: string | RegExp; to: string; why: string }[];
  /** An old statement with no counterpart among the owners; `carriedBy` is the other new file that has it. */
  readonly oldOnly?: readonly { sql: string; why: string; carriedBy?: SqlOwner }[];
  /** A new statement with no old counterpart. */
  readonly newOnly?: readonly { sql: string; why: string }[];
}

export interface SqlParityReport {
  readonly owned: number;
  readonly oldNotCarried: string[];
  readonly newNotOld: string[];
  readonly staleRules: string[];
}

const inventoryOf = (owner: SqlOwner): string[] =>
  sqlInventory(fs.readFileSync(owner.file, "utf8"), "ts", owner.externals);

export function sqlParity(
  old: readonly string[],
  owners: readonly SqlOwner[],
  rules: SqlParityRules = {},
): SqlParityReport {
  const staleRules: string[] = [];
  const oldAll = new Set(old);
  const renamed = new Set<string>();
  const used = new Set<number>();
  for (const statement of old) {
    let current = statement;
    (rules.renames ?? []).forEach((rename, index) => {
      const next = current.replaceAll(rename.from, rename.to);
      if (next !== current) used.add(index);
      current = next;
    });
    renamed.add(current);
  }
  (rules.renames ?? []).forEach((rename, index) => {
    if (!used.has(index)) staleRules.push(`rename never applies: ${String(rename.from)}`);
  });

  const owned = new Set(owners.flatMap(inventoryOf));
  const oldOnly = new Map((rules.oldOnly ?? []).map((rule) => [rule.sql, rule]));
  const newOnly = new Map((rules.newOnly ?? []).map((rule) => [rule.sql, rule]));

  const oldNotCarried: string[] = [];
  for (const statement of renamed) {
    if (owned.has(statement)) continue;
    const rule = oldOnly.get(statement);
    if (!rule) oldNotCarried.push(statement);
    else if (rule.carriedBy && !inventoryOf(rule.carriedBy).includes(statement))
      oldNotCarried.push(`${statement} (declared as carried by ${rule.carriedBy.file.pathname}, which lacks it)`);
  }
  for (const [statement, rule] of oldOnly) {
    if (!oldAll.has(statement) && !renamed.has(statement))
      staleRules.push(`oldOnly is not in the old code: ${statement}`);
    else if (owned.has(statement)) staleRules.push(`oldOnly is carried by the owners after all: ${statement}`);
    if (!rule.why.trim()) staleRules.push(`oldOnly without a reason: ${statement}`);
  }

  const newNotOld: string[] = [];
  for (const statement of owned) if (!renamed.has(statement) && !newOnly.has(statement)) newNotOld.push(statement);
  for (const [statement, rule] of newOnly) {
    if (!owned.has(statement)) staleRules.push(`newOnly is not in the new code: ${statement}`);
    else if (renamed.has(statement)) staleRules.push(`newOnly has an old counterpart after all: ${statement}`);
    if (!rule.why.trim()) staleRules.push(`newOnly without a reason: ${statement}`);
  }
  for (const rename of rules.renames ?? []) if (!rename.why.trim()) staleRules.push(`rename without a reason`);

  return { owned: owned.size, oldNotCarried, newNotOld, staleRules };
}

/** Compact assertion helper: the report must be empty, and says what is wrong when it is not. */
export function describeReport(report: SqlParityReport): string {
  return [
    ...report.oldNotCarried.map((sql) => `old statement missing from the new code: ${sql}`),
    ...report.newNotOld.map((sql) => `new statement not in the old code: ${sql}`),
    ...report.staleRules.map((rule) => `stale rule: ${rule}`),
  ].join("\n");
}
