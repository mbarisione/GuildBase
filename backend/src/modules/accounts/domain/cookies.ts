export function parseCookies(header: string | null): Record<string, string> {
  return Object.fromEntries(
    (header || "")
      .split(";")
      .map((entry) => entry.trim().split("="))
      .filter((pair): pair is [string, string] => pair.length === 2),
  );
}

export const serializeCookie = (name: string, value: string, maxAge: number): string =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

export const isHexToken = (value: string | null | undefined): value is string => /^[a-f0-9]{64}$/.test(value || "");
