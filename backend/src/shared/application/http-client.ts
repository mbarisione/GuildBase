export interface HttpRequestInit extends RequestInit {
  cf?: { cacheTtl?: number };
}

export type HttpHeaders = NonNullable<HttpRequestInit["headers"]>;

export type HttpClient = (url: string, init?: HttpRequestInit) => Promise<Response>;

export type HttpCaller = "battlenet" | "game" | "collection" | "auction" | "telegram" | "accountsRoster";

export type HttpClients = Readonly<Record<HttpCaller, HttpClient>>;

export function createFetchClient(): HttpClient {
  return (url, init) => fetch(url, init);
}

export function createFetchClients(overrides: Partial<Record<HttpCaller, HttpClient>> = {}): HttpClients {
  const live = createFetchClient();
  return {
    battlenet: overrides.battlenet ?? live,
    game: overrides.game ?? live,
    collection: overrides.collection ?? live,
    auction: overrides.auction ?? live,
    telegram: overrides.telegram ?? live,
    accountsRoster: overrides.accountsRoster ?? live,
  };
}
