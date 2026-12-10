import type { HttpClient } from "../../../shared/application/http-client.ts";
import type { Config } from "../../../shared/config.ts";
import type { Catalog, GameData, Roster } from "../application/ports.ts";
import { DeliveryProblem, sourceUnavailable } from "../domain/delivery-problem.ts";

const DEFAULT_ROSTER_URL = "https://mbarisione.github.io/GuildBase/data/site.json";
const DEFAULT_CATALOG_URL = "https://mbarisione.github.io/GuildBase/data/dungeons.json";
const CACHE_TTL_SECONDS = 60;
const TIMEOUT_MS = 5000;

async function fetchDataset<Data>(http: HttpClient, url: string, dataset: string): Promise<Data> {
  let response: Response;
  try {
    response = await http(url, { cf: { cacheTtl: CACHE_TTL_SECONDS }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw sourceUnavailable(dataset);
  }
  if (!response.ok) throw sourceUnavailable(dataset, response.status);
  try {
    return (await response.json()) as Data;
  } catch {
    throw sourceUnavailable(dataset, response.status);
  }
}

export function createGameData(http: HttpClient, config: Config): GameData {
  return {
    async load() {
      const [roster, catalog] = await Promise.all([
        (config.TEST_ROSTER as Roster | undefined) ||
          fetchDataset<Roster>(http, config.ROSTER_URL || DEFAULT_ROSTER_URL, "roster"),
        (config.TEST_CATALOG as Catalog | undefined) ||
          fetchDataset<Catalog>(http, config.CATALOG_URL || DEFAULT_CATALOG_URL, "catalog"),
      ]);
      if (!Array.isArray(roster.members) || !Array.isArray(catalog.dungeons))
        throw new DeliveryProblem("source_unavailable");
      return { roster, catalog };
    },
  };
}
