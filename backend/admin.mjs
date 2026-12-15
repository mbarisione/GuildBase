import { adminConfig } from "./config.mjs";
// The organizer enters secrets locally; credentials are written only to an ignored private file.
import fs from "node:fs";
import path from "node:path";
const [operation, ...args] = process.argv.slice(2);
const endpoints = {
  invite: "/admin/participants",
  rotate: "/admin/rotate",
  associate: "/admin/characters",
  release: "/admin/correct",
  revoke: "/admin/revoke",
};
if (!endpoints[operation])
  throw Error(
    "Use: invite NICKNAME ID1,ID2 | rotate PARTICIPANT_ID | associate PARTICIPANT_ID ID1,ID2 | release SLOT PARTICIPANT_ID | revoke PARTICIPANT_ID",
  );
const { base, key } = adminConfig(process.env);
const body =
  operation === "invite"
    ? { nickname: args[0], character_ids: (args[1] || "").split(",").filter(Boolean) }
    : operation === "associate"
      ? { participant_id: args[0], character_ids: (args[1] || "").split(",").filter(Boolean) }
      : operation === "release"
        ? { slot: args[0], participant_id: args[1], request_id: crypto.randomUUID() }
        : { participant_id: args[0] };
const response = await fetch(new URL(endpoints[operation], base), {
  method: "POST",
  headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const data = await response.json();
if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
if (data.credential) {
  const dir = path.resolve("state/private-invites");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${data.id}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 });
  console.log(
    `Private invite written to ${file}. Share it privately with that participant; do not commit or paste it in chat.`,
  );
} else console.log("Organizer operation completed");
