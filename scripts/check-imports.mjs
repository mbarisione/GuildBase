import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = path.resolve(import.meta.dirname, "..");
const facadeDir = path.join(root, "backend/src/testing/legacy");

const SURFACE = {
  worker: { named: ["cleanup", "handle"], default: ["fetch", "scheduled"] },
  accounts: { default: ["cleanup", "currentRoster", "discover", "owned", "sealed", "session"] },
  auction: { default: ["history", "historyPoints", "house", "prices", "quote"] },
  collection: {
    default: [
      "claim",
      "cleanup",
      "finish",
      "pipelineIdentity",
      "publishedVersion",
      "requestRefresh",
      "route",
      "snapshotResponse",
      "status",
    ],
  },
  telegram: { default: ["cleanup", "drain", "message", "readProposal", "status"] },
  values: { named: ["MARKET", "agendaDays", "agendaSlots", "localDB", "romeStart"] },
};

const SOURCES = ["tests", "scripts"].flatMap((directory) =>
  fs
    .readdirSync(path.join(root, directory), { recursive: true })
    .map((entry) => path.join(root, directory, String(entry)))
    .filter((file) => /\.(mjs|cjs)$/.test(file) && fs.statSync(file).isFile()),
);

const problems = [];
const facades = {};

for (const [name, surface] of Object.entries(SURFACE)) {
  const file = path.join(facadeDir, `${name}.ts`);
  if (!fs.existsSync(file)) {
    problems.push(`missing facade ${path.relative(root, file)}`);
    continue;
  }
  facades[name] = await import(pathToFileURL(file));
  const named = Object.keys(facades[name])
    .filter((key) => key !== "default")
    .sort();
  const wantedNamed = [...(surface.named ?? [])].sort();
  if (JSON.stringify(named) !== JSON.stringify(wantedNamed)) {
    problems.push(`${name}: named exports [${named}] differ from the plan surface [${wantedNamed}]`);
  }
  if (surface.default) {
    const keys = Object.keys(facades[name].default ?? {}).sort();
    if (JSON.stringify(keys) !== JSON.stringify([...surface.default].sort())) {
      problems.push(`${name}: default members [${keys}] differ from the plan surface [${surface.default}]`);
    }
  }
}

const normalise = (list) =>
  list
    .split(",")
    .map((item) => item.trim().split(/\s+as\s+|\s*:\s*/)[0])
    .filter(Boolean);

for (const file of SOURCES) {
  const text = fs.readFileSync(file, "utf8");
  const label = path.relative(root, file);
  for (const stale of text.matchAll(
    /backend\/(?:worker|telegram|account|auction|collection|local-db|calendar|auction-config)\.mjs/g,
  )) {
    if (!label.endsWith("support/session.mjs")) problems.push(`${label}: stale reference ${stale[0]}`);
  }
  for (const match of text.matchAll(/backend\/src\/testing\/legacy\/([\w-]+)\.ts/g)) {
    if (!facades[match[1]]) problems.push(`${label}: unknown facade ${match[0]}`);
  }
  const staticImports = text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*legacy\/([\w-]+)\.ts['"]/g);
  const dynamicImports = text.matchAll(
    /(?:const|let)\s*\{([^}]*)\}\s*=\s*await\s+import\([^)]*legacy\/([\w-]+)\.ts[^)]*\)/g,
  );
  for (const [, list, name] of [...staticImports, ...dynamicImports]) {
    for (const member of normalise(list)) {
      if (!facades[name] || !(member in facades[name])) problems.push(`${label}: ${name}.ts has no export "${member}"`);
    }
  }
  for (const match of text.matchAll(/import\s+(\w+)\s+from\s*['"][^'"]*legacy\/([\w-]+)\.ts['"]/g)) {
    if (!facades[match[2]]?.default) problems.push(`${label}: ${match[2]}.ts has no default export`);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`check:imports ok (${SOURCES.length} files scanned, ${Object.keys(SURFACE).length} facades verified)`);
