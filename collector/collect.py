#!/usr/bin/env python3
"""Collect a safe, minimal WoW Forever guild snapshot from Blizzard.

Personal observations have a 30-day maximum TTL; non-personal game definitions
have a separate bounded retention policy. State must not be committed.
Only the reduced public projection is written to the static site.
"""

from __future__ import annotations

import argparse
import base64
import copy
import hashlib
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CONFIG = ROOT / "config.json"
DEFAULT_STATE = ROOT / "state" / "latest.json"
DEFAULT_OUTPUT = ROOT / "dist" / "data" / "site.json"
SOURCE = "Blizzard Profile API"
PROFESSIONS = {164: "Blacksmithing", 165: "Leatherworking", 171: "Alchemy",
               182: "Herbalism", 186: "Mining", 197: "Tailoring", 202: "Engineering",
               333: "Enchanting", 393: "Skinning", 185: "Cooking", 129: "First Aid",
               356: "Fishing"}
ITEM_QUALITIES = {
    0: "POOR", 1: "COMMON", 2: "UNCOMMON", 3: "RARE", 4: "EPIC",
    5: "LEGENDARY", 6: "ARTIFACT", 7: "HEIRLOOM", 8: "WOW_TOKEN",
}
ITEM_QUALITY_NAMES = set(ITEM_QUALITIES.values())
LEGACY_PROFESSIONS = {"Forgiatura": 164, "Conciatura": 165, "Alchimia": 171,
    "Erbalismo": 182, "Estrazione": 186, "Sartoria": 197, "Ingegneria": 202,
    "Incantamento": 333, "Scuoiatura": 393, "Cucina": 185, "Primo Soccorso": 129,
    "Pesca": 356, **{name: key for key, name in PROFESSIONS.items()}}


def profession_key(item):
    return str(item.get("id") or LEGACY_PROFESSIONS.get(item.get("name")) or item.get("name"))


def english_profession(item):
    value = copy.deepcopy(item)
    key = profession_key(value)
    if key.isdigit() and int(key) in PROFESSIONS:
        value["name"] = PROFESSIONS[int(key)]
    return value

CLASS_COLORS = {
    1: ("Warrior", "warrior", "#c79c6e"),
    2: ("Paladin", "paladin", "#f58cba"),
    3: ("Hunter", "hunter", "#abd473"),
    4: ("Rogue", "rogue", "#fff569"),
    5: ("Priest", "priest", "#f4f4f4"),
    7: ("Shaman", "shaman", "#4d7cff"),
    8: ("Mage", "mage", "#69ccf0"),
    9: ("Warlock", "warlock", "#9482c9"),
    11: ("Druid", "druid", "#ff7d0a"),
}


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def slugify(value: str) -> str:
    value = value.strip().lower().replace(" ", "-")
    return re.sub(r"[^a-z0-9\-à-öø-ÿ]", "", value)


def read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return copy.deepcopy(default)
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    temporary.replace(path)


@dataclass
class ApiResult:
    ok: bool
    status: int
    data: dict[str, Any] | None
    headers: dict[str, str]
    error: str | None = None


class BlizzardClient:
    def __init__(self, client_id: str, client_secret: str, region: str, timeout: int):
        self.client_id = client_id
        self.client_secret = client_secret
        self.region = region
        self.timeout = timeout
        self.token: str | None = None

    def authenticate(self) -> None:
        credentials = base64.b64encode(
            f"{self.client_id}:{self.client_secret}".encode("utf-8")
        ).decode("ascii")
        request = urllib.request.Request(
            "https://oauth.battle.net/token",
            data=b"grant_type=client_credentials",
            headers={
                "Authorization": f"Basic {credentials}",
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "IlMagazzinoTracker/1.0",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=self.timeout) as response:
            payload = json.loads(response.read().decode("utf-8"))
        self.token = payload["access_token"]

    def get(self, path: str, namespace: str, locale: str) -> ApiResult:
        query = urllib.parse.urlencode({"namespace": namespace, "locale": locale})
        url = f"https://{self.region}.api.blizzard.com{path}?{query}"
        request = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {self.token}",
                "Accept": "application/json",
                "User-Agent": "IlMagazzinoTracker/1.0",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                data = json.loads(response.read().decode("utf-8"))
                headers = {key.lower(): value for key, value in response.headers.items()}
                return ApiResult(True, response.status, data, headers)
        except urllib.error.HTTPError as error:
            return ApiResult(False, error.code, None, {}, f"HTTP {error.code}")
        except (urllib.error.URLError, TimeoutError) as error:
            return ApiResult(False, 0, None, {}, type(error).__name__)


def empty_state(now: datetime) -> dict[str, Any]:
    return {
        "schema_version": 1,
        "created_at": iso(now),
        "last_success_at": None,
        "members": {},
        "events": [],
        "scans": [],
    }


def display_name(character: dict[str, Any]) -> str:
    name = str(character.get("name") or "").strip()
    surname = str(character.get("surname") or "").strip()
    return " ".join(part for part in (name, surname) if part)


def class_value(character: dict[str, Any]) -> dict[str, Any] | None:
    raw = character.get("playable_class") or character.get("character_class") or {}
    class_id = raw.get("id")
    if class_id is None:
        return None
    fallback = CLASS_COLORS.get(int(class_id), (raw.get("name") or "Sconosciuta", "unknown", "#9ba4b0"))
    return {
        "id": int(class_id),
        "name": fallback[0],
        "slug": fallback[1],
        "color": fallback[2],
    }


def roster_members(payload: dict[str, Any]) -> list[dict[str, Any]]:
    parsed: list[dict[str, Any]] = []
    for entry in payload.get("members") or []:
        character = entry.get("character") or {}
        name = display_name(character)
        class_data = class_value(character)
        level = character.get("level")
        if not name or class_data is None or not isinstance(level, int):
            continue
        char_id = str(character.get("id") or slugify(name))
        parsed.append(
            {
                "id": char_id,
                "slug": slugify(name),
                "name": name,
                "class": class_data,
                "level": level,
            }
        )
    return parsed


def profile_details(payload: dict[str, Any], observed_at: str) -> dict[str, Any]:
    """Optional values from an already retrieved profile; never infer talents/XP."""
    result = {}
    race = payload.get('race') or payload.get('playable_race')
    if isinstance(race, dict) and isinstance(race.get('id'), int) and isinstance(race.get('name'), str):
        result['race'] = {'id': race['id'], 'name': race['name'], 'observed_at': observed_at}
    gender = payload.get('gender')
    if isinstance(gender, dict) and gender.get('type') in ('MALE', 'FEMALE'):
        result['gender'] = {'type': gender['type'], 'observed_at': observed_at}
    spec = payload.get('active_spec')
    if isinstance(spec, dict) and isinstance(spec.get('id'), int) and isinstance(spec.get('name'), str):
        result['specialization'] = {'id': spec['id'], 'name': spec['name'], 'verified': True, 'observed_at': observed_at}
    # Live Forever profiles expose only scalar experience, with no verified
    # current-level maximum. It cannot safely support an XP percentage.
    return result


def profession_list(payload: dict[str, Any], key: str, observed_at: str) -> list[dict[str, Any]]:
    output: list[dict[str, Any]] = []
    for entry in payload.get(key) or []:
        profession = entry.get("profession") or {}
        tiers = entry.get("tiers") or []
        values = [tier for tier in tiers if isinstance(tier.get("skill_points"), int)]
        active = values[-1] if values else entry
        current = active.get("skill_points")
        maximum = active.get("max_skill_points")
        name = profession.get("name")
        if name:
            profession_id = profession.get("id")
            output.append(
                {
                    "id": profession_id,
                    "name": PROFESSIONS.get(profession_id, name) if isinstance(profession_id, int) else name,
                    "current": current if isinstance(current, int) else None,
                    "max": maximum if isinstance(maximum, int) else None,
                    "observed_at": observed_at,
                }
            )
            recipe_sources = [entry, *tiers]
            if any(isinstance(source.get("known_recipes"), list) for source in recipe_sources):
                recipes = {}
                for source in recipe_sources:
                    for recipe in source.get("known_recipes") or []:
                        if not isinstance(recipe, dict) or type(recipe.get("id")) is not int:
                            continue
                        recipe_id = recipe["id"]
                        recipe_name = recipe.get("name")
                        recipes.setdefault(recipe_id, {
                            "id": recipe_id,
                            "name": recipe_name.strip() if isinstance(recipe_name, str) and recipe_name.strip()
                            else f"Recipe #{recipe_id}",
                        })
                output[-1]["known_recipes"] = [recipes[key] for key in sorted(recipes)]
    return output


def collect_craftables(
    members: list[dict[str, Any]],
    recipe_details: dict[str, dict[str, Any]] | None = None,
    item_details: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    recipe_details = recipe_details or {}
    item_details = item_details or {}
    craftables = {}
    for member in members:
        for field in ("primary_professions", "secondary_professions"):
            for profession in member.get(field) or []:
                profession_id = profession.get("id")
                profession_name = profession.get("name")
                profession_key = str(profession_id or profession_name or "").casefold()
                for recipe in profession.get("known_recipes") or []:
                    if not isinstance(recipe, dict) or type(recipe.get("id")) is not int:
                        continue
                    recipe_id = recipe["id"]
                    name = recipe.get("name")
                    if not isinstance(name, str) or not name.strip():
                        name = f"Recipe #{recipe_id}"
                    key = (profession_key, recipe_id)
                    craftable = craftables.setdefault(key, {
                        "recipe_id": recipe_id,
                        "name": name.strip(),
                        "profession_id": profession_id,
                        "profession": profession_name or "Profession",
                        "crafters": [],
                    })
                    crafter_id = str(member.get("id", ""))
                    if not any(crafter["id"] == crafter_id for crafter in craftable["crafters"]):
                        craftable["crafters"].append({
                            "id": crafter_id,
                            "name": member.get("name") or crafter_id,
                        })
                    details = recipe_details.get(str(recipe_id), {})
                    crafted_item_id = details.get("crafted_item_id")
                    if type(crafted_item_id) is int:
                        crafted_item = {"id": crafted_item_id}
                        item = item_details.get(str(crafted_item_id), {})
                        item_name = item.get("name") or details.get("crafted_item_name")
                        quality = item.get("quality") or details.get("crafted_item_quality")
                        if isinstance(item_name, str) and item_name.strip():
                            crafted_item["name"] = item_name.strip()
                        if quality in ITEM_QUALITY_NAMES:
                            crafted_item["quality"] = quality
                        for field in ("item_level", "required_level", "armor", "inventory_type", "stats", "combat_stats_status", "combat_stats_observed_at", "combat_stats_checked_at"):
                            if field in item:
                                crafted_item[field] = copy.deepcopy(item[field])
                        craftable["crafted_item"] = crafted_item
                    reagents = []
                    for reagent in details.get("reagents") or []:
                        item_id = reagent.get("item_id")
                        quantity = reagent.get("quantity")
                        if type(item_id) is not int or type(quantity) is not int or quantity <= 0:
                            continue
                        item = item_details.get(str(item_id), {})
                        name = item.get("name") or reagent.get("name")
                        reagents.append({
                            "item_id": item_id,
                            "name": name.strip() if isinstance(name, str) and name.strip() else f"Item #{item_id}",
                            "quantity": quantity,
                        })
                    if reagents:
                        craftable["reagents"] = reagents
    result = list(craftables.values())
    for craftable in result:
        craftable["crafters"].sort(key=lambda crafter: (crafter["name"].casefold(), crafter["id"]))
    return sorted(result, key=lambda craftable: (
        craftable["name"].casefold(), craftable["profession"].casefold(), craftable["recipe_id"]
    ))


def item_quality(value: Any) -> str | None:
    if isinstance(value, dict):
        value = value.get("type") or value.get("id")
    if type(value) is int:
        return ITEM_QUALITIES.get(value)
    if isinstance(value, str):
        quality = value.strip().upper().replace(" ", "_")
        return quality if quality in ITEM_QUALITY_NAMES else None
    return None


def recipe_item_ids(payload: dict[str, Any]) -> dict[str, Any]:
    crafted_item = payload.get("crafted_item")
    if not isinstance(crafted_item, dict):
        crafted_item = {}
    item_id = crafted_item.get("id")
    result = {
        "crafted_item_id": item_id if type(item_id) is int and item_id > 0 else None,
        "crafted_item_name": crafted_item.get("name") if isinstance(crafted_item.get("name"), str) else None,
        "crafted_item_quality": item_quality(crafted_item.get("quality")),
        "reagents": [],
    }
    reagent_values = payload.get("reagents")
    if not isinstance(reagent_values, list):
        reagent_values = payload.get("crafting_reagents")
    if isinstance(reagent_values, list):
        for value in reagent_values:
            if not isinstance(value, dict):
                continue
            reagent = value.get("reagent") or value.get("item") or value
            if not isinstance(reagent, dict):
                continue
            reagent_id, quantity = reagent.get("id"), value.get("quantity")
            if type(reagent_id) is not int or reagent_id <= 0 or type(quantity) is not int or quantity <= 0:
                continue
            entry = {"item_id": reagent_id, "quantity": quantity}
            if isinstance(reagent.get("name"), str) and reagent["name"].strip():
                entry["name"] = reagent["name"].strip()
            result["reagents"].append(entry)
    return result


def item_combat_stats(payload: dict[str, Any]) -> dict[str, Any]:
    preview = payload.get("preview_item")
    sources = [preview, payload] if isinstance(preview, dict) else [payload]
    result = {}

    def positive_integer(field: str, aliases: tuple[str, ...] = ()) -> int | None:
        for source in sources:
            for key in (field, *aliases):
                value = source.get(key)
                if isinstance(value, dict):
                    value = value.get("value")
                if type(value) is int and value >= 0:
                    return value
        return None

    for field, aliases in (
        ("item_level", ("level",)),
        ("required_level", ()),
        ("armor", ()),
    ):
        value = positive_integer(field, aliases)
        if value is not None:
            result[field] = value

    if "required_level" not in result:
        for source in sources:
            requirements = source.get("requirements")
            value = requirements.get("level") if isinstance(requirements, dict) else None
            value = value.get("value") if isinstance(value, dict) else value
            if type(value) is int and value >= 0:
                result["required_level"] = value
                break
    for source in sources:
        inventory_type = source.get("inventory_type")
        if isinstance(inventory_type, dict):
            inventory_type = inventory_type.get("name") or inventory_type.get("type")
        if isinstance(inventory_type, str) and inventory_type.strip():
            result["inventory_type"] = inventory_type.strip()
            break

    for source in sources:
        raw_stats = source.get("stats")
        if not isinstance(raw_stats, list):
            continue
        stats = []
        for stat in raw_stats:
            if not isinstance(stat, dict):
                continue
            stat_type = stat.get("type")
            if isinstance(stat_type, dict):
                label = stat_type.get("name") or stat_type.get("type") or stat_type.get("key")
            else:
                label = stat.get("name") or stat_type or stat.get("key")
            value = stat.get("value", stat.get("amount"))
            if (isinstance(label, str) and label.strip() and type(value) in (int, float)
                    and math.isfinite(value)):
                entry = {"name": label.strip(), "value": value}
                identifier = stat_type.get("id") if isinstance(stat_type, dict) else stat.get("id")
                type_key = stat_type.get("type") if isinstance(stat_type, dict) else stat_type
                if type(identifier) is int and identifier >= 0:
                    entry["id"] = identifier
                if isinstance(type_key, str) and type_key.strip():
                    entry["type"] = type_key.strip()
                stats.append(entry)
        result["stats"] = stats
        break
    return result


def combat_metadata(payload):
    fields = item_combat_stats(payload)
    preview = payload.get("preview_item")
    sources = [preview, payload] if isinstance(preview, dict) else [payload]
    non_equipment = any(isinstance(v.get("inventory_type"), dict) and v["inventory_type"].get("type") in ("NON_EQUIP", "INVTYPE_NON_EQUIP") for v in sources)
    item_class = payload.get("item_class")
    if isinstance(item_class, dict) and type(item_class.get("id")) is int and item_class["id"] >= 0:
        non_equipment = non_equipment or item_class["id"] not in (2, 4)
    # Absence is established by definition/category evidence, never by an empty response.
    malformed_stats = any(isinstance(v.get("stats"), list) and len(item_combat_stats({"stats": v["stats"]}).get("stats", [])) != len(v["stats"]) for v in sources)
    status = "unavailable" if malformed_stats else "none" if non_equipment and not fields.get("stats") and not fields.get("armor") else "available" if fields else "unavailable"
    return fields, status


def metadata_policy(config=None):
    """Existing caches are exclusively static-forever-eu / en_US definitions."""
    config = config or {}
    def bounded(key, default, low, high):
        value = config.get(key, default)
        return min(high, max(low, value)) if type(value) is int else default
    return {
        "refresh_days": bounded("metadata_refresh_days", 30, 1, 90),
        "retry_seconds": bounded("metadata_failure_retry_seconds", 86400, 3600, 7 * 86400),
        "retention_days": bounded("metadata_retention_days", 90, 1, 180),
    }


def metadata_due(entry, now, policy):
    checked = parse_time(entry.get("checked_at"))
    limit = policy["retry_seconds"] if entry.get("failed") else policy["refresh_days"] * 86400
    return not checked or (now - checked).total_seconds() >= limit


def metadata_failed(old, now):
    # Upgrade legacy successful entries before advancing the attempted-at time.
    observed = old.get("observed_at") or (old.get("checked_at") if not old.get("failed") else None)
    return old | ({"observed_at": observed} if observed else {}) | {"checked_at": iso(now), "failed": True}


def refresh_craftable_details(state, client, now, max_requests, requests, config=None):
    """Fetch cached recipe/item details as optional, bounded static-namespace requests."""
    if max_requests <= 0:
        return
    policy = metadata_policy(config)
    recipe_cache = state.setdefault("craftable_recipe_details", {})
    item_cache = state.setdefault("craftable_item_details", {})
    recipe_ids = sorted({
        recipe["id"]
        for member in state["members"].values()
        for field in ("primary_professions", "secondary_professions")
        for profession in member.get(field) or []
        for recipe in profession.get("known_recipes") or []
        if isinstance(recipe, dict) and type(recipe.get("id")) is int and recipe["id"] > 0
    })
    started, attempted = time.monotonic(), 0
    rate_limited = False
    previous_timeout = getattr(client, "timeout", None)
    if previous_timeout is not None:
        client.timeout = min(previous_timeout, 5)

    def stale(cache, identifier):
        return metadata_due(cache.get(str(identifier), {}), now, policy)

    def get_optional(path, dataset, expected_id):
        nonlocal attempted, rate_limited
        if rate_limited or attempted >= max_requests or time.monotonic() - started > 90:
            return False, None
        attempted += 1
        try:
            response = client.get(path, "static-forever-eu", "en_US")
        except Exception:
            response = ApiResult(False, 0, None, {}, "Optional static data unavailable")
        valid = response.ok and isinstance(response.data, dict) and response.data.get("id") == expected_id
        requests.append({"slug": None, "dataset": dataset, "endpoint": path,
                         "http_status": response.status or None,
                         "outcome": "ok" if valid else "optional_unavailable",
                         "error": None if valid else "Optional static data unavailable",
                         "observed_at": iso(now)})
        if response.status in (401, 403, 429, 500, 502, 503, 504):
            rate_limited = True
        return True, response.data if valid else None

    try:
        for recipe_id in recipe_ids:
            if not stale(recipe_cache, recipe_id):
                continue
            path = f"/data/wow/recipe/{recipe_id}"
            attempted_request, data = get_optional(path, "craftable_recipe", recipe_id)
            if not attempted_request:
                break
            old = recipe_cache.get(str(recipe_id), {})
            if data is None:
                recipe_cache[str(recipe_id)] = metadata_failed(old, now)
                if rate_limited or attempted >= max_requests or time.monotonic() - started > 90:
                    break
                continue
            fields = recipe_item_ids(data)
            raw_reagents = data.get("reagents", data.get("crafting_reagents"))
            complete = fields["crafted_item_id"] is not None and isinstance(raw_reagents, list) and len(fields["reagents"]) == len(raw_reagents)
            if complete:
                previous_names = {reagent.get("item_id"): reagent.get("name") for reagent in old.get("reagents", [])}
                fields["reagents"] = [({"name": previous_names[reagent["item_id"]]} if previous_names.get(reagent["item_id"]) else {}) | reagent for reagent in fields["reagents"]]
                base = old if old.get("crafted_item_id") == fields["crafted_item_id"] else {key: value for key, value in old.items() if key not in ("crafted_item_name", "crafted_item_quality")}
                recipe_cache[str(recipe_id)] = base | {key: value for key, value in fields.items() if value is not None and (not isinstance(value, str) or value.strip())} | {"observed_at": iso(now), "checked_at": iso(now), "failed": False}
            else:
                recipe_cache[str(recipe_id)] = metadata_failed(old, now)
                requests[-1].update(outcome="optional_unavailable", error="Incomplete recipe definition")
        crafted_item_ids = {recipe_cache.get(str(recipe_id), {}).get("crafted_item_id") for recipe_id in recipe_ids}
        crafted_item_ids = {i for i in crafted_item_ids if type(i) is int and i > 0}
        reagent_ids = {reagent.get("item_id") for recipe_id in recipe_ids for reagent in recipe_cache.get(str(recipe_id), {}).get("reagents", [])}
        reagent_ids = {i for i in reagent_ids if type(i) is int and i > 0}
        item_ids = sorted(crafted_item_ids) + sorted(reagent_ids - crafted_item_ids)
        for item_id in item_ids:
            old = item_cache.get(str(item_id), {})
            enrich = item_id in crafted_item_ids and not old.get("combat_stats_checked") and not old.get("failed")
            if not enrich and not stale(item_cache, item_id):
                continue
            path = f"/data/wow/item/{item_id}"
            attempted_request, data = get_optional(path, "craftable_item", item_id)
            if not attempted_request:
                break
            old = item_cache.get(str(item_id), {})
            if data is None:
                item_cache[str(item_id)] = metadata_failed(old, now)
                if item_id in crafted_item_ids:
                    item_cache[str(item_id)].update(combat_stats_checked=bool(old.get("combat_stats_checked")), combat_stats_status="unavailable", combat_stats_checked_at=iso(now))
                if rate_limited or attempted >= max_requests or time.monotonic() - started > 90:
                    break
                continue
            combat, combat_status = combat_metadata(data) if item_id in crafted_item_ids else ({}, None)
            if combat_status == "available" and any(field in old and field not in combat for field in ("item_level", "required_level", "armor", "inventory_type", "stats")):
                combat_status = "unavailable"
            quality = item_quality(data.get("quality"))
            name = data.get("name")
            if isinstance(name, str) and name.strip():
                fields = {"name": name.strip(), **({"quality": quality} if quality else {})}
                if quality:
                    item_cache[str(item_id)] = old | fields | {"observed_at": iso(now), "checked_at": iso(now), "failed": False}
                else:
                    item_cache[str(item_id)] = metadata_failed(old, now) | fields
                    requests[-1].update(outcome="optional_unavailable", error="Incomplete item definition")
            else:
                item_cache[str(item_id)] = metadata_failed(old, now)
                requests[-1].update(outcome="optional_unavailable", error="Incomplete item definition")
            if combat_status is not None:
                current = item_cache[str(item_id)]
                current.update(combat)
                current.update(combat_stats_checked=True, combat_stats_status=combat_status, combat_stats_checked_at=iso(now))
                if combat_status != "unavailable":
                    current["combat_stats_observed_at"] = iso(now)
                else:
                    current.update(metadata_failed(old, now))
                    current.update(combat_stats_checked=True, combat_stats_status="unavailable", combat_stats_checked_at=iso(now))
                    requests[-1].update(outcome="optional_unavailable", error="Incomplete item combat definition")
    finally:
        if previous_timeout is not None:
            client.timeout = previous_timeout


def equipped_details(payload):
    """Whitelist instance combat facts; no extra request or item-level inference."""
    fields = item_combat_stats(payload)
    fields.pop("item_level", None)
    damage = payload.get("weapon", {}).get("damage") if isinstance(payload.get("weapon"), dict) else payload.get("damage")
    if isinstance(damage, dict) and isinstance(damage.get("display_string"), str):
        fields["damage"] = damage["display_string"][:500]
    effects = []
    for value in payload.get("spells", []) if isinstance(payload.get("spells"), list) else []:
        if isinstance(value, dict) and isinstance(value.get("description"), str):
            effects.append(value["description"][:500])
    if effects:
        fields["effects"] = effects[:10]
    return fields


def public_equipped_details(item, state):
    # Static facts only fill absent instance fields. Static item level must never
    # masquerade as an observed equipped-instance item level.
    cached = state.get("craftable_item_details", {}).get(str(item["item_id"]), {})
    fields = {key: copy.deepcopy(cached[key]) for key in ("required_level", "armor", "inventory_type", "stats", "combat_stats_status") if key in cached}
    fields.update({key: copy.deepcopy(item[key]) for key in ("item_level", "required_level", "armor", "inventory_type", "stats", "damage", "effects") if key in item})
    return fields


def equipment_list(payload: dict[str, Any]) -> list[dict[str, Any]] | None:
    if not isinstance(payload.get("equipped_items"), list):
        return None
    output = []
    for equipped in payload["equipped_items"]:
        slot = (equipped.get("slot") or {}).get("type")
        item = equipped.get("item") or {}
        if slot and item.get("id"):
            output.append(
                {
                    "slot": slot,
                    "item_id": item["id"],
                    "name": equipped.get("name") or str(item["id"]),
                    "name_locale": "en_US",
                    **equipped_details(equipped),
                    **({'item_level': equipped['level']['value']} if isinstance(equipped.get('level'), dict)
                       and isinstance(equipped['level'].get('value'), int) and equipped['level']['value'] > 0 else {}),
                }
            )
    return sorted(output, key=lambda item: item["slot"])


def event_id(member_id: str, kind: str, before: Any, after: Any) -> str:
    raw = json.dumps([member_id, kind, before, after], ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def append_event(
    state: dict[str, Any], member: dict[str, Any], kind: str, before: Any, after: Any,
    observed_at: str, label: str, detail: dict[str, Any] | None = None,
) -> None:
    identifier = event_id(member["id"], kind, before, [after, observed_at])
    if any(event["id"] == identifier for event in state["events"]):
        return
    state["events"].append(
        {
            "id": identifier,
            "member_id": member["id"],
            "member_name": member["name"],
            "kind": kind,
            "before": before,
            "after": after,
            "observed_at": observed_at,
            "label": label,
            "detail": detail or {},
        }
    )


def valid_statistics(payload: dict) -> bool:
    def category(value):
        return (isinstance(value, dict)
                and isinstance(value.get('statistics', []), list)
                and all(isinstance(s, dict) for s in value.get('statistics', []))
                and isinstance(value.get('sub_categories', []), list)
                and all(category(c) for c in value.get('sub_categories', [])))
    return isinstance(payload.get('categories'), list) and all(category(c) for c in payload['categories'])


def dungeon_statistics(payload: dict, observed_at: str) -> list[dict]:
    """Strictly mapped final-encounter counts, including explicit zero observations."""
    catalog = read_json(ROOT / 'dungeons.json', {'dungeons': []})
    mapping = {d['statistic_id']: d for d in catalog['dungeons'] if d.get('statistic_id')}
    evidence = {}
    def visit(category):
        for item in category.get('statistics', []):
            dungeon = mapping.get(item.get('id'))
            count = item.get('quantity')
            if (dungeon and item.get('name') == dungeon['statistic_name']
                    and isinstance(count, (int, float)) and not isinstance(count, bool)
                    and math.isfinite(count) and count >= 0 and count == int(count)):
                timestamp = item.get('last_updated_timestamp')
                try:
                    updated = iso(datetime.fromtimestamp(timestamp / 1000, timezone.utc)) if timestamp else None
                except (TypeError, ValueError, OSError, OverflowError):
                    updated = None
                evidence[dungeon['id']] = {'dungeon_id': dungeon['id'], 'kind': 'boss_statistic',
                    'statistic_id': item['id'], 'name': dungeon['statistic_name'], 'count': count,
                    'source_updated_at': updated, 'observed_at': observed_at}
        for child in category.get('sub_categories', []):
            visit(child)
    for category in payload['categories']:
        visit(category)
    return list(evidence.values())


def merge_member(
    state: dict[str, Any], incoming: dict[str, Any], observed_at: str,
    professions: ApiResult | None, equipment: ApiResult | None,
    profile_ok: bool = True, dungeon_result: ApiResult | None = None,
) -> None:
    previous = state["members"].get(incoming["id"])
    member = copy.deepcopy(previous) if previous else {
        "id": incoming["id"],
        "first_seen_at": observed_at,
        "primary_professions": [],
        "secondary_professions": [],
        "equipment": [],
        "freshness": {},
    }
    if previous and incoming["level"] != previous.get("level"):
        append_event(
            state, incoming, "level", previous.get("level"), incoming["level"], observed_at,
            f"{incoming['name']} è passato dal livello {previous.get('level')} al {incoming['level']}",
            {"observed_since": previous.get("freshness", {}).get("roster") or previous.get("last_seen_at")},
        )
    member["has_comparison"] = bool(previous)
    member.update(incoming)
    member["last_seen_at"] = observed_at
    member["freshness"]["roster"] = observed_at
    if profile_ok:
        member["freshness"]["profile"] = observed_at

    if professions and professions.ok and professions.data is not None and all(
        isinstance(professions.data.get(key), list) for key in ("primaries", "secondaries")
    ):
        primaries = profession_list(professions.data, "primaries", observed_at)
        secondaries = profession_list(professions.data, "secondaries", observed_at)
        old_by_id = {profession_key(item): item for item in
                     member["primary_professions"] + member["secondary_professions"]}
        for index, item in enumerate(primaries + secondaries):
            old = old_by_id.get(profession_key(item))
            if item["current"] is None and old:
                item.update(english_profession(old))
                continue
            if old and "known_recipes" not in item and "known_recipes" in old:
                item["known_recipes"] = copy.deepcopy(old["known_recipes"])
            if old and isinstance(old.get("current"), int) and isinstance(item["current"], int) and old["current"] != item["current"]:
                append_event(
                    state, incoming, f"profession:{profession_key(item)}", old.get("current"),
                    item["current"], observed_at,
                    f"{incoming['name']} ha portato {item['name']} da {old.get('current')} a {item['current']}",
                    {"profession": item["name"], "profession_id": item.get("id"),
                     "observed_since": old.get("observed_at")},
                )
        member["primary_professions"] = primaries
        member["secondary_professions"] = secondaries
        member["freshness"]["professions"] = observed_at

    if equipment and equipment.ok and equipment.data is not None:
        current_equipment = equipment_list(equipment.data)
        if current_equipment is not None:
            old_slots = {item["slot"]: item for item in member["equipment"]}
            new_slots = {item["slot"]: item for item in current_equipment}
            if previous:
                for slot, item in new_slots.items():
                    old = old_slots.get(slot)
                    if old and old.get("item_id") != item["item_id"]:
                        append_event(
                            state, incoming, f"equipment:{slot}", old.get("item_id"),
                            item["item_id"], observed_at,
                            f"{incoming['name']} ha cambiato equipaggiamento",
                            {"slot": slot, "before_name": old.get("name") if old.get("name_locale") == "en_US" else f"Item #{old['item_id']}",
                             "after_name": item["name"], "names_locale": "en_US"},
                        )
            member["equipment"] = current_equipment
            member["freshness"]["equipment"] = observed_at

    if dungeon_result and dungeon_result.ok and dungeon_result.data is not None:
        member['dungeon_evidence'] = dungeon_statistics(dungeon_result.data, observed_at)
        member['freshness']['dungeons'] = observed_at
    state["members"][incoming["id"]] = member


def valid_item_icon(value: Any) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r'https://render\.worldofwarcraft\.com/forever-eu/icons/56/[0-9]+\.jpg', value))


def refresh_item_media(state, client, now, max_requests, requests, config=None):
    """Optional shared item cache: bounded work during collection, never per page view."""
    policy = metadata_policy(config)
    cache = state.setdefault('item_media', {})
    ids = sorted({item['item_id'] for m in state['members'].values() for item in m.get('equipment', [])})
    started, attempted = time.monotonic(), 0
    previous_timeout = getattr(client, 'timeout', None)
    if previous_timeout is not None:
        client.timeout = min(previous_timeout, 5)
    try:
        for item_id in ids:
            old = cache.get(str(item_id), {})
            if not metadata_due(old, now, policy):
                continue
            if attempted >= max_requests or time.monotonic() - started > 90:
                break
            attempted += 1
            path = f'/data/wow/media/item/{item_id}'
            try:
                response = client.get(path, 'static-forever-eu', 'en_US')
            except Exception:
                # Optional media must not prevent a usable roster publication.
                response = ApiResult(False, 0, None, {}, 'Item icon unavailable')
            data = response.data if isinstance(response.data, dict) else {}
            assets = data.get('assets')
            url = next((a.get('value') for a in assets if isinstance(a, dict) and a.get('key') == 'icon' and valid_item_icon(a.get('value'))), None) if isinstance(assets, list) else None
            valid = response.ok and data.get('id') == item_id and url is not None
            cache[str(item_id)] = ({'url': url, 'observed_at': iso(now), 'checked_at': iso(now), 'failed': False} if valid else metadata_failed(old, now))
            requests.append({'slug': None, 'dataset': 'item_media', 'endpoint': path, 'http_status': response.status or None,
                             'outcome': 'ok' if valid else 'optional_unavailable',
                             'error': None if valid else 'Item icon unavailable', 'observed_at': iso(now)})
            if response.status in (401, 403, 429, 500, 502, 503, 504):
                break
    finally:
        if previous_timeout is not None:
            client.timeout = previous_timeout


def prune_state(state: dict[str, Any], now: datetime, retention_days: int, metadata_retention_days: int = 90) -> None:
    cutoff = now - timedelta(days=retention_days)
    static_cutoff = now - timedelta(days=metadata_retention_days)
    # Explicit allowlists prevent personal observations or ownership entering the
    # longer-lived caches. A failed retry never extends a valid definition's TTL.
    static_fields = {
        "item_media": {"url", "observed_at", "checked_at", "failed"},
        "craftable_item_details": {"name", "quality", "observed_at", "checked_at", "failed", "item_level", "required_level", "armor", "inventory_type", "stats", "combat_stats_checked", "combat_stats_status", "combat_stats_checked_at", "combat_stats_observed_at"},
        "craftable_recipe_details": {"crafted_item_id", "crafted_item_name", "crafted_item_quality", "reagents", "observed_at", "checked_at", "failed"},
    }
    for cache_name, allowed in static_fields.items():
        cleaned = {}
        for key, value in state.get(cache_name, {}).items():
            if not str(key).isdigit() or not isinstance(value, dict):
                continue
            stamp = parse_time(value.get("observed_at") or value.get("checked_at"))
            if not stamp or stamp < static_cutoff:
                continue
            entry = {field: value[field] for field in allowed if field in value}
            if cache_name == "craftable_item_details":
                validated = item_combat_stats(entry)
                for field in ("item_level", "required_level", "armor", "inventory_type", "stats"):
                    entry.pop(field, None)
                entry.update(validated)
                if entry.get("combat_stats_status") not in ("available", "none", "unavailable"):
                    entry.pop("combat_stats_status", None)
                    entry.pop("combat_stats_checked", None)
                if type(entry.get("combat_stats_checked")) is not bool:
                    entry.pop("combat_stats_checked", None)
                for field in ("combat_stats_checked_at", "combat_stats_observed_at"):
                    if not parse_time(entry.get(field)):
                        entry.pop(field, None)
            if "reagents" in entry:
                entry["reagents"] = [{field: reagent[field] for field in ("item_id", "name", "quantity") if field in reagent}
                                      for reagent in entry["reagents"] if isinstance(reagent, dict)]
            cleaned[str(key)] = entry
        state[cache_name] = cleaned
    state["events"] = [
        event for event in state["events"]
        if (parse_time(event.get("observed_at")) or cutoff) >= cutoff
    ]
    state["scans"] = [
        scan for scan in state["scans"]
        if (parse_time(scan.get("timestamp")) or cutoff) >= cutoff
    ]
    state["members"] = {
        member_id: member for member_id, member in state["members"].items()
        if (parse_time(member.get("last_seen_at")) or cutoff) >= cutoff
    }
    for member in state["members"].values():
        for field in ('race', 'gender', 'specialization', 'experience'):
            value = member.get(field)
            if value is not None and (not isinstance(value, dict) or not parse_time(value.get('observed_at')) or parse_time(value['observed_at']) < cutoff):
                member.pop(field, None)
        for dataset, fields in (("professions", ("primary_professions", "secondary_professions")),
                                ("equipment", ("equipment",)),
                                ("dungeons", ("dungeon_evidence",))):
            refreshed = parse_time(member.get("freshness", {}).get(dataset))
            if refreshed is None or refreshed < cutoff:
                for field in fields:
                    member[field] = []
                member.get("freshness", {}).pop(dataset, None)


def public_projection(
    state: dict[str, Any], config: dict[str, Any], now: datetime,
    scan_status: str, message: str,
) -> dict[str, Any]:
    event_cutoff = now - timedelta(days=config["event_days"])
    events = [
        copy.deepcopy(event) for event in state["events"]
        if (parse_time(event.get("observed_at")) or event_cutoff) >= event_cutoff
    ]
    events.sort(key=lambda item: item["observed_at"], reverse=True)
    for event in events:
        if event["kind"].startswith("profession:"):
            detail = event.setdefault("detail", {})
            profession_id = detail.get("profession_id")
            if isinstance(profession_id, int):
                key = profession_id
            elif isinstance(profession_id, str) and profession_id.isdigit():
                key = int(profession_id)
            else:
                profession_name = detail.get("profession")
                legacy_key = LEGACY_PROFESSIONS.get(profession_name) if isinstance(profession_name, str) else None
                key = legacy_key if isinstance(legacy_key, int) else -1
            name = PROFESSIONS.get(key, detail.get("profession", "Profession"))
            detail["profession"] = name
            event["label"] = f"{event['member_name']} ha portato {name} da {event['before']} a {event['after']}"
        if event["kind"].startswith("equipment:") and event.get("detail", {}).get("names_locale") != "en_US":
            # Legacy item translations cannot be reconstructed without an item lookup.
            # Keep the original IDs visible rather than displaying translated names.
            event["detail"]["before_name"] = f"Item #{event['before']}"
            event["detail"]["after_name"] = f"Item #{event['after']}"
    members = []
    for stored in state["members"].values():
        member_events = [event for event in events if event["member_id"] == stored["id"]]
        members.append(
            {
                "id": stored["id"],
                "slug": stored["slug"],
                "name": stored["name"],
                "class": {**stored["class"], "name": CLASS_COLORS.get(stored["class"]["id"], (stored["class"]["name"],))[0]},
                "level": stored["level"],
                **{field: copy.deepcopy(stored[field]) for field in ('race', 'gender', 'specialization', 'experience') if stored.get(field)},
                "details_eligible": stored.get("details_eligible", stored["level"] >= 10),
                "primary_professions": [english_profession(p) for p in stored.get("primary_professions", [])],
                "secondary_professions": [english_profession(p) for p in stored.get("secondary_professions", [])],
                "equipment": [{"slot": item["slot"], "item_id": item["item_id"],
                               "name": item["name"] if item.get("name_locale") == "en_US" else f"Item #{item['item_id']}",
                               **public_equipped_details(item, state)}
                              for item in stored.get("equipment", [])],
                "progress_7d": [
                    event for event in member_events if not event["kind"].startswith("equipment:")
                ],
                "equipment_changes_7d": [
                    event for event in member_events if event["kind"].startswith("equipment:")
                ],
                "freshness": stored.get("freshness", {}),
                "dungeon_evidence": stored.get("dungeon_evidence", []),
            }
        )
    members.sort(key=lambda item: (-item["level"], item["name"].casefold()))
    return {
        "schema_version": 1,
        "guild": config["guild"],
        "generated_at": iso(now),
        "last_success_at": state.get("last_success_at"),
        "member_count": len(members),
        "scan": {"source": SOURCE, "status": scan_status, "message": message},
        "events": events,
        "history": {"has_comparison": any(m.get("has_comparison") for m in state["members"].values())
                    or len([s for s in state["scans"] if s.get("status") in {"ok", "partial"} and s.get("members_received")]) > 1},
        "members": members,
        "craftables": collect_craftables(
            list(state["members"].values()),
            state.get("craftable_recipe_details"),
            state.get("craftable_item_details"),
        ),
        "item_icons": {key: {'url': value['url'], 'observed_at': value['observed_at']}
                       for key, value in state.get('item_media', {}).items()
                       if valid_item_icon(value.get('url')) and any(str(i['item_id']) == key for m in members for i in m['equipment'])},
        "retention_days": config["retention_days"],
    }


def collect(
    config: dict[str, Any], state: dict[str, Any], now: datetime,
    client: BlizzardClient | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    observed_at = iso(now)
    requests = []

    def request(path: str, dataset: str, slug: str | None = None,
                eligible: bool = True, expected_id: str | None = None) -> ApiResult:
        response = client.get(path, config["namespace"], config["locale"])
        valid = response.ok and isinstance(response.data, dict)
        empty = False
        if valid and dataset in {"roster", "professions", "equipment"}:
            keys = {"roster": ("members",), "professions": ("primaries", "secondaries"),
                    "equipment": ("equipped_items",)}[dataset]
            valid = all(isinstance(response.data.get(key), list) for key in keys)
            empty = valid and all(not response.data[key] for key in keys)
        elif valid and dataset == "profile":
            valid = isinstance(response.data.get("level"), int)
        elif valid and dataset == 'dungeon_statistics':
            valid = (valid_statistics(response.data)
                     and str(response.data.get('character', {}).get('id')) == expected_id)
            empty = valid and not response.data['categories']
        expected_unavailable = not eligible and not response.ok and response.status == 404
        outcome = ("unavailable_below_level_10" if expected_unavailable else
                   "empty" if empty else "ok" if valid else "failed")
        # Fixed messages only: never retain server bodies, headers or arbitrary exceptions.
        error = None if valid else (
            f"HTTP {response.status}" if not response.ok and response.status else
            "Request failed without an HTTP response" if not response.ok else
            "Missing or invalid dataset fields"
        )
        requests.append({"slug": slug, "dataset": dataset, "endpoint": path,
                         "http_status": response.status or None, "outcome": outcome,
                         "error": error, "observed_at": observed_at})
        if not valid:
            return ApiResult(False, response.status, None, {}, error)
        return response
    if client is None:
        status = "blocked"
        message = "Credenziali Blizzard non configurate: nessun dato reale è stato pubblicato."
        state["scans"].append({"timestamp": observed_at, "source": SOURCE, "status": status})
        prune_state(state, now, config["retention_days"], metadata_policy(config)["retention_days"])
        return state, public_projection(state, config, now, status, message)

    try:
        client.authenticate()
    except Exception as error:  # network/auth boundary; secrets never enter the message
        status = "error"
        message = f"Autenticazione non riuscita ({type(error).__name__}); conservati gli ultimi dati validi."
        state["scans"].append({"timestamp": observed_at, "source": SOURCE, "status": status,
            "requests": [{"slug": None, "dataset": "authentication",
                          "endpoint": "https://oauth.battle.net/token",
                          "http_status": error.code if isinstance(error, urllib.error.HTTPError) else None,
                          "outcome": "failed", "error": "Authentication request failed",
                          "observed_at": observed_at}]})
        prune_state(state, now, config["retention_days"], metadata_policy(config)["retention_days"])
        return state, public_projection(state, config, now, status, message)

    namespace = config["namespace"]
    locale = config["locale"]
    roster = request(f"/data/wow/guild/{config['guild']['slug']}/roster", "roster")
    if not roster.ok or roster.data is None:
        status = "error"
        message = f"Roster non disponibile ({roster.error}); conservati gli ultimi dati validi."
        state["scans"].append({"timestamp": observed_at, "source": SOURCE, "status": status,
                               "requests": requests})
        prune_state(state, now, config["retention_days"], metadata_policy(config)["retention_days"])
        return state, public_projection(state, config, now, status, message)

    roster_data = roster_members(roster.data)
    previous_count = len(state["members"])
    partial = previous_count > 0 and len(roster_data) < previous_count * config["roster_partial_ratio"]
    if not roster_data:
        status = "partial"
        message = "Il roster ricevuto è vuoto o incompleto; conservati gli ultimi dati validi."
    else:
        profile_successes = 0
        for roster_member in roster_data:
            eligible = roster_member["level"] >= 10
            profile = request(
                f"/profile/wow/character/{roster_member['slug']}", "profile", roster_member["slug"], eligible
            )
            incoming = copy.deepcopy(roster_member)
            incoming["details_eligible"] = eligible
            if eligible and profile.ok and profile.data:
                profile_successes += 1
                profile_name = display_name(profile.data)
                profile_class = class_value(profile.data)
                if profile_name:
                    incoming["name"] = profile_name
                if profile_class:
                    incoming["class"] = profile_class
                if isinstance(profile.data.get("level"), int):
                    incoming["level"] = profile.data["level"]
                incoming.update(profile_details(profile.data, observed_at))
            professions = request(
                f"/profile/wow/character/{incoming['slug']}/professions", "professions", incoming["slug"], eligible
            )
            equipment = request(
                f"/profile/wow/character/{incoming['slug']}/equipment", "equipment", incoming["slug"], eligible
            )
            dungeons = request(
                f"/profile/wow/character/{incoming['slug']}/achievements/statistics",
                'dungeon_statistics', incoming['slug'], eligible, expected_id=str(incoming['id']))
            merge_member(state, incoming, observed_at, professions, equipment,
                         profile_ok=profile.ok, dungeon_result=dungeons)

        status = "partial" if partial or any(r["outcome"] == "failed" for r in requests) else "ok"
        if status == "ok":
            state["last_success_at"] = observed_at
            message = "Scansione completata."
        else:
            state["last_success_at"] = observed_at
            message = "Scansione parziale: aggiornati solo i campi validi; gli altri sono stati conservati."

    if roster_data and config.get('item_media_max_requests', 0):
        refresh_item_media(state, client, now, config['item_media_max_requests'], requests, config)
    if roster_data:
        detail_limit = config.get("craftable_details_max_requests", 256)
        if type(detail_limit) is int and detail_limit > 0:
            refresh_craftable_details(state, client, now, detail_limit, requests, config)
    state["scans"].append(
        {"timestamp": observed_at, "source": SOURCE, "status": status,
         "members_received": len(roster_data), "requests": requests}
    )
    prune_state(state, now, config["retention_days"], metadata_policy(config)["retention_days"])
    return state, public_projection(state, config, now, status, message)


def arguments() -> argparse.Namespace:
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--state", type=Path, default=DEFAULT_STATE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--now", help="ISO timestamp, intended only for deterministic tests")
    return parser.parse_args()


def main() -> int:
    args = arguments()
    config = read_json(args.config, {})
    now = parse_time(args.now) if args.now else utc_now()
    if now is None:
        raise SystemExit("--now non valido")
    state = read_json(args.state, empty_state(now))
    client_id = os.environ.get("BLIZZARD_CLIENT_ID")
    client_secret = os.environ.get("BLIZZARD_CLIENT_SECRET")
    client = None
    if client_id and client_secret:
        client = BlizzardClient(
            client_id, client_secret, config["guild"]["region"], config["request_timeout_seconds"]
        )
    state, public = collect(config, state, now, client)
    write_json(args.state, state)
    write_json(args.output, public)
    print(
        json.dumps(
            {"status": public["scan"]["status"], "members": public["member_count"], "output": str(args.output)},
            ensure_ascii=False,
        )
    )
    return 0 if public["scan"]["status"] in {"ok", "partial", "blocked"} else 1


if __name__ == "__main__":
    sys.exit(main())

