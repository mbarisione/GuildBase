import type { HttpHeaders } from "../../../shared/application/http-client.ts";
import type { ModuleRouter } from "../../../shared/application/request-context.ts";

export interface RosterMember {
  readonly id: string | number;
  readonly name?: string;
}

export interface Roster {
  readonly members: readonly RosterMember[];
  readonly last_success_at?: string;
}

export interface Dungeon {
  readonly id: string;
  readonly name?: string;
  readonly party_size?: number;
}

export interface DungeonCatalog {
  readonly dungeons: readonly Dungeon[];
}

export interface PublicationApi {
  route: ModuleRouter;
  gameResponse(name: string, url: string, ttl?: number, headers?: HttpHeaders): Promise<Response>;
  roster(): Promise<Roster>;
  validateDungeon(id: unknown, booking?: boolean): Promise<void>;
}
