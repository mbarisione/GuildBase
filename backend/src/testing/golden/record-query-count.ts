import fs from "node:fs";
import { handle } from "../../../worker.mjs";
import type { QueryCountFile } from "./golden-types.ts";
import { runQueryScenarios, type Handle } from "./query-scenarios.ts";

const OUTPUT = new URL("./query-count.golden.json", import.meta.url);

const scenarios = await runQueryScenarios(handle as Handle);
const file: QueryCountFile = { generatedBy: "backend/src/testing/golden/record-query-count.ts", scenarios };
fs.writeFileSync(OUTPUT, JSON.stringify(file, null, 2) + "\n");
const total = Object.values(scenarios).reduce((sum, steps) => sum + steps.length, 0);
console.log(`Recorded ${total} steps in ${Object.keys(scenarios).length} scenarios to ${OUTPUT.pathname}`);
