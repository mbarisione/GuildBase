export interface RequestRewrite {
  readonly publicOrigin: string | undefined;
  readonly trustedClientIpHeader: string | undefined;
  readonly remoteAddress: string | undefined;
}

export function lastForwarded(value: string | null): string | undefined {
  const last = value?.split(",").at(-1)?.trim();
  return last || undefined;
}

export function rewriteRequest(request: Request, options: RequestRewrite): Request {
  const headers = new Headers(request.headers);
  headers.delete("cf-connecting-ip");
  const trusted = options.trustedClientIpHeader
    ? lastForwarded(request.headers.get(options.trustedClientIpHeader))
    : undefined;
  const clientIp = trusted ?? (options.trustedClientIpHeader ? undefined : options.remoteAddress);
  if (clientIp) headers.set("cf-connecting-ip", clientIp);
  const source = new URL(request.url);
  const target = options.publicOrigin ? new URL(source.pathname + source.search, options.publicOrigin) : source;
  const init: RequestInit & { duplex?: "half" } = { method: request.method, headers };
  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
    init.duplex = "half";
  }
  return new Request(target, init);
}
