import type { AssetStore } from "../../../shared/application/assets.ts";
import type { HttpClient, HttpHeaders } from "../../../shared/application/http-client.ts";
import type { Config } from "../../../shared/config.ts";
import { AppError } from "../../../shared/domain/app-error.ts";
import { DAY_MS } from "../../../shared/domain/constants.ts";
import type { CollectionApi } from "../../collection/application/public.ts";
import { CATALOG_UNAVAILABLE, INVALID_DUNGEON, ROSTER_STALE, ROSTER_UNAVAILABLE } from "../domain/messages.ts";
import type { DungeonCatalog, PublicationApi, Roster } from "./public.ts";

const DEFAULT_ROSTER_URL = "https://mbarisione.github.io/GuildBase/data/site.json";
const DEFAULT_CATALOG_URL = "https://mbarisione.github.io/GuildBase/data/dungeons.json";
const COLLECTED_SNAPSHOT = /^(site|dashboard)\.json$/;
const CRAFTABLES = /^craftables\.[a-f0-9]{12}\.json$/;
const BOOKING_PARTY_SIZE = 5;

export interface GameDataDeps {
  readonly config: Config;
  readonly assets: AssetStore | undefined;
  readonly game: HttpClient;
  readonly collection: Pick<CollectionApi, "snapshotResponse" | "publishedVersion">;
}

type GameData = Pick<PublicationApi, "gameResponse" | "roster" | "validateDungeon">;

const isText = (value: unknown, max = 100): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max;

export function createGameData({ config, assets, game, collection }: GameDataDeps): GameData {
  const liveSnapshot = async (base: string, name: string, ttl: number, headers: HttpHeaders) => {
    try {
      const response = await game(new URL(name, base).href, { headers, cf: { cacheTtl: ttl } });
      return response.ok || response.status === 304 ? response : null;
    } catch {
      return null;
    }
  };

  const gameResponse: GameData["gameResponse"] = async (name, url, ttl = 60, headers = {}) => {
    const collected = await collection.snapshotResponse(name, new Headers(headers));
    if (collected) return collected;
    if (COLLECTED_SNAPSHOT.test(name)) {
      const version = await collection.publishedVersion();
      if (version) {
        const source = new URL(url);
        source.searchParams.set("collection", version);
        url = source.href;
      }
    }
    if (config.GUILDBASE_ENV === "test" && config.ISOLATED_GAME_DATA === "true") {
      if (!assets) return new Response("Isolated game data unavailable", { status: 503 });
      if (config.ROSTER_URL && (COLLECTED_SNAPSHOT.test(name) || CRAFTABLES.test(name))) {
        const live = await liveSnapshot(config.ROSTER_URL, name, ttl, headers);
        if (live) return live;
      }
      return assets.fetch(new Request("https://isolated-data.invalid/data/" + name, { headers }));
    }
    const response = await game(url, { headers, cf: { cacheTtl: ttl } });
    if (response.status === 404 && assets && (name === "dashboard.json" || CRAFTABLES.test(name)))
      return assets.fetch(new Request("https://snapshot-assets.invalid/data/" + name, { headers }));
    return response;
  };

  const roster: GameData["roster"] = async () => {
    if (config.TEST_ROSTER) return config.TEST_ROSTER as Roster;
    const response = await gameResponse("site.json", config.ROSTER_URL || DEFAULT_ROSTER_URL);
    if (!response.ok) throw new AppError(503, ROSTER_UNAVAILABLE);
    const data = (await response.json()) as Roster;
    if (
      !Array.isArray(data.members) ||
      !data.last_success_at ||
      Date.now() - Date.parse(data.last_success_at) > 30 * DAY_MS
    )
      throw new AppError(503, ROSTER_STALE);
    return data;
  };

  const validateDungeon: GameData["validateDungeon"] = async (id, booking = true) => {
    let data = config.TEST_CATALOG as DungeonCatalog | undefined;
    if (!data) {
      const response = await gameResponse("dungeons.json", config.CATALOG_URL || DEFAULT_CATALOG_URL, 300);
      if (!response.ok) throw new AppError(503, CATALOG_UNAVAILABLE);
      data = (await response.json()) as DungeonCatalog;
    }
    if (!isText(id) || !data.dungeons.some((d) => d.id === id && (!booking || d.party_size === BOOKING_PARTY_SIZE)))
      throw new AppError(400, INVALID_DUNGEON);
  };

  return { gameResponse, roster, validateDungeon };
}
