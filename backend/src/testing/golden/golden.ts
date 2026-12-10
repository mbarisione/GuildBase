import fs from "node:fs";
import type { GoldenFile, QueryCountFile } from "./golden-types.ts";

const read = <T>(name: string): T => JSON.parse(fs.readFileSync(new URL(name, import.meta.url), "utf8")) as T;

export const loadCommandGolden = (): GoldenFile => read("./atomic-command.golden.json");

export const loadQueryCountGolden = (): QueryCountFile => read("./query-count.golden.json");

export const COMMAND_GUARD = "INSERT INTO _checks(ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM commands";
