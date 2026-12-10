export function stripControl(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\x00-\x1f]/g, " ");
}

export const clean = (value: unknown): string => stripControl(String(value || "")).slice(0, 120);
