import { DEFAULT_APP_URL } from "../domain/constants.ts";
import {
  DEPARTURE_PAST,
  ENROLLMENT_CLOSED,
  FALLBACK_CHARACTER,
  FREE_SEAT,
  FREE_SEATS,
  GROUP_FULL,
  INDICATIVE_TIME,
  NO_SEATS_BOOKED,
  OPEN_AND_BOOK,
  OPEN_GROUP,
  OPEN_PROPOSAL,
  PROPOSAL_CANCELLED,
  TIME_TO_AGREE,
  bookedAs,
  vacancyText,
} from "../domain/messages.ts";
import { clean, stripControl } from "../domain/text.ts";
import type { Catalog, Roster } from "./ports.ts";
import { proposalStatus } from "./proposal-status.ts";
import type { ParticipantRole, TelegramProposal } from "./public.ts";

export interface InlineKeyboard {
  readonly inline_keyboard: { text: string; url: string }[][];
}

export interface Announcement {
  text: string;
  reply_markup: InlineKeyboard;
  link_preview_options: { is_disabled: boolean };
}

const ROLE_ORDER: readonly string[] = ["tank", "healer", "dps"];
const ROLE_LABELS: Record<ParticipantRole, string> = { tank: "Tank", healer: "Healer", dps: "DPS" };
const ROLES: readonly ParticipantRole[] = ["tank", "healer", "dps"];

const dateFormat = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const hourFormat = new Intl.DateTimeFormat("it-IT", {
  timeZone: "Europe/Rome",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function announcement(
  p: TelegramProposal,
  roster: Roster,
  catalog: Catalog,
  base: string = DEFAULT_APP_URL,
  now: Date = new Date(),
): Announcement {
  const name = catalog.dungeons.find((d) => d.id === p.dungeon_id)?.name || p.dungeon_id;
  const date = dateFormat.format(new Date(p.starts_at));
  const hour = hourFormat.format(new Date(p.starts_at));
  const lines = [
    p.departure_day
      ? `${clean(name)} · ${date} · ${p.suggested_time ? INDICATIVE_TIME + p.suggested_time : TIME_TO_AGREE}`
      : `${clean(name)} · ${date}, ore ${hour}`,
  ];
  const state = proposalStatus(p, now);
  if (state !== "active") lines.push(state === "cancelled" ? PROPOSAL_CANCELLED : DEPARTURE_PAST);
  else {
    if (p.enrollment_closed) lines.push(ENROLLMENT_CLOSED);
    const people = [...p.participants].sort(
      (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.character_id.localeCompare(b.character_id),
    );
    for (const person of people) {
      const character = roster.members.find((m) => String(m.id) === person.character_id)?.name || FALLBACK_CHARACTER;
      lines.push(bookedAs(clean(character), ROLE_LABELS[person.role], person.confirmed_revision !== p.revision));
    }
    if (!people.length) lines.push(NO_SEATS_BOOKED);
    const free = ROLES.map((role) => ({
      role,
      count: (role === "dps" ? 3 : 1) - people.filter((person) => person.role === role).length,
    }));
    const total = free.reduce((n, r) => n + r.count, 0);
    lines.push(
      total
        ? `${total} ${total === 1 ? FREE_SEAT : FREE_SEATS} · ${free
            .filter((r) => r.count)
            .map((r) => r.count + " " + ROLE_LABELS[r.role])
            .join(" · ")}`
        : GROUP_FULL,
    );
  }
  return {
    text: lines.join("\n"),
    reply_markup: {
      inline_keyboard: [
        [{ text: state === "active" ? OPEN_AND_BOOK : OPEN_PROPOSAL, url: base + "#calendar?proposal=" + p.id }],
      ],
    },
    link_preview_options: { is_disabled: true },
  };
}

export function vacancyAnnouncement(
  seat: number | undefined,
  dungeon: unknown,
  base: string,
  proposalId: string,
): Pick<Announcement, "text" | "reply_markup"> {
  const role = seat === 0 ? "Tank" : seat === 1 ? "Healer" : "DPS";
  return {
    text: vacancyText(role, stripControl(String(dungeon)).slice(0, 120)),
    reply_markup: {
      inline_keyboard: [[{ text: OPEN_GROUP, url: base + "#calendar?proposal=" + encodeURIComponent(proposalId) }]],
    },
  };
}
