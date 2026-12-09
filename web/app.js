/* Published game data; local preferences and authenticated shared writes stay separate. */
const SELECTION_KEY = "guildbase.characters.v1";
const ACCOUNT_MODE = typeof location !== "undefined" && location.pathname.startsWith("/app/");
// Relative on Pages; the personal Worker proxies the same public JSON under /app/.
const DATA_ROOT = "";
const REFERENCE_VERSION =
  typeof document !== "undefined" ? document.querySelector('meta[name="magaz-reference-version"]')?.content || "" : "";
const ART_VERSION =
  typeof document !== "undefined" ? document.querySelector('meta[name="magaz-art-version"]')?.content || "" : "";
const assetURL = (url) => (ART_VERSION && url.startsWith("assets/game/") ? url + "?v=" + ART_VERSION : url);
const referenceURL = () =>
  DATA_ROOT + (REFERENCE_VERSION ? "data/catalog.json?v=" + REFERENCE_VERSION : "data/dungeons.json");
const SNAPSHOT_PATH =
  typeof document !== "undefined"
    ? document.querySelector('meta[name="magaz-snapshot"]')?.content || "data/site.json"
    : "data/site.json";
const ENGLISH_PROFESSIONS = {
  129: "First Aid",
  164: "Blacksmithing",
  165: "Leatherworking",
  171: "Alchemy",
  182: "Herbalism",
  185: "Cooking",
  186: "Mining",
  197: "Tailoring",
  202: "Engineering",
  333: "Enchanting",
  356: "Fishing",
  393: "Skinning",
};
const LEGACY_NAMES = {
  "Primo Soccorso": 129,
  Forgiatura: 164,
  Conciatura: 165,
  Alchimia: 171,
  Erbalismo: 182,
  Cucina: 185,
  Estrazione: 186,
  Sartoria: 197,
  Ingegneria: 202,
  Incantamento: 333,
  Pesca: 356,
  Scuoiatura: 393,
};
const ENGLISH_CLASSES = {
  1: "Warrior",
  2: "Paladin",
  3: "Hunter",
  4: "Rogue",
  5: "Priest",
  7: "Shaman",
  8: "Mage",
  9: "Warlock",
  11: "Druid",
};
const ITEM_QUALITIES = {
  POOR: { label: "Scadente", color: "#9d9d9d" },
  COMMON: { label: "Comune", color: "#ffffff" },
  UNCOMMON: { label: "Non comune", color: "#1eff00" },
  RARE: { label: "Raro", color: "#0070dd" },
  EPIC: { label: "Epico", color: "#a335ee" },
  LEGENDARY: { label: "Leggendario", color: "#ff8000" },
  ARTIFACT: { label: "Artefatto", color: "#e6cc80" },
  HEIRLOOM: { label: "Cimelio", color: "#00ccff" },
  WOW_TOKEN: { label: "Gettone WoW", color: "#00ccff" },
};
function professionName(p) {
  return ENGLISH_PROFESSIONS[p.id || LEGACY_NAMES[p.name]] || p.name || "Professione";
}
const state = {
  data: null,
  mapping: { version: 1, players: [] },
  mappingError: false,
  selection: null,
  editorOpen: false,
  query: "",
  route: "home",
  professionPage: "rankings",
  storageError: false,
};
let inputModality = "pointer",
  lastTouchAt = 0;
const $ = (selector) => document.querySelector(selector);
const numeric = (value) => typeof value === "number" && Number.isFinite(value);
const node = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
};
function romeDay(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  return ["year", "month", "day"].map((type) => parts.find((p) => p.type === type).value).join("-");
}
function formatDate(value) {
  if (!value || Number.isNaN(Date.parse(value))) return "data non disponibile";
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
function nameOrder(a, b) {
  return a.name.localeCompare(b.name, "en") || String(a.id).localeCompare(String(b.id), "en");
}
function gainEvents(data) {
  const seen = new Set();
  return (data.events || [])
    .filter((event) => {
      if (
        !(event.kind === "level" || event.kind?.startsWith("profession:")) ||
        !numeric(event.before) ||
        !numeric(event.after) ||
        event.after <= event.before ||
        !romeDay(event.observed_at)
      )
        return false;
      const key =
        event.id || JSON.stringify([event.member_id, event.kind, event.before, event.after, event.observed_at]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.observed_at.localeCompare(a.observed_at) || String(a.id).localeCompare(String(b.id)));
}
function todayChanges(data, now = new Date()) {
  return gainEvents(data).filter((event) => romeDay(event.observed_at) === romeDay(now));
}
function readSelection(storage) {
  try {
    const raw = (storage ?? window.localStorage).getItem(SELECTION_KEY);
    if (!raw) return { ids: [], dismissed: false };
    const value = JSON.parse(raw);
    if (
      ![1, 2].includes(value?.version) ||
      !Array.isArray(value.ids) ||
      !value.ids.every((id) => typeof id === "string" || (Number.isSafeInteger(id) && id >= 0))
    )
      throw Error("Invalid preference");
    const result = { ids: [...new Set(value.ids.map(String))], dismissed: value.dismissed === true };
    if (value.mainId != null && result.ids.includes(String(value.mainId))) result.mainId = String(value.mainId);
    return result;
  } catch (_) {
    return { ids: [], dismissed: false };
  }
}
function saveSelection(value, storage) {
  try {
    (storage ?? window.localStorage).setItem(SELECTION_KEY, JSON.stringify({ ...value, version: 2 }));
    return true;
  } catch (_) {
    return false;
  }
}
function personalMembers(data, ids) {
  return (data.members || [])
    .filter((m) => ids.includes(String(m.id)))
    .sort((a, b) => b.level - a.level || nameOrder(a, b));
}
function personalMain(data, selection) {
  const selected = personalMembers(data, selection.ids);
  return selected.find((m) => String(m.id) === selection.mainId) || selected[0] || null;
}
function displayedData(data, hiddenIds = []) {
  const hidden = new Set(hiddenIds.map(String));
  return { ...data, members: data.members.filter((m) => !hidden.has(String(m.id))) };
}
function guildDisplayData() {
  const hidden = new Set(shared.snapshot?.hidden_character_ids || []);
  if (ACCOUNT_MODE && shared.me) {
    const chosen = personalMain(state.data, state.selection);
    for (const id of shared.me.character_ids) {
      if (chosen && String(chosen.id) !== id) hidden.add(id);
      else hidden.delete(id);
    }
  }
  return displayedData(state.data, [...hidden]);
}
function professionGroups(data) {
  const groups = new Map();
  for (const member of data.members || [])
    for (const p of [...(member.primary_professions || []), ...(member.secondary_professions || [])]) {
      const key = String(p.id ?? LEGACY_NAMES[p.name] ?? p.name);
      if (!groups.has(key)) groups.set(key, { id: key, name: professionName(p), people: new Map() });
      const item = {
        ...p,
        id: String(member.id),
        name: member.name,
        observed_at: p.observed_at || member.freshness?.professions,
      };
      const old = groups.get(key).people.get(item.id);
      if (!old || (!numeric(old.current) && numeric(item.current)) || item.current > old.current)
        groups.get(key).people.set(item.id, item);
    }
  return [...groups.values()]
    .map((group) => {
      const people = [...group.people.values()].sort(
        (a, b) =>
          (numeric(b.current) ? b.current : -Infinity) - (numeric(a.current) ? a.current : -Infinity) ||
          nameOrder(a, b),
      );
      const maximum = people.find((p) => numeric(p.current))?.current;
      return { ...group, people, maximum, leaders: people.filter((p) => numeric(p.current) && p.current === maximum) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}
function craftableProfession(item) {
  return typeof item?.profession === "string" && item.profession.trim()
    ? item.profession.trim()
    : "Professione non disponibile";
}
function filterCraftables(craftables, query = "", profession = "") {
  const search = String(query || "")
    .trim()
    .toLocaleLowerCase();
  const selectedProfession = String(profession || "")
    .trim()
    .toLocaleLowerCase();
  const items = Array.isArray(craftables) ? craftables : [];
  if (!search && !selectedProfession) return items;
  return items.filter(
    (item) =>
      (!search ||
        [item?.name, item?.crafted_item?.name].some(
          (name) => typeof name === "string" && name.toLocaleLowerCase().includes(search),
        )) &&
      (!selectedProfession || craftableProfession(item).toLocaleLowerCase() === selectedProfession),
  );
}
function craftableTooltipStats(
  item,
  craftedItem = item?.crafted_item || {},
  quality = ITEM_QUALITIES[craftedItem.quality],
) {
  const stats = [];
  if (quality) stats.push({ label: "Rarità", value: quality.label });
  if (Number.isSafeInteger(craftedItem.id) && craftedItem.id > 0)
    stats.push({ label: "ID oggetto", value: String(craftedItem.id) });
  for (const [key, label] of [
    ["item_level", "Livello oggetto"],
    ["required_level", "Livello richiesto"],
    ["armor", "Armatura"],
  ]) {
    if (numeric(craftedItem[key])) stats.push({ label, value: String(craftedItem[key]) });
  }
  if (typeof craftedItem.inventory_type === "string" && craftedItem.inventory_type)
    stats.push({ label: "Slot", value: craftedItem.inventory_type });
  const itemStats = Array.isArray(craftedItem.stats) ? craftedItem.stats : [];
  for (const stat of itemStats) {
    if (!stat || typeof stat !== "object") continue;
    const label = stat.name || stat.type?.name || stat.type || stat.key;
    const value = stat.value ?? stat.amount;
    if (typeof label === "string" && label.trim() && numeric(value))
      stats.push({ label: label.trim(), value: `${value > 0 ? "+" : ""}${value}` });
  }
  return stats;
}
function renderCraftableTooltipStats(item, craftedItem, statList, combatStatus, craftableName, tooltip) {
  const quality = ITEM_QUALITIES[craftedItem.quality],
    stats = craftableTooltipStats(item, craftedItem, quality);
  statList.replaceChildren();
  for (const stat of stats) {
    const entry = node("div"),
      label = node("dt", null, stat.label),
      value = node("dd", null, stat.value);
    entry.append(label, value);
    statList.append(entry);
  }
  const hasCombatStats =
    numeric(craftedItem.item_level) ||
    numeric(craftedItem.required_level) ||
    numeric(craftedItem.armor) ||
    !!craftedItem.stats?.length;
  combatStatus.hidden = hasCombatStats;
  combatStatus.hidden = hasCombatStats && craftedItem.combat_stats_status !== "unavailable";
  combatStatus.textContent =
    craftedItem.combat_stats_status === "none"
      ? "Nessuna statistica di combattimento prevista per questo oggetto."
      : craftedItem.combat_stats_status === "unavailable"
        ? "Aggiornamento delle statistiche non disponibile. Ultimi dettagli validi conservati."
        : "Statistiche di combattimento non disponibili.";
  if (craftedItem.combat_stats_status === "none") combatStatus.hidden = false;
}
function playerGroups(data, mapping) {
  const assigned = new Set();
  const groups = [];
  for (const player of mapping.players || []) {
    const ids = (player.character_ids || []).map(String).filter((id) => !assigned.has(id));
    ids.forEach((id) => assigned.add(id));
    const members = (data.members || [])
      .filter((m) => ids.includes(String(m.id)))
      .sort((a, b) => b.level - a.level || nameOrder(a, b));
    groups.push({
      ...player,
      members,
      main: members.find((m) => String(m.id) === String(player.main_character_id)) || null,
    });
  }
  return {
    groups,
    unmapped: (data.members || [])
      .filter((m) => !assigned.has(String(m.id)))
      .sort((a, b) => b.level - a.level || nameOrder(a, b)),
  };
}
function score(p) {
  return numeric(p.current) ? `${p.current}${numeric(p.max) ? `/${p.max}` : ""}` : "dato non disponibile";
}
function compactDate(value) {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) return "Data non disponibile";
  const parts = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (t) => parts.find((p) => p.type === t)?.value;
  return `${Number(part("day"))}/${Number(part("month"))}, ${part("hour")}:${part("minute")}`;
}
function fullObservation(value) {
  return new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(value));
}
function romeTime(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value))
    ? new Intl.DateTimeFormat("it-IT", {
        timeZone: "Europe/Rome",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(value))
    : "Ora non disponibile";
}
function observedTime(value, prefix = "", timeOnly = false) {
  const time = node("time", "observed-time", prefix + (timeOnly ? romeTime(value) : compactDate(value)));
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
    time.dateTime = value;
    time.title = fullObservation(value);
    time.setAttribute("aria-label", prefix + fullObservation(value));
  }
  return time;
}
function quoteObservation(value) {
  const time = observedTime(value);
  time.className = "auction-observation";
  if (typeof value === "string" && Number.isFinite(Date.parse(value))) {
    const parts = new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(value));
    const part = (type) => parts.find((p) => p.type === type)?.value;
    time.textContent = `${part("day")} ${part("month")}, ${part("hour")}:${part("minute")}`;
  }
  return time;
}
function freshLabel(value) {
  if (!value) return "Osservazione non disponibile";
  const stale =
    Date.parse(value) < Date.parse(state.data.last_success_at) || Date.now() - Date.parse(value) > 6 * 3600000;
  return `${stale ? "Dato non aggiornato · " : ""}${compactDate(value)}`;
}
function action(text, handler, primary = false) {
  const button = node("button", `button ${primary ? "primary" : "quiet"}`, text);
  button.type = "button";
  button.addEventListener("click", handler);
  return button;
}
function empty(text, button) {
  const box = node("div", "empty-state");
  box.append(node("p", null, text));
  if (button) box.append(button);
  return box;
}
function availability(member) {
  if ((member.details_eligible ?? member.level >= 10) === false) return "Dettagli disponibili dal livello 10";
  if (!member.freshness?.professions && !member.freshness?.equipment) return "Dettagli temporaneamente non disponibili";
  return null;
}
function skillList(professions, known) {
  const list = node("div", "skill-list");
  if (!professions?.length) {
    list.append(node("span", "muted", known ? "Nessuna professione rilevata" : "Punteggi non disponibili"));
    return list;
  }
  for (const p of professions) {
    const chip = node("span", "skill");
    chip.append(professionIcon(p), node("span", null, professionName(p)), node("strong", null, score(p)));
    list.append(chip);
  }
  return list;
}
function gameIcon(kind, id, label, fallback = "?") {
  const box = node("span", `game-icon ${kind}-icon`, fallback);
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", label);
  const allowed =
    kind === "class"
      ? Object.hasOwn(ENGLISH_CLASSES, id)
      : kind === "profession"
        ? Object.hasOwn(ENGLISH_PROFESSIONS, id)
        : kind === "race"
          ? /^(1|2|3|4|5|6|7|8|95)-(male|female)$/.test(String(id))
          : false;
  if (allowed) {
    const img = node("img");
    img.src = assetURL(`assets/game/${kind}-${id}.jpg`);
    img.alt = "";
    img.width = 56;
    img.height = 56;
    img.loading = "lazy";
    img.addEventListener("error", () => img.remove(), { once: true });
    box.append(img);
  }
  return box;
}
function professionIcon(p) {
  return gameIcon("profession", p.id || LEGACY_NAMES[p.name], professionName(p), "⚒");
}
const failedEquipmentIcons = new Map();
function installReferenceItems(items) {
  for (const [id, value] of Object.entries(items || {})) {
    if (!/^\d+$/.test(id) || Number(value.id) !== Number(id) || !value.icon?.url) continue;
    const old = MagazGuides.item_icons[id];
    if (!old?.url?.startsWith("assets/game/"))
      MagazGuides.item_icons[id] = { url: value.icon.url, source: value.icon.evidence?.source };
  }
}
function equipmentIcon(item, { lazy = false } = {}) {
  const box = gameIcon("equipment", null, item.name || "Oggetto", "◇"),
    local = MagazGuides.item_icons?.[item.item_id]?.url,
    url = local?.startsWith("assets/game/") ? local : state.data?.item_icons?.[item.item_id]?.url || local;
  if (
    typeof url === "string" &&
    (/^https:\/\/render\.worldofwarcraft\.com\/forever-eu\/icons\/56\/\d+\.jpg$/.test(url) ||
      /^https:\/\/render\.worldofwarcraft\.com\/classic-us\/icons\/56\/[a-z0-9_]+\.jpg$/.test(url) ||
      (url === `assets/game/item-${item.item_id}.jpg` && MagazGuides.item_icons?.[item.item_id]?.url === url)) &&
    !(failedEquipmentIcons.get(url) > Date.now() - 60000)
  ) {
    const img = node("img");
    img.hidden = true;
    img.addEventListener(
      "load",
      () => {
        img.hidden = false;
      },
      { once: true },
    );
    img.src = assetURL(url);
    img.alt = "";
    img.width = 40;
    img.height = 40;
    img.loading = lazy ? "lazy" : "eager";
    img.referrerPolicy = "no-referrer";
    img.addEventListener(
      "error",
      () => {
        img.remove();
        failedEquipmentIcons.set(url, Date.now());
        if (failedEquipmentIcons.size > 128) failedEquipmentIcons.delete(failedEquipmentIcons.keys().next().value);
      },
      { once: true },
    );
    box.append(img);
  }
  return box;
}
function characterIcon(member) {
  const race = member?.race,
    gender = member?.gender?.type?.toLowerCase();
  return race && gender
    ? gameIcon("race", `${race.id}-${gender}`, race.name || "Razza", "◈")
    : gameIcon("class", member?.class?.id, ENGLISH_CLASSES[member?.class?.id] || "Personaggio", "◈");
}
function identityIcons(member) {
  const box = node("div", "identity-icons");
  box.append(
    member.race && member.gender ? characterIcon(member) : gameIcon("race", null, "Razza non disponibile", "?"),
    gameIcon("class", member.class?.id, ENGLISH_CLASSES[member.class?.id] || "Classe", "◈"),
  );
  return box;
}
function classDescription(member) {
  const spec = member.specialization;
  return [
    ENGLISH_CLASSES[member.class?.id] || member.class?.name || "Classe non disponibile",
    spec?.verified === true ? spec.name : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
function reliableXP(member) {
  const xp = member.experience;
  return xp?.verified === true &&
    xp.level === member.level &&
    numeric(xp.current) &&
    numeric(xp.max) &&
    xp.current >= 0 &&
    xp.max > 0 &&
    xp.current <= xp.max
    ? xp
    : null;
}
function characterCard(member, label = "", featured = false, controls = true, compact = false) {
  const card = node("article", `character-card${featured ? " featured" : ""}`);
  card.dataset.memberId = String(member.id);
  card.style.setProperty(
    "--class-color",
    Object.hasOwn(ENGLISH_CLASSES, member.class?.id) && /^#[0-9a-f]{6}$/i.test(member.class?.color || "")
      ? member.class.color
      : "var(--line)",
  );
  if (compact) card.classList.add("home-compact");
  const top = node("div", "character-top"),
    identity = node("div", "identity");
  if (label) identity.append(node("span", "card-label", label));
  identity.append(
    node("h3", "character-name", member.name),
    identityIcons(member),
    node(
      "p",
      "class-name" + (Object.hasOwn(ENGLISH_CLASSES, member.class?.id) ? " class-icon-present" : ""),
      classDescription(member),
    ),
  );
  const classImg = identity.querySelector(".class-icon img"),
    classText = identity.querySelector(".class-name");
  if (classImg) {
    classImg.addEventListener("error", () => classText.classList.remove("class-icon-present"), { once: true });
    if (classImg.complete && !classImg.naturalWidth) classText.classList.remove("class-icon-present");
  }
  const level = node("div", "level");
  level.append(node("small", null, "Livello"), document.createTextNode(String(member.level ?? "—")));
  if (compact) {
    const professions = node("div", "compact-professions");
    for (const p of member.primary_professions || []) {
      const row = node("div", "compact-profession"),
        value = node("span", null, numeric(p.current) ? String(p.current) : "?");
      if (!numeric(p.current)) value.setAttribute("aria-label", "Punteggio non disponibile");
      row.append(professionIcon(p), node("span", "compact-profession-name", professionName(p)), value);
      professions.append(row);
    }
    if (!professions.childElementCount)
      professions.append(node("span", "muted", member.freshness?.professions ? "Nessuna" : "?"));
    level.append(professions);
  }
  top.append(identity, level);
  card.append(top);
  const xp = reliableXP(member);
  if (xp) {
    const bar = node("progress");
    bar.max = xp.max;
    bar.value = xp.current;
    bar.setAttribute("aria-label", "Esperienza del livello attuale");
    const wrap = node("div", "xp-row");
    wrap.append(bar, node("span", null, `${Math.floor((xp.current / xp.max) * 100)}% XP`));
    card.append(wrap);
  }
  if (featured && !compact) card.append(skillList(member.primary_professions, !!member.freshness?.professions));
  const notice = availability(member);
  if (notice) card.append(node("p", "availability", notice));
  if (controls) {
    const personal = featured && ["home", "characters"].includes(state.route);
    const button = action(`Dettagli di ${member.name}`, () => {
      if (personal) {
        state.personalDetails = !state.personalDetails;
        navigate("characters");
        renderPersonal();
        $("#personal-details").scrollIntoView({ block: "nearest" });
      } else openCharacter(member);
    });
    button.dataset.characterId = String(member.id);
    if (personal) {
      button.setAttribute("aria-expanded", String(!!state.personalDetails));
      button.setAttribute("aria-controls", "personal-details");
    }
    card.append(button);
  }
  return card;
}
const ARMORY_SEARCH = "https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory";
function armoryDestination(member) {
  // The collector's canonical roster slug is also used for profile requests.
  // Never infer identity from the signed-in account or displayed main.
  const slug = member?.slug;
  if (typeof slug === "string" && slug.length > 0 && !/[\s/\\?#%\x00-\x1f]/.test(slug) && ![".", ".."].includes(slug))
    return { url: ARMORY_SEARCH + "/character/" + encodeURIComponent(slug), direct: true };
  return { url: ARMORY_SEARCH, direct: false };
}
function wikiDestination(entry) {
  const safe = (value) =>
    typeof value === "string" &&
    /^https:\/\/questing\.wiki\/wow-forever\/(?:npcs\/\d+|quests\/(?:series\/)?\d+)\/$/.test(value);
  return [entry.series_url, entry.first_quest_url, entry.url].find(safe) || null;
}
// A small allowlist for verified alternate entity pages; no lookup runs on render.
function referenceDestination(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    if (url.origin === "https://questing.wiki" && /^\/wow-forever\/(quests|npcs|items)\/\d+\/$/.test(url.pathname))
      return url.href;
    if (url.origin === "https://www.forever-xp.com" && /^\/quests\/\d+\/$/.test(url.pathname)) return url.href;
    if (url.origin === "https://db.icy-veins.com" && /^\/wow-forever\/(npcs|items|quests)\/\d+$/.test(url.pathname))
      return url.href;
  } catch (_) {}
  return null;
}
function characterDetails(member, personal = false) {
  const content = node("div", "character-details");
  const notice = availability(member);
  if (notice) content.append(node("p", "availability", notice));
  for (const [key, title] of [
    ["primary_professions", "Professioni primarie"],
    ["secondary_professions", "Professioni secondarie"],
  ]) {
    const section = node("section", "detail-section");
    section.append(node("h3", null, title));
    if (!member[key]?.length)
      section.append(
        node("p", "muted", member.freshness?.professions ? "Nessuna professione rilevata" : "Punteggi non disponibili"),
      );
    for (const p of member[key] || []) {
      const row = node("div", "profession-detail"),
        body = node("div");
      body.append(node("strong", null, professionName(p)), node("span", "skill-score", score(p)));
      if (numeric(p.current) && numeric(p.max) && p.max > 0 && p.current >= 0 && p.current <= p.max) {
        const bar = node("progress");
        bar.max = p.max;
        bar.value = p.current;
        bar.setAttribute("aria-label", `${professionName(p)} · ${score(p)}`);
        body.append(bar);
      }
      row.append(professionIcon(p), body);
      section.append(row);
    }
    content.append(section);
  }
  const gear = node("section", "detail-section");
  gear.append(node("h3", null, "Equipaggiamento"));
  const armory = armoryDestination(member),
    link = node("a", "button armory-link", armory.direct ? "Apri nell\u2019Armory" : "Cerca nell\u2019Armory");
  link.href = armory.url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  gear.append(link);
  content.append(gear);
  const progress = node("section", "detail-section");
  progress.append(node("h3", null, "Progressi osservati · ultimi 7 giorni"));
  renderDayDisclosures(
    progress,
    gainEvents(state.data).filter((e) => String(e.member_id) === String(member.id)),
  );
  content.append(progress);
  return content;
}
function openCharacter(member) {
  const content = $("#dialog-content");
  content.replaceChildren();
  const title = node("h2", null, `Dettagli di ${member.name}`);
  title.id = "dialog-title";
  const summary = personalSummary(member, false, false);
  summary.classList.add("guild-detail-summary");
  content.append(title, summary, characterDetails(member));
  $("#character-dialog").showModal();
}
function renderDayDisclosures(target, events, expansion = new Map()) {
  if (!events.length) {
    target.append(empty("Nessun incremento osservato nel periodo."));
    return;
  }
  const groups = new Map();
  for (const event of events) {
    const day = romeDay(event.observed_at);
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(event);
  }
  for (const [index, [day, values]] of [...groups].sort(([a], [b]) => b.localeCompare(a)).entries()) {
    const box = node("details", "activity-day"),
      content = node("div", "activity-day-content");
    box.dataset.eventDay = day;
    box.open = expansion.has(day) ? expansion.get(day) : index === 0;
    box.addEventListener("toggle", () => {
      if (box.isConnected) expansion.set(day, box.open);
    });
    box.append(
      node(
        "summary",
        null,
        new Intl.DateTimeFormat("it-IT", {
          timeZone: "Europe/Rome",
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
        }).format(new Date(day + "T12:00:00Z")),
      ),
    );
    renderFeed(content, values, "", true, false, { timeOnly: true, dayHeadings: false });
    box.append(content);
    target.append(box);
  }
}
function renderFeed(target, events, emptyText, replace = true, intervals = true, options = {}) {
  if (replace) target.replaceChildren();
  if (!events.length) {
    target.append(empty(emptyText));
    return;
  }
  const list = node("div", "feed");
  let day = null;
  for (const event of events) {
    const eventDay = romeDay(event.observed_at);
    if (eventDay !== day && options.dayHeadings !== false) {
      list.append(
        node(
          "h3",
          "feed-day",
          new Intl.DateTimeFormat("it-IT", {
            timeZone: "Europe/Rome",
            weekday: "long",
            day: "numeric",
            month: "long",
          }).format(new Date(event.observed_at)),
        ),
      );
      day = eventDay;
    }
    const row = node("article", "feed-item"),
      body = node("div");
    const member = state.data.members.find((m) => String(m.id) === String(event.member_id));
    row.append(characterIcon(member));
    const description = node("p");
    description.append(
      node("strong", null, event.member_name || "Personaggio"),
      document.createTextNode(
        ` · ${event.kind === "level" ? "Livello" : professionName({ id: event.detail?.profession_id, name: event.detail?.profession })} `,
      ),
      node("span", "change-score", `${event.before} → ${event.after}`),
    );
    body.append(description, observedTime(event.observed_at, "", !!options.timeOnly));
    const gain = node("span", "gain-icon");
    gain.setAttribute("aria-hidden", "true");
    if (event.kind !== "level")
      gain.append(
        professionIcon({ id: event.detail?.profession_id || event.kind.split(":")[1], name: event.detail?.profession }),
      );
    gain.append(node("span", "gain-arrow", "↑"));
    row.append(body, gain);
    list.append(row);
  }
  target.append(list);
}
function filterGuildEvents(events, { query = "", levels = true, professions = true } = {}) {
  const name = query.trim().toLocaleLowerCase();
  return events.filter(
    (e) =>
      (e.member_name || "").toLocaleLowerCase().includes(name) &&
      ((e.kind === "level" && levels) || (e.kind?.startsWith("profession:") && professions)),
  );
}
function resetNewsFilters() {
  $("#news-search").value = "";
  $("#news-levels").checked = true;
  $("#news-professions").checked = true;
}
const newsExpansion = new Map();
let newsFilterSignature = "";
function fiveDayEvents(events, now = new Date()) {
  const today = romeDay(now);
  if (!today) return [];
  const earliest = new Date(today + "T12:00:00Z");
  earliest.setUTCDate(earliest.getUTCDate() - 4);
  const first = earliest.toISOString().slice(0, 10);
  return events.filter((e) => {
    const day = romeDay(e.observed_at);
    return day && day >= first && day <= today;
  });
}
function preparationQuests(guide) {
  const seen = new Set();
  return (guide?.quests || []).filter((q) => {
    if (q.faction_verified !== true || !["Alliance", "Both"].includes(q.faction)) return false;
    const key = q.series_url || q.first_quest_url || q.url || q.quest_ids?.join(",") || q.name;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function renderNews() {
  const events = fiveDayEvents(gainEvents(state.data)),
    query = $("#news-search").value,
    levels = $("#news-levels").checked,
    professions = $("#news-professions").checked;
  $("#news-last-change").textContent = events.length
    ? "Ultima variazione: " + compactDate(events[0].observed_at)
    : "Nessuna variazione ancora rilevata.";
  if (events.length)
    $("#news-last-change").setAttribute("aria-label", "Ultima variazione: " + fullObservation(events[0].observed_at));
  if (!events.length) $("#news-last-change").removeAttribute("aria-label");
  const filtered = filterGuildEvents(events, { query, levels, professions }),
    target = $("#guild-feed");
  const signature = JSON.stringify({ query, levels, professions });
  if (signature !== newsFilterSignature) {
    newsExpansion.clear();
    newsFilterSignature = signature;
  } else
    for (const day of target.querySelectorAll("details[data-event-day]"))
      newsExpansion.set(day.dataset.eventDay, day.open);
  $("#news-filter-status").textContent =
    !levels && !professions ? "Attiva almeno un tipo di variazione." : filtered.length + " variazioni osservate";
  if ((!levels && !professions) || !filtered.length) {
    const message =
      !levels && !professions
        ? "Attiva Livello PG o Livello professione per vedere le variazioni."
        : events.length
          ? "Nessuna variazione corrisponde ai filtri."
          : state.data.history?.has_comparison
            ? "Nessun incremento osservato negli ultimi cinque giorni."
            : "Storico insufficiente: la prima osservazione stabilisce il punto di partenza.";
    target.replaceChildren(
      empty(
        message,
        action("Ripristina filtri", () => {
          resetNewsFilters();
          renderNews();
          $("#news-search").focus();
        }),
      ),
    );
    return;
  }
  target.replaceChildren();
  renderDayDisclosures(target, filtered, newsExpansion);
}
function latestProfessionObservation(data) {
  const values = (data.members || [])
    .filter((m) => Array.isArray(m.primary_professions) || Array.isArray(m.secondary_professions))
    .map((m) => m.freshness?.professions)
    .filter((v) => typeof v === "string" && Number.isFinite(Date.parse(v)) && Date.parse(v) <= Date.now() + 300000);
  return values.sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
}
function professionObservationStatus(value, data, now = Date.now()) {
  if (!value || !Number.isFinite(Date.parse(value))) return "Osservazione non disponibile";
  return Date.parse(value) < Date.parse(data.last_success_at) || now - Date.parse(value) > 6 * 3600000
    ? "Dato non aggiornato"
    : "";
}
function profileObservation(member, now = Date.now()) {
  const value = member?.freshness?.profile;
  return typeof value === "string" && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now + 300000
    ? value
    : null;
}
function personalSummary(member, personal = true, detailsControl = true) {
  const wrap = node("div", "personal-summary"),
    observed = profileObservation(member);
  wrap.append(characterCard(member, "", true, false, true));
  if (!personal && !observed) {
    const explanation = node(
        "p",
        "profile-unavailable",
        "Profilo non disponibile: il roster aggiornato non implica un aggiornamento dei dettagli.",
      ),
      toggle = action("?", () => {
        explanation.hidden = !explanation.hidden;
        toggle.setAttribute("aria-expanded", String(!explanation.hidden));
      });
    explanation.id = "profile-explanation-" + member.id + "-" + ++fieldNumber;
    toggle.setAttribute("aria-controls", explanation.id);
    explanation.hidden = true;
    toggle.className = "profile-help";
    toggle.setAttribute("aria-label", "Perch\u00e9 i dettagli del profilo non sono disponibili?");
    toggle.setAttribute("aria-expanded", "false");
    wrap.append(toggle, explanation);
  }
  if (!detailsControl) return wrap;
  const button = action(`Dettagli di ${member.name}`, () => {
    if (!personal) {
      openCharacter(member);
      return;
    }
    state.personalDetails = state.route === "home" ? true : !state.personalDetails;
    navigate("characters");
    renderPersonal();
    $("#personal-details").scrollIntoView({ block: "nearest" });
  });
  button.dataset.characterId = String(member.id);
  button.setAttribute("aria-controls", "personal-details");
  button.setAttribute("aria-expanded", String(!!state.personalDetails));
  wrap.append(button);
  return wrap;
}
function projectDisclosure() {
  const content = $("#project-content");
  content.replaceChildren();
  content.append(
    node(
      "p",
      null,
      "MAGAZ è un progetto indipendente, non affiliato a Blizzard. World of Warcraft e le immagini di gioco appartengono a Blizzard Entertainment.",
    ),
  );
  content.append(
    node(
      "p",
      null,
      "Dati e icone: Blizzard Profile API e Battle.net API. I nomi dei contenuti di gioco mantengono la lingua inglese.",
    ),
  );
  if (["home", "characters", "news"].includes(state.route))
    content.append(
      node(
        "p",
        null,
        "I progressi sono rilevati tra osservazioni riuscite: la data indica quando il cambiamento è stato osservato, non l'istante dell'attività in gioco.",
      ),
    );
  if (["home", "characters"].includes(state.route)) {
    content.append(
      node(
        "p",
        null,
        ACCOUNT_MODE
          ? "Personaggi verificati dal profilo account Forever EU. La scelta del personaggio visualizzato e le preferenze si sincronizzano sui tuoi dispositivi."
          : "La selezione è una preferenza di questo browser; non dimostra la proprietà dei personaggi.",
      ),
    );
    const member = personalMain(state.data, state.selection);
    if (member)
      for (const [key, label] of [
        ["profile", "Profilo"],
        ["professions", "Professioni"],
      ]) {
        const value = member.freshness?.[key];
        content.append(
          node(
            "p",
            null,
            `${label} · ${typeof value === "string" && Number.isFinite(Date.parse(value)) ? fullObservation(value) : "Osservazione non disponibile"}`,
          ),
        );
      }
  }
  if (state.route === "auction") {
    content.append(
      node(
        "p",
        null,
        "Controllo prezzi ogni 15 minuti durante l’uso; snapshot della fonte circa orari. Prezzi: Forever AH e Blizzard Battle.net API. Prezzo minimo di acquisto per unità nel mercato EU PvP Alliance. La quantità indica tutte le unità in vendita, non solo quelle al prezzo minimo. Snapshot circa orari; il controllo non crea una nuova rilevazione. Nessun acquisto viene eseguito da MAGAZ.",
      ),
    );
    const source = node("a", null, "Forever AH · API e fonte dei prezzi");
    source.href = "https://forever-ah.com/api/";
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    content.append(source);
    content.append(
      node(
        "p",
        null,
        "Lo storico mostra osservazioni reali del prezzo minimo per unità, non prezzi intermedi verificati; i dati mancanti interrompono la linea. AHPrice è un riferimento esterno facoltativo e può usare un mercato diverso.",
      ),
    );
    if (shared.me)
      for (const item of new Map([...auction.results, ...auction.favorites].map((i) => [i.id, i])).values()) {
        const link = node("a", "auction-ahprice", item.name + " · AHPrice");
        link.href = "https://ahprice.com/item/" + encodeURIComponent(String(item.id));
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const row = node("p");
        row.append(link);
        content.append(row);
      }
  }
  if (state.route === "dungeons")
    content.append(
      node(
        "p",
        null,
        "Boss e Quest: fonti Classic e Forever con copertura parziale. Nomi completi per le righe incluse; appartenenza ai dungeon non esaustiva. 28 quest senza associazione e ali di Stratholme non risolte. Nessun diario personale viene dedotto.",
      ),
    );
  if (state.route === "professions")
    content.append(
      node(
        "p",
        null,
        "Ricette, quantit\u00e0 e reagenti: Blizzard. Riferimenti compatibili: LibProfessionDB e AllTheThings; provenienza, licenze e limiti disponibili nella pagina.",
      ),
    );
  if (["professions", "dungeons", "calendar"].includes(state.route))
    for (const [id, source] of Object.entries(shared.catalog?.reference?.sources || {})) {
      const p = node("p", "muted", `${source.attribution} ? ${source.version} ? `),
        a = node("a", null, "Licenza e attribuzione");
      a.href = DATA_ROOT + source.license_path;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      p.append(a);
      content.append(p);
    }
  if (["professions", "dungeons", "calendar"].includes(state.route)) {
    for (const source of Object.values(shared.catalog?.reference?.verified_overrides?.sources || {})) {
      const p = node("p", "muted", "Verifica dei dati: "),
        a = node("a", null, source.attribution);
      a.href = source.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      p.append(a);
      content.append(p);
    }
  }
  if (state.route === "professions") {
    content.append(
      node(
        "p",
        null,
        "Le quantità sono stime del modello di crescita; inventario non letto. Costi di apprendimento esclusi. Le soglie e la copertura possono essere parziali. I punteggi possono provenire da osservazioni diverse. Un valore mancante resta sconosciuto, distinto da zero. Catalogo di gilda, ricette conosciute e copertura delle soglie sono insiemi distinti.",
      ),
    );
    for (const member of guildDisplayData().members) {
      const value = member.freshness?.professions;
      content.append(
        node(
          "p",
          null,
          `${member.name} \u00b7 ${value && Number.isFinite(Date.parse(value)) ? fullObservation(value) : "Osservazione non disponibile"}`,
        ),
      );
    }
    if (state.professionPage === "growth") {
      content.append(
        node(
          "p",
          null,
          "Cataloghi statici per professione: definizioni Blizzard e soglie compatibili, con provenienza distinta. Gli incroci derivati non sono identificatori ufficiali Blizzard. La copertura personale dipende da conoscenza e rango. Probabilit\u00e0 stimata lineare fra giallo e grigio, non confermata da Blizzard. Le creazioni sono arrotondate per eccesso e non garantiscono un guadagno. Prezzi mancanti impediscono un totale completo; le scorte non vengono lette.",
        ),
      );
      for (const url of [
        ...new Set(MagazGrowth.recipes.flatMap((r) => [r.source, r.threshold_source]).filter(Boolean)),
      ]) {
        const link = node("a", "growth-source", new URL(url).hostname);
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        content.append(link);
      }
      for (const quote of growthEvidence?.quotes || [])
        content.append(
          node(
            "p",
            null,
            `${quote.name || "Oggetto #" + quote.id} \u00b7 ${quote.observed_at && Number.isFinite(Date.parse(quote.observed_at)) ? formatDate(quote.observed_at) : "Prezzo non disponibile"}${quote.stale ? " \u00b7 Ultimo prezzo noto" : ""}`,
          ),
        );
    }
  }
  if (state.route === "dungeons")
    content.append(
      node(
        "p",
        null,
        "Missing include chi non ha un completamento verificato: una statistica assente non dimostra che l'istanza non sia stata completata. L'idoneit\u00e0 usa solo fasce verificate; se mancano, non si presume l'idoneit\u00e0. Gli orari sono osservazioni. Correzioni manuali prevalgono finch\u00e9 non ripristini il rilevamento automatico. Gli elenchi Boss/Quest sono la copertura verificata disponibile, non una garanzia di completezza.",
      ),
    );
  if (state.route === "professions" && state.professionPage === "growth")
    content.append(
      node(
        "p",
        null,
        "Bronze Shortsword: trainer e tariffa base di catalogo verificati su Questing.wiki; eventuali sconti personali non verificati. Icone Blizzard dei tre oggetti verificati tramite i record Forever di Questing.wiki e incluse localmente. Identificatori ricetta Blizzard conservati; lo spell 2742 identifica Bronze Shortsword nella fonte.",
      ),
    );
  $("#project-dialog").showModal();
}
function renderHome() {
  const data = state.data,
    main = personalMain(data, state.selection),
    selected = main ? [main] : [];
  $("#onboarding").hidden = state.selection.dismissed || state.selection.ids.length > 0;
  $("#home-main").replaceChildren(
    main
      ? personalSummary(main)
      : empty(
          state.selection.ids.length
            ? "I personaggi selezionati non sono nel roster attuale."
            : "Scegli il personaggio da visualizzare.",
          action("Cambia personaggio", () => openEditor(), true),
        ),
  );
  const personalEvents = todayChanges(data).filter((e) => String(main?.id) === String(e.member_id));
  const message = !selected.length
    ? "Seleziona i tuoi personaggi per vedere i loro progressi di oggi."
    : !data.history?.has_comparison
      ? "Storico insufficiente: la prima osservazione stabilisce il punto di partenza."
      : "Nessun incremento osservato oggi per il personaggio visualizzato.";
  renderFeed($("#today-feed"), personalEvents, message, true, false, { timeOnly: true });
}
function renderPersonal() {
  const target = $("#selected-characters");
  target.replaceChildren();
  const selected = personalMembers(state.data, state.selection.ids),
    main = personalMain(state.data, state.selection);
  if (main) target.append(personalSummary(main));
  else
    target.append(empty("Scegli un personaggio verificato prima di prenotare. Puoi proporre anche senza prenotare."));
  $("#edit-selection").textContent = selected.length ? "Cambia personaggio" : "Quale personaggio vuoi vedere?";
  $("#preference-status").textContent =
    state.preferenceError ||
    (ACCOUNT_MODE && shared.me
      ? ""
      : state.storageError
        ? "Il browser non consente il salvataggio. La selezione funziona per questa visita."
        : selected.length < state.selection.ids.length
          ? "Alcuni personaggi salvati non sono più nel roster; puoi aggiornare la selezione."
          : "");
  $("#selection-form").hidden = !state.editorOpen;
  const details = $("#personal-details");
  details.hidden = !main || !state.personalDetails;
  details.replaceChildren();
  if (main && state.personalDetails) details.append(characterDetails(main, true));
}
function updateMainOptions(preferred) {
  const ids = [...document.querySelectorAll("#selection-options input:checked")].map((input) => input.value);
  const members = personalMembers(state.data, ids),
    select = $("#main-choice");
  const keep = preferred || (state.draftMainTouched ? select.value : undefined);
  select.replaceChildren();
  if (!members.length) {
    const option = node("option", null, "Seleziona prima i personaggi");
    option.value = "";
    select.append(option);
    select.disabled = true;
    return;
  }
  select.disabled = false;
  for (const member of members) {
    const option = node("option", null, `${member.name} · livello ${member.level}`);
    option.value = String(member.id);
    select.append(option);
  }
  select.value = members.some((m) => String(m.id) === keep) ? keep : String(members[0].id);
}
function openEditor() {
  if (ACCOUNT_MODE && !shared.me) {
    navigate("account");
    return;
  }
  state.editorOpen = true;
  state.draftMainTouched = !!state.selection.mainId;
  navigate("characters");
  const options = $("#selection-options");
  options.replaceChildren();
  for (const member of [...state.data.members]
    .filter((m) => !ACCOUNT_MODE || shared.me?.character_ids.includes(String(m.id)))
    .sort(nameOrder)) {
    const label = node("label"),
      input = node("input");
    input.type = "radio";
    input.value = String(member.id);
    input.name = "characters";
    input.checked = String(personalMain(state.data, state.selection)?.id) === input.value;
    input.addEventListener("change", () => updateMainOptions());
    label.append(input, node("span", null, `${member.name} · livello ${member.level}`));
    options.append(label);
  }
  updateMainOptions(state.selection.mainId);
  renderPersonal();
  options.querySelector("input")?.focus();
}
function renderGuild() {
  const target = $("#player-groups");
  target.replaceChildren();
  const grouping = playerGroups(guildDisplayData(), state.mapping);
  const roster = latestRosterObservation(state.data);
  $("#roster-updated").textContent = roster
    ? "Roster aggiornato il " + compactDate(roster)
    : "Aggiornamento roster non disponibile";
  if (roster) $("#roster-updated").setAttribute("aria-label", "Roster aggiornato il " + fullObservation(roster));
  else $("#roster-updated").removeAttribute("aria-label");
  $("#mapping-status").hidden = !state.mappingError;
  $("#mapping-status").textContent = state.mappingError
    ? "Le associazioni condivise non sono disponibili. I personaggi restano consultabili qui."
    : "";
  for (const group of grouping.groups) {
    if (!group.members.length) continue;
    const section = node("section", "player-group");
    section.append(node("h2", null, group.nickname), personalSummary(group.main || group.members[0], false));
    target.append(section);
  }
  const section = node("section", "player-group");
  section.append(node("h2", null, "Personaggi da associare"));
  if (grouping.unmapped.length) {
    const cards = node("div", "card-grid");
    for (const member of grouping.unmapped) cards.append(personalSummary(member, false));
    section.append(cards);
  } else section.append(empty("Tutti i personaggi sono associati a un gruppo condiviso."));
  target.append(section);
}
function dismissCraftableTooltips() {
  for (const button of document.querySelectorAll(".craftable-name")) {
    button.setAttribute("aria-expanded", "false");
    button.dataset.pinned = "false";
    const tip = button.nextElementSibling;
    if (tip) tip.hidden = true;
  }
}
function showCraftableTooltip(button) {
  dismissCraftableTooltipsExcept(button);
  const tip = button.nextElementSibling;
  tip.hidden = false;
  button.setAttribute("aria-expanded", "true");
  const rect = button.getBoundingClientRect(),
    width = tip.getBoundingClientRect().width,
    height = tip.getBoundingClientRect().height;
  tip.style.left = Math.max(12, Math.min(rect.left, innerWidth - width - 12)) + "px";
  tip.style.top = Math.max(12, Math.min(rect.bottom + 8, innerHeight - height - 12)) + "px";
}
function dismissCraftableTooltipsExcept(button) {
  for (const other of document.querySelectorAll(".craftable-name"))
    if (other !== button) {
      other.setAttribute("aria-expanded", "false");
      other.dataset.pinned = "false";
      other.nextElementSibling.hidden = true;
    }
}
let craftableLoad = null;
async function ensureCraftables() {
  const data = state.data,
    url = data?.craftable_catalog;
  if (!url || data.craftables_loaded) return;
  if (!/^data\/craftables\.[a-f0-9]{12}\.json$/.test(url)) return;
  if (craftableLoad?.url === url) return craftableLoad.promise;
  const entry = { url };
  craftableLoad = entry;
  entry.promise = (async () => {
    let definitions, referenceItems;
    try {
      const source = await publicJSON(DATA_ROOT + url, { reference: true });
      if (source.version !== 1 || !Array.isArray(source.recipes)) throw Error();
      definitions = source.recipes;
      referenceItems = source.items;
    } catch (_) {
      const full = await publicJSON(DATA_ROOT + "data/site.json");
      if (!Array.isArray(full.craftables)) throw Error();
      definitions = full.craftables;
    }
    if (state.data !== data) return;
    installReferenceItems(referenceItems);
    const byId = new Map(definitions.map((r) => [r.profession_id + ":" + r.recipe_id, r]));
    data.craftables = (data.craftables || []).map((r) => {
      const definition = byId.get(r.profession_id + ":" + r.recipe_id);
      return { ...definition, ...r, crafted_item: { ...definition?.crafted_item, ...r.crafted_item } };
    });
    data.craftables_loaded = true;
    if (state.route === "professions" && state.professionPage === "craftables") renderCraftables(guildDisplayData());
  })()
    .catch(() => {
      if (state.data === data && state.professionPage === "craftables")
        $("#craftable-results").replaceChildren(
          empty("Catalogo temporaneamente non disponibile. Riapri la vista per riprovare."),
        );
    })
    .finally(() => {
      if (craftableLoad === entry) craftableLoad = null;
    });
  return entry.promise;
}
function renderCraftables(data) {
  if (state.data?.craftable_catalog && !state.data.craftables_loaded) {
    if (state.route === "professions" && state.professionPage === "craftables") {
      $("#craftable-results").replaceChildren(empty("Caricamento catalogo degli oggetti…"));
      ensureCraftables();
    }
    return;
  }

  const target = $("#craftable-results"),
    status = $("#craftable-search-status");
  target.replaceChildren();
  status.textContent = "";
  if (!state.data || !Array.isArray(state.data.craftables)) {
    target.append(empty("Ricette craftabili non disponibili. Aggiorna i dati del collector."));
    return;
  }
  const visibleMembers = new Map(data.members.map((member) => [String(member.id), member]));
  const craftables = state.data.craftables
    .map((item) => ({
      ...item,
      crafters: (Array.isArray(item.crafters) ? item.crafters : []).filter((crafter) =>
        visibleMembers.has(String(crafter.id)),
      ),
    }))
    .filter((item) => item.crafters.length);
  const professionSelect = $("#craftable-profession"),
    selectedProfession = professionSelect.value;
  const professions = [...new Set(craftables.map(craftableProfession))].sort((a, b) => a.localeCompare(b, "it"));
  const allProfessions = node("option", null, "Tutte le professioni");
  allProfessions.value = "";
  professionSelect.replaceChildren(allProfessions);
  for (const profession of professions) {
    const option = node("option", null, profession);
    option.value = profession;
    professionSelect.append(option);
  }
  professionSelect.value = professions.includes(selectedProfession) ? selectedProfession : "";
  const results = filterCraftables(craftables, $("#craftable-search").value, professionSelect.value);
  status.textContent = `${results.length} ${results.length === 1 ? "ricetta trovata" : "ricette trovate"}.`;
  if (!results.length) {
    target.append(
      empty(
        $("#craftable-search").value.trim() || professionSelect.value
          ? "Nessun oggetto corrisponde ai filtri selezionati."
          : "Nessuna ricetta craftabile rilevata.",
      ),
    );
    return;
  }
  const list = node("ul", "craftable-list");
  let tooltipCount = 0;
  for (const item of results) {
    const row = node("li", "craftable-row"),
      identity = node("div", "craftable-identity");
    const craftedItem = item.crafted_item || {},
      displayName = craftedItem.name || item.name || `Recipe #${item.recipe_id}`,
      quality = ITEM_QUALITIES[craftedItem.quality];
    if (quality) row.dataset.quality = craftedItem.quality;
    const tooltip = node("span", "craftable-tooltip"),
      tooltipId = `craftable-tooltip-${++tooltipCount}`;
    tooltip.id = tooltipId;
    tooltip.hidden = true;
    tooltip.setAttribute("role", "tooltip");
    tooltip.append(node("strong", "craftable-tooltip-title", displayName));
    const statList = node("dl", "craftable-tooltip-stats"),
      combatStatus = node("small", "craftable-tooltip-unavailable");
    combatStatus.setAttribute("role", "status");
    combatStatus.setAttribute("aria-live", "polite");
    tooltip.append(statList, combatStatus);
    renderCraftableTooltipStats(item, craftedItem, statList, combatStatus, null, tooltip);
    if (Array.isArray(item.reagents) && item.reagents.length) {
      const reagentList = node("ul", "craftable-tooltip-reagents");
      for (const reagent of item.reagents) {
        if (!Number.isSafeInteger(reagent?.quantity) || reagent.quantity <= 0) continue;
        const reagentName =
          typeof reagent.name === "string" && reagent.name.trim() ? reagent.name.trim() : `Item #${reagent.item_id}`;
        reagentList.append(node("li", null, `${reagent.quantity} × ${reagentName}`));
      }
      if (reagentList.childElementCount) {
        tooltip.append(node("strong", "craftable-tooltip-section", "Reagenti necessari"), reagentList);
      }
    }
    const nameWrap = node("span", "craftable-tooltip-wrap"),
      craftableName = node("button", "craftable-name", displayName);
    craftableName.type = "button";
    craftableName.setAttribute("aria-expanded", "false");
    craftableName.setAttribute("aria-describedby", tooltipId);
    craftableName.addEventListener("click", () => {
      const pinned = craftableName.dataset.pinned === "true";
      dismissCraftableTooltips();
      if (!pinned) {
        craftableName.dataset.pinned = "true";
        showCraftableTooltip(craftableName);
      }
    });
    craftableName.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse" && Date.now() - lastTouchAt > 1000) showCraftableTooltip(craftableName);
    });
    craftableName.addEventListener("pointerleave", () => {
      if (craftableName.dataset.pinned !== "true" && document.activeElement !== craftableName)
        dismissCraftableTooltips();
    });
    craftableName.addEventListener("focus", () => {
      if (inputModality === "keyboard") showCraftableTooltip(craftableName);
    });
    craftableName.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dismissCraftableTooltips();
      }
    });
    craftableName.addEventListener("blur", () => {
      if (craftableName.dataset.pinned !== "true") dismissCraftableTooltips();
    });
    if (quality) craftableName.dataset.quality = craftedItem.quality;

    nameWrap.append(craftableName, tooltip);
    identity.append(nameWrap, node("small", "muted", craftableProfession(item)));
    if (quality) {
      const label = node("small", "craftable-quality", quality.label);
      label.dataset.quality = craftedItem.quality;
      identity.append(label);
    }
    const crafters = node("div", "craftable-crafters");
    crafters.append(node("span", "muted", "Può creare: "));
    item.crafters.forEach((crafter, index) => {
      if (index) crafters.append(document.createTextNode(", "));
      const member = visibleMembers.get(String(crafter.id)),
        name = node("span", "craftable-crafter", member?.name || crafter.name || String(crafter.id));
      if (member?.class?.color) name.style.setProperty("--class-color", member.class.color);
      crafters.append(name);
    });
    row.append(identity, crafters);
    list.append(row);
  }
  target.append(list);
}
let growthEvidence = null;
function memberProfessions(member) {
  return [...(member?.primary_professions || []), ...(member?.secondary_professions || [])];
}
function growthStartingScore(member, professionId) {
  const p = memberProfessions(member).find((p) => p.id === professionId);
  const observed = member?.freshness?.professions;
  return typeof observed === "string" &&
    Number.isFinite(Date.parse(observed)) &&
    Date.parse(observed) <= Date.now() + 300000 &&
    Number.isInteger(p?.current) &&
    p.current >= 0
    ? p.current
    : null;
}
function latestRosterObservation(data) {
  // Retained members may carry older roster observations. Never use profile or scan-attempt time.
  const values = (data?.members || [])
    .map((m) => m.freshness?.roster)
    .filter((v) => typeof v === "string" && Number.isFinite(Date.parse(v)) && Date.parse(v) <= Date.now() + 300000);
  return values.sort((a, b) => Date.parse(b) - Date.parse(a))[0] || null;
}
function routeCost(steps, learning = false, gaps = []) {
  const materials = steps.flatMap((s) => s.materials),
    priced = materials.filter((m) => Number.isSafeInteger(m.copper) && m.copper >= 0);
  const material_copper = priced.reduce((n, m) => n + m.copper, 0),
    material_complete = materials.length > 0 && priced.length === materials.length && gaps.length === 0;
  const recipes = [...new Map(steps.map((s) => [s.recipe.id, s.recipe])).values()];
  const fee_known =
    !learning ||
    recipes.every(
      (r) =>
        r.learning?.fee_applicability === "not_applicable" ||
        (r.learning?.verified === true &&
          r.learning.fee_verified === true &&
          Number.isSafeInteger(r.learning.fee_copper) &&
          r.learning.fee_copper >= 0),
    );
  const fees = learning
    ? recipes.reduce(
        (n, r) =>
          n +
          (r.learning?.verified === true &&
          r.learning?.fee_verified === true &&
          Number.isSafeInteger(r.learning.fee_copper) &&
          r.learning.fee_copper >= 0
            ? r.learning.fee_copper
            : 0),
        0,
      )
    : 0;
  return {
    material_copper,
    material_complete,
    fee_known,
    fees,
    total_copper: material_complete && fee_known ? material_copper + fees : null,
    priced: priced.length,
  };
}
function recipeLearningReference(recipe) {
  const edges = recipe.learning_options?.length
    ? recipe.learning_options.map((option) => ({
        npc_id: option.npc_id,
        kind: option.method,
        recipe_item_name: option.recipe_item_name,
        observations: [
          { requirements: { skill_rank: option.required_skill }, costs: option.costs, evidence: option.evidence },
        ],
      }))
    : recipe.learning_sources || [];
  if (!edges.length) return null;
  const disclosure = node("details", "growth-probability");
  disclosure.append(node("summary", null, "Fonti di apprendimento"));
  for (const edge of edges) {
    const npc = MagazGuides.npcs[edge.npc_id],
      observation =
        edge.observations.findLast((o) => o.evidence.status === "forever_verified") || edge.observations.at(-1),
      line = node("p", "learning-line"),
      location = npc?.zone ? npc : npc?.location,
      zone = location?.zone || npc?.zone;
    line.append(node("strong", null, npc?.name || "NPC non identificato"));
    if (edge.kind === "vendor" && edge.recipe_item_name)
      line.append(node("small", "muted", "Ricetta venduta: " + edge.recipe_item_name));
    line.append(document.createTextNode(" \u00b7 " + (zone || "Zona non verificata")));
    if (Number.isFinite(location?.coordinates?.x) && Number.isFinite(location?.coordinates?.y))
      line.append(
        document.createTextNode(` (${location.coordinates.x.toFixed(1)}, ${location.coordinates.y.toFixed(1)})`),
      );
    const rank = observation.requirements.skill_rank;
    disclosure.append(line);
  }
  return disclosure;
}
function learningTrainerDestination(facts) {
  const training = `https://questing.wiki/wow-forever/npcs/${facts?.trainer_id}/training/`;
  if (
    facts?.verified &&
    facts.method === "trainer" &&
    Number.isSafeInteger(facts.trainer_id) &&
    facts.trainer_id > 0 &&
    facts.source === training
  )
    return training;
  return referenceDestination(facts?.npc_url);
}
let growthTooltipCount = 0;
function growthRouteView(steps, { learning = false, gaps = [], from, to, icons = true } = {}) {
  const route = node("div", "growth-route"),
    cost = routeCost(steps, false, gaps);
  for (const gap of gaps)
    route.append(
      node(
        "p",
        "availability",
        `Intervallo ${gap.from}\u2013${gap.to} non pianificabile con le tue ricette e i dati verificati.`,
      ),
    );
  for (const step of steps) {
    const card = node("article", "growth-step"),
      heading = node("div", "profession-identity"),
      facts = step.recipe.learning;
    card.append(node("strong", "growth-interval", `${step.start} \u2192 ${step.target}`));
    if (learning && (step.start !== from || step.target !== to))
      card.append(node("small", "availability", "Copertura parziale dell'obiettivo"));
    const name = node(facts?.verified && facts.recipe_url ? "a" : "h4", null, step.recipe.name);
    if (name.tagName === "A") {
      name.href = facts.recipe_url;
      name.target = "_blank";
      name.rel = "noopener noreferrer";
    }

    heading.append(name);
    card.append(heading, node("p", "growth-count", `${step.crafts} creazioni stimate`));
    const tiles = node("div", "material-tiles");
    for (const material of step.materials) tiles.append(materialTile(material, false));
    card.append(tiles);
    let learningLine = null;
    if (learning || facts?.verified) {
      card.append(
        node(
          "small",
          "muted",
          Number.isInteger(step.recipe.learn_skill)
            ? "Requisito di apprendimento: " + step.recipe.learn_skill
            : "Requisiti di apprendimento non verificati",
        ),
      );
      const line = node("p", "learning-line");
      if (facts?.verified && ["trainer", "npc_instruction"].includes(facts.method)) {
        line.append(document.createTextNode("Da apprendere da "));
        const trainerURL = learningTrainerDestination(facts),
          trainer = node(
            trainerURL ? "a" : "span",
            null,
            facts.trainer_name ||
              facts.npc_name ||
              MagazGuides.npcs[facts.trainer_id || facts.npc_id]?.name ||
              "NPC non identificato",
          );
        if (trainerURL) trainer.href = trainerURL;
        trainer.target = "_blank";
        trainer.rel = "noopener noreferrer";
        line.append(trainer, document.createTextNode(" \u00b7 " + (facts.zone || "Zona non verificata")));
      } else if (facts?.verified && facts.method === "vendor") {
        const vendor = facts.vendors.find((v) => v.id === facts.selected_vendor_id) || facts.vendors[0];
        line.append(document.createTextNode("Ricetta acquistabile da "));
        if (vendor) {
          const vendorURL = referenceDestination(vendor.npc_url),
            link = node(vendorURL ? "a" : "span", null, vendor.name || "Venditore non identificato");
          if (vendorURL) link.href = vendorURL;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          line.append(link, document.createTextNode(" \u00b7 " + (vendor.zone || "Zona non verificata")));
        }
      } else if (facts?.verified && facts.method === "recipe_item") {
        line.textContent =
          "Da apprendere tramite: " + facts.items.map((item) => item.name || "Oggetto non identificato").join(", ");
      } else if (facts?.verified && facts.method === "automatic") {
        line.textContent = "Appresa con la professione o con l\u2019aumento dell\u2019abilit\u00e0";
      } else if (facts?.verified && facts.method === "quest") {
        line.append(document.createTextNode("Da apprendere con una quest: "));
        for (const quest of facts.quests) {
          const url = referenceDestination(quest.url),
            name = node(url ? "a" : "span", null, quest.name || "Quest non identificata");
          if (url) {
            name.href = url;
            name.target = "_blank";
            name.rel = "noopener noreferrer";
          }
          line.append(name);
        }
      } else line.textContent = "Metodo di apprendimento non verificato";
      learningLine = line;
      card.append(line);
    }
    const reference = recipeLearningReference(step.recipe);
    if (reference) card.append(reference);
    const wrap = node("div", "craftable-tooltip-wrap growth-recipe-row"),
      trigger = action(step.recipe.name, () => {
        const was = trigger.dataset.pinned === "true";
        dismissCraftableTooltips();
        if (!was) {
          trigger.dataset.pinned = "true";
          showCraftableTooltip(trigger);
        }
      }),
      tip = node("div", "craftable-tooltip growth-recipe-details");
    trigger.classList.add("craftable-name");
    trigger.setAttribute("aria-expanded", "false");
    tip.id = "growth-recipe-" + ++growthTooltipCount;
    tip.hidden = true;
    tip.setAttribute("role", "region");
    tip.setAttribute("aria-label", "Dettagli di " + step.recipe.name);
    trigger.setAttribute("aria-controls", tip.id);
    trigger.addEventListener("focus", () => {
      if (inputModality === "keyboard") showCraftableTooltip(trigger);
    });
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "Escape") dismissCraftableTooltips();
    });
    const quote = quoteMemory.get(step.recipe.item_id),
      price = node("p", "growth-output-price");
    price.append(
      document.createTextNode("Prezzo per oggetto: "),
      quote?.kind === "listed" ? coinPrice(quote.copper) : node("span", "muted", "Non disponibile"),
    );
    tip.append(...[...card.childNodes].filter((n) => n !== learningLine), price);
    if (learningLine) learningLine.remove();
    wrap.append(trigger, tip);
    card.append(
      node("strong", "growth-interval", `${step.start} \u2192 ${step.target}`),
      wrap,
      node("small", "growth-count", `${step.crafts} creazioni stimate`),
    );
    if (learningLine) card.append(learningLine);
    route.append(card);
  }
  const total = node("div", "growth-total");
  total.append(node("strong", null, "Costo materiali stimato"));
  if (cost.total_copper !== null) total.append(coinPrice(cost.total_copper));
  else if (cost.material_complete) total.append(coinPrice(cost.material_copper));
  else if (cost.priced || cost.fees > 0)
    total.append(
      node("small", "availability", "Parziale: prezzi o copertura mancanti"),
      coinPrice(cost.material_copper + cost.fees),
    );
  else total.append(node("small", "muted", "Non disponibile: prezzi o copertura mancanti"));

  route.append(total);
  return route;
}
function materialTile(material, icons = true) {
  const tile = node("div", "material-tile"),
    button = action("", () => {
      const open = button.getAttribute("aria-expanded") !== "true";
      button.setAttribute("aria-expanded", String(open));
    });
  button.className = "material-disclosure";
  button.setAttribute("aria-label", material.name);
  button.setAttribute("aria-expanded", "false");

  button.append(node("span", "material-name", material.name));
  button.addEventListener("blur", () => button.setAttribute("aria-expanded", "false"));
  button.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      button.setAttribute("aria-expanded", "false");
    }
  });
  tile.append(button, node("strong", "material-quantity", String(material.total_quantity)));
  const price = node("div", "material-subtotal");
  price.append(
    material.copper === null ? node("small", "muted", "Prezzo non disponibile") : coinPrice(material.copper),
  );
  if (material.stale) price.append(node("small", "muted", "Ultimo prezzo noto"));
  if (material.observed_at && Number.isFinite(Date.parse(material.observed_at)))
    price.title = fullObservation(material.observed_at);
  tile.append(price);
  return tile;
}
const quoteMemory = new Map(),
  quoteRequests = new Map();
function rememberPrices(items, generation = accountGeneration) {
  if (generation !== accountGeneration || !shared.me) return;
  for (const item of items || []) {
    const old = quoteMemory.get(item.id);
    if (old?.observed_at && (!item.observed_at || Date.parse(old.observed_at) > Date.parse(item.observed_at))) continue;
    quoteMemory.set(item.id, { ...item, memory_checked_at: Date.now() });
  }
}
function knownPrices(ids) {
  return ids.map((id) => quoteMemory.get(id)).filter(Boolean);
}
function memoryPriceFresh(item) {
  return (
    item &&
    !item.needs_refresh &&
    !item.lookup_failed &&
    Date.now() - (Date.parse(item.checked_at) || item.memory_checked_at || 0) < 15 * 60000
  );
}
async function readKnownAuction(path, onData, controller) {
  const generation = accountGeneration;
  const cached = await auctionApi(path + (path.includes("?") ? "&" : "?") + "cached=1", null, controller);
  if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
  onData(cached, !!cached.refresh_needed);
  if (!cached.refresh_needed) return cached;
  const data = await auctionApi(path, null, controller);
  if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
  onData(data, false);
  return data;
}
function growthCostPerPoint(step) {
  const cost = step.materials_copper;
  return Number.isSafeInteger(cost) && cost >= 0 && step.crafts > 0 && step.target > step.start
    ? ((cost / step.crafts) * step.expected) / (step.target - step.start)
    : null;
}
function rankGrowthAlternatives(steps) {
  return [...steps].sort((a, b) => {
    const ac = growthCostPerPoint(a),
      bc = growthCostPerPoint(b);
    if (ac !== null && bc !== null) return ac - bc || a.recipe.id - b.recipe.id;
    if (ac !== null || bc !== null) return ac === null ? 1 : -1;
    return a.expected / (a.target - a.start) - b.expected / (b.target - b.start) || a.recipe.id - b.recipe.id;
  });
}
function growthAlternatives(member, from, to, pid, quotes = []) {
  const profession = memberProfessions(member).find((p) => p.id === pid);
  return rankGrowthAlternatives(
    MagazGrowth.range(pid, from, to)
      .filter((r) => !profession?.recipes?.some((k) => k.id === r.id))
      .map((r) =>
        MagazGrowth.route(
          r,
          Math.max(from, r.model_start ?? r.orange),
          Math.min(to, r.grey, profession?.max ?? to),
          member,
          quotes,
        ),
      )
      .filter((r) => r?.prerequisite),
  );
}
function growthQuoteIds(member, from, to, pid) {
  const quotes = knownPrices(growthRelevantIds(member, from, to, pid));
  const steps = [
    ...MagazGrowth.plan(from, to, member, quotes, pid).steps,
    ...growthAlternatives(member, from, to, pid, quotes).slice(0, 3),
  ];
  return [
    ...new Set(steps.flatMap((s) => [...s.materials.map((m) => m.id), s.recipe.item_id].filter(Number.isSafeInteger))),
  ].sort((a, b) => a - b);
}
function growthRelevantIds(member, from, to, professionId = 164) {
  const profession = memberProfessions(member).find((p) => p.id === professionId);
  if (!profession || !Number.isInteger(from) || !Number.isInteger(to) || to <= from || to > 300) return [];
  const recipes = MagazGrowth.range(professionId, from, to).filter((r) =>
    MagazGrowth.route(
      r,
      Math.max(from, r.model_start ?? r.orange),
      Math.min(to, r.grey, profession.max ?? to),
      member,
      [],
    ),
  );
  return [...new Set(recipes.flatMap((r) => r.materials.map((m) => m.id)))].sort((a, b) => a - b);
}
async function growthPrices(ids, onData) {
  const generation = accountGeneration;
  // Reuse existing shared cache/requests; the existing quotes API accepts 20 IDs.
  for (let offset = 0; offset < ids.length; offset += 20) {
    if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
    await growthPriceBatch(ids.slice(offset, offset + 20), (_items, pending) =>
      onData(knownPrices(ids), pending || offset + 20 < ids.length),
    );
  }
}
function growthPriceBatch(ids, onData) {
  if (ids.every((id) => memoryPriceFresh(quoteMemory.get(id)))) {
    onData(knownPrices(ids), false);
    return Promise.resolve();
  }
  const key = accountGeneration + ":" + ids.join(",");
  let entry = quoteRequests.get(key);
  if (!entry) {
    entry = { listeners: new Set() };
    quoteRequests.set(key, entry);
    entry.promise = readKnownAuction("/auction/quotes?ids=" + ids.join(","), (data, pending) => {
      if (!Array.isArray(data.items)) throw Error("Prezzi non disponibili");
      rememberPrices(data.items);
      for (const listener of entry.listeners) listener(knownPrices(ids), pending);
    }).finally(() => {
      if (quoteRequests.get(key) === entry) quoteRequests.delete(key);
    });
  }
  entry.listeners.add(onData);
  return entry.promise.finally(() => entry.listeners.delete(onData));
}
function renderGrowth() {
  const target = $("#growth-content");
  if (target.querySelector(".growth-form")?.dataset.generation === String(accountGeneration)) return;
  target.replaceChildren();
  if (!state.data || !shared.catalog) return;
  const supported = shared.catalog?.reference?.professions || { 164: { eligible: 4 } };
  const available = (m) => memberProfessions(m).filter((p) => supported[p.id]?.eligible > 0);
  const members = state.data.members.filter((m) => available(m).length),
    main = personalMain(state.data, state.selection),
    member = members.find((m) => String(m.id) === String(main?.id)) || members[0];
  const form = node("form", "shared-form growth-form"),
    who = field(form, "Osservazione del personaggio", selectOptions(members.map((m) => [String(m.id), m.name])));
  form.dataset.generation = String(accountGeneration);
  if (member) who.value = String(member.id);
  const profession = field(
      form,
      "Professione",
      selectOptions(available(member).map((p) => [String(p.id), professionName(p)])),
    ),
    start = node("output", "growth-start"),
    end = node("input");
  end.type = "number";
  end.min = "1";
  end.max = "300";
  end.required = true;
  field(form, "Punteggio iniziale", start);
  field(form, "Obiettivo", end);
  const status = node("p", "muted growth-status"),
    button = node("button", "button primary", "Calcola percorso");
  button.type = "submit";
  form.append(status, button);
  target.append(form, node("p", "muted growth-hint", "Prima le ricette che conosci e puoi usare."));
  const output = node("div", "growth-result");
  output.setAttribute("aria-live", "polite");
  target.append(output);
  let sequence = 0,
    renderedSignature = null,
    renderedInput = "";
  const getMember = () =>
    MagazGrowth.knowledge(
      state.data.members.find((m) => String(m.id) === who.value),
      state.data.craftables,
    );
  function invalidate() {
    sequence++;
    status.classList.remove("growth-progress");
    form.dataset.pricing = "false";
  }
  function defaults() {
    invalidate();
    output.replaceChildren();
    renderedSignature = null;
    renderedInput = "";
    growthEvidence = null;
    const score = growthStartingScore(getMember(), Number(profession.value));
    start.value = score === null ? "Non disponibile" : String(score);
    button.disabled = score === null;
    end.value = score === null ? 140 : Math.min(300, Math.ceil((score + 1) / 10) * 10);
    status.textContent = score === null ? "Punteggio osservato non disponibile. Scegli un altro personaggio." : "";
    const pid = Number(profession.value),
      descriptor = shared.catalog?.reference?.professions?.[pid];
    if (descriptor && score !== null) {
      const serial = sequence,
        generation = accountGeneration,
        referenceMember = who.value;
      const currentReference = () =>
        generation === accountGeneration &&
        Number(profession.value) === pid &&
        who.value === referenceMember &&
        form.isConnected;
      button.disabled = true;
      status.textContent = "Caricamento dei riferimenti della professione...";
      loadProfessionReference(pid)
        .then(() => {
          if (!currentReference()) return;
          button.disabled = false;
          if (sequence === serial) status.textContent = "";
        })
        .catch(() => {
          if (currentReference()) status.textContent = "Riferimenti non disponibili. Riapri Crescita per riprovare.";
        });
    }
  }
  who.addEventListener("change", () => {
    const previous = profession.value;
    profession.replaceChildren(
      ...selectOptions(
        available(members.find((m) => String(m.id) === who.value)).map((p) => [String(p.id), professionName(p)]),
      ).childNodes,
    );
    if ([...profession.options].some((option) => option.value === previous)) profession.value = previous;
    defaults();
  });
  profession.addEventListener("change", defaults);
  end.addEventListener("input", () => {
    invalidate();
    status.textContent = "Obiettivo modificato. Calcola percorso.";
  });
  defaults();
  form.addEventListener("snapshotrefresh", () => {
    const goal = end.value;
    defaults();
    end.value = goal;
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const m = getMember(),
      from = growthStartingScore(m, Number(profession.value)),
      to = Number(end.value);
    if (from === null) return;
    const serial = ++sequence,
      generation = accountGeneration,
      ids = growthQuoteIds(m, from, to, Number(profession.value));
    start.value = String(from);
    const inputKey = JSON.stringify([m.id, profession.value, from, to]);
    let signature = renderedInput === inputKey ? renderedSignature : null;
    const valid = () => serial === sequence && generation === accountGeneration && output.isConnected;
    function draw(quotes, pending = false) {
      if (!valid()) return;
      const plan = MagazGrowth.plan(from, to, m, quotes, Number(profession.value));
      growthEvidence = { member: m, quotes };
      if (plan.invalid) {
        output.replaceChildren(empty("Inserisci un intervallo valido tra 1 e 300."));
        return;
      }
      const alternatives = growthAlternatives(m, from, to, Number(profession.value), quotes).slice(0, 3);
      const stamp = JSON.stringify(
        [plan.steps, alternatives].map((steps) =>
          steps.map((s) => [
            s.recipe.id,
            s.start,
            s.target,
            s.crafts,
            s.materials.map((m) => [m.id, m.total_quantity]),
          ]),
        ),
      );
      // Do not change route twice for cached and fresh stages of one check.
      if (signature && signature !== stamp && pending) return;
      const comparison = node("div", "growth-comparison"),
        known = node("section", "growth-known"),
        unknown = node("details", "growth-alternatives");
      known.append(
        node("h3", null, "Percorso con ricette conosciute"),
        growthRouteView(plan.steps, { gaps: plan.gaps, from, to, icons: signature !== stamp }),
      );
      unknown.open = output.querySelector(".growth-alternatives")?.open || false;
      unknown.append(node("summary", null, "Percorso con ricette non conosciute"));
      if (alternatives.length)
        for (const step of alternatives)
          unknown.append(growthRouteView([step], { learning: true, from, to, icons: signature !== stamp }));
      else
        unknown.append(
          empty("Nessun percorso verificato disponibile con ricette non conosciute per questo intervallo."),
        );
      comparison.append(known, unknown);
      if (signature === stamp) {
        for (const selector of [".material-subtotal", ".growth-total", ".learning-line", ".growth-output-price"]) {
          const old = output.querySelectorAll(selector),
            next = comparison.querySelectorAll(selector);
          old.forEach((element, i) => {
            if (next[i] && element.innerHTML !== next[i].innerHTML) element.replaceChildren(...next[i].childNodes);
            element.title = next[i]?.title || "";
          });
        }
      } else {
        const scroll = window.scrollY,
          changed = signature !== null;
        output.replaceChildren(comparison);
        if (!shared.me)
          output.append(node("p", "muted", "Accedi con Battle.net per i prezzi condivisi EU PvP Alliance."));
        if (changed) {
          status.textContent = "Percorso aggiornato in base ai prezzi disponibili.";
          window.scrollTo(0, scroll);
        }
        signature = stamp;
        renderedSignature = stamp;
        renderedInput = inputKey;
      }
    }
    status.textContent = "";
    draw(knownPrices(ids), !!shared.me);
    if (!shared.me || !ids.length) return;
    form.dataset.pricing = "true";
    status.classList.add("growth-progress");
    status.textContent = "Percorso disponibile; aggiornamento prezzi condivisi in corso…";
    try {
      await growthPrices(ids, draw);
      if (valid() && status.textContent.startsWith("Percorso disponibile")) status.textContent = "";
    } catch (_) {
      if (valid()) {
        draw(knownPrices(ids));
        status.textContent = "Prezzi non aggiornati. Percorso e ultimi prezzi noti disponibili.";
      }
    } finally {
      if (valid()) {
        form.dataset.pricing = "false";
        status.classList.remove("growth-progress");
      }
    }
  });
}
function renderProfessions() {
  if (state.professionPage === "growth") renderGrowth();
  const target = $("#profession-list");
  const expanded = new Set(
    [...target.querySelectorAll("details[open][data-profession]")].map((e) => e.dataset.profession),
  );
  target.replaceChildren();
  const data = guildDisplayData();
  renderCraftables(data);
  const change = gainEvents(state.data)
    .filter((e) => e.kind?.startsWith("profession:"))
    .sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at))[0];
  const latest = latestProfessionObservation(data);
  $("#profession-updated").textContent = change
    ? "Ultima variazione: " + compactDate(change.observed_at)
    : latest
      ? "Ultimo aggiornamento il " + compactDate(latest)
      : "Osservazioni delle professioni non disponibili.";
  if (change || latest)
    $("#profession-updated").setAttribute(
      "aria-label",
      (change ? "Ultima variazione: " : "Ultimo aggiornamento il ") + fullObservation(change?.observed_at || latest),
    );
  $("#profession-coverage").textContent = "";
  for (const [key, title] of [
    ["primary_professions", "Professioni primarie"],
    ["secondary_professions", "Professioni secondarie"],
  ]) {
    const groups = professionGroups({
      ...data,
      members: data.members.map((m) => ({
        ...m,
        [key === "primary_professions" ? "secondary_professions" : "primary_professions"]: [],
      })),
    });
    const section = node("section", "profession-category");
    section.append(node("h2", null, title));
    for (const group of groups) {
      const row = node("details", "profession-row"),
        identity = node("summary", "profession-identity");
      identity.append(professionIcon(group), node("h3", null, group.name));
      row.dataset.profession = String(group.id);
      row.open = expanded.has(String(group.id));
      row.append(identity);
      const top = node("div", "profession-top");
      for (const person of group.people) {
        const member = data.members.find((m) => String(m.id) === person.id),
          entry = node("div", "profession-person");
        const name = node("strong", "profession-person-name", person.name),
          freshness = professionObservationStatus(person.observed_at, data);
        if (member?.class?.color) name.style.setProperty("--class-color", member.class.color);
        entry.append(characterIcon(member), name, node("strong", "skill-score", score(person)));

        top.append(entry);
      }
      row.append(top);
      section.append(row);
    }
    if (!groups.length) section.append(empty("Punteggi non ancora disponibili."));
    target.append(section);
  }
}

const ROUTE_LABELS = {
  home: "Il Magazza",
  characters: "Il mio piggì",
  news: "Cosa combiniamo",
  guild: "I ragazzi",
  professions: "Professioni",
  dungeons: "Istanzie",
  calendar: "Quando?",
  auction: "Smazzi",
  account: "Account Battle.net",
};
function isAccountMenuClick(event) {
  // renderHeader replaces the label during this click; its target may be detached.
  return event.composedPath().some((element) => element.classList?.contains("account-menu"));
}
function renderViewFreshness() {
  const stamp = $("#view-updated");
  if (!stamp || !state.data) return;
  const timestamp =
    state.route === "guild"
      ? latestRosterObservation(state.data)
      : state.route === "professions"
        ? latestProfessionObservation(state.data)
        : state.route === "auction"
          ? [...auction.results, ...auction.favorites]
              .map((i) => i.observed_at)
              .filter((t) => Number.isFinite(Date.parse(t)))
              .sort((a, b) => Date.parse(b) - Date.parse(a))[0]
          : state.route === "calendar"
            ? shared.snapshot?.server_time
            : state.data.last_success_at || state.data.generated_at;
  stamp.textContent = timestamp
    ? (state.route === "auction" ? "Ultima rilevazione: " : "Ultimo aggiornamento: ") + compactDate(timestamp)
    : "Rilevazione non disponibile";
}
let viewRefreshPromise = null;
let refreshStatusTimer = null;
function refreshDeadline(promise, milliseconds = 20000) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(Error("Connessione interrotta. Premi Aggiorna per verificare la raccolta attiva.")),
        milliseconds,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}
function refreshActiveView() {
  if (viewRefreshPromise) return viewRefreshPromise;
  const button = $("#view-refresh"),
    feedback = $("#view-refresh-status"),
    generation = accountGeneration;
  clearTimeout(refreshStatusTimer);
  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  feedback.textContent = "Aggiornamento in corso…";
  viewRefreshPromise = (async () => {
    if (!shared.me) throw Error("Accedi con Battle.net per aggiornare i dati Blizzard.");
    let { job } = await refreshDeadline(api("/collection/refresh", {}));
    const requestId = job?.request_id;
    const deadline = Date.now() + 3 * 60 * 1000;
    while (job && ["queued", "running"].includes(job.state)) {
      if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
      if (Date.now() > deadline) throw Error("Raccolta ancora in corso. Ultimi dati conservati; riprova più tardi.");
      await new Promise((resolve) => setTimeout(resolve, 5000));
      ({ job } = await refreshDeadline(api("/collection/status?request_id=" + encodeURIComponent(requestId))));
      if (job?.request_id !== requestId)
        throw Error("Esito della raccolta non disponibile. Premi Aggiorna per riprovare.");
    }
    if (!job || job.state !== "succeeded")
      throw Error(job?.error || "Aggiornamento non riuscito. Ultimi dati conservati.");
    if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
    const data = await refreshDeadline(publicJSON(DATA_ROOT + SNAPSHOT_PATH));
    if (generation !== accountGeneration || !shared.me) throw sessionChangedError();
    if (
      !Array.isArray(data.members) ||
      !Array.isArray(data.events) ||
      !Number.isFinite(Date.parse(data.last_success_at)) ||
      !Number.isFinite(Date.parse(job.observed_at)) ||
      Date.parse(data.last_success_at) < Date.parse(job.observed_at)
    )
      throw Error("Raccolta completata, pubblicazione non ancora disponibile. Ultimi dati conservati.");
    const route = state.route;
    state.data = data;
    const form = $("#growth-content .growth-form");
    if (form) form.dispatchEvent(new Event("snapshotrefresh"));
    if (route === "home") renderHome();
    if (route === "characters" && $("#selection-form").hidden) renderPersonal();
    if (route === "news") renderNews();
    if (route === "guild") renderGuild();
    if (route === "professions" && state.professionPage !== "growth") renderProfessions();
    if (route === "calendar" || route === "dungeons") await refreshDeadline(refreshAgenda());
    renderViewFreshness();
    feedback.textContent = "Aggiornamento completato";
    refreshStatusTimer = setTimeout(() => {
      feedback.textContent = "";
    }, 6000);
  })()
    .catch((error) => {
      feedback.textContent = error.message;
    })
    .finally(() => {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      viewRefreshPromise = null;
    });
  return viewRefreshPromise;
}

function renderHeader() {
  renderViewFreshness();
  const entry = $("#bnet-entry"),
    signed = ACCOUNT_MODE && shared.me;
  entry.replaceChildren(node("span", "account-label", signed ? shared.me.display_name : "Connettiti a Battle.net"));
  entry.title = entry.textContent;
  if (signed) {
    entry.setAttribute("aria-expanded", String(!$("#account-dropdown").hidden));
    entry.setAttribute("aria-controls", "account-dropdown");
  } else {
    entry.removeAttribute("aria-expanded");
    entry.removeAttribute("aria-controls");
    $("#account-dropdown").hidden = true;
  }
}
function setSidebar(open, { restoreFocus = false, focusMenu = false } = {}) {
  const nav = $("#main-navigation"),
    mobile = matchMedia("(max-width:700px)").matches;
  nav.hidden = !open;
  $(".app-layout").classList.toggle("sidebar-collapsed", !open);
  $("#sidebar-toggle").setAttribute("aria-expanded", String(open));
  $("#sidebar-toggle").setAttribute(
    "aria-label",
    `${open ? "Chiudi" : "Apri"} La tua gilda · ${ROUTE_LABELS[state.route]}`,
  );
  $("#navigation-backdrop").hidden = !open || !mobile;
  $("#content").inert = open && mobile;
  if (open && focusMenu) (nav.querySelector("[aria-current=page]") || nav.querySelector("a"))?.focus();
  if (!open && restoreFocus) $("#sidebar-toggle").focus({ preventScroll: true });
}
const shared = {
  catalog: null,
  url: null,
  snapshot: null,
  me: null,
  credential: null,
  error: "",
  busy: false,
  pending: new Map(),
  authMode: ACCOUNT_MODE ? "battlenet" : "legacy",
  loginOutcome: null,
};
const INVITE_KEY = "guildbase.participant.session.v1";
const auction = {
  loadedAt: 0,
  owner: null,
  ids: [],
  favorites: [],
  results: [],
  sequence: 0,
  loading: false,
  searching: false,
  hasSearch: false,
  searchSucceeded: false,
  query: "",
  error: "",
  favoriteError: "",
  favoriteErrorId: null,
  favoriteVersion: 0,
  searchStatus: "",
  pending: new Set(),
};
const auctionIcons = { queue: [], running: false };
function formatCopper(value) {
  if (!Number.isSafeInteger(value) || value < 0) return "Prezzo non disponibile";
  const parts = [],
    gold = Math.floor(value / 10000),
    silver = Math.floor((value % 10000) / 100),
    copper = value % 100;
  if (gold) parts.push(gold + " gold");
  if (silver) parts.push(silver + " silver");
  if (copper || !parts.length) parts.push(copper + " copper");
  return parts.join(" ");
}
function copperParts(value) {
  if (!Number.isSafeInteger(value) || value < 0) return [];
  const values = [
    ["gold", Math.floor(value / 10000)],
    ["silver", Math.floor((value % 10000) / 100)],
    ["copper", value % 100],
  ];
  return values.filter(([, n], i) => n > 0 || (i === 2 && value === 0)).map(([name, amount]) => ({ name, amount }));
}
function coinPrice(value) {
  const parts = copperParts(value),
    box = node("span", "coin-price");
  if (!parts.length) {
    box.textContent = "Prezzo non disponibile";
    return box;
  }
  for (const part of parts) {
    const amount = node("span", "coin-amount", String(part.amount)),
      icon = node("span", "coin-icon coin-" + part.name);
    icon.setAttribute("aria-hidden", "true");
    amount.append(icon, node("span", "sr-only", " " + part.name));
    box.append(amount, document.createTextNode(" "));
  }
  return box;
}
const AUCTION_REQUEST_MS = 35000;
function requestWithinDeadline(operation, ms, controller = new AbortController()) {
  let timer, onAbort;
  const timeout = new Promise((_, reject) => {
    onAbort = () => reject(Error("Richiesta interrotta."));
    controller.signal.addEventListener("abort", onAbort, { once: true });
    if (controller.signal.aborted) onAbort();
    timer = setTimeout(() => {
      reject(Error("Tempo di attesa esaurito. Riprova: gli ultimi prezzi noti restano disponibili."));
      controller.abort();
    }, ms);
  });
  return Promise.race([Promise.resolve().then(() => operation(controller.signal)), timeout]).finally(() => {
    clearTimeout(timer);
    controller.signal.removeEventListener("abort", onAbort);
  });
}
function auctionApi(path, body, controller = new AbortController(), ms = AUCTION_REQUEST_MS) {
  return requestWithinDeadline((signal) => api(path, body, shared.credential, signal), ms, controller);
}
function retainedAuctionQuotes(items, query = "") {
  return items.map((m) => ({
    ...m,
    retained: true,
    retained_query: m.retained_query || query,
    stale: !!m.observed_at || m.stale,
  }));
}
function validAuctionPayload(data) {
  return (
    Array.isArray(data?.favorite_ids) &&
    Array.isArray(data.items) &&
    data.items.every(
      (m) =>
        m &&
        Number.isSafeInteger(m.id) &&
        typeof m.name === "string" &&
        (m.observed_at == null || Number.isFinite(Date.parse(m.observed_at))),
    )
  );
}
function resetAuction() {
  auction.searchController?.abort();
  auction.owner = null;
  auction.loadedAt = 0;
  auction.sequence++;
  auctionSeries.clear();
  quoteMemory.clear();
  quoteRequests.clear();
  auctionRefreshPromise = null;
  auction.ids = [];
  auction.favorites = [];
  auction.results = [];
  auction.error = "";
  auction.favoriteError = "";
  auction.searchStatus = "";
  auction.loading = false;
  auction.searching = false;
  auction.hasSearch = false;
  auction.searchSucceeded = false;
  auction.query = "";
  auction.favoriteVersion++;
  auction.pending.clear();
  if (typeof document !== "undefined") $("#auction-search").value = "";
}
async function pumpAuctionIcons() {
  if (auctionIcons.running) return;
  auctionIcons.running = true;
  while (auctionIcons.queue.length) {
    const job = auctionIcons.queue.shift();
    if (!job.img.isConnected) continue;
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
          job.img.onload = job.img.onerror = null;
          resolve();
        }, 5000),
        done = () => {
          clearTimeout(timer);
          resolve();
        };
      job.img.onload = () => {
        job.placeholder.hidden = true;
        job.img.hidden = false;
        done();
      };
      job.img.onerror = () => {
        job.img.hidden = true;
        done();
      };
      job.img.src = shared.url + "/auction/icon/" + job.id;
    });
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }
  auctionIcons.running = false;
}
const auctionSeries = new Map();
function priceAxis(values) {
  const valid = values.filter((v) => Number.isSafeInteger(v) && v >= 0);
  if (!valid.length) return { min: 0, max: 4, ticks: [0, 1, 2, 3, 4] };
  const low = Math.min(...valid),
    high = Math.max(...valid),
    span = high - low || Math.max(4, high * 0.1);
  const raw = span / 3,
    power = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const step = Math.max(1, ([1, 2, 5, 10].find((n) => n * power >= raw) || 10) * power);
  const min = Math.max(0, Math.floor((low - (low === high ? span / 2 : 0)) / step) * step);
  const max = Math.max(min + step * 2, Math.ceil((high + (low === high ? span / 2 : 0)) / step) * step);
  const ticks = [];
  for (let n = min; n <= max; n += step) ticks.push(n);
  return { min, max, ticks };
}
function priceSeries(points, width = 600) {
  const byTime = new Map();
  for (const p of points || [])
    if (Number.isFinite(Date.parse(p.observed_at))) byTime.set(new Date(p.observed_at).toISOString(), p);
  const ordered = [...byTime.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-30)
    .map(([time, p]) => ({ ...p, observed_at: time }));
  const first = Date.parse(ordered[0]?.observed_at),
    last = Date.parse(ordered.at(-1)?.observed_at),
    values = ordered.filter((p) => numeric(p.copper)).map((p) => p.copper),
    axis = priceAxis(values),
    low = axis.min,
    high = axis.max;
  return ordered.map((p) => ({
    ...p,
    x: first === last ? width / 2 : 35 + ((width - 70) * (Date.parse(p.observed_at) - first)) / (last - first),
    y: numeric(p.copper) ? (low === high ? 72 : 120 - (100 * (p.copper - low)) / (high - low)) : 145,
  }));
}
function historyPointTime(value) {
  const parts = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome",
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(value));
  const part = (key) => parts.find((p) => p.type === key).value;
  return `${part("day")}/${part("month")}/${part("year")} · ${part("hour")}:${part("minute")}`;
}
function historyReferenceTicks(points, width = 600) {
  const times = (points || []).map((p) => Date.parse(p.observed_at)).filter(Number.isFinite);
  if (!times.length) return [];
  const first = Math.min(...times),
    last = Math.max(...times),
    ticks = [];
  const clock = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", hour: "2-digit", hourCycle: "h23" });
  for (let at = Math.ceil(first / 3600000) * 3600000; at <= last; at += 3600000) {
    const hour = Number(clock.format(new Date(at)));
    if (![0, 6, 12, 18].includes(hour)) continue;
    ticks.push({
      observed_at: new Date(at).toISOString(),
      x: first === last ? width / 2 : 35 + ((width - 70) * (at - first)) / (last - first),
      midnight: hour === 0,
      label:
        hour === 0
          ? new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", day: "2-digit", month: "2-digit" }).format(
              new Date(at),
            )
          : String(hour).padStart(2, "0"),
    });
  }
  // Date anchors take precedence; crowded six-hour labels are omitted, never moved.
  const shown = [];
  for (const tick of [...ticks].sort((a, b) => Number(b.midnight) - Number(a.midnight) || a.x - b.x))
    if (shown.every((t) => Math.abs(t.x - tick.x) >= 44)) shown.push(tick);
  return shown.sort((a, b) => a.x - b.x);
}
function auctionGroupFreshness(items) {
  if (!items.length) return "";
  const times = items.map((i) => i.observed_at).filter((t) => t && Number.isFinite(Date.parse(t)));
  if (!times.length) return "Rilevazione della fonte non disponibile";
  const unique = [...new Set(times.map((t) => new Date(t).toISOString()))].sort();
  const label = times.length === items.length && unique.length === 1 ? "Ultima rilevazione" : "Rilevazione più recente";
  return (
    label +
    ": " +
    new Intl.DateTimeFormat("it-IT", {
      timeZone: "Europe/Rome",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date(unique.at(-1)))
  );
}
function auctionResultCount(items) {
  const n = items.length;
  return n
    ? `${n} ${n === 1 ? "oggetto visualizzato" : "oggetti visualizzati"} · Massimo 10 visualizzabili`
    : "Nessun oggetto trovato";
}
function drawAuctionHistory(data, target) {
  target.replaceChildren();
  if (data.stale)
    target.append(
      node(
        "p",
        "history-status muted",
        data.refresh_failed
          ? "Aggiornamento non riuscito. Ultimo storico noto."
          : data.refresh_pending
            ? "Verifica richiesta. Ultimo storico noto."
            : "Ultimo storico noto.",
      ),
    );
  if (!data.points.length) {
    target.append(node("p", "muted", "Storico non ancora disponibile."));
    return;
  }
  const chartWidth = Math.max(180, Math.round(target.clientWidth) || 600),
    points = priceSeries(data.points, chartWidth),
    wrap = node("div", "history-chart-wrap"),
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
    tooltip = node("div", "history-tooltip"),
    stamp = node("time"),
    detail = node("p", "history-selection");
  tooltip.append(stamp);
  svg.setAttribute("viewBox", `0 0 ${chartWidth} 180`);
  svg.classList.add("price-line-chart");
  svg.setAttribute("aria-label", "Storico del prezzo minimo per unità; usa le frecce per scegliere una rilevazione");
  detail.setAttribute("role", "status");
  wrap.append(svg, tooltip);
  target.append(wrap, detail);
  const add = (tag, attrs) => {
    const e = document.createElementNS(svg.namespaceURI, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const axis = priceAxis(data.points.map((p) => p.copper));
  for (const value of axis.ticks) {
    const y = 120 - (100 * (value - axis.min)) / (axis.max - axis.min),
      tick = add("text", { x: 2, y: y - 2, class: "history-price-tick" });
    tick.textContent = formatCopper(value);
    svg.append(tick);
  }
  const show = (p) => {
    detail.replaceChildren(document.createTextNode("Prezzo "));
    if (p.quantity === 0) detail.append(document.createTextNode("Nessuna inserzione"));
    else if (numeric(p.copper)) detail.append(coinPrice(p.copper));
    else detail.append(document.createTextNode("non disponibile"));
    detail.setAttribute(
      "aria-label",
      "Prezzo minimo per unità: " + (p.quantity === 0 ? "Nessuna inserzione" : formatCopper(p.copper)),
    );
    const dismiss = action("×", () => {
      tooltip.hidden = true;
    });
    dismiss.className = "history-dismiss";
    dismiss.setAttribute("aria-label", "Nascondi rilevazione");
    detail.append(dismiss);
    detail.dataset.observedAt = p.observed_at;
    detail.dataset.copper = p.copper ?? "";
    stamp.textContent = historyPointTime(p.observed_at);
    stamp.dateTime = p.observed_at;
    tooltip.hidden = false;
    tooltip.style.left = `clamp(4px, calc(${(100 * p.x) / chartWidth}% - 80px), calc(100% - 164px))`;
    tooltip.style.top = `max(4px, calc(${(100 * p.y) / 180}% - 34px))`;
    for (const g of svg.querySelectorAll(".history-point")) {
      const selected = g.dataset.observedAt === p.observed_at;
      g.setAttribute("aria-pressed", String(selected));
      g.setAttribute("tabindex", selected ? "0" : "-1");
    }
  };
  let previous = null;
  for (const [i, p] of points.entries()) {
    if (previous && numeric(previous.copper) && numeric(p.copper))
      svg.append(add("line", { x1: previous.x, y1: previous.y, x2: p.x, y2: p.y }));
    const group = add("g", {
      role: "button",
      tabindex: "-1",
      "aria-label":
        historyPointTime(p.observed_at) +
        ": " +
        (p.quantity === 0
          ? "Nessuna inserzione"
          : numeric(p.copper)
            ? formatCopper(p.copper) + " per unità"
            : "Prezzo non disponibile"),
    });
    group.classList.add("history-point");
    group.dataset.observedAt = p.observed_at;
    group.append(add("circle", { cx: p.x, cy: p.y, r: 4, ...(!numeric(p.copper) ? { class: "missing-marker" } : {}) }));
    group.addEventListener("click", () => show(p));
    group.addEventListener("focus", () => show(p));
    group.addEventListener("keydown", (e) => {
      if (["Enter", " "].includes(e.key)) {
        e.preventDefault();
        show(p);
      }
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
        e.preventDefault();
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? points.length - 1
              : Math.max(0, Math.min(points.length - 1, i + (e.key === "ArrowRight" ? 1 : -1)));
        svg.querySelectorAll(".history-point")[next].focus();
      }
    });
    svg.append(group);
    previous = p;
  }
  for (const t of historyReferenceTicks(points, chartWidth)) {
    const tick = add("text", { x: t.x, y: 169, "text-anchor": "middle", class: "history-reference-tick" });
    tick.textContent = t.label;
    tick.dataset.observedAt = t.observed_at;
    svg.append(tick);
  }
  const nearest = (e) => {
    const rect = svg.getBoundingClientRect(),
      x = ((e.clientX - rect.left) * chartWidth) / rect.width;
    return points.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best), points[0]);
  };
  svg.addEventListener("pointerdown", (e) => show(nearest(e)));
  svg.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse") show(nearest(e));
  });
  wrap.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      tooltip.hidden = true;
    }
  });
  show([...points].reverse().find((p) => numeric(p.copper) && p.quantity !== 0) || points.at(-1));
}
async function loadAuctionHistory(item, target, refresh = false) {
  if (!shared.me || target.dataset.loading === "true") return;
  const generation = accountGeneration;
  if (refresh) auctionSeries.set(item.id, { data: auctionSeries.get(item.id)?.data, at: 0 });
  const old = auctionSeries.get(item.id);
  if (old?.data) drawAuctionHistory(old.data, target);
  if (old?.data && Date.now() - old.at < 60000 && !refresh) return;
  target.dataset.loading = "true";
  if (!old?.data) target.replaceChildren();
  const progress = node("p", "history-progress muted", "Aggiornamento in corso…");
  target.append(progress);
  let entry = old;
  try {
    if (!entry?.promise) {
      entry = { ...old, promise: auctionApi("/auction/history/" + item.id + (refresh ? "?refresh=1" : "")) };
      auctionSeries.set(item.id, entry);
    }
    const data = await entry.promise;
    if (generation !== accountGeneration || !shared.me) return;
    auctionSeries.set(item.id, { data, at: Date.now() });
    if (target.isConnected) drawAuctionHistory(data, target);
  } catch (_) {
    if (generation === accountGeneration && shared.me && target.isConnected) {
      if (old?.data) drawAuctionHistory({ ...old.data, stale: true, refresh_failed: true }, target);
      else
        target.replaceChildren(
          node("p", "availability", "Storico temporaneamente non disponibile. Il prezzo corrente resta valido."),
        );
    }
    if (auctionSeries.get(item.id) === entry) {
      if (old?.data) auctionSeries.set(item.id, { data: { ...old.data, stale: true, refresh_failed: true }, at: 0 });
      else auctionSeries.delete(item.id);
    }
  } finally {
    progress.remove();
    target.dataset.loading = "false";
  }
}
const quoteRefreshes = new Map();
function refreshQuote(item, button, feedback) {
  if (quoteRefreshes.has(item.id)) return quoteRefreshes.get(item.id);
  const generation = accountGeneration;
  button.disabled = true;
  feedback.textContent = "Verifica prezzo in corso...";
  const task = readKnownAuction("/auction/quotes?ids=" + item.id, (data) => {
    if (generation !== accountGeneration || !shared.me) return;
    rememberPrices(data.items || []);
    for (const key of ["results", "favorites"])
      auction[key] = auction[key].map((old) => {
        const next = data.items?.find((i) => i.id === old.id);
        if (
          !next ||
          (old.observed_at && (!next.observed_at || Date.parse(next.observed_at) < Date.parse(old.observed_at)))
        )
          return old;
        return { ...old, ...next };
      });
  })
    .then(() => {
      if (generation === accountGeneration && shared.me) renderAuction();
    })
    .catch((error) => {
      if (generation === accountGeneration) feedback.textContent = error.message + " Ultimo prezzo conservato.";
    })
    .finally(() => {
      button.disabled = false;
      quoteRefreshes.delete(item.id);
    });
  quoteRefreshes.set(item.id, task);
  return task;
}
function renderAuction() {
  renderViewFreshness();
  const allowed = ACCOUNT_MODE && shared.me;
  $("#auction-search").disabled = !allowed;
  $("#auction-submit").disabled = !allowed;
  $("#auction-refresh").disabled = !allowed || auction.loading;
  $("#auction-search-form").setAttribute("aria-busy", String(auction.searching));
  $("#auction-results").setAttribute("aria-busy", String(auction.searching));
  $("#auction-gate").replaceChildren();
  if (!allowed)
    $("#auction-gate").append(
      empty(
        "Accedi con Battle.net con un personaggio verificato del roster per usare Smazzi.",
        action("Accedi con Battle.net", beginLogin, true),
      ),
    );
  $("#favorites-status").textContent =
    auction.error ||
    (auction.loading
      ? "Caricamento dei preferiti e dei prezzi…"
      : !allowed
        ? "Preferiti disponibili dopo l’accesso."
        : !auction.favorites.length
          ? "Nessun preferito. Cerca un oggetto e salvalo con la stella."
          : "Preferiti sincronizzati con il tuo account.");
  $("#auction-write-status").textContent = auction.favoriteError;
  function list(target, items) {
    target.replaceChildren();
    for (const item of items) {
      const card = node("article", "auction-card");
      card.dataset.itemId = String(item.id);
      const icon = node("div", "auction-item-icon"),
        placeholder = node("span", null, "◇");
      placeholder.setAttribute("aria-hidden", "true");
      icon.append(placeholder);
      if (item.has_icon !== false) {
        const img = node("img");
        img.alt = "";
        img.width = 48;
        img.height = 48;
        img.hidden = true;
        img.referrerPolicy = "no-referrer";
        icon.append(img);
        auctionIcons.queue.push({ img, placeholder, id: item.id });
      }
      const body = node("div", "auction-item-body");
      body.append(node("h3", null, item.name));
      if (target.id === "auction-results" && item.retained_query && item.retained_query !== auction.query)
        body.append(node("small", "availability", "Risultato precedente per " + item.retained_query));
      if (item.kind === "empty")
        body.append(
          node(
            "p",
            "auction-price",
            item.stale
              ? "Ultima disponibilità nota: nessuna inserzione."
              : "Nessuna inserzione nella rilevazione della fonte.",
          ),
        );
      else {
        if (item.stale && item.observed_at) body.append(node("p", "availability", "Ultimo prezzo noto"));
        const price = node("p", "auction-price");
        price.append(coinPrice(item.copper));
        price.setAttribute("aria-label", formatCopper(item.copper) + " per oggetto");
        body.append(price);
      }
      body.append(
        node(
          "p",
          "muted",
          item.quantity == null ? "In vendita: quantità non disponibile" : "In vendita: " + item.quantity,
        ),
      );
      const observation = node("div", "quote-observation-row"),
        feedback = node("small", "availability");
      feedback.setAttribute("role", "status");
      const refreshQuoteButton = action("\u21bb", () => refreshQuote(item, refreshQuoteButton, feedback));
      refreshQuoteButton.classList.add("quote-refresh", "auction-icon-button");
      refreshQuoteButton.setAttribute("aria-label", "Verifica prezzo: " + item.name);
      refreshQuoteButton.disabled = quoteRefreshes.has(item.id);
      body.append(feedback);
      if (item.lookup_failed)
        body.append(node("p", "availability", "Fonte temporaneamente non disponibile. Riprova tra poco."));
      const saved = auction.ids.includes(item.id),
        button = action(saved ? "★" : "☆", () => saveAuctionFavorite(item, !saved));
      button.classList.add("favorite-star", "auction-icon-button");
      button.dataset.auctionToggle = String(item.id);
      button.setAttribute("aria-label", (saved ? "Rimuovi dai preferiti: " : "Salva nei preferiti: ") + item.name);
      button.title = saved ? "Salvato nei preferiti" : "Salva nei preferiti";
      button.setAttribute("aria-pressed", String(saved));
      button.disabled = auction.pending.has(item.id);
      if (auction.favoriteError && auction.favoriteErrorId === item.id)
        body.append(node("p", "availability", auction.favoriteError));
      const openChart = action("", () => {
        const content = sharedDialog("Storico prezzi \u00b7 " + item.name),
          history = node("section", "auction-history");
        content.append(history);
        loadAuctionHistory(item, history);
      });
      openChart.classList.add("chart-icon", "auction-icon-button");
      openChart.innerHTML =
        '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M3 3v18h18M5 16l5-6 4 3 6-8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      openChart.setAttribute("aria-label", "Storico prezzi: " + item.name);
      const price = body.querySelector(".auction-price");
      if (price) price.prepend(openChart);
      else body.prepend(openChart);
      const rail = node("div", "auction-card-rail");
      body.append(quoteObservation(item.observed_at));
      rail.append(button, refreshQuoteButton);
      card.append(icon, body, rail);
      target.append(card);
    }
  }
  list($("#auction-favorites"), allowed ? auction.favorites : []);
  list($("#auction-results"), allowed ? auction.results : []);
  $("#auction-results-section").hidden = !allowed || !auction.hasSearch;
  $("#auction-search-status").textContent = auction.searchStatus;
  $("#auction-results-title").textContent = auction.query ? "Risultati per «" + auction.query + "»" : "Risultati";
  $("#auction-results-count").textContent =
    allowed && !auction.searching && (auction.searchSucceeded || auction.results.length)
      ? (auction.results.some((i) => i.retained) ? "Risultati precedenti conservati · " : "") +
        auctionResultCount(auction.results)
      : "";
  $("#auction-results-freshness").textContent = auctionGroupFreshness(allowed ? auction.results : []);
  $("#auction-favorites-freshness").textContent = auctionGroupFreshness(allowed ? auction.favorites : []);
  pumpAuctionIcons();
}
async function openAuction() {
  if (!ACCOUNT_MODE || !shared.me) {
    renderAuction();
    return;
  }
  if (auction.owner !== shared.me.account_id) {
    resetAuction();
    auction.owner = shared.me.account_id;
  }
  if (auction.loadedAt && Date.now() - auction.loadedAt < 60000) {
    renderAuction();
    return;
  }
  await refreshAuction();
}
let auctionRefreshPromise = null;
function refreshAuction() {
  if (auctionRefreshPromise) return auctionRefreshPromise;
  const task = refreshAuctionData().finally(() => {
    if (auctionRefreshPromise === task) auctionRefreshPromise = null;
  });
  auctionRefreshPromise = task;
  return auctionRefreshPromise;
}
async function refreshAuctionData() {
  if (auction.loading) return;
  const generation = accountGeneration;
  await loadAuctionFavorites();
  if (generation !== accountGeneration) return;
  if (auction.hasSearch && auction.query && !auction.searching) await searchAuction(auction.query, ++auction.sequence);
}
async function loadAuctionFavorites() {
  if (auction.loading || !shared.me || !ACCOUNT_MODE) return;
  const owner = shared.me.account_id,
    generation = accountGeneration,
    version = auction.favoriteVersion;
  auction.loading = true;
  auction.error = "";
  renderAuction();
  try {
    await readKnownAuction("/auction/favorites", (data) => {
      if (!validAuctionPayload(data)) throw Error("Risposta Smazzi non valida. Riprova.");
      if (shared.me?.account_id !== owner || generation !== accountGeneration || version !== auction.favoriteVersion)
        return;
      auction.ids = data.favorite_ids;
      auction.favorites = data.items;
      auction.loadedAt = Date.now();
      auction.favoriteError = "";
      rememberPrices(data.items);
      renderAuction();
    });
  } catch (error) {
    if (shared.me?.account_id === owner && generation === accountGeneration) {
      auction.favorites = retainedAuctionQuotes(auction.favorites);
      auction.error = error.message;
    }
  } finally {
    if (shared.me?.account_id === owner && generation === accountGeneration) {
      auction.loading = false;
      renderAuction();
    }
  }
}
async function searchAuction(q, sequence) {
  const owner = shared.me?.account_id,
    generation = accountGeneration;
  if (!owner || !ACCOUNT_MODE) return;
  auction.searchController?.abort();
  const controller = new AbortController();
  auction.searchController = controller;
  const version = auction.favoriteVersion;
  auction.results = retainedAuctionQuotes(auction.results, auction.query);
  auction.searching = true;
  auction.searchSucceeded = false;
  auction.hasSearch = true;
  auction.query = q;
  auction.searchStatus = "Ricerca in corso…";
  renderAuction();
  try {
    await readKnownAuction(
      "/auction/search?q=" + encodeURIComponent(q),
      (data, pending) => {
        if (!validAuctionPayload(data)) throw Error("Risposta Smazzi non valida. Riprova.");
        if (sequence !== auction.sequence || shared.me?.account_id !== owner || generation !== accountGeneration)
          return;
        if (pending && !data.items.length) return;
        if (version === auction.favoriteVersion) auction.ids = data.favorite_ids;
        auction.searchSucceeded = !data.search_unavailable;
        auction.results = data.search_unavailable && !data.items.length ? auction.results : data.items;
        if (data.search_unavailable)
          auction.searchStatus = "Ricerca temporaneamente non disponibile. Riprova tra poco.";
        else if (!data.items.length) auction.searchStatus = "Nessun oggetto corrisponde alla ricerca.";
        else if (data.items.some((m) => m.lookup_failed))
          auction.searchStatus = "Aggiornamento della fonte non riuscito. Gli eventuali prezzi noti restano visibili.";
        else auction.searchStatus = "";
        const current = new Map(data.items.map((m) => [m.id, m]));
        auction.favorites = auction.favorites.map((m) => current.get(m.id) || m);
        rememberPrices(data.items);
        renderAuction();
      },
      controller,
    );
  } catch (error) {
    if (sequence !== auction.sequence || shared.me?.account_id !== owner || generation !== accountGeneration) return;
    auction.searchStatus = error.message + (auction.results.length ? " Ultimi risultati noti conservati." : "");
  } finally {
    if (sequence === auction.sequence && shared.me?.account_id === owner && generation === accountGeneration) {
      auction.searching = false;
      auction.searchController = null;
      renderAuction();
    }
  }
}
function submitAuctionSearch(event) {
  event.preventDefault();
  const input = $("#auction-search"),
    q = input.value.trim();
  if ((q.length < 2 && !/^\d+$/.test(q)) || q.length > 60) {
    auction.sequence++;
    auction.searching = false;
    auction.hasSearch = true;
    auction.query = "";
    auction.results = [];
    auction.searchStatus = "Inserisci almeno due caratteri o un ID oggetto.";
    input.setAttribute("aria-invalid", "true");
    renderAuction();
    input.focus();
    return;
  }
  input.removeAttribute("aria-invalid");
  if (auction.searching && auction.query === q) return;
  searchAuction(q, ++auction.sequence);
  if (matchMedia("(max-width:700px)").matches) {
    input.blur();
    $("#auction-search-form").scrollIntoView({ block: "start" });
  }
}
async function saveAuctionFavorite(item, saved) {
  if (auction.pending.has(item.id)) return;
  const owner = shared.me?.account_id,
    generation = accountGeneration;
  auction.pending.add(item.id);
  auction.favoriteError = "";
  renderAuction();
  try {
    const data = await auctionApi("/auction/favorites", { item_id: item.id, saved });
    if (shared.me?.account_id !== owner || generation !== accountGeneration) return;
    if (!Array.isArray(data.favorite_ids)) throw Error("Risposta del servizio non valida.");
    auction.favoriteVersion++;
    const isSaved = data.favorite_ids.includes(item.id),
      ids = new Set(auction.ids);
    if (isSaved) ids.add(item.id);
    else ids.delete(item.id);
    auction.ids = [...ids];
    if (isSaved && !auction.favorites.some((m) => m.id === item.id)) auction.favorites.push(item);
    if (!isSaved) auction.favorites = auction.favorites.filter((m) => m.id !== item.id);
  } catch (error) {
    if (shared.me?.account_id === owner && generation === accountGeneration) {
      auction.favoriteErrorId = item.id;
      auction.favoriteError =
        "Modifica dei preferiti non confermata. " + error.message + " Ricarica i preferiti prima di riprovare.";
    }
  } finally {
    if (generation === accountGeneration) auction.pending.delete(item.id);
    const restore = document.activeElement === document.body;
    renderAuction();
    if (restore && shared.me?.account_id === owner && generation === accountGeneration)
      (document.querySelector('[data-auction-toggle="' + item.id + '"]') || $("#auction-refresh")).focus({
        preventScroll: true,
      });
  }
}

function recommendedDungeons(catalog, main, manual = [], overrides = []) {
  return filterDungeons(catalog, main, manual, {}, overrides);
}
function verifiedRange(d) {
  return numeric(d.recommended_min) && numeric(d.recommended_max) && d.recommended_min <= d.recommended_max;
}
function completionState(member, dungeon, manual = [], overrides = []) {
  const match = (c) => String(c.character_id) === String(member?.id) && c.dungeon_id === dungeon?.id;
  if (overrides.some(match)) return { completed: false, provenance: "Escluso manualmente" };
  if (manual.some(match)) return { completed: true, provenance: "Confermato manualmente" };
  const rules = (dungeon?.final_encounters || []).filter((r) => r.verified === true);
  const evidence = (member?.dungeon_evidence || []).filter(
    (e) =>
      e.dungeon_id === dungeon?.id &&
      e.kind === "boss_statistic" &&
      Number.isSafeInteger(e.count) &&
      e.count >= 0 &&
      rules.some((r) => r.statistic_id === e.statistic_id && r.statistic_name === e.name),
  );
  const positive = evidence.find((e) => e.count > 0);
  if (positive)
    return {
      completed: true,
      provenance: "Boss finale sconfitto",
      observed_at: positive.observed_at,
      statistic_id: positive.statistic_id,
    };
  return evidence.length
    ? { completed: false, provenance: "Nessuna sconfitta del boss finale rilevata" }
    : { completed: null, provenance: "Statistiche non disponibili: completamento sconosciuto" };
}
function fullCompletion(completions, characterId, dungeonId) {
  const member = state.data?.members.find((m) => String(m.id) === String(characterId)) || { id: characterId },
    dungeon = shared.catalog?.dungeons.find((d) => d.id === dungeonId) || { id: dungeonId };
  return completionState(member, dungeon, completions, shared.snapshot?.completion_overrides || []).completed === true;
}
function filterDungeons(catalog, member, completions, { completion = "missing", range = "mine" } = {}, overrides = []) {
  return (catalog?.dungeons || []).filter((d) => {
    if (
      completion !== "all" &&
      (!member ||
        (completionState(member, d, completions, overrides).completed === true) !== (completion === "completed"))
    )
      return false;
    if (range === "all") return true;
    if (range === "unknown") return !verifiedRange(d);
    if (!verifiedRange(d)) return false;
    if (range === "mine")
      return numeric(member?.level) && member.level >= d.recommended_min && member.level <= d.recommended_max;
    const start = Number(range);
    return Number.isFinite(start) && d.recommended_max >= start && d.recommended_min < start + 10;
  });
}
function completionPeople(d, members, completions, overrides = []) {
  return {
    completed: members.filter((m) => completionState(m, d, completions, overrides).completed === true).sort(nameOrder),
    missing: members
      .filter(
        (m) =>
          verifiedRange(d) &&
          numeric(m.level) &&
          m.level >= d.recommended_min &&
          m.level <= d.recommended_max &&
          completionState(m, d, completions, overrides).completed !== true,
      )
      .sort(nameOrder),
  };
}
function nextRomeMidnight(now = new Date()) {
  const day = romeDay(now);
  let low = now.getTime(),
    high = low + 26 * 3600000;
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (romeDay(mid) === day) low = mid;
    else high = mid;
  }
  return high;
}
function visibleCalendarSlots(slots, now = new Date()) {
  return slots.filter((s) => Date.parse(s.starts_at) + 3600000 > now.getTime()).slice(0, 14);
}
function sharedNow() {
  return new Date(Date.now() + (numeric(shared.clockOffset) ? shared.clockOffset : 0));
}
let calendarTimer;
function scheduleCalendar() {
  clearTimeout(calendarTimer);
  const now = sharedNow();
  const expiries = (shared.snapshot?.slots || []).map((s) => Date.parse(s.starts_at) + 3600000);
  const delay = Math.min(60000, ...expiries.filter((t) => t > now.getTime()).map((t) => t - now.getTime()));
  calendarTimer = setTimeout(
    async () => {
      expireAccountSession();
      if (shared.snapshot && expiries.some((t) => t <= sharedNow().getTime())) await refreshAgenda();
      else if (state.data) renderCalendar();
      scheduleCalendar();
    },
    Math.max(50, delay + 30),
  );
}
function ownSelected() {
  const m = personalMain(state.data, state.selection);
  return m && shared.me?.character_ids.includes(String(m.id)) ? [m] : [];
}
function dungeonById(id) {
  return shared.catalog?.dungeons.find((d) => d.id === id);
}
function characterName(id) {
  return state.data.members.find((m) => String(m.id) === id)?.name || "Personaggio non più nel roster";
}
function saveInvite(value) {
  try {
    if (value) sessionStorage.setItem(INVITE_KEY, value);
    else sessionStorage.removeItem(INVITE_KEY);
  } catch (_) {}
}
let accountGeneration = 0,
  accountExpiryTimer;
function sessionChangedError() {
  return Error(
    "Sessione scaduta o cambiata. Accedi e aggiorna i gruppi o i preferiti: verifica l'esito delle operazioni già inviate prima di riprovare.",
  );
}
function scheduleAccountExpiry() {
  clearTimeout(accountExpiryTimer);
  if (!ACCOUNT_MODE || !shared.me) return;
  const delay = Date.parse(shared.me.session_expires_at) - Date.now();
  accountExpiryTimer = setTimeout(
    () => {
      expireAccountSession();
      if (shared.me) scheduleAccountExpiry();
    },
    Math.max(0, Math.min(Number.isFinite(delay) ? delay : 0, 2147483647)),
  );
}
function acceptAccount(me, generation = accountGeneration) {
  if (generation !== accountGeneration) throw sessionChangedError();
  if (me && (!Number.isFinite(Date.parse(me.session_expires_at)) || Date.parse(me.session_expires_at) <= Date.now())) {
    expireAccountSession(true);
    throw sessionChangedError();
  }
  const changed = shared.me?.account_id !== me?.account_id || shared.me?.csrf_token !== me?.csrf_token;
  if (changed) {
    accountGeneration++;
    resetAuction();
  }
  shared.me = me;
  if (changed) auction.owner = me?.account_id || null;
  if (changed) renderAuction();
  scheduleAccountExpiry();
}
function expireAccountSession(force = false) {
  if (!ACCOUNT_MODE || !shared.me || (!force && Date.now() < Date.parse(shared.me.session_expires_at))) return;
  accountGeneration++;
  clearTimeout(accountExpiryTimer);
  shared.me = null;
  resetAuction();
  state.selection = { ids: [], mainId: null, dismissed: true };
  // Retain ambiguous command IDs in memory, keyed by account, for safe recovery.
  // Never resend automatically; the committed agenda must be checked after login.
  if (shared.pending.size) shared.error = sessionChangedError().message;
  state.editorOpen = false;
  state.personalDetails = false;
  state.draftMainTouched = false;
  state.preferenceError = "";
  $("#selection-options").replaceChildren();
  $("#main-choice").replaceChildren();
  for (const id of ["shared-dialog", "character-dialog", "project-dialog"]) if ($("#" + id).open) $("#" + id).close();
  $("#shared-content").replaceChildren();
  $("#dialog-content").replaceChildren();
  $("#project-content").replaceChildren();
  $("#shared-message").textContent = "";
  proposalTarget.sequence++;
  proposalTarget.data = null;
  proposalTarget.loading = false;
  proposalTarget.error = "";
  renderHeader();
  renderHome();
  renderPersonal();
  renderAccount();
  renderCalendar();
  renderDungeons();
  renderAuction();
  $("#growth-content").replaceChildren();
  if (state.route === "professions" && state.professionPage === "growth") renderGrowth();
  $("#account-message").textContent = sessionChangedError().message;
}
async function api(path, body, credential = shared.credential, signal) {
  if (!shared.url) throw Error("Servizio condiviso non configurato. Nessuna prenotazione è stata salvata.");
  expireAccountSession();
  const generation = accountGeneration,
    owner = shared.me?.account_id,
    authenticated = ACCOUNT_MODE && !["/agenda", "/account/session"].includes(path);
  if (authenticated && !owner) throw sessionChangedError();
  let response;
  try {
    response = await fetch(shared.url + path, {
      method: body ? "POST" : "GET",
      credentials: "same-origin",
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(ACCOUNT_MODE && body && shared.me ? { "X-GuildBase-CSRF": shared.me.csrf_token } : {}),
        ...(credential && shared.authMode !== "battlenet" ? { Authorization: "Bearer " + credential } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
      signal: signal || AbortSignal.timeout(path.startsWith("/auction/") ? 45000 : 15000),
    });
  } catch (_) {
    if (path.startsWith("/auction/")) throw Error("Servizio Smazzi temporaneamente non disponibile.");
    throw Error(
      "Servizio condiviso non raggiungibile. Esito non verificato: aggiorna i gruppi o riprova la stessa operazione.",
    );
  }
  // Invalidate before reading a possibly malformed or stalled 401 body. A late
  // response from a previous login must not sign out a newer session.
  if (response.status === 401) {
    if (generation === accountGeneration) expireAccountSession(true);
    throw sessionChangedError();
  }
  let data;
  try {
    data = await response.json();
  } catch (_) {
    throw Error("Risposta del servizio non valida. Nessuna conferma ricevuta.");
  }
  if (ACCOUNT_MODE) {
    expireAccountSession();
    if (generation !== accountGeneration || (authenticated && shared.me?.account_id !== owner))
      throw sessionChangedError();
  }
  if (!response.ok) throw Error(data.error || `Operazione non riuscita (HTTP ${response.status}).`);
  return data;
}
function sharedStatus() {
  if (shared.snapshot?.server_time)
    $("#agenda-status").setAttribute(
      "aria-label",
      "Aggiornamento gruppi: " + fullObservation(shared.snapshot.server_time),
    );
  $("#agenda-status").textContent = shared.busy
    ? "Operazione in corso…"
    : shared.error ||
      (shared.snapshot
        ? `Aggiornamento gruppi: ${compactDate(shared.snapshot.server_time)}`
        : "Caricamento dei gruppi condivisi…");
}
async function refreshAgenda() {
  if (shared.busy) return;
  shared.busy = true;
  sharedStatus();
  $("#refresh-agenda").disabled = true;
  try {
    const data = await api("/agenda", null, null);
    if (
      !Array.isArray(data.slots) ||
      !Array.isArray(data.groups) ||
      !Array.isArray(data.manual_completions) ||
      !numeric(Date.parse(data.server_time))
    )
      throw Error("Formato agenda non valido.");
    shared.snapshot = data;
    shared.clockOffset = Date.parse(data.server_time) - Date.now();
    shared.error = "";
    renderGuild();
    renderProfessions();
  } catch (error) {
    shared.error = error.message;
  } finally {
    shared.busy = false;
    $("#refresh-agenda").disabled = false;
    renderCalendar();
    if (state.route === "dungeons") renderDungeons();
    if (state.route === "calendar" && requestedProposal()) loadProposalTarget(true);
    scheduleCalendar();
  }
}
async function mutateShared(path, body, button, feedback = $("#shared-message")) {
  expireAccountSession();
  if (shared.busy || (ACCOUNT_MODE && !shared.me)) return false;
  const generation = accountGeneration,
    key = JSON.stringify([shared.me?.account_id || shared.me?.id, path, body]);
  const dialogTitle = $("#shared-content").firstElementChild;
  let command = shared.pending.get(key);
  if (!command) {
    command = { ...body, request_id: crypto.randomUUID() };
    shared.pending.set(key, command);
  }
  shared.busy = true;
  button.disabled = true;
  feedback.textContent = "Salvataggio condiviso in corso…";
  sharedStatus();
  try {
    const snapshot = await api(path, command);
    if (ACCOUNT_MODE && generation !== accountGeneration) throw sessionChangedError();
    shared.snapshot = snapshot;
    if (path === "/edit-proposal") {
      const saved = snapshot.groups?.find((g) =>
        body.proposal_id ? g.proposal_id === body.proposal_id : g.slot === body.slot,
      );
      if (
        !saved ||
        saved.dungeon_id !== body.dungeon_id ||
        (Object.hasOwn(body, "suggested_time") && (saved.suggested_time || null) !== (body.suggested_time || null))
      )
        throw Error(
          "Il server non ha confermato le modifiche richieste. L'editor resta aperto: aggiorna i dati prima di riprovare.",
        );
    }
    shared.pending.delete(key);
    shared.error = "";
    if (path === "/completion") {
      dungeonView.notice =
        body.completed === null
          ? "Rilevamento automatico ripristinato. Elenco aggiornato."
          : body.completed
            ? "Completamento confermato. Elenco aggiornato."
            : "Conferma rimossa. Completamento escluso manualmente. Elenco aggiornato.";
      delete dungeonView.errors[body.dungeon_id];
    }
    if ($("#shared-dialog").open && dialogTitle?.isConnected && $("#shared-content").contains(dialogTitle))
      $("#shared-dialog").close();
    return true;
  } catch (error) {
    shared.error = error.message;
    feedback.textContent = error.message;
    if (path === "/completion") dungeonView.errors[body.dungeon_id] = error.message;
    return false;
  } finally {
    shared.busy = false;
    button.disabled = false;
    renderCalendar();
    if (requestedProposal()) loadProposalTarget(true);
    if (path === "/completion") renderDungeons();
  }
}
function sharedDialog(title) {
  const content = $("#shared-content");
  content.replaceChildren();
  const heading = node("h2", null, title);
  heading.id = "shared-dialog-title";
  content.append(heading);
  $("#shared-message").textContent = "";
  if (!$("#shared-dialog").open) $("#shared-dialog").showModal();
  return content;
}
let fieldNumber = 0;
function field(form, title, input) {
  const wrapper = node("div", "shared-field"),
    label = node("label", null, title);
  input.id = `shared-field-${++fieldNumber}`;
  label.htmlFor = input.id;
  wrapper.append(label, input);
  form.append(wrapper);
  return input;
}
function selectOptions(items, placeholder) {
  const select = node("select");
  if (placeholder) {
    const p = node("option", null, placeholder);
    p.value = "";
    select.append(p);
  }
  for (const [value, label] of items) {
    const o = node("option", null, label);
    o.value = value;
    select.append(o);
  }
  return select;
}
function connectDialog() {
  if (shared.authMode === "battlenet") {
    if (ACCOUNT_MODE) navigate("account");
    else beginLogin();
    return;
  }
  const content = sharedDialog("Collega il tuo invito"),
    form = node("form", "shared-form"),
    input = node("input");
  input.type = "password";
  input.autocomplete = "off";
  input.required = true;
  input.maxLength = 512;
  field(form, "Codice privato ricevuto dall’organizzatore", input);
  form.append(
    node(
      "p",
      "muted",
      "Usa lo stesso invito su un altro dispositivo. Il codice resta nella sessione di questo browser, separato dalla selezione personale.",
    ),
  );
  const button = node("button", "button primary", "Collega invito");
  button.type = "submit";
  form.append(button);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    button.disabled = true;
    try {
      const credential = input.value.trim(),
        me = await api("/me", null, credential);
      shared.credential = credential;
      shared.me = me;
      saveInvite(credential);
      input.value = "";
      $("#shared-dialog").close();
      renderCalendar();
    } catch (error) {
      $("#shared-message").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  content.append(form);
  input.focus();
}
const dungeonView = { completion: "missing", range: "mine", expanded: new Set(), errors: {}, notice: "" };
function showAllDungeons() {
  dungeonView.completion = "all";
  dungeonView.range = "all";
  renderDungeons();
}
function dismissPeeks() {
  for (const b of document.querySelectorAll(".character-peek")) {
    b.setAttribute("aria-expanded", "false");
    b.dataset.peekVisible = "false";
    b.dataset.dismissed = "true";
  }
}
function characterPeek(member, label = member.name, tooltipText = member.name) {
  const button = action("", () => {
    const was = button.getAttribute("aria-expanded") === "true";
    dismissPeeks();
    if (!was) {
      button.setAttribute("aria-expanded", "true");
      button.dataset.dismissed = "false";
    }
  });
  button.className = "character-peek";
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-expanded", "false");
  button.append(characterIcon(member), node("span", "character-tooltip", tooltipText));
  button.addEventListener("pointerenter", (event) => {
    if (
      event.pointerType === "mouse" &&
      Date.now() - lastTouchAt > 1000 &&
      matchMedia("(hover:hover)").matches &&
      button.dataset.dismissed !== "true"
    )
      button.dataset.peekVisible = "true";
  });
  button.addEventListener("pointerleave", () => {
    button.dataset.peekVisible = "false";
    button.dataset.dismissed = "false";
  });
  button.addEventListener("focus", () => {
    if (inputModality === "keyboard") {
      button.dataset.dismissed = "false";
      button.dataset.peekVisible = "true";
    }
  });
  button.addEventListener("blur", () => {
    button.dataset.peekVisible = "false";
    button.setAttribute("aria-expanded", "false");
  });
  return button;
}

function renderDungeons() {
  const list = $("#dungeon-list"),
    intro = $("#dungeon-recommendation"),
    sources = $("#catalog-sources");
  list.replaceChildren();
  intro.replaceChildren();
  sources.replaceChildren();
  $("#dungeon-feedback").textContent = dungeonView.notice;
  if (!shared.catalog) {
    list.append(empty("Catalogo non disponibile. Ricarica la pagina tra poco."));
    return;
  }
  const range = $("#dungeon-range");
  range.replaceChildren();
  for (const [id, title] of [
    ["mine", "Il mio livello"],
    ["all", "Tutte le fasce"],
    ...Array.from(
      {
        length: Math.floor(
          Math.max(60, ...shared.catalog.dungeons.filter(verifiedRange).map((d) => d.recommended_max)) / 10,
        ),
      },
      (_, i) => [String((i + 1) * 10), `${(i + 1) * 10}\u2013${(i + 2) * 10}`],
    ),
    ["unknown", "Fascia sconosciuta"],
  ]) {
    const option = node("option", null, title);
    option.value = id;
    range.append(option);
  }
  range.value = dungeonView.range;
  $("#dungeon-completion").value = dungeonView.completion;
  const main = personalMain(state.data, state.selection);
  if (dungeonView.range === "mine" && !numeric(main?.level)) {
    const box = empty(
      "Il mio livello richiede un personaggio visualizzato con livello disponibile.",
      action(
        "Tutte le fasce",
        () => {
          dungeonView.range = "all";
          renderDungeons();
        },
        true,
      ),
    );
    if (!main) box.append(action("Cambia personaggio", () => openEditor()));
    intro.append(box);
  }
  if (!main && dungeonView.completion !== "all" && dungeonView.range !== "mine")
    intro.append(
      empty(
        "Seleziona un personaggio per filtrare i completamenti.",
        action("Mostra tutto il catalogo", showAllDungeons),
      ),
    );
  if (shared.error)
    intro.append(node("p", "availability", "Conferme non aggiornate: mostriamo gli ultimi dati ricevuti."));
  if (!shared.snapshot && dungeonView.completion !== "all") {
    list.append(empty(shared.error || "Caricamento delle conferme condivise..."));
    return;
  }
  const confirmations = shared.snapshot?.manual_completions || [],
    recommended = new Set(
      filterDungeons(shared.catalog, main, confirmations, {}, shared.snapshot?.completion_overrides || []).map(
        (d) => d.id,
      ),
    );
  const results = filterDungeons(
    shared.catalog,
    main,
    confirmations,
    dungeonView,
    shared.snapshot?.completion_overrides || [],
  ).sort((a, b) => (a.recommended_min ?? 999) - (b.recommended_min ?? 999) || a.name.localeCompare(b.name, "en"));
  for (const d of results) {
    const card = node("article", `dungeon-card${recommended.has(d.id) ? " recommended" : ""}`);
    card.dataset.dungeonId = d.id;
    const top = node("div", "dungeon-summary"),
      identity = node("div"),
      level = node("div", "dungeon-level");
    identity.append(node("h2", null, d.name), node("p", "muted", d.zone || "Zona non disponibile"));
    level.append(
      node("small", null, "LVL"),
      node("strong", null, verifiedRange(d) ? `${d.recommended_min}\u2013${d.recommended_max}` : "Fascia sconosciuta"),
    );
    top.append(identity, level);
    card.append(top);
    const open = dungeonView.expanded.has(d.id),
      button = action("Dettagli", () => {
        if (dungeonView.expanded.has(d.id)) dungeonView.expanded.delete(d.id);
        else dungeonView.expanded.add(d.id);
        renderDungeons();
        document.querySelector(`[data-dungeon-id="${d.id}"] > button`)?.focus();
      });
    button.setAttribute("aria-label", `Dettagli di ${d.name}`);
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-controls", "dungeon-details-" + d.id);
    card.append(button);
    const details = node("div", "dungeon-details");
    details.id = "dungeon-details-" + d.id;
    details.hidden = !open;
    if (open) details.append(dungeonDetails(d));
    card.append(details);
    list.append(card);
  }
  if (!results.length)
    list.append(
      empty("Nessuna istanza corrisponde ai filtri.", action("Mostra tutto il catalogo", showAllDungeons, true)),
    );
  sources.append(node("p", "muted", shared.catalog.notes));
  for (const source of Object.values(shared.catalog.sources)) {
    const p = node("p"),
      a = node("a", null, source.title);
    a.href = source.url;
    a.target = "_blank";
    a.rel = "noopener";
    p.append(a, node("small", "freshness", `Verificato il ${source.checked_at}`));
    sources.append(p);
  }
}
function questGuide(d, { preparation = false, skipReference = false } = {}) {
  const section = node("section", "detail-section quest-guide"),
    guide = MagazGuides.links[d.id];
  if (preparation) section.classList.add("quest-preparation");
  const descriptor = shared.catalog?.reference?.dungeons?.[d.id];
  if (descriptor && !skipReference && !loadedDungeonReferences.has(descriptor.path)) {
    section.append(node("p", "muted", "Caricamento dei riferimenti dell'istanza..."));
    loadDungeonReference(d.id)
      .then(() => {
        if (section.isConnected) section.replaceWith(questGuide(d, { preparation }));
      })
      .catch(() => {
        if (section.isConnected) {
          const failure = node(
            "p",
            "availability",
            "Riferimenti aggiuntivi non disponibili. I dati precedenti sono conservati.",
          );
          section.replaceChildren(
            questGuide(d, { preparation, skipReference: true }),
            failure,
            action("Riprova", () => section.replaceWith(questGuide(d, { preparation }))),
          );
        }
      });
    return section;
  }
  for (const [key, title] of preparation
    ? [["quests", "Quest"]]
    : [
        ["bosses", "Boss"],
        ["quests", "Quest"],
      ]) {
    const entries = preparation
      ? preparationQuests(guide)
      : key === "quests"
        ? guide?.detail_quests || []
        : guide?.[key] || [];
    if (!entries.length && !preparation && key === "bosses") continue;
    const column = node("section", "dungeon-link-section");
    column.append(node("h3", null, title));
    const list = node("ul", "dungeon-links"),
      optionalList = node("ul", "dungeon-links");
    if (!entries.length)
      column.append(
        node(
          "p",
          "muted",
          preparation
            ? "Nessuna quest verificata per l\u2019Alleanza"
            : "Nessun obiettivo verificato all'interno dell'istanza. Consulta Quest da preparare in Quando?.",
        ),
      );
    for (const entry of entries) {
      const row = node("li"),
        url = wikiDestination(entry) || referenceDestination(entry.url),
        name = node(key === "bosses" ? "strong" : "span", null, entry.name);
      if (url) {
        const link = node("a");
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.append(name);
        row.append(link);
      } else row.append(name);

      const locationLine = (label, location) => {
        if (!location?.name) return;
        const line = node("small", "quest-location", label + ": "),
          url = referenceDestination(location.npc_url),
          name = node(url ? "a" : "span", null, location.name);
        if (url) {
          name.href = url;
          name.target = "_blank";
          name.rel = "noopener noreferrer";
        }
        const pin = location.coordinates,
          coordinates =
            Number.isFinite(pin?.x) &&
            Number.isFinite(pin?.y) &&
            pin.x >= 0 &&
            pin.x <= 100 &&
            pin.y >= 0 &&
            pin.y <= 100
              ? ` (${pin.x.toFixed(1)}, ${pin.y.toFixed(1)})`
              : "";
        line.append(name, document.createTextNode(" \u00b7 " + (location.zone || "Zona non verificata") + coordinates));
        row.append(line);
      };
      if (key === "quests") {
        if (!preparation) {
          if (entry.is_chain) row.append(node("small", "chain-label", "Chain"));
          else {
            const pickup = entry.pickup || entry.pickup_options?.[0];
            if (pickup) {
              const pin = pickup.coordinates;
              const parts = [pickup.name, pickup.zone].filter(Boolean);
              const xy =
                Number.isFinite(pin?.x) &&
                Number.isFinite(pin?.y) &&
                pin.x >= 0 &&
                pin.x <= 100 &&
                pin.y >= 0 &&
                pin.y <= 100
                  ? ` (${pin.x.toFixed(1)}, ${pin.y.toFixed(1)})`
                  : "";
              if (parts.length || xy) row.append(node("small", "quest-location", parts.join(" \u00b7 ") + xy));
            }
          }
        }
        if (preparation) {
          locationLine(entry.dungeon_pickup ? "Inizio catena" : "Ritiro", entry.pickup);
          locationLine("Quest dell'istanza", entry.dungeon_pickup);
          if (entry.turnin) locationLine("Consegna", entry.turnin);
          if (!entry.pickup) for (const option of entry.pickup_options || []) locationLine("Ritiro possibile", option);
          if (!entry.turnin)
            for (const option of entry.turnin_options || []) locationLine("Consegna possibile", option);
          if (!entry.pickup && !entry.pickup_options?.length) {
            for (const object of entry.pickup_objects || [])
              if (object.name) row.append(node("small", "quest-location", "Ritiro: " + object.name));
            for (const item of entry.pickup_items || [])
              if (item.name) row.append(node("small", "quest-location", "Inizio tramite oggetto: " + item.name));
          }
          if (entry.preparation_chain?.length) {
            const chain = node("small", "quest-location", "Prerequisiti: ");
            entry.preparation_chain.forEach((quest, index) => {
              if (index) chain.append(document.createTextNode(" \u2192 "));
              const url = referenceDestination(quest.url),
                name = node(url ? "a" : "span", null, quest.name);
              if (url) {
                name.href = url;
                name.target = "_blank";
                name.rel = "noopener noreferrer";
              }
              chain.append(name);
            });
            row.append(chain);
          }
          if (entry.chain_steps?.length) {
            const steps = node("details", "quest-location");
            steps.append(node("summary", null, "Ritiro e consegna dei passaggi"));
            for (const quest of entry.chain_steps) {
              const section = node("div"),
                url = referenceDestination(quest.url),
                name = node(url ? "a" : "strong", null, quest.name || "Quest non identificata");
              if (url) {
                name.href = url;
                name.target = "_blank";
                name.rel = "noopener noreferrer";
              }
              section.append(name);
              for (const [key, label] of [
                ["pickup_options", "Ritiro"],
                ["turnin_options", "Consegna"],
              ])
                for (const npc of quest[key] || [])
                  if (npc.name)
                    section.append(
                      node(
                        "small",
                        "quest-location",
                        label + ": " + npc.name + " \u00b7 " + (npc.zone || "Zona non verificata"),
                      ),
                    );
              for (const item of [...(quest.pickup_items || []), ...(quest.pickup_objects || [])])
                if (item.name) section.append(node("small", "quest-location", "Inizio tramite: " + item.name));
              steps.append(section);
            }
            row.append(steps);
          }
          if (entry.linked_quests?.length) {
            const connected = node("details", "quest-location");
            connected.append(node("summary", null, "Quest collegate"));
            for (const quest of entry.linked_quests) {
              const step = node("p", null, quest.name);
              for (const [kind, requirements] of Object.entries(quest.requirements || {})) {
                if (!requirements.length) continue;
                step.append(
                  node(
                    "small",
                    "muted",
                    (kind === "all" ? "Prerequisiti: " : "Un prerequisito tra: ") +
                      requirements.map((q) => q.name || "Quest non identificata").join(", "),
                  ),
                );
              }
              connected.append(step);
            }
            row.append(connected);
          }
        }
      }
      (key === "bosses" && entry.optional === true ? optionalList : list).append(row);
    }
    column.append(list);
    if (optionalList.children.length) {
      const disclosure = node("details", "optional-bosses");
      disclosure.append(node("summary", null, "Rari"), optionalList);
      column.append(disclosure);
    }
    section.append(column);
  }
  return section;
}
function dungeonDetails(d) {
  const content = node("div"),
    completions = shared.snapshot?.manual_completions || [];
  content.append(questGuide(d));
  const all = completionPeople(d, state.data.members, completions, shared.snapshot?.completion_overrides || []),
    visible = completionPeople(d, guildDisplayData().members, completions, shared.snapshot?.completion_overrides || []);
  for (const [title, people] of [
    ["Completed", all.completed],
    ["Missing", visible.missing],
  ]) {
    const section = node("section", "dungeon-people");
    section.append(node("h3", null, title));
    if (!shared.snapshot) section.append(node("p", "muted", "Conferme non disponibili."));
    else if (!people.length) section.append(node("p", "muted", "Nessuno"));
    else {
      const icons = node("div", "completion-icons");
      for (const m of people) {
        const proof = completionState(m, d, completions, shared.snapshot?.completion_overrides || []);
        const label = `${m.name} \u00b7 ${proof.provenance}${proof.observed_at ? " \u00b7 " + fullObservation(proof.observed_at) : ""}`;
        icons.append(
          characterPeek(
            m,
            label,
            `${m.name} \u00b7 ${proof.provenance}${proof.observed_at ? " \u00b7 " + compactDate(proof.observed_at) : ""}`,
          ),
        );
      }
      section.append(icons);
    }
    content.append(section);
  }
  const source = shared.catalog.sources[d.range_source || d.source];
  if (source) {
    const a = node("a", "range-source", "Fonte della fascia consigliata");
    a.href = source.url;
    a.target = "_blank";
    a.rel = "noopener";
    content.append(a);
  }
  const guide = MagazGuides.links[d.id];
  if (guide?.dungeon_url) {
    const a = node("a", "button quiet", "Dettagli su Questing.wiki");
    a.href = guide.dungeon_url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    content.append(a);
  }
  if (!shared.me) {
    content.append(action("Accedi con Battle.net per confermare", connectDialog));
    return content;
  }
  const members = ownSelected();
  if (!members.length) {
    content.append(
      empty(
        "Scegli un personaggio verificato del tuo account.",
        action("Cambia personaggio", () => openEditor()),
      ),
    );
    return content;
  }
  content.append(action("Conferma manuale", () => completionDialog(d, members), true));
  return content;
}
function completionDialog(d, members) {
  const content = sharedDialog("Conferma manuale \u00b7 " + d.name),
    completions = shared.snapshot?.manual_completions || [];
  const form = node("form", "shared-form"),
    character = field(form, "Personaggio selezionato", selectOptions(members.map((m) => [String(m.id), m.name]))),
    mode = field(
      form,
      "Conferma o correzione",
      selectOptions([
        ["true", "Confermo il completamento"],
        ["false", "Correggi: non completato"],
        ["auto", "Ripristina rilevamento automatico"],
      ]),
    );
  if (fullCompletion(completions, members[0].id, d.id)) mode.value = "false";
  if (
    (shared.snapshot?.completion_overrides || []).some(
      (c) => c.dungeon_id === d.id && String(c.character_id) === String(members[0].id),
    )
  )
    mode.value = "auto";
  form.append(
    node(
      "p",
      "muted",
      "La correzione manuale prevale sulle scansioni successive, finché non ripristini il rilevamento automatico.",
    ),
  );
  const button = node("button", "button primary", "Salva conferma"),
    feedback = node("p", "availability");
  feedback.setAttribute("role", "status");
  feedback.textContent = dungeonView.errors[d.id] || "";
  button.type = "submit";
  form.append(button, feedback);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    delete dungeonView.errors[d.id];
    await mutateShared(
      "/completion",
      {
        dungeon_id: d.id,
        character_id: character.value,
        completed: mode.value === "auto" ? null : mode.value === "true",
      },
      button,
      feedback,
    );
  });
  content.append(form);
  return content;
}
function roleLabel(role) {
  return { tank: "Tank", healer: "Healer", dps: "DPS" }[role] || role;
}
function requestedProposal() {
  const id = new URLSearchParams(location.hash.split("?")[1]).get("proposal");
  return /^[a-f0-9-]{32,36}$/.test(id || "") ? id : null;
}
function beginLogin() {
  if (!shared.url) {
    navigate("account");
    return;
  }
  const target = requestedProposal();
  location.assign(
    shared.url +
      (ACCOUNT_MODE ? "/auth/login" : "/auth/entry") +
      (target ? "?proposal=" + encodeURIComponent(target) : ""),
  );
}
async function persistPersonal(next) {
  state.preferenceError = "";
  if (ACCOUNT_MODE) {
    if (!shared.me) {
      navigate("account");
      return false;
    }
    const generation = accountGeneration;
    try {
      const current = await api("/account/preferences", { ...next, version: shared.me.preferences.version });
      acceptAccount(current, generation);
      state.selection = { ...shared.me.preferences };
      return true;
    } catch (error) {
      state.preferenceError = error.message;
      renderPersonal();
      return false;
    }
  }
  state.selection = next;
  state.storageError = !saveSelection(next);
  return true;
}
async function accountAction(path, body, button) {
  const generation = accountGeneration;
  button.disabled = true;
  $("#account-message").textContent = "Operazione in corso…";
  try {
    await api(path, body);
    if (generation !== accountGeneration) throw sessionChangedError();
    const current = await api("/account/me");
    acceptAccount(current, generation);
    state.selection = { ...shared.me.preferences };
    renderAccount();
    renderPersonal();
    renderHome();
    $("#account-message").textContent = "Operazione completata.";
  } catch (error) {
    $("#account-message").textContent = error.message;
  } finally {
    button.disabled = false;
  }
}
async function logoutAccount(all = false, feedback = "#account-message") {
  const generation = accountGeneration;
  try {
    await api(all ? "/account/logout-all" : "/auth/logout", {});
    if (generation !== accountGeneration) throw sessionChangedError();
    expireAccountSession(true);
    shared.pending.clear();
    $("#account-message").textContent = "";
    navigate("account");
  } catch (error) {
    $(feedback).textContent = error.message;
  }
}
function renderAccount() {
  const target = $("#account-content");
  if (!target) return;
  target.replaceChildren();
  if (location.hash.includes("?login=")) {
    shared.loginOutcome = new URLSearchParams(location.hash.split("?")[1]).get("login");
    const target = requestedProposal();
    history.replaceState(null, "", "#account" + (target ? "?proposal=" + target : ""));
  }
  const messages = {
    denied: "Hai annullato il consenso Battle.net. Puoi riprovare quando vuoi.",
    invalid_state: "Autorizzazione scaduta, non valida o già utilizzata. Avvia un nuovo accesso.",
    invalid_code: "Autorizzazione Battle.net non valida. Riprova.",
    failed: "Battle.net non ha completato la verifica dell’identità. Riprova tra poco.",
    disabled: "Questo account non è abilitato.",
  };
  if (messages[shared.loginOutcome]) target.append(node("p", "availability", messages[shared.loginOutcome]));
  if (shared.loginOutcome?.startsWith("failed_")) {
    const status = shared.loginOutcome.match(/_(\d{3})$/)?.[1];
    const phase = shared.loginOutcome.includes("token_exchange")
      ? "scambio dell’autorizzazione"
      : shared.loginOutcome.includes("userinfo")
        ? "verifica dell’identità"
        : "completamento dell’accesso";
    target.append(
      node(
        "p",
        "availability",
        `Battle.net: ${phase} non riuscito${status ? ` (HTTP ${status})` : ""}. Nessuna proprietà di personaggi è stata attribuita. Riprova con un nuovo accesso.`,
      ),
    );
  }
  if (!ACCOUNT_MODE || !shared.me) {
    target.append(
      empty(
        "Accedi con Battle.net per verificare i tuoi personaggi e sincronizzare il personaggio visualizzato.",
        action("Accedi con Battle.net", beginLogin, true),
      ),
    );
    if (!ACCOUNT_MODE)
      target.append(
        node(
          "p",
          "muted",
          "L’area personale si apre sul dominio personale GuildBase. La bacheca pubblica resta consultabile senza accesso.",
        ),
      );
    return;
  }
  const me = shared.me;
  target.append(
    node("h2", null, me.display_name),
    node("p", null, "Identità Battle.net verificata"),
    node(
      "p",
      "muted",
      `ID Battle.net: ${me.subject} · ${me.organizer ? "Organizzatore" : "Membro"} · accesso valido fino al ${formatDate(me.session_expires_at)}`,
    ),
  );
  const controls = node("div", "actions");
  controls.append(
    action("Esci", () => logoutAccount()),
    action("Esci da tutti i dispositivi", () => logoutAccount(true)),
  );
  target.append(controls);
  const ownership = node("section", "detail-section");
  ownership.append(
    node("h2", null, "Personaggi Forever EU"),
    node(
      "p",
      ["failed", "unavailable", "expired"].includes(me.ownership?.outcome) ? "availability" : "muted",
      me.ownership?.message || "Identità verificata; proprietà dei personaggi non ancora disponibile.",
    ),
    node(
      "p",
      null,
      `${me.character_ids.length} personaggi del roster con proprietà verificata e associazione disponibile.`,
    ),
  );
  if (me.ownership) {
    ownership.append(
      node(
        "small",
        "freshness",
        `Verifica: ${formatDate(me.ownership.observed_at)}${me.ownership.http_status ? ` · HTTP ${me.ownership.http_status}` : ""}`,
      ),
    );
    if (["failed", "unavailable"].includes(me.ownership.outcome))
      ownership.append(node("small", "freshness", me.ownership.endpoint));
  }
  ownership.append(
    action("Aggiorna verifica Battle.net", beginLogin),
    action("Cambia personaggio", () => openEditor(), true),
  );
  target.append(ownership);
  if (me.association_conflicts?.length) {
    const section = node("details", "catalog-notes");
    section.append(
      node("summary", null, "Collega un profilo precedente senza perdere le prenotazioni"),
      node(
        "p",
        "muted",
        "Alcuni personaggi verificati risultano associati a un profilo precedente. Il collegamento richiede il vecchio invito e la verifica Battle.net di tutti i suoi personaggi. Non vengono usati nickname o selezioni del browser per stabilire l’identità.",
      ),
    );
    const form = node("form", "shared-form"),
      input = node("input");
    input.type = "password";
    input.autocomplete = "off";
    input.required = true;
    field(form, "Invito precedente, soltanto per la migrazione", input);
    const button = node("button", "button primary", "Collega profilo precedente");
    button.type = "submit";
    form.append(button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const invite = input.value.trim();
      input.value = "";
      accountAction("/account/link-legacy", { invite }, button);
    });
    section.append(form);
    target.append(section);
  }
  if (me.bootstrap_available) {
    const section = node("details", "catalog-notes");
    section.append(
      node("summary", null, "Conferma iniziale dell’organizzatore"),
      node(
        "p",
        "muted",
        `Questa operazione assegna il ruolo soltanto all’account Battle.net verificato mostrato qui (ID ${me.subject}). L’ordine di accesso non attribuisce alcun privilegio.`,
      ),
    );
    const form = node("form", "shared-form"),
      input = node("input");
    input.type = "password";
    input.autocomplete = "off";
    input.required = true;
    field(form, "Chiave organizzatore precedente, solo per questa conferma iniziale", input);
    const label = node("label", "ownership-confirm"),
      checkbox = node("input");
    checkbox.type = "checkbox";
    checkbox.required = true;
    label.append(
      checkbox,
      document.createTextNode("Ho verificato che questo è il mio account Battle.net da nominare organizzatore."),
    );
    form.append(label);
    const button = node("button", "button primary", "Conferma questo account come organizzatore");
    button.type = "submit";
    form.append(button);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const key = input.value;
      input.value = "";
      accountAction("/account/bootstrap-organizer", { key }, button);
    });
    section.append(form);
    target.append(section);
  }
  if (me.organizer) {
    const section = node("section", "detail-section");
    section.append(node("h2", null, "Accessi degli organizzatori"));
    const output = node("div");
    const load = action("Gestisci ruoli e sessioni", async () => {
      load.disabled = true;
      try {
        const data = await api("/account/admin/accounts");
        output.replaceChildren();
        const form = node("form", "shared-form"),
          select = field(
            form,
            "Account verificato",
            selectOptions(
              data.accounts.map((a) => [
                a.id,
                `${a.display_name} · ID ${a.subject}${a.organizer ? " · Organizzatore" : ""}`,
              ]),
            ),
          ),
          role = field(
            form,
            "Ruolo",
            selectOptions([
              ["member", "Membro"],
              ["organizer", "Organizzatore"],
            ]),
          );
        const button = node("button", "button primary", "Salva ruolo");
        button.type = "submit";
        form.append(button);
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          accountAction("/account/admin/roles", { account_id: select.value, role: role.value }, button);
        });
        const revoke = action("Revoca le sessioni dell’account selezionato", () =>
          accountAction("/account/admin/revoke-sessions", { account_id: select.value }, revoke),
        );
        form.append(revoke);
        output.append(form);
      } catch (error) {
        $("#account-message").textContent = error.message;
      } finally {
        load.disabled = false;
      }
    });
    section.append(load, output);
    target.append(section);
  }
}
const proposalTarget = { id: null, data: null, error: "", loading: false, sequence: 0 };
async function loadProposalTarget(force = false) {
  const id = requestedProposal();
  if (!id || !shared.me || !ACCOUNT_MODE) {
    renderProposalTarget();
    return;
  }
  if (!force && proposalTarget.id === id && (proposalTarget.loading || proposalTarget.data)) return;
  const sequence = ++proposalTarget.sequence;
  proposalTarget.id = id;
  proposalTarget.loading = true;
  proposalTarget.error = "";
  proposalTarget.data = null;
  renderProposalTarget();
  try {
    const data = await api("/proposals/" + id);
    if (sequence !== proposalTarget.sequence || requestedProposal() !== id) return;
    proposalTarget.data = data;
  } catch (error) {
    if (sequence === proposalTarget.sequence) proposalTarget.error = error.message;
  } finally {
    if (sequence === proposalTarget.sequence) {
      proposalTarget.loading = false;
      renderProposalTarget();
    }
  }
}
function renderProposalTarget() {
  const target = $("#proposal-destination"),
    id = requestedProposal();
  target.replaceChildren();
  if (!id) return;
  const box = node("section", "participant-box");
  box.append(node("h2", null, "Proposta condivisa"));
  const back = action("Torna a Quando?", () => navigate("calendar"));
  if (!shared.me || !ACCOUNT_MODE)
    box.append(
      node(
        "p",
        null,
        "Accedi con Battle.net per aprire questa proposta. Nessun posto viene prenotato aprendo il link.",
      ),
      action("Accedi con Battle.net", beginLogin, true),
    );
  else if (proposalTarget.loading || proposalTarget.id !== id)
    box.append(node("p", "muted", "Caricamento della proposta..."));
  else if (proposalTarget.error) box.append(node("p", "availability", proposalTarget.error));
  else if (proposalTarget.data) {
    const data = proposalTarget.data;
    if (
      data.status === "active" &&
      (data.proposal.expires_at
        ? Date.parse(data.proposal.expires_at)
        : Date.parse(data.proposal.starts_at) + 3600000) > sharedNow().getTime()
    )
      box.append(groupCard(data.proposal, data.proposal));
    else
      box.append(
        node(
          "p",
          "availability",
          data.status === "cancelled" ? "Questa proposta è stata annullata." : "Questa proposta è scaduta.",
        ),
      );
  }
  box.append(back);
  target.append(box);
}
const calendarExpansion = new Map();
let calendarLinkedProposal = null;
function renderCalendar() {
  renderProposalTarget();
  sharedStatus();
  const list = $("#agenda-list"),
    past = $("#past-groups");
  list.replaceChildren();
  past.replaceChildren();
  if (!shared.snapshot) {
    list.append(empty(shared.error || "Caricamento agenda condivisa…"));
    return;
  }
  if (shared.error)
    list.append(
      node("p", "availability", "Mostriamo l’ultima agenda ricevuta. Aggiorna prima di confermare la disponibilità."),
    );
  const now = sharedNow().getTime();
  if (shared.snapshot.days) {
    const linkedId = requestedProposal(),
      linked = shared.snapshot.groups.find((g) => g.proposal_id === linkedId) || proposalTarget.data?.proposal;
    if (linkedId && linked && calendarLinkedProposal !== linkedId) {
      calendarExpansion.set(linked.departure_day || linked.slot.slice(0, 10), true);
      calendarLinkedProposal = linkedId;
    }
    if (!linkedId) calendarLinkedProposal = null;
    for (const [index, day] of shared.snapshot.days.entries()) {
      const groups = shared.snapshot.groups.filter(
        (g) =>
          !g.cancelled &&
          (g.departure_day || g.slot.slice(0, 10)) === day.date &&
          Date.parse(g.expires_at || new Date(Date.parse(g.starts_at) + 3600000).toISOString()) > now,
      );
      const section = node("details", "calendar-day"),
        summary = node("summary");
      section.dataset.day = day.date;
      const date = new Intl.DateTimeFormat("it-IT", {
        timeZone: "Europe/Rome",
        weekday: "short",
        day: "numeric",
        month: "short",
      }).format(new Date(day.starts_at));
      summary.textContent = `${date.charAt(0).toUpperCase() + date.slice(1)} · ${groups.length} ${groups.length === 1 ? "gruppo" : "gruppi"} su 3`;
      section.open = calendarExpansion.has(day.date) ? calendarExpansion.get(day.date) : index === 0;
      section.addEventListener("toggle", () => {
        if (section.isConnected) calendarExpansion.set(day.date, section.open);
      });
      section.append(summary);
      const body = node("div", "calendar-day-body");
      for (const group of groups) body.append(groupCard(group, group));
      if (groups.length < 3) body.append(action("Proponi dungeon", () => groupDialog(day, null), true));
      else body.append(node("p", "muted", "Tre gruppi già proposti. Annullarne uno libera spazio."));
      section.append(body);
      list.append(section);
    }
    for (const g of shared.snapshot.groups.filter(
      (g) =>
        g.cancelled || Date.parse(g.expires_at || new Date(Date.parse(g.starts_at) + 3600000).toISOString()) <= now,
    ))
      past.append(groupCard(g, g, true));
    if (!past.children.length) past.append(empty("Nessun gruppo passato conservato."));
    return;
  }
  for (const slot of visibleCalendarSlots(shared.snapshot.slots, new Date(now))) {
    const group = shared.snapshot.groups.find((g) => g.slot === slot.slot && !g.cancelled);
    list.append(groupCard(slot, group));
  }
  for (const group of shared.snapshot.groups.filter((g) => Date.parse(g.starts_at) + 3600000 <= now))
    past.append(groupCard(group, group, true));
  if (!past.children.length) past.append(empty("Nessun gruppo passato conservato."));
}
function groupCard(slot, group, readonly = false) {
  const card = node("article", "group-card");
  card.dataset.slot = slot.slot;
  card.append(node("h2", null, group?.departure_day ? group.departure_day : formatDate(slot.starts_at)));
  if (group?.departure_day)
    card.append(
      node("p", "muted", group.suggested_time ? "Orario indicativo " + group.suggested_time : "Orario da concordare"),
    );
  if (group?.enrollment_closed) card.append(node("p", "availability", "Iscrizioni chiuse dal proponente"));
  if (group) {
    card.append(node("h3", null, dungeonById(group.dungeon_id)?.name || group.dungeon_id));
    const dungeon = dungeonById(group.dungeon_id);
    if (dungeon)
      card.append(
        action("Quest da preparare", () => {
          const box = sharedDialog("Quest da preparare");
          box.append(questGuide(dungeon, { preparation: true }));
        }),
      );
    if (group.cancelled) card.append(node("p", "availability", "Proposta annullata"));
    const people = node("ul", "party-list");
    for (const role of ["tank", "healer", "dps"]) {
      const booked = group.participants.filter((p) => p.role === role),
        capacity = role === "dps" ? 3 : 1;
      const row = node("li");
      row.append(node("strong", null, `${roleLabel(role)} · ${capacity - booked.length} posti liberi su ${capacity}`));
      for (const p of booked)
        row.append(
          node(
            "span",
            p.confirmed_revision !== group.revision ? "availability" : null,
            `${p.nickname} · ${characterName(p.character_id)}${p.confirmed_revision !== group.revision ? " · Dungeon cambiato: da riconfermare" : ""}`,
          ),
        );
      people.append(row);
    }
    card.append(people);
    if (!readonly) {
      card.append(action("Apri gruppo", () => groupDialog(slot, group)));
      if (shared.me?.id === group.creator_id)
        card.append(action("Modifica proposta", () => proposalEditor(slot, group)));
      if (group.participants.some((p) => p.participant_id === shared.me?.id))
        card.append(action("Modifica prenotazione", () => bookingEditor(slot, group)));
    }
  } else if (Date.parse(slot.starts_at) <= sharedNow().getTime()) {
    card.append(node("p", "muted", "Partenza passata: nuove proposte non disponibili."));
  } else {
    card.append(
      node("p", "muted", "Orario disponibile · 1 Tank, 1 Healer, 3 DPS"),
      action("Proponi dungeon", () => groupDialog(slot, null), true),
    );
  }
  return card;
}
function currentGroup(group) {
  return (
    shared.snapshot?.groups.find(
      (g) => g.slot === group.slot && (!group.proposal_id || g.proposal_id === group.proposal_id),
    ) || group
  );
}
function groupAddress(group) {
  return group.proposal_id ? { proposal_id: group.proposal_id } : { slot: group.slot };
}
function savedGroupHeader(content, group) {
  content.append(
    node("h3", null, dungeonById(group.dungeon_id)?.name || group.dungeon_id),
    node(
      "p",
      "saved-proposal",
      group.departure_day
        ? `${group.departure_day} · ${group.suggested_time ? "Orario indicativo " + group.suggested_time : "Orario da concordare"}`
        : formatDate(group.starts_at),
    ),
  );
}
function editorForm(content, group, build, payload, path, submitLabel = "Salva") {
  const form = node("form", "shared-form calendar-editor"),
    fields = node("fieldset"),
    message = node("p", "availability");
  message.setAttribute("role", "status");
  message.setAttribute("aria-live", "polite");
  const values = build(fields),
    save = node("button", "button primary", submitLabel),
    cancel = action("Annulla modifiche", () => (group ? groupDialog(group, group) : $("#shared-dialog").close()));
  save.type = "submit";
  const actions = node("div", "actions");
  actions.append(save, cancel);
  fields.append(actions);
  form.append(fields, message);
  content.append(form);
  let saving = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    if (shared.busy) {
      message.textContent = "Attendi il completamento dell’operazione in corso, poi riprova.";
      return;
    }
    const body = payload(values);
    if (!body) return;
    saving = true;
    fields.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      await mutateShared(path, body, save, message);
    } finally {
      saving = false;
      fields.disabled = false;
      form.setAttribute("aria-busy", "false");
    }
  });
  return form;
}
function proposalEditor(slot, group = null) {
  if (!shared.me) {
    connectDialog();
    return;
  }
  if (group) {
    group = currentGroup(group);
    if (group.creator_id !== shared.me.id) return;
  }
  const content = sharedDialog(group ? "Modifica proposta" : "Proponi un gruppo");
  if (group) savedGroupHeader(content, group);
  content.append(
    node(
      "p",
      "muted",
      group
        ? "Cambiare dungeon richiede la riconferma dei posti. Cambiare solo l'orario non modifica la conferma."
        : "Scegli dungeon e orario indicativo. Prenotare un posto è facoltativo.",
    ),
  );
  editorForm(
    content,
    group,
    (fields) => {
      const dungeon = field(
        fields,
        "Dungeon da cinque giocatori",
        selectOptions(shared.catalog.dungeons.filter((d) => d.party_size === 5).map((d) => [d.id, d.name])),
      );
      if (group) dungeon.value = group.dungeon_id;
      let time = null;
      if (slot.date || group?.departure_day) {
        const input = node("input");
        input.type = "time";
        input.value = group?.suggested_time || "";
        time = field(fields, "Orario indicativo (facoltativo)", input);
      }
      let character = null,
        role = null;
      if (!group) {
        character = field(
          fields,
          "Personaggio per il posto",
          selectOptions(
            state.data.members
              .filter((m) => shared.me.character_ids.includes(String(m.id)))
              .map((m) => [String(m.id), m.name]),
            "Non prenotare un posto",
          ),
        );
        role = field(
          fields,
          "Ruolo",
          selectOptions([
            ["tank", "Tank"],
            ["healer", "Healer"],
            ["dps", "DPS"],
          ]),
        );
      }
      return { dungeon, time, character, role };
    },
    (v) =>
      group
        ? {
            ...groupAddress(group),
            revision: group.revision,
            dungeon_id: v.dungeon.value,
            ...(group.departure_day
              ? { suggested_time: v.time.value || null, expected_time: group.suggested_time || null }
              : {}),
          }
        : {
            ...(slot.date ? { date: slot.date, suggested_time: v.time?.value || null } : { slot: slot.slot }),
            dungeon_id: v.dungeon.value,
            ...(v.character.value ? { character_id: v.character.value, role: v.role.value } : {}),
          },
    group ? "/edit-proposal" : "/propose",
    group ? "Salva" : "Pubblica proposta",
  );
}
function bookingEditor(slot, group) {
  if (!shared.me) {
    connectDialog();
    return;
  }
  group = currentGroup(group);
  const mine = group.participants.find((p) => p.participant_id === shared.me.id),
    content = sharedDialog(mine ? "Modifica prenotazione" : "Prenota un posto");
  savedGroupHeader(content, group);
  if (mine?.confirmed_revision !== undefined && mine.confirmed_revision !== group.revision)
    content.append(node("p", "availability", "Dungeon cambiato: salva per riconfermare il tuo posto."));
  const members = state.data.members.filter((m) => shared.me.character_ids.includes(String(m.id)));
  if (!members.length) {
    content.append(node("p", "availability", "Scegli un personaggio verificato del roster prima di prenotare."));
    return;
  }
  editorForm(
    content,
    group,
    (fields) => {
      const character = field(
          fields,
          "Personaggio per il posto",
          selectOptions(members.map((m) => [String(m.id), m.name])),
        ),
        role = field(
          fields,
          "Ruolo",
          selectOptions([
            ["tank", "Tank"],
            ["healer", "Healer"],
            ["dps", "DPS"],
          ]),
        );
      character.value = mine?.character_id || String(personalMain(state.data, state.selection)?.id || members[0].id);
      if (!character.value) character.value = String(members[0].id);
      role.value = mine?.role || "tank";
      return { character, role };
    },
    (v) => ({ ...groupAddress(group), revision: group.revision, character_id: v.character.value, role: v.role.value }),
    "/reserve",
    mine ? "Salva" : "Prenota posto",
  );
}
function groupDialog(slot, group) {
  if (!shared.me) {
    connectDialog();
    return;
  }
  if (!group) {
    proposalEditor(slot);
    return;
  }
  group = currentGroup(group);
  const content = sharedDialog("Gruppo salvato"),
    mine = group.participants.find((p) => p.participant_id === shared.me.id),
    creator = group.creator_id === shared.me.id;
  savedGroupHeader(content, group);
  if (shared.error) content.append(node("p", "availability", shared.error));
  const people = node("ul", "party-list");
  for (const person of group.participants) {
    const row = node("li"),
      member = state.data.members.find((m) => String(m.id) === person.character_id);
    if (member) row.append(characterIcon(member));
    row.append(node("strong", null, `${characterName(person.character_id)} · ${roleLabel(person.role)}`));
    if (person.confirmed_revision !== group.revision)
      row.append(node("span", "availability", "Dungeon cambiato: da riconfermare"));
    people.append(row);
  }
  content.append(people);
  if (!group.participants.length) content.append(node("p", "muted", "Nessun posto prenotato."));
  const edits = node("div", "calendar-edit-actions");
  if (creator) edits.append(action("Modifica proposta", () => proposalEditor(group, group)));
  if (mine) edits.append(action("Modifica prenotazione", () => bookingEditor(group, group)));
  content.append(edits);
  if (!mine && !group.enrollment_closed)
    content.append(action("Prenota posto", () => bookingEditor(group, group), true));
  if (creator && group.departure_day) {
    const enrollment = action(group.enrollment_closed ? "Riapri iscrizioni" : "Chiudi iscrizioni", () =>
      mutateShared(
        "/enrollment",
        { ...groupAddress(group), revision: group.revision, closed: !group.enrollment_closed },
        enrollment,
      ),
    );
    content.append(enrollment);
  }
  if (mine) {
    const leave = action("Lascia il gruppo", () => mutateShared("/leave", groupAddress(group), leave));
    content.append(leave);
  }
  if (creator) {
    const cancel = action("Annulla proposta", () => {
      const box = sharedDialog("Annullare la proposta?");
      box.append(node("p", null, "Tutti i posti di questo gruppo saranno liberati."));
      const confirm = action(
        "Conferma annullamento",
        () => mutateShared("/cancel", { ...groupAddress(group), revision: group.revision }, confirm),
        true,
      );
      box.append(confirm);
    });
    content.append(cancel);
  }
}
// Only public, non-account-specific JSON enters this in-flight map. HTTP
// revalidation supplies freshness; resolved bodies are not persisted here.
const loadedProfessionReferences = new Set(),
  loadedDungeonReferences = new Set();
function loadProfessionReference(pid) {
  const descriptor = shared.catalog?.reference?.professions?.[pid];
  if (!descriptor || loadedProfessionReferences.has(descriptor.path)) return Promise.resolve();
  return publicJSON(DATA_ROOT + descriptor.path, { reference: true }).then((data) => {
    if (data.profession_id !== pid) throw Error("Riferimento incompatibile");
    Object.assign(
      MagazGuides.npcs,
      Object.fromEntries(
        Object.entries(data.npcs || {}).map(([id, value]) => [id, { ...value, ...MagazGuides.npcs[id] }]),
      ),
    );
    installReferenceItems(data.items);
    MagazGrowth.install(data);
    loadedProfessionReferences.add(descriptor.path);
  });
}
function enrichStaticGuide(guide, entities = {}) {
  for (const boss of guide.bosses || []) {
    const id = boss.npc_id || Number(/\/npcs\/(\d+)/.exec(boss.npc_url || boss.url || "")?.[1]),
      facts = entities.bosses?.[id];
    if (!facts) continue;
    if (!boss.name || /^NPC #/.test(boss.name)) boss.name = facts.name || "Boss non identificato";
    if (!boss.npc_url && facts.npc_url) boss.npc_url = facts.npc_url;
  }
  for (const quest of guide.quests || []) {
    const first =
        Number(
          /\/quests\/(?:series\/)?(\d+)/.exec(quest.first_quest_url || quest.series_url || quest.url || "")?.[1],
        ) ||
        quest.preparation_chain?.[0]?.id ||
        (quest.quest_ids?.length === 1 ? quest.quest_ids[0] : null),
      facts = entities.quests?.[first];
    if (!facts) continue;
    if (!quest.name || /^(Quest|Catena di quest) #/.test(quest.name))
      quest.name = facts.name || "Quest non identificata";
    if (!quest.url && !quest.first_quest_url && facts.url) quest.url = facts.url;
    if (!quest.pickup && facts.pickup) quest.pickup = facts.pickup;
    for (const field of ["pickup_options", "pickup_objects", "pickup_items"])
      if (!quest[field]?.length && facts[field]?.length) quest[field] = facts[field];
    if (quest.quest_ids?.length > 1)
      quest.chain_steps = quest.quest_ids.map((id) => entities.quests?.[id]).filter(Boolean);
    if (quest.quest_ids?.length === 1) {
      if (!quest.turnin && facts.turnin) quest.turnin = facts.turnin;
      for (const field of ["pickup_options", "turnin_options", "pickup_objects", "pickup_items"])
        if (!quest[field]?.length && facts[field]?.length) quest[field] = facts[field];
    }
  }
}
function loadDungeonReference(id) {
  const descriptor = shared.catalog?.reference?.dungeons?.[id];
  if (!descriptor || loadedDungeonReferences.has(descriptor.path)) return Promise.resolve();
  return publicJSON(DATA_ROOT + descriptor.path, { reference: true }).then((data) => {
    if (data.id !== id) throw Error("Riferimento incompatibile");
    const old = MagazGuides.links[id] || {},
      covered = new Set((old.quests || []).flatMap((q) => q.quest_ids || []));
    const curated = (data.quest_groups || []).filter((g) => !g.quest_ids.some((id) => covered.has(id))),
      assigned = new Set(curated.flatMap((g) => g.quest_ids));
    const quests = (data.quests || []).filter((q) => !covered.has(q.id) && !assigned.has(q.id));
    // Connected prerequisites of the same faction appear once as a chain.
    const groups = [];
    for (const q of quests) {
      const connected = groups.filter(
        (g) =>
          data.archive_version !== 1 &&
          g[0].faction === q.faction &&
          g.some((x) => q.prerequisite_ids.includes(x.id) || x.prerequisite_ids.includes(q.id)),
      );
      if (!connected.length) groups.push([q]);
      else {
        connected[0].push(q);
        for (const other of connected.slice(1)) {
          connected[0].push(...other);
          groups.splice(groups.indexOf(other), 1);
        }
      }
    }
    const imported = groups.map((group) => {
      const ids = new Set(group.map((q) => q.id)),
        first = group.find((q) => !q.prerequisite_ids.some((id) => ids.has(id))) || group[0];
      return { ...first, quest_ids: [...ids], name: group.length > 1 ? "Catena di quest #" + first.id : first.name };
    });
    const bosses = [...(old.bosses || [])];
    for (const boss of data.bosses || [])
      if (
        !bosses.some(
          (b) => b.npc_id === boss.npc_id || (b.npc_url || b.url || "").includes("/npcs/" + boss.npc_id + "/"),
        )
      )
        bosses.push(boss);
    MagazGuides.links[id] = {
      ...old,
      bosses,
      detail_quests: (data.detail_quest_ids || [])
        .map((id) => data.quests.find((q) => q.id === id))
        .filter(Boolean)
        .map((q) => ({ ...q, is_chain: (data.detail_chain_ids || []).includes(q.id) })),
      quests: [...(old.quests || []), ...curated, ...imported],
      drops: data.drops || old.drops || [],
      coverage_note_it: data.coverage_note_it || old.coverage_note_it,
      partial: true,
      shared_instance_scope: data.shared_instance_scope,
      status: data.status,
    };
    Object.assign(
      MagazGuides.npcs,
      Object.fromEntries(
        Object.entries(data.npcs || {}).map(([key, value]) => [key, { ...value, ...MagazGuides.npcs[key] }]),
      ),
    );
    enrichStaticGuide(MagazGuides.links[id], data.entities);
    loadedDungeonReferences.add(descriptor.path);
  });
}
const publicRequests = new Map();
function publicJSON(url, { reference = false } = {}) {
  if (!publicRequests.has(url)) {
    const request = fetch(url, {
      cache: reference ? "default" : "no-cache",
      credentials: "omit",
      signal: AbortSignal.timeout(20000),
    })
      .then((response) => {
        if (!response.ok) throw Error("Dati pubblici non disponibili");
        return response.json();
      })
      .catch((error) => {
        publicRequests.delete(url);
        throw error;
      })
      .finally(() => {
        if (!reference) publicRequests.delete(url);
      });
    publicRequests.set(url, request);
  }
  return publicRequests.get(url);
}
async function startShared(loading) {
  try {
    const [catalog, config] = await (loading ||
      Promise.all([publicJSON(referenceURL(), { reference: true }), publicJSON("service.json")]));
    if (catalog.version !== 1 || !Array.isArray(catalog.dungeons)) throw Error();
    shared.catalog = catalog;
    shared.authMode = ACCOUNT_MODE ? "battlenet" : config.auth_mode || "legacy";
    if (config.api_url) {
      const url = new URL(config.api_url);
      if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname)) throw Error();
      shared.url = url.href.replace(/\/$/, "");
    }
  } catch (_) {
    shared.error = "Catalogo o servizio condiviso non disponibile. Ricarica la pagina.";
  }
  if (ACCOUNT_MODE) {
    const generation = accountGeneration;
    try {
      const current = await api("/account/session");
      acceptAccount(current.authenticated ? current : null, generation);
      if (shared.me) state.selection = { ...shared.me.preferences };
    } catch (_) {
      if (generation === accountGeneration) acceptAccount(null, generation);
    }
    saveInvite(null);
  }
  if (ACCOUNT_MODE) {
    $("#onboarding p").textContent = "Scegli i tuoi personaggi verificati: li ritroverai sui tuoi dispositivi.";
  } else if (shared.authMode === "legacy") {
    try {
      const credential = sessionStorage.getItem(INVITE_KEY);
      if (credential) {
        shared.me = await api("/me", null, credential);
        shared.credential = credential;
      }
    } catch (_) {
      saveInvite(null);
    }
  }
  renderHeader();
  renderHome();
  renderPersonal();
  renderDungeons();
  renderCalendar();
  renderAccount();
  if (state.route === "professions" && state.professionPage === "growth") renderGrowth();
  await refreshAgenda();
  if (state.route === "auction") openAuction();
}
let lastRenderedRouteHash = null;
function route(event) {
  // Rapid anchor navigation can queue several events for the same final URL.
  // Do not replace an already visible form after the member has started editing it.
  if (event?.type === "hashchange" && location.hash === lastRenderedRouteHash) return;
  lastRenderedRouteHash = location.hash;
  dismissCraftableTooltips();
  const hashParts = location.hash.slice(1).split("?")[0].split("/"),
    requested = hashParts[0],
    known = ["home", "characters", "news", "guild", "professions", "dungeons", "calendar", "auction", "account"];
  const view = known.includes(requested) ? requested : "home";
  state.route = view;
  if (view !== "calendar") calendarLinkedProposal = null;
  state.professionPage =
    view === "professions" && ["craftables", "growth"].includes(hashParts[1]) ? hashParts[1] : "rankings";
  for (const id of known) $("#view-" + id).hidden = id !== view;
  if (view === "professions") {
    const craftables = state.professionPage === "craftables";
    $("#profession-rankings-page").hidden = state.professionPage !== "rankings";
    $("#growth-page").hidden = state.professionPage !== "growth";
    if (state.professionPage === "growth") renderGrowth();
    $("#craftables-page").hidden = !craftables;
    for (const link of document.querySelectorAll("[data-profession-page]"))
      if (link.dataset.professionPage === state.professionPage) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
  }
  for (const link of document.querySelectorAll("[data-route]")) {
    if (link.dataset.route === view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (view === "home" && state.data) renderHome();
  if (view === "characters" && state.data) renderPersonal();
  if (view === "guild" && state.data) renderGuild();
  if (view === "news" && state.data) {
    resetNewsFilters();
    renderNews();
  }
  if (view === "dungeons" && state.data) renderDungeons();
  if (view === "calendar" && requestedProposal() && matchMedia("(max-width:700px)").matches) setSidebar(false);
  if (view === "calendar" && state.data) {
    renderCalendar();
    if (requestedProposal()) loadProposalTarget();
  }
  if (view === "account" && state.data) renderAccount();
  if (view === "auction" && state.data) openAuction();
  if (view === "professions" && state.data) renderProfessions();
  document.title = `${view === "professions" && state.professionPage === "craftables" ? "Oggetti craftabili · " : ""}${ROUTE_LABELS[view]} · Il Magazzino`;
  $("#view-" + view).append($("#source-status"));
  renderHeader();
  $("#current-view-label").textContent = ROUTE_LABELS[view];
  $("#sidebar-toggle").setAttribute(
    "aria-label",
    `${$("#main-navigation").hidden ? "Apri" : "Chiudi"} La tua gilda \u00b7 ${ROUTE_LABELS[view]}`,
  );
  if (inputModality === "keyboard") {
    $("#content").tabIndex = -1;
    $("#content").focus({ preventScroll: true });
  } else {
    $("#content").removeAttribute("tabindex");
    if (document.activeElement === $("#content")) $("#content").blur();
  }
  window.scrollTo(0, 0);
}
function navigate(view) {
  if (location.hash !== `#${view}`) history.pushState(null, "", `#${view}`);
  route();
}
async function start() {
  const sharedLoad = Promise.all([publicJSON(referenceURL(), { reference: true }), publicJSON("service.json")]);
  sharedLoad.catch(() => {});
  const mappingLoad = publicJSON(DATA_ROOT + "data/players.json");
  mappingLoad.catch(() => {});
  try {
    const data = await publicJSON(DATA_ROOT + SNAPSHOT_PATH);
    if (!Array.isArray(data.members) || !Array.isArray(data.events)) throw Error("Formato dati non disponibile");
    state.data = data;
    state.selection = readSelection();
    renderHome();
    renderPersonal();
    startShared(sharedLoad);
    try {
      const mapping = await mappingLoad;
      if (
        mapping.version !== 1 ||
        !Array.isArray(mapping.players) ||
        mapping.players.some((p) => typeof p.nickname !== "string" || !Array.isArray(p.character_ids))
      )
        throw Error();
      state.mapping = mapping;
    } catch (_) {
      state.mappingError = true;
    }
    state.selection = readSelection();
    const status = $("#source-status");
    status.dataset.status = data.scan?.status || "error";
    status.textContent =
      data.scan?.status === "ok"
        ? "Roster aggiornato. Tutti i dati disponibili sono stati verificati."
        : data.scan?.status === "partial"
          ? "Roster aggiornato · alcuni dettagli non sono disponibili. Gli ultimi valori validi sono conservati."
          : data.scan?.message || "Mostriamo gli ultimi dati disponibili.";
    renderHome();
    renderPersonal();
    renderGuild();
    renderProfessions();
    renderNews();
    route();
  } catch (_) {
    $("#source-status").dataset.status = "error";
    $("#source-status").textContent = "Impossibile caricare i dati. Ricarica la pagina tra poco.";
  }
}
if (typeof document !== "undefined") {
  $(".skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    inputModality = "keyboard";
    $("#content").tabIndex = -1;
    $("#content").focus({ preventScroll: true });
    $("#content").scrollIntoView({ block: "start" });
  });
  document.addEventListener(
    "pointerdown",
    (event) => {
      inputModality = "pointer";
      $("#content").removeAttribute("tabindex");
      if (document.activeElement === $("#content")) $("#content").blur();
      if (event.pointerType === "touch") lastTouchAt = Date.now();
      if (!event.target.closest(".character-peek")) dismissPeeks();
      if (
        matchMedia("(max-width:700px)").matches &&
        !$("#main-navigation").hidden &&
        !event.target.closest("#main-navigation,#sidebar-toggle")
      )
        setSidebar(false);
    },
    { capture: true },
  );
  document.addEventListener(
    "keydown",
    (event) => {
      if (["Tab", "Enter", " ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key))
        inputModality = "keyboard";
      if (event.key === "Escape") {
        dismissPeeks();
        if (matchMedia("(max-width:700px)").matches && !$("#main-navigation").hidden)
          setSidebar(false, { restoreFocus: true });
      }
    },
    { capture: true },
  );
  function headerGeometry() {
    document.documentElement.style.setProperty(
      "--header-height",
      $(".site-header").getBoundingClientRect().height + "px",
    );
    document.documentElement.style.setProperty(
      "--usable-height",
      (window.visualViewport?.height || innerHeight) + "px",
    );
  }
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(headerGeometry).observe($(".site-header"));
  window.addEventListener("resize", headerGeometry);
  window.visualViewport?.addEventListener("resize", headerGeometry);
  headerGeometry();
  matchMedia("(max-width:700px)").addEventListener("change", (event) => setSidebar(!event.matches));
  $("#bnet-entry").addEventListener("click", (event) => {
    event.preventDefault();
    if (ACCOUNT_MODE && shared.me) {
      $("#account-dropdown").hidden = !$("#account-dropdown").hidden;
      renderHeader();
    } else beginLogin();
  });
  $("#header-logout").addEventListener("click", () => logoutAccount(false, "#header-account-message"));
  document.addEventListener("click", (event) => {
    if (!isAccountMenuClick(event)) {
      $("#account-dropdown").hidden = true;
      renderHeader();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#account-dropdown").hidden) {
      $("#account-dropdown").hidden = true;
      renderHeader();
      $("#bnet-entry").focus();
    }
  });
  let sidebarOpen = !matchMedia("(max-width:700px)").matches;
  try {
    const saved = localStorage.getItem("magaz.sidebar");
    if (saved !== null) sidebarOpen = saved === "open";
  } catch (_) {}
  setSidebar(sidebarOpen);
  $("#sidebar-toggle").addEventListener("click", () => {
    sidebarOpen = $("#main-navigation").hidden;
    setSidebar(sidebarOpen, {
      focusMenu: inputModality === "keyboard",
      restoreFocus: !sidebarOpen && inputModality === "keyboard",
    });
    try {
      localStorage.setItem("magaz.sidebar", sidebarOpen ? "open" : "closed");
    } catch (_) {}
  });
  $("#refresh-agenda").addEventListener("click", refreshAgenda);
  $("#dungeon-completion").addEventListener("change", (event) => {
    dungeonView.completion = event.target.value;
    dungeonView.notice = "";
    renderDungeons();
  });
  $("#dungeon-range").addEventListener("change", (event) => {
    dungeonView.range = event.target.value;
    dungeonView.notice = "";
    renderDungeons();
  });
  $("#dungeon-reset").addEventListener("click", showAllDungeons);
  $("#news-search").addEventListener("input", () => {
    if (state.data) renderNews();
  });
  for (const id of ["news-levels", "news-professions"])
    $("#" + id).addEventListener("change", () => {
      if (state.data) renderNews();
    });
  $("#craftable-search").addEventListener("input", () => {
    if (state.data) renderCraftables(guildDisplayData());
  });
  document.addEventListener("pointerdown", (event) => {
    if (!event.target.closest(".craftable-tooltip-wrap")) dismissCraftableTooltips();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismissCraftableTooltips();
  });
  window.addEventListener("resize", dismissCraftableTooltips);
  window.addEventListener(
    "scroll",
    (event) => {
      if (!event.target.closest?.(".craftable-tooltip")) dismissCraftableTooltips();
    },
    true,
  );
  $("#craftable-profession").addEventListener("change", () => {
    if (state.data) renderCraftables(guildDisplayData());
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.data) {
      refreshAgenda();
    }
  });
  window.addEventListener("hashchange", route);
  window.addEventListener("popstate", route);
  for (const link of document.querySelectorAll("[data-route],.brand a"))
    link.addEventListener("click", (event) => {
      event.preventDefault();
      if (matchMedia("(max-width:700px)").matches) setSidebar(false);
      navigate(link.dataset.route || "home");
    });
  $("#edit-selection").addEventListener("click", () => {
    if (state.data) openEditor();
  });
  $("#cancel-selection").addEventListener("click", () => {
    state.editorOpen = false;
    renderPersonal();
    $("#edit-selection").focus();
  });
  $("#main-choice").addEventListener("change", () => {
    state.draftMainTouched = true;
  });
  $("#selection-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const ids = [...document.querySelectorAll("#selection-options input:checked")].map((input) => input.value);
    const next = {
      ids: [...new Set([...state.selection.ids, ...ids])],
      mainId: $("#main-choice").value || null,
      dismissed: true,
    };
    const button = event.submitter;
    button.disabled = true;
    try {
      if (!(await persistPersonal(next))) return;
      state.editorOpen = false;
      renderPersonal();
      renderHome();
      renderDungeons();
      renderGuild();
      renderProfessions();
      renderCalendar();
      $("#edit-selection").focus();
    } finally {
      button.disabled = false;
    }
  });
  $("#dismiss-onboarding").addEventListener("click", async () => {
    if (!state.selection) return;
    if (!(await persistPersonal({ ...state.selection, dismissed: true }))) return;
    renderHome();
    renderPersonal();
  });
  $("#onboarding a").addEventListener("click", (event) => {
    event.preventDefault();
    if (state.data) openEditor();
  });
  setInterval(() => {
    if (state.data) {
      renderHome();
      if (state.route === "news") renderNews();
    }
  }, 60000);
  start();
}
const OUTLINE_ICONS = {
  home: '<path d="m3 10 9-7 9 7v11h-7v-7h-4v7H3z"/>',
  characters: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3"/>',
  news: '<path d="M4 5h16M4 12h16M4 19h10"/>',
  guild: '<circle cx="9" cy="7" r="3"/><path d="M2 21v-3a7 7 0 0 1 14 0v3M16 4a3 3 0 0 1 0 6m3 4a7 7 0 0 1 3 6"/>',
  professions: '<path d="m5 3 16 16-2 2L3 5zm10 0 6 6M3 21l8-8M17 5l-4 4"/>',
  dungeons: '<path d="M4 21V5h4V2h8v3h4v16h-5v-6a3 3 0 0 0-6 0v6z"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6m10-6v6M3 11h18"/>',
  auction: '<path d="M3 8h18v13H3zM2 8l3-5h14l3 5M8 12h8"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2"/>',
  moon: '<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z"/>',
};
function outlineIcon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = OUTLINE_ICONS[name] || OUTLINE_ICONS.home;
  return svg;
}
if (typeof document !== "undefined") {
  for (const a of document.querySelectorAll(".navigation [data-route]"))
    a.querySelector("span").replaceChildren(outlineIcon(a.dataset.route));
  $("#project-info").addEventListener("click", projectDisclosure);
  $("#project-dialog").addEventListener("close", () => $("#project-info").focus());
}
if (typeof document !== "undefined") {
  const button = document.querySelector("#theme-toggle"),
    media = matchMedia("(prefers-color-scheme: dark)");
  let override = null;
  try {
    const saved = localStorage.getItem("magaz.theme");
    if (["light", "dark"].includes(saved)) override = saved;
  } catch (_) {}
  function theme() {
    const dark = (override || (media.matches ? "dark" : "light")) === "dark";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    button.replaceChildren(outlineIcon(dark ? "sun" : "moon"));
    button.setAttribute("aria-label", dark ? "Attiva tema chiaro" : "Attiva tema scuro");
    button.setAttribute("aria-pressed", String(dark));
    document.querySelector("meta[name=theme-color]").content = dark ? "#090b09" : "#f6f1e5";
  }
  button.addEventListener("click", () => {
    override = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("magaz.theme", override);
    } catch (_) {}
    theme();
  });
  media.addEventListener("change", theme);
  theme();
}
if (typeof module !== "undefined")
  module.exports = {
    publicJSON,
    ENGLISH_PROFESSIONS,
    romeDay,
    romeTime,
    fiveDayEvents,
    preparationQuests,
    compactDate,
    todayChanges,
    readSelection,
    saveSelection,
    personalMembers,
    personalMain,
    professionGroups,
    filterCraftables,
    craftableTooltipStats,
    playerGroups,
    gainEvents,
    recommendedDungeons,
    displayedData,
    formatCopper,
    requestWithinDeadline,
    retainedAuctionQuotes,
    copperParts,
    filterGuildEvents,
    latestProfessionObservation,
    professionObservationStatus,
    reliableXP,
    rankGrowthAlternatives,
    growthCostPerPoint,
    growthStartingScore,
    growthRelevantIds,
    latestRosterObservation,
    routeCost,
    profileObservation,
    armoryDestination,
    wikiDestination,
    priceSeries,
    priceAxis,
    historyReferenceTicks,
    historyPointTime,
    auctionGroupFreshness,
    auctionResultCount,
    verifiedRange,
    completionState,
    fullCompletion,
    filterDungeons,
    completionPeople,
    nextRomeMidnight,
    visibleCalendarSlots,
  };

if (typeof document !== "undefined") {
  $("#view-refresh").addEventListener("click", refreshActiveView);
  $("#auction-refresh").addEventListener("click", refreshAuction);
  $("#auction-search-form").addEventListener("submit", submitAuctionSearch);
  setInterval(
    () => {
      if (state.route === "auction" && shared.me) refreshAuction();
    },
    15 * 60 * 1000,
  );
}

if (typeof document !== "undefined")
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) expireAccountSession();
  });
