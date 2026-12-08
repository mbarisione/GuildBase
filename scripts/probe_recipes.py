"""Bounded, read-only static recipe diagnostic; never runs the collector."""
import os
import re
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector.collect import BlizzardClient, iso, utc_now, write_json

NAMESPACE = "static-forever-eu"
LOCALE = "en_US"
MAX_REQUESTS = 5


def schema_paths(value, prefix="", depth=0):
    if depth > 8:
        return []
    paths = {prefix + ":" + type(value).__name__}
    if isinstance(value, dict):
        for key, child in value.items():
            paths.update(schema_paths(child, prefix + "." + key, depth + 1))
    elif isinstance(value, list):
        for child in value:
            paths.update(schema_paths(child, prefix + "[]", depth + 1))
    return sorted(paths)


def sole_skill_tier_path(data):
    tiers = data.get("skill_tiers") if isinstance(data, dict) else None
    if not isinstance(tiers, list) or len(tiers) != 1:
        return None
    tier = tiers[0]
    if not isinstance(tier, dict) or type(tier.get("id")) is not int or tier["id"] <= 0:
        return None
    href = (tier.get("key") or {}).get("href")
    if not isinstance(href, str):
        return None
    url = urlsplit(href)
    expected = f"/data/wow/profession/164/skill-tier/{tier['id']}"
    namespace = parse_qs(url.query).get("namespace", [NAMESPACE])
    if url.scheme != "https" or url.netloc != "eu.api.blizzard.com" or url.path != expected:
        return None
    if len(namespace) != 1 or not re.fullmatch(r"static-(?:[0-9]+\.[0-9]+\.[0-9]+_[0-9]+-)?forever-eu", namespace[0]) or url.fragment:
        return None
    return expected


def probe(client, tier_only=False):
    report = {"kind": "recipe-fields", "namespace": NAMESPACE, "locale": LOCALE,
              "max_requests": 1 if tier_only else MAX_REQUESTS, "observations": [], "fifth_request": "not_reached"}
    halted = False

    def read(path):
        nonlocal halted
        if halted or len(report["observations"]) >= report["max_requests"]:
            return None
        if not re.fullmatch(r"/data/wow/(recipe/(1653|4847)|profession/(index|164(/skill-tier/[1-9][0-9]*)?))", path):
            raise ValueError("Unapproved diagnostic endpoint")
        try:
            result = client.get(path, NAMESPACE, LOCALE)
            status, data = result.status, result.data if result.ok else None
        except Exception:
            status, data = 0, None
        report["observations"].append({"endpoint": path, "http_status": status,
            "checked_at": iso(utc_now()), "schema": schema_paths(data), "data": data})
        # Never retry; stop on credential, quota or source failures.
        if status in (0, 401, 403, 429) or status >= 500:
            halted = True
        return data

    if tier_only:
        # Sole link returned by the first four authorized requests, run 47913881496.
        read("/data/wow/profession/164/skill-tier/2938")
        report["fifth_request"] = "discovered_skill_tier_only"
        report["requests_used"] = len(report["observations"])
        report["halted"] = halted
        return report

    read("/data/wow/recipe/1653")
    read("/data/wow/recipe/4847")
    read("/data/wow/profession/index")
    profession = read("/data/wow/profession/164")
    if not halted:
        path = sole_skill_tier_path(profession)
        if path:
            read(path)
            report["fifth_request"] = "discovered_skill_tier"
        else:
            report["fifth_request"] = "skipped_no_single_valid_forever_tier"
    report["requests_used"] = len(report["observations"])
    report["halted"] = halted
    return report


def main():
    values = [os.environ.get(key) for key in ("BLIZZARD_CLIENT_ID", "BLIZZARD_CLIENT_SECRET")]
    if not all(values):
        raise SystemExit("Required credentials unavailable; no values logged")
    client = BlizzardClient(*values, "eu", 10)
    try:
        client.authenticate()
    except Exception:
        raise SystemExit("Authentication failed; no response or credentials logged")
    report = probe(client, tier_only=os.environ.get("PROBE_DATASET") == "recipe-skill-tier-only")
    write_json(Path("state/dungeon-probe.json"), report)
    print("Read-only recipe diagnostic complete; requests:", report["requests_used"],
          "HTTP:", [r["http_status"] for r in report["observations"]])
    print("Only static API data saved to the one-day diagnostic artifact; no collection or publication.")


if __name__ == "__main__":
    main()
