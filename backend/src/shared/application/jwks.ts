export interface JsonWebKeyData {
  kid?: string;
  kty?: string;
  [parameter: string]: unknown;
}

export interface JwksSource {
  keys(kid?: string): Promise<readonly JsonWebKeyData[]>;
}
