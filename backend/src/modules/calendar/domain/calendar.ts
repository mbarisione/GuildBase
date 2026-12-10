import { DAY_MS, HOUR_MS } from "../../../shared/domain/constants.ts";

export interface RomeParts {
  readonly year: string;
  readonly month: string;
  readonly day: string;
  readonly hour: string;
  readonly minute: string;
  readonly second: string;
}

export interface AgendaSlot {
  readonly slot: string;
  readonly starts_at: string;
  readonly expires_at: string;
}

export interface AgendaDay {
  readonly date: string;
  readonly starts_at: string;
  readonly expires_at: string;
}

const SLOT_HOURS = [21, 23] as const;
const SLOT_COUNT = 14;
const DAY_COUNT = 7;

const romeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Rome",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function romeParts(date: Date): RomeParts {
  return Object.fromEntries(
    romeFormat
      .formatToParts(date)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  ) as unknown as RomeParts;
}

export function romeStart(date: string, hour: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const desired = Date.UTC(year, month - 1, day, hour);
  let value = desired;
  for (let i = 0; i < 3; i++) {
    const p = romeParts(new Date(value));
    value += desired - Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  }
  return new Date(value).toISOString();
}

export function departureExpiry(startsAt: string): string {
  return new Date(Date.parse(startsAt) + HOUR_MS).toISOString();
}

export function bookingCutoff(now: Date): string {
  return new Date(now.getTime() - HOUR_MS).toISOString();
}

export function agendaSlots(now: Date = new Date()): AgendaSlot[] {
  const p = romeParts(now);
  const start = Date.UTC(+p.year, +p.month - 1, +p.day);
  const slots: AgendaSlot[] = [];
  for (let day = -1; slots.length < SLOT_COUNT; day++) {
    const local = new Date(start + day * DAY_MS).toISOString().slice(0, 10);
    for (const hour of SLOT_HOURS) {
      const starts_at = romeStart(local, hour);
      const expires_at = departureExpiry(starts_at);
      if (expires_at > now.toISOString() && slots.length < SLOT_COUNT)
        slots.push({ slot: `${local}/${hour}:00`, starts_at, expires_at });
    }
  }
  return slots;
}

export function agendaDays(now: Date = new Date()): AgendaDay[] {
  const p = romeParts(now);
  const start = Date.UTC(+p.year, +p.month - 1, +p.day);
  return Array.from({ length: DAY_COUNT }, (_, i) => {
    const date = new Date(start + i * DAY_MS).toISOString().slice(0, 10);
    const next = new Date(start + (i + 1) * DAY_MS).toISOString().slice(0, 10);
    return { date, starts_at: romeStart(date, 0), expires_at: romeStart(next, 0) };
  });
}
