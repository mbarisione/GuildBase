export interface MaintenanceApi {
  cleanup(now: Date): Promise<void>;
}
