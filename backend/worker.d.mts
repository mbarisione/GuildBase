import type { LegacyContext, LegacyEnv } from "./src/bridges/legacy-env.ts";

export function handle(request: Request, env: LegacyEnv, now?: Date, ctx?: LegacyContext | null): Promise<Response>;
export function cleanup(env: LegacyEnv, now?: Date): Promise<void>;
export function publicationRoute(request: Request, env: LegacyEnv): Promise<Response | null>;
export function bookingRoute(
  request: Request,
  env: LegacyEnv,
  now: Date,
  cors: Readonly<Record<string, string>>,
): Promise<Response>;

declare const worker: {
  fetch(request: Request, env: LegacyEnv, ctx: LegacyContext): Promise<Response>;
  scheduled(event: { cron: string }, env: LegacyEnv, ctx: LegacyContext): void;
};
export default worker;
