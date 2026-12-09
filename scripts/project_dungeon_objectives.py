"""Project objective-location evidence from the existing pinned offline cache.
No acquisition. Preparation/prerequisite rows are preserved unchanged.
"""
import json
from pathlib import Path
from archive_lua import packed, table

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "norgannondb:d3d144a8b2d32ae7fb6a0390141f35b3aa55d216"

def generate():
    raw = ROOT / "artifacts/reference-archive/norgannondb/data"
    nodes = {kind: packed((raw / (kind + ".lua")).read_text(encoding="utf-8")) for kind in ("quests", "npcs", "items", "objects")}
    instances = table((raw / "world.lua").read_text(encoding="utf-8"), "instances")
    def vals(value):
        return list(value.values()) if isinstance(value, dict) else value or []
    def at(node, area):
        return node.get("zone") == area or str(area) in node.get("spawns", {}) or area in node.get("spawns", {})
    def objective(rawquest, area):
        objectives = rawquest.get("objectives", {})
        if not area or not objectives:
            return False
        for npc in vals(objectives.get("npcs", {})):
            ident = npc.get("id") if isinstance(npc, dict) else npc
            if at(nodes["npcs"].get(ident, {}), area): return True
        for obj in vals(objectives.get("objects", {})):
            ident = obj.get("id") if isinstance(obj, dict) else obj
            if at(nodes["objects"].get(ident, {}), area): return True
        if at(objectives.get("explore", {}), area): return True
        for item in vals(objectives.get("items", {})):
            ident = item.get("id") if isinstance(item, dict) else item
            drops = nodes["items"].get(ident, {}).get("drops", {})
            for kind in ("npcs", "objects"):
                for entity in drops.get(kind, {}):
                    if at(nodes[kind].get(int(entity), {}), area): return True
        return False
    report = {}
    for path in sorted((ROOT / "reference/dungeons").glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        instance = instances.get(data.get("source_key"), {})
        area = instance.get("area")
        # Shared wings cannot safely be assigned from the parent instance alone.
        if data.get("shared_instance_scope"): area = None
        details = []
        rows = {q["id"]: q for q in data.get("quests", [])}
        eligible = {i for i in rows if objective(nodes["quests"].get(i, {}), area)}
        # Explicit verified quest-drop -> boss relationships are independent of
        # missing area/spawn metadata in new Forever instances.
        bosses = {b.get("npc_id") for b in data.get("bosses", [])}
        eligible.update(drop["quest_id"] for drop in data.get("drops", []) if drop.get("status") == "forever_verified" and drop.get("quest_id") in rows and drop.get("npc_id") in bosses)
        def ancestors(ident, seen=None):
            seen = set() if seen is None else seen
            for prior in rows.get(ident, {}).get("prerequisite_ids", []):
                if prior not in seen:
                    seen.add(prior); ancestors(prior, seen)
            return seen
        # Keep the last in-instance objective on each branch, never an outside turn-in.
        earlier = set().union(*(ancestors(i) & eligible for i in eligible)) if eligible else set()
        for ident in sorted(eligible - earlier):
            q = rows[ident]
            details.append({**q, "is_chain": bool(ancestors(ident)), "objective_evidence": {"source": SOURCE, "area_id": area, "status": "classic_inherited" if area else "forever_verified"}})
        data.pop("detail_quests", None)
        data["detail_quest_ids"] = [q["id"] for q in details]
        data["detail_chain_ids"] = [q["id"] for q in details if q["is_chain"]]
        data["detail_objective_evidence"] = {"source": SOURCE, "area_id": area, "verified_drop_quest_ids": sorted({drop["quest_id"] for drop in data.get("drops", []) if drop.get("status") == "forever_verified" and drop.get("quest_id") in rows and drop.get("npc_id") in bosses})}
        data["detail_quest_policy"] = "Verified objective NPC/object/drop/exploration in the instance area; unknown and shared-wing objectives omitted. Preparation catalog unchanged."
        path.write_text(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
        report[data["id"]] = [q["id"] for q in details]
    return report

if __name__ == "__main__":
    report = generate()
    print(json.dumps({"dungeons": len(report), "objective_quests": sum(map(len, report.values())), "deadmines": report.get("the-deadmines"), "razorfen_kraul": report.get("razorfen-kraul")}))
