#!/usr/bin/env python3
"""Build the dependency-free static site."""

from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
DIST = ROOT / "dist"


def main() -> None:
    DIST.mkdir(parents=True, exist_ok=True)
    for source in WEB.iterdir():
        destination = DIST / source.name
        if source.is_dir():
            shutil.copytree(source, destination, dirs_exist_ok=True)
        else:
            shutil.copy2(source, destination)
    players = json.loads((ROOT / "players.json").read_text(encoding="utf-8"))
    validate_players(players)
    (DIST / "data").mkdir(exist_ok=True)
    (DIST / "data" / "players.json").write_text(json.dumps(players, ensure_ascii=False, indent=2), encoding="utf-8")
    shutil.copy2(ROOT / 'dungeons.json', DIST / 'data' / 'dungeons.json')
    # Remove only prior generated reference assets in this build's own data directory.
    reference_dir = DIST / 'data/reference'
    if reference_dir.exists():
        assert reference_dir.resolve().is_relative_to(DIST.resolve())
        for old in reference_dir.iterdir():
            if old.is_file() and re.fullmatch(r'(?:profession-\d+|dungeon-[a-z0-9-]+|license-[a-z]+)\.[a-f0-9]{12}\.(?:json|txt)',old.name):
                old.unlink()
    # Static reference catalog is validated before publication, not scraped at runtime.
    subprocess.run(["node", str(ROOT / "scripts/reference_catalog.cjs"), str(DIST / "data/catalog.json")],check=True,cwd=ROOT)
    catalog=json.loads((DIST / "data/catalog.json").read_text(encoding="utf-8"))
    art_version=hashlib.sha256((ROOT / "docs/game-assets.json").read_bytes()).hexdigest()[:12]
    version = hashlib.sha256((WEB / "app.js").read_bytes() + (WEB / "styles.css").read_bytes()).hexdigest()[:12]
    html = (DIST / "index.html").read_text(encoding="utf-8")
    html = html.replace('href="styles.css"', f'href="styles.css?v={version}"').replace('src="app.js"', f'src="app.js?v={version}"')
    for name in ("guides.js","growth.js"):
        stamp=hashlib.sha256((WEB/name).read_bytes()).hexdigest()[:12]
        html=html.replace(f'src="{name}"',f'src="{name}?v={stamp}"')
    html=html.replace('name="magaz-reference-version" content=""',f'name="magaz-reference-version" content="{catalog["reference_version"]}"')
    html=html.replace('name="magaz-art-version" content=""',f'name="magaz-art-version" content="{art_version}"')
    (DIST / "index.html").write_text(html, encoding="utf-8")
    data_file = DIST / "data" / "site.json"
    if not data_file.exists():
        data_file.parent.mkdir(parents=True, exist_ok=True)
        data_file.write_text(
            '{"schema_version":1,"guild":{"name":"Il Magazzino","region":"eu","ruleset":"PvP"},'
            '"generated_at":null,"last_success_at":null,"member_count":0,'
            '"scan":{"source":"Blizzard Profile API","status":"blocked",'
            '"message":"Esegui il collector con le credenziali Blizzard per pubblicare il primo roster reale."},'
            '"events":[],"members":[],"retention_days":30}\n',
            encoding="utf-8",
        )
    for name in ("site","dungeons","players"):
        file=DIST/"data"/(name+".json")
        file.write_text(json.dumps(json.loads(file.read_text(encoding="utf-8")),ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    snapshot=json.loads(data_file.read_text(encoding="utf-8"))
    snapshot,feature,stamp=project_snapshot(snapshot)
    for stale in (DIST/"data").glob("craftables.*.json"):
        stale.unlink()  # only prior generated feature files in this build's data directory
    name=f"craftables.{stamp}.json"
    (DIST/"data"/name).write_text(feature,encoding="utf-8")
    (DIST/"data/dashboard.json").write_text(json.dumps(snapshot,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    html=(DIST/"index.html").read_text(encoding="utf-8").replace('name="magaz-snapshot" content="data/site.json"','name="magaz-snapshot" content="data/dashboard.json"')
    (DIST/"index.html").write_text(html,encoding="utf-8")
    print(f"Build pronto in {DIST}")


def project_snapshot(source):
    """Split immutable recipe definitions from observed guild membership/freshness."""
    import copy
    snapshot=copy.deepcopy(source)
    definitions=[]; observed=[]
    item_file=ROOT/'reference/items.json'
    item_reference=json.loads(item_file.read_text(encoding="utf-8")) if item_file.exists() else {}
    used_items=set()
    for recipe in source.get("craftables",[]):
        definition={k:copy.deepcopy(v) for k,v in recipe.items() if k!="crafters"}
        membership={k:copy.deepcopy(recipe[k]) for k in ("recipe_id","profession_id","crafters") if k in recipe}
        timestamps={key:definition.get("crafted_item",{}).pop(key) for key in ("combat_stats_observed_at","combat_stats_checked_at") if key in definition.get("crafted_item",{})}
        if timestamps: membership["crafted_item"]=timestamps
        for item in [definition.get("crafted_item",{})]+definition.get("reagents",[]):
            iid=item.get("id") or item.get("item_id")
            if type(iid) is not int:continue
            used_items.add(str(iid));known=item_reference.get(str(iid),{})
            if not isinstance(item.get("name"),str) or not item["name"].strip() or re.match(r"^Item #\d+",item["name"]):
                if known.get("name"):item["name"]=known["name"]
        definitions.append(definition);observed.append(membership)
    definitions.sort(key=lambda r:(r.get("profession_id",0),r.get("recipe_id",0)))
    feature=json.dumps({"version":1,"recipes":definitions,"items":{id:item_reference[id] for id in sorted(used_items) if id in item_reference}},ensure_ascii=False,separators=(",",":"),sort_keys=True)
    stamp=hashlib.sha256(feature.encode()).hexdigest()[:12]
    snapshot["craftables"]=observed
    snapshot["craftable_catalog"]=f"data/craftables.{stamp}.json"
    return snapshot,feature,stamp

def validate_players(data):
    if data.get("version") != 1 or not isinstance(data.get("players"), list):
        raise ValueError("Invalid player mapping")
    ids, characters = set(), set()
    for player in data["players"]:
        if not isinstance(player.get("id"), str) or not player["id"] or player["id"] in ids:
            raise ValueError("Duplicate or missing player ID")
        if not isinstance(player.get("nickname"), str) or not player["nickname"].strip():
            raise ValueError("Missing nickname")
        members = player.get("character_ids")
        if not isinstance(members, list) or not members or not all(isinstance(m, str) and m for m in members):
            raise ValueError("Invalid character IDs")
        if len(members) != len(set(members)) or characters.intersection(members):
            raise ValueError("A character belongs to more than one player")
        if player.get("main_character_id") not in members:
            raise ValueError("Main must belong to player")
        ids.add(player["id"])
        characters.update(members)


if __name__ == "__main__":
    main()

