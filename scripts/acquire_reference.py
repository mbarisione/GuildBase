"""Development-only acquisition. No collector, publication, accounts or DB writes."""
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import urlsplit, parse_qs
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector.collect import BlizzardClient, iso, utc_now

ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = ROOT / "artifacts/reference-acquisition"
PROFESSIONS = {129, 164, 165, 171, 182, 185, 186, 197, 202, 333, 356, 393}
MAX_GETS = 3500
MAX_SECONDS = 35 * 60
MIN_INTERVAL = 0.5
NS = "static-forever-eu"


def approved_link(href, expected):
    if not isinstance(href, str):
        return False
    u = urlsplit(href)
    namespaces = parse_qs(u.query).get("namespace", [NS])
    return (u.scheme == "https" and u.netloc == "eu.api.blizzard.com" and u.path == expected
            and not u.fragment and len(namespaces) == 1
            and re.fullmatch(r"static-(?:[0-9]+\.[0-9]+\.[0-9]+_[0-9]+-)?forever-eu", namespaces[0]) is not None)


def acquire(client, state, *, clock=time.monotonic, sleep=time.sleep):
    started = clock()
    count, previous, failures = 0, None, 0
    attempted, halted = set(), None
    responses = state.setdefault("responses", {})
    memberships, excluded = {}, []
    observed = {tuple(x) for x in state.get("forever_observed", [])}

    def save():
        incomplete = any(e.get("status") != 200 or not isinstance(e.get("data"), dict) for e in responses.values())
        state.update(requests_this_execution=count, status=halted or ("partial_sources" if incomplete else "complete"),
                     elapsed_seconds=round(clock() - started, 2), memberships=memberships,
                     exclusions=excluded, checked_at=iso(utc_now()))
        DIRECTORY.mkdir(parents=True, exist_ok=True)
        target = DIRECTORY / "responses.json"
        temporary = DIRECTORY / "responses.tmp"
        temporary.write_text(json.dumps(state, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        temporary.replace(target)

    def read(path, expected_id=None):
        nonlocal count, previous, failures, halted
        entry = responses.get(path)
        if entry and entry.get("status") == 200 and isinstance(entry.get("data"), dict):
            if expected_id is None or entry["data"].get("id") == expected_id:
                return entry["data"]
        if halted or path in attempted:
            return None
        if count >= MAX_GETS or clock() - started >= MAX_SECONDS:
            halted = "partial_budget"
            return None
        if not re.fullmatch(r"/data/wow/(profession/(index|[0-9]+(/skill-tier/[0-9]+)?)|recipe/[0-9]+)", path):
            raise ValueError("Unapproved endpoint")
        if previous is not None:
            sleep(max(0, MIN_INTERVAL - (clock() - previous)))
        attempted.add(path)
        previous = clock()
        count += 1
        try:
            result = client.get(path, NS, "en_US")
            status, data = result.status, result.data if result.ok else None
        except Exception:
            status, data = 0, None
        valid = status == 200 and isinstance(data, dict) and (expected_id is None or data.get("id") == expected_id)
        responses[path] = {"status": status, "checked_at": iso(utc_now()), "data": data if valid else None}
        if status in (401, 403, 429):
            halted = "halted_http_" + str(status)
        if status == 0 or status >= 500:
            failures += 1
            if failures >= 3:
                halted = "halted_source_failure"
        else:
            failures = 0
        if count % 25 == 0 or halted:
            save()
        if count % 100 == 0:
            print("Static GETs:", count, "valid cached:", sum(e.get("status") == 200 for e in responses.values()), flush=True)
        return data if valid else None

    try:
        index = read("/data/wow/profession/index") or {}
        for profession in index.get("professions", []):
            pid = profession.get("id")
            if pid not in PROFESSIONS:
                excluded.append({"profession_id": pid, "reason": "unsupported_or_test"})
                continue
            definition = read(f"/data/wow/profession/{pid}", pid) or {}
            for tier in definition.get("skill_tiers", []):
                tid = tier.get("id")
                if type(tid) is not int or tid <= 0:
                    continue
                path = f"/data/wow/profession/{pid}/skill-tier/{tid}"
                if not approved_link((tier.get("key") or {}).get("href"), path):
                    excluded.append({"profession_id": pid, "tier_id": tid, "reason": "invalid_forever_link"})
                    continue
                catalog = read(path, tid) or {}
                for category in catalog.get("categories", []):
                    variant = any(s in category.get("name", "").casefold() for s in ("season of discovery", "test", "unused", "deprecated"))
                    for recipe in category.get("recipes", []):
                        rid = recipe.get("id")
                        if type(rid) is not int or rid <= 0:
                            continue
                        if variant and (pid, rid) not in observed:
                            excluded.append({"profession_id": pid, "recipe_id": rid, "reason": "unsupported_variant"})
                            continue
                        path = f"/data/wow/recipe/{rid}"
                        if not approved_link((recipe.get("key") or {}).get("href"), path):
                            excluded.append({"profession_id": pid, "recipe_id": rid, "reason": "invalid_forever_link"})
                            continue
                        memberships.setdefault(str(pid), {})[str(rid)] = {"tier_id": tid, "category": category.get("name"), "forever_observed": (pid, rid) in observed}
        for pid in sorted(memberships, key=int):
            for rid in sorted(memberships[pid], key=int):
                read(f"/data/wow/recipe/{rid}", int(rid))
                if halted:
                    break
            if halted:
                break
    finally:
        save()
    return state


def main():
    seed = json.loads((ROOT / "reference/acquisition-seed.json").read_text(encoding="utf-8"))
    target = DIRECTORY / "responses.json"
    state = json.loads(target.read_text(encoding="utf-8")) if target.exists() else seed
    for path, entry in seed["responses"].items():
        if not state.setdefault("responses", {}).get(path, {}).get("data"):
            state["responses"][path] = entry
    state["forever_observed"] = seed["forever_observed"]
    DIRECTORY.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(state, separators=(",", ":")), encoding="utf-8")
    values = [os.environ.get(k) for k in ("BLIZZARD_CLIENT_ID", "BLIZZARD_CLIENT_SECRET")]
    if not all(values):
        raise SystemExit("Credentials unavailable; no values logged")
    client = BlizzardClient(*values, "eu", 10)
    try:
        client.authenticate()
    except Exception:
        raise SystemExit("Authentication failed; no response or credentials logged")
    result = acquire(client, state)
    print("Acquisition ended:", result["status"], "GETs:", result["requests_this_execution"], "seconds:", result["elapsed_seconds"])


if __name__ == "__main__":
    main()
