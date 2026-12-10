export const DEFAULT_ALLOWED_ORIGIN = "https://mbarisione.github.io";

export interface OriginDecision {
  readonly cors: Record<string, string>;
  readonly rejected: boolean;
}

export function parseAllowedOrigins(value: string | undefined): string[] {
  return (value || DEFAULT_ALLOWED_ORIGIN).split(",").map((entry) => entry.trim());
}

export function decideOrigin(request: Request, allowed: readonly string[]): OriginDecision {
  const origin = request.headers.get("Origin");
  const sameOrigin = origin === new URL(request.url).origin;
  const cors: Record<string, string> =
    origin && (allowed.includes(origin) || sameOrigin)
      ? {
          "Access-Control-Allow-Origin": origin,
          Vary: "Origin",
          "Access-Control-Allow-Headers": "Authorization, Content-Type, X-GuildBase-CSRF",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        }
      : {};
  return { cors, rejected: !!origin && !allowed.includes(origin) && !sameOrigin };
}
