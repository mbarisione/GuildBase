import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { ESLint } from "eslint";
import { checkImport, LAYERS, locate, MODULE_ROOT_FILE, ROOT_FILES, SRC_DIR } from "../scripts/lint/import-policy.ts";

const BACKEND_DIR = path.dirname(SRC_DIR);
const MODULES_WITH_ROOT = ["accounts", "auction", "booking", "collection", "maintenance", "publication", "telegram"];

function walk(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

interface Statement {
  readonly specifier: string | null;
}

function importsOf(code: string): Statement[] {
  const found: Statement[] = [];
  const fromPattern = /\b(?:import|export)\s[^"'`;]*?\bfrom\s*["']([^"']+)["']/g;
  const barePattern = /(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  for (const match of code.matchAll(fromPattern)) found.push({ specifier: match[1] as string });
  for (const match of code.matchAll(barePattern)) found.push({ specifier: match[1] as string });
  for (const match of code.matchAll(/\bimport\(\s*(["'`])([^"'`$]+)\1\s*\)/g))
    found.push({ specifier: match[2] as string });
  for (const _dynamic of code.matchAll(/\bimport\(\s*(?!["'`])/g)) found.push({ specifier: null });
  return found;
}

const sources = [...walk(SRC_DIR), ...walk(path.join(BACKEND_DIR, "scripts"))]
  .filter((file) => file.endsWith(".ts") && path.basename(file) !== "architecture.test.ts")
  .map((file) => ({
    file,
    relative: path.relative(SRC_DIR, file).split(path.sep).join("/"),
    imports: importsOf(fs.readFileSync(file, "utf8")),
  }));

const production = sources.filter((source) => !source.relative.endsWith(".test.ts"));

test("every source file lives in a known place", () => {
  const misplaced = production
    .map((source) => ({ source, location: locate(source.relative) }))
    .filter(({ source, location }) => {
      if (location.area === "root") return !ROOT_FILES.includes(source.relative);
      if (location.area === "module-root") return !source.relative.endsWith(`/${MODULE_ROOT_FILE}`);
      if (location.area === "module") return !(LAYERS as readonly string[]).includes(location.layer ?? "");
      if (location.area === "shared") return !(LAYERS as readonly string[]).includes(location.layer ?? "");
      if (location.area === "shared-root") return source.relative !== "shared/config.ts";
      return false;
    })
    .map(({ source }) => source.relative);
  assert.deepEqual(misplaced, []);
});

test("every module with an API exposes exactly one composition seam, module.ts", () => {
  for (const name of MODULES_WITH_ROOT) {
    const file = path.join(SRC_DIR, "modules", name, MODULE_ROOT_FILE);
    const factory = `create${name[0]?.toUpperCase()}${name.slice(1)}Module`;
    assert.match(fs.readFileSync(file, "utf8"), new RegExp(`export function ${factory}\\(`), name);
    const roots = fs.readdirSync(path.dirname(file), { withFileTypes: true }).filter((entry) => entry.isFile());
    assert.deepEqual(
      roots.map((entry) => entry.name).filter((entry) => !entry.endsWith(".test.ts")),
      [MODULE_ROOT_FILE],
      name,
    );
  }
});

test("composition builds the modules in explicit dependency order", () => {
  const code = fs.readFileSync(path.join(SRC_DIR, "composition.ts"), "utf8");
  const order = [...code.matchAll(/const (\w+) = create\w+Module\(/g)].map((match) => match[1]);
  assert.deepEqual(order, ["accounts", "telegram", "collection", "publication", "auction", "booking", "maintenance"]);
});

test("every import in src and scripts obeys the per-layer allow-lists", () => {
  const problems = sources.flatMap((source) =>
    source.imports.flatMap(({ specifier }) => {
      const reason = checkImport({ from: source.relative, specifier });
      return reason ? [`${source.relative} -> ${specifier ?? "import(<dynamic>)"}: ${reason}`] : [];
    }),
  );
  assert.deepEqual(problems, []);
});

test("each message constant has exactly one owner", () => {
  const owners = new Map<string, string[]>();
  for (const source of production.filter((candidate) => candidate.relative.endsWith("/messages.ts"))) {
    const code = fs.readFileSync(source.file, "utf8");
    for (const match of code.matchAll(/export const \w+ =\s*"((?:[^"\\]|\\.)*)"/g))
      owners.set(match[1] as string, [...(owners.get(match[1] as string) ?? []), source.relative]);
  }
  assert.ok(owners.size >= 10);
  assert.deepEqual(
    [...owners].filter(([, files]) => files.length > 1),
    [],
  );
});

test("no two messages files export a constant with the same name", () => {
  const owners = new Map<string, string[]>();
  for (const source of production.filter((candidate) => candidate.relative.endsWith("/messages.ts"))) {
    const code = fs.readFileSync(source.file, "utf8");
    for (const match of code.matchAll(/^export const (\w+)\b/gm))
      owners.set(match[1] as string, [...(owners.get(match[1] as string) ?? []), source.relative]);
  }
  assert.ok(owners.size >= 10);
  assert.deepEqual(
    [...owners].filter(([, files]) => files.length > 1),
    [],
  );
});

test("the scanner sees the codebase", () => {
  assert.ok(sources.length > 60);
  assert.ok(sources.some((source) => source.relative === "modules/calendar/domain/calendar.ts"));
  assert.ok(sources.some((source) => source.imports.some(({ specifier }) => specifier?.endsWith("/session.mjs"))));
});

const REPO_DIR = path.dirname(BACKEND_DIR);
const SESSION_FIXTURE = path.join(REPO_DIR, "tests", "support", "session.mjs");

test("no backend/*.mjs or *.d.mts file exists any more", () => {
  const leftovers = fs.readdirSync(BACKEND_DIR).filter((name) => /\.mjs$|\.d\.mts$/.test(name));
  assert.deepEqual(leftovers, []);
});

const MJS_LITERAL = /["'`]([^"'`\s]*\.(?:mjs|d\.mts))["'`]/g;

/** String literals that name a .mjs or .d.mts file, other than the shared session fixture. */
function oldMjsReferences(code: string, file: string): string[] {
  return [...code.matchAll(MJS_LITERAL)]
    .map((match) => match[1] as string)
    .filter(
      (specifier) =>
        (specifier.startsWith(".") ? path.resolve(path.dirname(file), specifier) : specifier) !== SESSION_FIXTURE,
    );
}

test("nothing under backend/src or backend/scripts imports or reads an old .mjs file, except tests/support/session.mjs", () => {
  const found = sources.flatMap((source) =>
    oldMjsReferences(fs.readFileSync(source.file, "utf8"), source.file).map((name) => `${source.relative}: ${name}`),
  );
  assert.deepEqual(found, []);
  assert.ok(fs.existsSync(SESSION_FIXTURE), "the shared session fixture must exist");
});

test("the .mjs scan flags old modules and lets only the session fixture through", () => {
  const file = path.join(SRC_DIR, "modules", "booking", "application", "x.test.ts");
  assert.deepEqual(oldMjsReferences('import w from "../../../../worker.mjs";', file), ["../../../../worker.mjs"]);
  assert.deepEqual(oldMjsReferences('new URL("../account.mjs", import.meta.url)', file), ["../account.mjs"]);
  assert.deepEqual(oldMjsReferences('path.join(root, "worker.mjs")', file), ["worker.mjs"]);
  assert.deepEqual(oldMjsReferences('import "../../../../backend/worker.d.mts";', file), [
    "../../../../backend/worker.d.mts",
  ]);
  assert.deepEqual(oldMjsReferences('import x from "../../../../../tests/support/session.mjs";', file), []);
  assert.deepEqual(oldMjsReferences('import x from "../../../../../tests/support/other.mjs";', file), [
    "../../../../../tests/support/other.mjs",
  ]);
  assert.deepEqual(oldMjsReferences("a comment saying the old worker.mjs held this", file), []);
});

const HOLES: readonly (readonly [string, string, string | null])[] = [
  ["domain importing bare fs", "modules/booking/domain/rules.ts", "fs"],
  ["domain importing bare fs/promises", "modules/booking/domain/rules.ts", "fs/promises"],
  ["domain importing node:fs", "modules/booking/domain/rules.ts", "node:fs"],
  ["application importing node:crypto", "modules/booking/application/use-case.ts", "node:crypto"],
  ["http importing node:path", "modules/booking/http/routes.ts", "node:path"],
  ["infrastructure importing bare child_process", "modules/booking/infrastructure/repo.ts", "child_process"],
  ["shared domain importing node:fs", "shared/domain/clock.ts", "node:fs"],
  ["shared application importing node:fs", "shared/application/ports.ts", "node:fs"],
  ["shared config importing node:fs", "shared/config.ts", "node:fs"],
  ["platform importing bare fs", "platform/node/files.ts", "fs"],
  ["root file importing bare path", "app.ts", "path"],
  ["domain importing a package", "modules/booking/domain/rules.ts", "zod"],
  ["application importing the HTTP adapter", "modules/booking/application/use-case.ts", "hono"],
  ["domain importing app.ts", "modules/booking/domain/rules.ts", "../../../app.ts"],
  ["application importing composition.ts", "modules/booking/application/use-case.ts", "../../../composition.ts"],
  ["http importing deps.ts", "modules/booking/http/routes.ts", "../../../deps.ts"],
  ["infrastructure importing app.ts", "modules/booking/infrastructure/repo.ts", "../../../app.ts"],
  ["shared application importing deps.ts", "shared/application/ports.ts", "../../deps.ts"],
  ["shared http importing app.ts", "shared/http/json.ts", "../../app.ts"],
  ["module.ts importing composition.ts", "modules/booking/module.ts", "../../composition.ts"],
  ["application importing a legacy .mjs", "modules/booking/application/use-case.ts", "../../../../worker.mjs"],
  ["infrastructure importing a legacy .mjs", "modules/booking/infrastructure/repo.ts", "../../../../worker.mjs"],
  ["root file importing .mjs", "composition.ts", "../legacy-registry.mjs"],
  [
    "application importing another module's infrastructure",
    "modules/booking/application/use-case.ts",
    "../../auction/infrastructure/repo.ts",
  ],
  [
    "application importing another module's domain",
    "modules/booking/application/use-case.ts",
    "../../auction/domain/rules.ts",
  ],
  [
    "module.ts importing another module's infrastructure",
    "modules/booking/module.ts",
    "../auction/infrastructure/repo.ts",
  ],
  ["module.ts importing another module.ts", "modules/booking/module.ts", "../auction/module.ts"],
  ["a revived bridges directory importing a module.ts", "bridges/legacy-slots.ts", "../modules/accounts/module.ts"],
  [
    "application importing a revived bridges directory",
    "modules/booking/application/use-case.ts",
    "../../../bridges/x.ts",
  ],
  ["composition importing a revived bridges directory", "composition.ts", "./bridges/legacy-slots.ts"],
  ["module.ts importing the old registry", "modules/accounts/module.ts", "../../../legacy-registry.mjs"],
  ["domain importing its own application", "modules/booking/domain/rules.ts", "../application/use-case.ts"],
  ["http importing its own infrastructure", "modules/booking/http/routes.ts", "../infrastructure/repo.ts"],
  ["shared importing a module", "shared/application/ports.ts", "../../modules/booking/application/public.ts"],
  ["non-literal dynamic import", "modules/booking/application/use-case.ts", null],
  ["platform importing a module", "platform/node/server.ts", "../../modules/booking/module.ts"],
  ["platform importing testing", "platform/node/server.ts", "../../testing/fakes.ts"],
];

const ALLOWED: readonly (readonly [string, string, string | null])[] = [
  ["domain importing its own domain", "modules/booking/domain/rules.ts", "./other.ts"],
  ["domain importing shared domain", "modules/booking/domain/rules.ts", "../../../shared/domain/app-error.ts"],
  [
    "application importing another module's public.ts",
    "modules/booking/application/use-case.ts",
    "../../accounts/application/public.ts",
  ],
  ["application importing zod", "modules/booking/application/use-case.ts", "zod"],
  [
    "infrastructure importing its own application",
    "modules/booking/infrastructure/repo.ts",
    "../application/use-case.ts",
  ],
  ["module.ts importing its own infrastructure", "modules/booking/module.ts", "./infrastructure/repo.ts"],
  ["module.ts importing another module's public.ts", "modules/booking/module.ts", "../accounts/application/public.ts"],
  ["composition importing a module.ts", "composition.ts", "./modules/booking/module.ts"],
  ["platform importing composition", "platform/node/server.ts", "../../composition.ts"],
  ["platform importing node:fs", "platform/node/assets.ts", "node:fs"],
  ["platform importing hono", "platform/node/server.ts", "hono"],
  ["test file importing node:fs", "modules/booking/domain/rules.test.ts", "node:fs"],
  ["testing importing node:fs", "testing/fakes.ts", "node:fs"],
];

test("the import policy rejects every known hole and keeps the legitimate edges", () => {
  for (const [name, from, specifier] of HOLES)
    assert.notEqual(checkImport({ from, specifier }), null, `should reject: ${name}`);
  for (const [name, from, specifier] of ALLOWED)
    assert.equal(checkImport({ from, specifier }), null, `should allow: ${name}`);
});

const eslint = new ESLint({ cwd: BACKEND_DIR });

async function lint(relative: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(SRC_DIR, relative) });
  return (result?.messages ?? [])
    .filter((message) => message.ruleId === "guildbase/import-boundaries")
    .map((message) => message.message);
}

test("eslint fails each hole at the source line", async () => {
  const cases: readonly (readonly [string, string, string])[] = [
    ["modules/booking/domain/rules.ts", 'import fs from "fs";\nexport const x = fs;\n', "bare fs in domain"],
    ["modules/booking/domain/rules.ts", 'import fs from "node:fs";\nexport const x = fs;\n', "node:fs in domain"],
    [
      "modules/booking/application/use-case.ts",
      'import { createApp } from "../../../app.ts";\nexport const x = createApp;\n',
      "root file",
    ],
    [
      "modules/booking/http/routes.ts",
      'import type { AppDeps } from "../../../deps.ts";\nexport type X = AppDeps;\n',
      "type import of a root file",
    ],
    [
      "modules/booking/application/use-case.ts",
      'export { composeApp } from "../../../composition.ts";\n',
      "re-export of a root file",
    ],
    [
      "modules/booking/application/use-case.ts",
      'export * from "../../../bridges/legacy-env.ts";\n',
      "re-export of bridges",
    ],
    [
      "shared/application/ports.ts",
      'import { installLegacySlots } from "../../bridges/legacy-slots.ts";\nexport const x = installLegacySlots;\n',
      "bridges from shared",
    ],
    [
      "modules/booking/application/use-case.ts",
      'export const load = () => import("../../auction/infrastructure/repo.ts");\n',
      "dynamic import of foreign infrastructure",
    ],
    [
      "modules/booking/application/use-case.ts",
      "export const load = (name: string) => import(name);\n",
      "non-literal dynamic import",
    ],
    [
      "modules/booking/application/use-case.ts",
      'export type Bridge = typeof import("../../auction/infrastructure/repo.ts");\n',
      "import() type of foreign infrastructure",
    ],
    ["shared/config.ts", 'import path from "node:path";\nexport const x = path;\n', "node:path in shared config"],
  ];
  for (const [file, code, name] of cases)
    assert.ok((await lint(file, code)).length > 0, `eslint should reject: ${name}`);
  assert.deepEqual(
    await lint(
      "modules/booking/module.ts",
      'import { createBookingRepository } from "./infrastructure/repo.ts";\nexport const x = createBookingRepository;\n',
    ),
    [],
  );
  assert.deepEqual(await lint("platform/node/assets.ts", 'import fs from "node:fs";\nexport const x = fs;\n'), []);
});
