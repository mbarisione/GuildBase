export interface StoredIcon {
  type: string;
  body: string;
}

export interface UnavailableIcon {
  unavailable: true;
}

export type IconData = StoredIcon | UnavailableIcon;

export const encodeIcon = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));

export const decodeIcon = (body: string): Uint8Array => Uint8Array.from(atob(body), (c) => c.charCodeAt(0));

export const isUnavailableIcon = (data: IconData): data is UnavailableIcon =>
  "unavailable" in data && !!data.unavailable;
