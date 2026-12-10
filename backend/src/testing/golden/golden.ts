import fs from "node:fs";
import type { GoldenFile, QueryCountFile } from "./golden-types.ts";
import type { ScenarioSet } from "./query-scenarios.ts";

const read = <T>(name: string): T => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), "utf8")) as T;

export const loadCommandGolden = (): GoldenFile => read("./atomic-command.golden.json");

export const QUERY_COUNT_DIR = new URL("./query-count/", import.meta.url);

const SCENARIOS_SUFFIX = ".scenarios.ts";

export const queryCountNames = (): string[] =>
  fs
    .readdirSync(QUERY_COUNT_DIR)
    .filter((file) => file.endsWith(SCENARIOS_SUFFIX))
    .map((file) => file.slice(0, -SCENARIOS_SUFFIX.length))
    .sort();

export const queryCountGoldenUrl = (name: string): URL => new URL(`${name}.golden.json`, QUERY_COUNT_DIR);

export const loadQueryCountGolden = (name: string): QueryCountFile =>
  JSON.parse(fs.readFileSync(queryCountGoldenUrl(name), "utf8")) as QueryCountFile;

export async function loadQueryScenarios(name: string): Promise<ScenarioSet> {
  const loaded = (await import(new URL(`${name}${SCENARIOS_SUFFIX}`, QUERY_COUNT_DIR).href)) as {
    scenarios: ScenarioSet;
  };
  return loaded.scenarios;
}

export const COMMAND_GUARD = "INSERT INTO _checks(ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM commands";
