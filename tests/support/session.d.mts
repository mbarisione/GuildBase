import type { SqlDatabase } from "../../backend/src/shared/application/sql.ts";

export interface SeededAccount {
  id: string;
  accountId: string;
  nickname: string;
  token: string;
  cookie: string;
  csrf: string;
  characterIds: string[];
  headers(origin: string, method?: string): Record<string, string>;
}

export function seedAccount(
  db: SqlDatabase,
  options: {
    id: string;
    nickname?: string;
    characterIds?: string[];
    now?: Date;
    organizer?: boolean;
    ttlMs?: number;
  },
): Promise<SeededAccount>;

export interface SeededSession {
  token: string;
  cookie: string;
  csrf: string;
  headers(origin: string, method?: string): Record<string, string>;
}

export function seedSession(
  db: SqlDatabase,
  accountId: string,
  options?: { now?: Date; ttlMs?: number },
): Promise<SeededSession>;
