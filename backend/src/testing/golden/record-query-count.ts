import fs from "node:fs";
import { handle } from "../../../worker.mjs";
import { loadQueryCountGolden, loadQueryScenarios, queryCountGoldenUrl, queryCountNames } from "./golden.ts";
import type { QueryCountFile } from "./golden-types.ts";
import { runQueryScenarios, type Handle } from "./query-scenarios.ts";

const check = process.argv.includes("--check");
const requested = process.argv.slice(2).filter((argument) => !argument.startsWith("--"));
const names = requested.length ? requested : queryCountNames();
const unknown = names.filter((name) => !queryCountNames().includes(name));
if (unknown.length) throw new Error(`No scenarios file for: ${unknown.join(", ")}`);

let failed = false;
for (const name of names) {
  const output = queryCountGoldenUrl(name);
  const recorded = await runQueryScenarios(handle as Handle, await loadQueryScenarios(name));
  const frozen = fs.existsSync(output) ? loadQueryCountGolden(name).scenarios : {};
  const drifted = Object.keys(frozen).filter(
    (scenario) => JSON.stringify(frozen[scenario]) !== JSON.stringify(recorded[scenario]),
  );
  const missing = check ? Object.keys(recorded).filter((scenario) => !(scenario in frozen)) : [];
  if (drifted.length || missing.length) {
    failed = true;
    console.error(`${name}: frozen scenarios differ from the old handle: ${[...drifted, ...missing].join(", ")}`);
    continue;
  }
  if (check) continue;
  const file: QueryCountFile = { generatedBy: "backend/src/testing/golden/record-query-count.ts", scenarios: recorded };
  fs.writeFileSync(output, JSON.stringify(file, null, 2) + "\n");
  const steps = Object.values(recorded).reduce((sum, scenario) => sum + scenario.length, 0);
  console.log(
    `${name}: ${Object.keys(recorded).length} scenarios, ${steps} steps (${Object.keys(frozen).length} frozen)`,
  );
}
if (failed) process.exit(1);
