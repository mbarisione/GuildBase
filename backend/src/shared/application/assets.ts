export interface AssetStore {
  fetch(request: Request): Promise<Response>;
}
