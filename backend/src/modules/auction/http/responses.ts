import type { IconResult } from "../application/icon.ts";

export function iconResponse(icon: IconResult): Response {
  if (icon.kind === "unavailable") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return new Response(icon.bytes, {
    headers: {
      "Content-Type": icon.type,
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
