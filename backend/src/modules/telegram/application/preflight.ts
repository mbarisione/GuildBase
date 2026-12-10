import { DeliveryProblem } from "../domain/delivery-problem.ts";
import type { ConfiguredTelegram } from "../domain/configuration.ts";
import type { TelegramDeps } from "./deps.ts";
import type { ControlRow } from "./ports.ts";

interface Identity {
  id?: unknown;
  is_bot?: unknown;
}

interface BotMember {
  user?: Identity;
  status?: unknown;
  can_post_messages?: unknown;
  can_send_messages?: unknown;
  is_member?: unknown;
}

interface Chat {
  id?: unknown;
  type?: unknown;
  permissions?: { can_send_messages?: unknown };
}

async function configurationHash(telegram: ConfiguredTelegram): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(telegram.botToken + "|" + telegram.chatId + "|" + telegram.chatType),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function preflight(
  deps: TelegramDeps,
  telegram: ConfiguredTelegram,
  control: ControlRow,
  token: string,
): Promise<number | null> {
  const hash = await configurationHash(telegram);
  if (control.paused !== 2 && control.config_hash === hash) return control.bot_id;
  const { bot } = deps;
  const me = (await bot.call(telegram.botToken, "getMe", {})) as Identity;
  const chat = (await bot.call(telegram.botToken, "getChat", { chat_id: telegram.chatId })) as Chat;
  const member = (await bot.call(telegram.botToken, "getChatMember", {
    chat_id: telegram.chatId,
    user_id: me.id,
  })) as BotMember;
  const identity =
    Number.isSafeInteger(me.id) &&
    (me.id as number) > 0 &&
    me.is_bot === true &&
    member.user?.id === me.id &&
    member.user?.is_bot === true;
  const permitted =
    telegram.chatType === "channel"
      ? member.status === "administrator" && member.can_post_messages === true
      : ["member", "administrator", "creator", "restricted"].includes(member.status as string) &&
        !(member.status === "restricted" && (!member.is_member || !member.can_send_messages)) &&
        !(member.status === "member" && chat.permissions?.can_send_messages === false);
  if (
    !identity ||
    !Number.isSafeInteger(chat.id) ||
    (chat.id as number) >= 0 ||
    String(chat.id) !== telegram.chatId ||
    chat.type !== telegram.chatType ||
    !permitted
  )
    throw new DeliveryProblem("chat_not_authorized");
  if (!(await deps.repository.storeConfiguration(hash, me.id, token))) throw new DeliveryProblem("lease_lost");
  return me.id as number;
}
