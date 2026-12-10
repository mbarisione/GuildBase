export function romeParts(date: Date): Record<string, string>;
export function romeStart(date: string, hour: number): string;
export function departureExpiry(starts_at: string): string;
export function bookingCutoff(now: Date): string;
export function agendaSlots(now?: Date): { slot: string; starts_at: string; expires_at: string }[];
export function agendaDays(now?: Date): { date: string; starts_at: string; expires_at: string }[];
