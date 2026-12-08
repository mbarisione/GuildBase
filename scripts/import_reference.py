"""Reproducible offline normalization of pinned archives and acquired Blizzard facts."""
import argparse
import collections
import hashlib
import json
import math
import re
import sys
import zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from reference_lua import Reader, call, values, walk
import reference_overrides

ROOT = Path(__file__).resolve().parents[1]
PINS = {
    'libprofessiondb': ('1.10.1', 'fa3add2bf667b1499cdac7f9c0abe323571620536ec72ee26c6dec26d3ae98d6'),
    'allthethings': ('64b17f0be6d062412de564cd20f739c1241a0743', 'c55d44873bb4f0cea6f58a78373f353e6545c13021531a5cf550b1e1f7e09d1d'),
    'everythingquests': ('982c5bc6f4a2e43b59ad1e590394ff4bde448af7', 'b0ad2a7c577b520721f98bfa0b295c5460b6c916763be151fc644296566b9e4c'),
}
CRAFTING = {129, 164, 165, 171, 185, 197, 202, 333}
# Stable instance identities; wing scopes remain explicitly shared, not inferred.
SCOPES = {
    2999: ['ruins-of-lordaeron'], 3065: ['hall-of-thanes'],
    227: ['blackfathom-deeps'], 226: ['ragefire-chasm'], 64: ['shadowfang-keep'], 63: ['the-deadmines'],
    238: ['stormwind-stockade'], 240: ['wailing-caverns'], 228: ['blackrock-depths'],
    229: ['lower-blackrock-spire', 'upper-blackrock-spire'],
    230: ['dire-maul-east', 'dire-maul-west', 'dire-maul-north'],
    231: ['gnomeregan'], 232: ['maraudon'], 233: ['razorfen-kraul'], 234: ['razorfen-downs'],
    316: ['scarlet-monastery-graveyard', 'scarlet-monastery-library', 'scarlet-monastery-armory', 'scarlet-monastery-cathedral'],
    246: ['scholomance'], 236: ['stratholme-live', 'stratholme-dead'],
    237: ['temple-of-atalhakkar'], 239: ['uldaman'], 241: ['zul-farrak'],
}


def compact(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes((json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')) + '\n').encode('utf-8'))


def load_archive(directory, name):
    data = (directory / (name + '.zip')).read_bytes()
    if hashlib.sha256(data).hexdigest() != PINS[name][1]: raise ValueError('Unpinned archive: ' + name)
    return zipfile.ZipFile(directory / (name + '.zip'))


def text(z, suffix):
    matches = [n for n in z.namelist() if n.endswith(suffix)]
    if len(matches) != 1: raise ValueError('Ambiguous/missing archive path: ' + suffix)
    return z.read(matches[0]).decode('utf-8-sig').replace('\r', '')


def body(node):
    args = node.get('args', [])
    return args[1] if len(args) > 1 and isinstance(args[1], dict) else {}


def positive(value):
    return type(value) is int and value > 0


def native_professions(z):
    result = []
    vendor_text = text(z, 'Data/Forever/_core/VendorSources.lua')
    vendors = call(vendor_text, 'lib:LoadSources')[0]
    vendor_names = call(vendor_text, 'lib:LoadSourceNames')[0]
    vendor_costs = call(vendor_text, 'lib:LoadVendorCosts')[0]
    hidden = call(text(z, 'Data/Forever/_core/HiddenRecipes.lua'), 'lib:LoadHiddenRecipes')[0]
    for path in z.namelist():
        if '/Data/Forever/_core/' not in path or not path.endswith('.lua'): continue
        content = z.read(path).decode('utf-8-sig').replace('\r', '')
        core = call(content, 'lib:LoadCore')
        if not core: continue
        pid, records = core
        names = call(z.read(path.replace('/_core/', '/enUS/')).decode('utf-8-sig'), 'lib:LoadNames')[1]
        borrowed = call(content, 'lib:LoadBorrowed')
        borrowed_ids = set(values(borrowed[2])) if borrowed and borrowed[:2] == ['requiredSkill', 'Vanilla'] else set()
        for sid, row in records.items():
            if not positive(sid): continue
            reagents = row.get('reagents')
            result.append({'profession_id': pid, 'spell_id': sid, 'name': names.get(sid, {}).get('name'),
                'item_id': row.get('craftedItemId'), 'materials': sorted(reagents.items()) if isinstance(reagents, dict) else None,
                'difficulty': values(row.get('difficulty')), 'learn_skill': None if sid in borrowed_ids else row.get('requiredSkill'),
                'required_skill_status': 'unknown' if sid in borrowed_ids else 'forever_verified',
                'excluded_borrowed_learning_requirement': sid in borrowed_ids, 'hidden_classic': bool(hidden.get(sid)),
                'required_spec': row.get('requiredSpec'), 'teaching_item_id': row.get('itemId') if positive(row.get('itemId')) else None,
                'vendors': [{'id': nid, 'name': vendor_names.get(nid),
                    'cost_parts': values(vendor_costs.get(sid, {}).get(nid)),
                    'npc_url': f'https://questing.wiki/wow-forever/npcs/{nid}/'}
                    for nid in values(vendors.get(sid, {}).get('v'))], 'client_build': '1.60.1.70938'})
    return result


def signature(pid, item, name, materials):
    if not positive(pid) or not positive(item) or not isinstance(name, str) or not materials: return None
    if not all(positive(i) and positive(q) for i, q in materials): return None
    if len({i for i, _ in materials}) != len(materials): return None
    return (pid, item, name, tuple(sorted(materials)))


def quantity(data):
    obj = data.get('crafted_quantity', {})
    def valid(n): return type(n) in (int, float) and math.isfinite(n) and n > 0 and n == int(n)
    if valid(obj.get('value')): return int(obj['value']), int(obj['value'])
    lo, hi = obj.get('minimum'), obj.get('maximum')
    if valid(lo) and valid(hi) and lo <= hi: return int(lo), int(hi)
    return None, None


def reconcile(state, native, legacy):
    by_native = collections.defaultdict(list)
    by_output = collections.defaultdict(list)
    for row in native:
        key = signature(row['profession_id'], row['item_id'], row['name'], row['materials'])
        if key: by_native[key].append(row)
        if positive(row['item_id']): by_output[(row['profession_id'], row['item_id'])].append(row['spell_id'])
    by_blizzard = collections.defaultdict(list)
    definitions = []
    for pid, members in state['memberships'].items():
        for rid, membership in members.items():
            response = state['responses'].get('/data/wow/recipe/' + rid, {})
            data = response.get('data')
            if response.get('status') != 200 or not isinstance(data, dict) or data.get('id') != int(rid): continue
            raw = data.get('reagents')
            reagents = []
            complete = isinstance(raw, list)
            for r in raw or []:
                item = r.get('reagent', {})
                if not positive(item.get('id')) or not positive(r.get('quantity')): complete = False; continue
                reagents.append({'id': item['id'], 'name': item.get('name') or 'Item #' + str(item['id']), 'quantity': r['quantity']})
            output = data.get('crafted_item', {})
            key = signature(int(pid), output.get('id'), data.get('name'), [(r['id'], r['quantity']) for r in reagents]) if complete else None
            lo, hi = quantity(data)
            row = {'id': int(rid), 'profession_id': int(pid), 'name': data.get('name'), 'item_id': output.get('id'),
                'materials': reagents, 'yield_min': lo, 'yield_max': hi, 'yield': lo if lo == hi else None,
                'tier_id': membership['tier_id'], 'category': membership['category'], 'status': 'forever_verified',
                'observed_in_forever': membership['forever_observed'], 'source': 'https://develop.battle.net/documentation/world-of-warcraft/game-data-apis',
                'planner_eligible': False, 'mapping': 'unknown', 'key': key}
            definitions.append(row)
            if key: by_blizzard[key].append(row)
    rejected = []
    for row in definitions:
        key = row.pop('key'); candidates = by_native.get(key, [])
        reason = None
        if not key: reason = 'incomplete_signature'
        elif len(candidates) != 1 or len(by_blizzard[key]) != 1: reason = 'ambiguous_or_unmatched_signature'
        if reason:
            rejected.append({'recipe_id': row['id'], 'profession_id': row['profession_id'], 'reason': reason,
                             'candidate_spells': [x['spell_id'] for x in candidates], 'signature': key,
                             'matching_blizzard_ids': [r['id'] for r in by_blizzard.get(key, [])],
                             'output_candidates_not_authoritative': by_output.get((row['profession_id'], row['item_id']), [])})
            row['mapping'] = 'conflicting' if candidates else 'unknown'
            continue
        n = candidates[0]
        previous = next((r for r in legacy if r['id'] == row['id'] and r['profession_id'] == row['profession_id']), None)
        if previous and positive(previous.get('spell_id')) and previous['spell_id'] != n['spell_id']:
            row['mapping'] = 'conflicting'
            rejected.append({'recipe_id': row['id'], 'profession_id': row['profession_id'],
                             'reason': 'explicit_reference_conflict', 'explicit_spell_id': previous['spell_id'],
                             'candidate_spells': [n['spell_id']], 'signature': key})
            continue
        row.update(spell_id=n['spell_id'], mapping='derived_exact', mapping_status='bidirectional_unique',
                   native_build=n['client_build'], required_spec=n['required_spec'], learn_skill=n['learn_skill'],
                   learning_status=n['required_skill_status'], teaching_item_id=n['teaching_item_id'], hidden_classic=n.get('hidden_classic', False))
        # Preserve the pre-existing explicit reference and independently verified learning record.
        previous = next((r for r in legacy if r['id'] == row['id'] and r['profession_id'] == row['profession_id']), None)
        if previous and previous.get('spell_id') == n['spell_id']: row['mapping'] = 'explicit_reference'
        if previous and previous.get('learning', {}).get('verified'):
            row['learning'] = previous['learning']; row['learning_status'] = 'forever_verified'
            if positive(previous.get('learn_skill')): row['learn_skill'] = previous['learn_skill']
        elif n['vendors']:
            row['learning'] = {'verified': True, 'method': 'vendor', 'vendors': n['vendors'], 'fee_verified': False}
            choices = [(sum(part['g'] for part in v['cost_parts']), v) for v in n['vendors']
                       if v['cost_parts'] and all(type(part.get('g')) is int and part['g'] >= 0 for part in v['cost_parts'])]
            if choices:
                fee, vendor = min(choices, key=lambda x: (x[0], x[1]['id']))
                row['learning'].update(fee_verified=True, fee_copper=fee, selected_vendor_id=vendor['id'])
        tiers = n['difficulty']
        if len(tiers) == 4 and all(type(x) is int for x in tiers):
            orange, yellow, green, grey = tiers
            row.update(orange=orange, yellow=yellow, green=green, grey=grey)
            start = yellow if orange == 1 and (n['learn_skill'] is None or n['required_skill_status'] != 'forever_verified') else orange
            row['model_start'] = max(1, start)
            good = 1 <= row['model_start'] <= yellow <= green < grey and row['model_start'] < 300
            row['planner_eligible'] = bool(good and row['profession_id'] in CRAFTING and row['yield'] and row['materials'] and not n['required_spec'] and (not n.get('hidden_classic') or row['observed_in_forever'] or n['vendors']))
        if not row['planner_eligible']:
            row['planner_exclusion'] = 'missing_or_unsupported_yield_mapping_thresholds_specialization_or_noncrafting'
    return definitions, rejected


def dungeon_records(z, baseline):
    content = text(z, 'db/Camelot/Categories/Instances.lua')
    start = re.search(r'categories\.Instances\s*=\s*', content).end()
    tree = Reader(content[start:]).value()
    records, npcs = {}, {}
    def remember_npc(nid, provenance):
        value = npcs.setdefault(str(nid), {'id': nid, 'status': provenance})
        if provenance == 'forever_verified': value['status'] = provenance
        return value
    dungeon_ids = {d['id'] for d in baseline['dungeons']}
    for instance, _ in walk(tree):
        if instance.get('call') != 'inst' or instance['args'][0] not in SCOPES: continue
        iid = instance['args'][0]; scopes = SCOPES[iid]
        # Match only existing canonical slugs; report missing aliases rather than creating routes.
        matched = [s for s in scopes if s in dungeon_ids]
        state = 'forever_verified' if body(instance).get('awp') == 16001 else 'classic_inherited'
        encounters, quests, containers = {}, {}, {}
        for node, ancestors in walk(instance):
            args = node.get('args', []); b = body(node)
            if not args or not positive(args[0]): continue
            ancestry = [body(x) for x in ancestors] + [b]
            coords = b.get('coords') if isinstance(b.get('coords'), dict) else {}
            row_state = 'forever_verified' if any(x.get('awp') == 16001 for x in ancestry) else state
            if any(type(x.get('awp')) is int and x['awp'] > 16001 for x in ancestry): continue
            # Keep numeric IDs and coordinates, never lore, description, art or callbacks.
            if node.get('call') == 'e' and positive(b.get('npcID')):
                nid = b['npcID']; encounters[nid] = {'npc_id': nid, 'encounter_id': args[0], 'status': row_state}
                remember_npc(nid, row_state)
            if node.get('call') == 'n':
                containers[args[0]] = {'npc_id': args[0], 'status': state, 'role': 'unclassified_npc'}
                remember_npc(args[0], row_state)
            if node.get('call') != 'q': continue
            faction = next((x.get('r') for x in reversed(ancestry) if x.get('r') in (1, 2)), None)
            pickup = [i for i in values(b.get('qgs')) if positive(i)]
            for nid in pickup:
                remember_npc(nid, row_state)
                if coords and len(pickup) == 1:
                    locations = npcs[str(nid)].setdefault('coordinates', {})
                    for mid, points in coords.items():
                        dest = locations.setdefault(mid, {})
                        for point in values(points):
                            if point not in dest.values(): dest[len(dest) + 1] = point
            quests[args[0]] = {'id': args[0], 'quest_ids': [args[0]], 'name': 'Quest #' + str(args[0]),
                'faction': {1: 'Horde', 2: 'Alliance', None: 'Both'}[faction], 'faction_verified': True,
                'pickup_npc_ids': pickup, 'prerequisite_ids': [i for i in values(b.get('sourceQuests')) if positive(i)],
                'minimum_level': b.get('lvl'), 'availability_flags': sorted({x['u'] for x in ancestry if type(x.get('u')) is int}), 'status': row_state, 'source': 'allthethings', 'pickup_coordinates': coords,
                'first_quest_url': f'https://questing.wiki/wow-forever/quests/{args[0]}/', 'destination_status': 'id_route_unverified'}
        for slug in matched:
            records[slug] = {'id': slug, 'instance_id': iid, 'status': state, 'shared_instance_scope': scopes if len(scopes) > 1 else [],
                'bosses': [{'name': 'NPC #' + str(nid), 'npc_id': nid, 'npc_url': f'https://questing.wiki/wow-forever/npcs/{nid}/', **row} for nid, row in sorted(encounters.items())],
                'quests': [v for _, v in sorted(quests.items())], 'npc_containers': [v for _, v in sorted(containers.items())],
                'partial': True, 'source': 'allthethings', 'unverified_names': True, 'entrance_coordinates': body(instance).get('coords', {})}
    return records, npcs


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--archives', type=Path, required=True)
    parser.add_argument('--responses', type=Path)
    parser.add_argument('--out', type=Path, default=ROOT / 'reference')
    options = parser.parse_args()
    out = options.out; manifest = {'version': 1, 'sources': {}, 'professions': {}, 'dungeons': {}, 'exclusions': [
        'LibProfessionDB Sources.lua and SourceNames.lua: emulator-derived data rights unresolved; excluded',
        'EverythingQuests inherited Classic quest/NPC/location tables: upstream dump rights unresolved; excluded',
        'All addon executables, lore, descriptive content, fonts and artwork excluded',
        'Combined-instance wings retain explicit shared scope; no invented wing association',
    ]}
    archives = {name: load_archive(options.archives, name) for name in PINS}
    for name, z in archives.items():
        notice = text(z, '/LICENSE'); (out / 'licenses').mkdir(parents=True, exist_ok=True)
        (out / 'licenses' / (name + '-MIT.txt')).write_bytes(notice.encode('utf-8'))
        manifest['sources'][name] = {'attribution': {'libprofessiondb': '2026 Pimptasty', 'allthethings': '2026 AllTheThings WoW Addon', 'everythingquests': '2026 Wheelbarrel00'}[name], 'version': PINS[name][0], 'archive_sha256': PINS[name][1], 'license': 'MIT', 'license_sha256': hashlib.sha256(notice.encode()).hexdigest()}
    baseline = json.loads((ROOT / 'dungeons.json').read_text(encoding='utf-8'))
    dungeon, npcs = dungeon_records(archives['allthethings'], baseline)
    verification_path = ROOT / 'reference/verified-overrides.json'
    verification = None
    if verification_path.exists():
        verification, manifest['verified_overrides'] = reference_overrides.load(verification_path)
        reference_overrides.dungeons(dungeon, npcs, verification)
    for slug, data in dungeon.items():
        compact(out / 'dungeons' / (slug + '.json'), data)
        manifest['dungeons'][slug] = {'bosses': len(data['bosses']), 'quests': len(data['quests']), 'scope': data['shared_instance_scope'], 'status': data['status']}
    compact(out / 'npcs.json', npcs)
    eq = archives['everythingquests']
    def available(flavor):
        content = text(eq, 'Data/QuestAvailable_' + flavor + '.lua')
        match = re.search(r'ns.CLASSIC_QUEST_AVAILABLE\s*=\s*', content)
        return Reader(content[match.end():]).value()
    classic, forever = available('Classic'), available('Forever')
    new_ids = sorted(set(forever['names']) - set(classic['names']))
    supplement = [{'id': qid, 'name': forever['names'][qid], 'status': 'unknown',
                   'provenance': 'Forever-only capture supplement; not present in shipped Classic base',
                   'gates_packed': forever.get('gates', {}).get(qid), 'source': 'everythingquests'} for qid in new_ids]
    compact(out / 'quest-supplement.json', supplement)
    manifest['unassigned_forever_quests'] = len(supplement)
    if options.responses:
        state = json.loads(options.responses.read_text(encoding='utf-8'))
        native = native_professions(archives['libprofessiondb'])
        import subprocess
        legacy = json.loads(subprocess.check_output(['node', '-e', "console.log(JSON.stringify(require('./web/growth.js').recipes))"], cwd=ROOT, text=True))
        definitions, rejected = reconcile(state, native, legacy)
        if verification: reference_overrides.recipes(definitions, verification)
        unavailable = [{'endpoint': endpoint, 'http_status': entry.get('status'), 'checked_at': entry.get('checked_at')} for endpoint, entry in state['responses'].items() if entry.get('status') != 200 or not isinstance(entry.get('data'), dict)]
        compact(out / 'acquisition-failures.json', unavailable)
        manifest['blizzard'] = {'status': 'partial_sources' if state['status'] == 'complete' and unavailable else state['status'], 'unavailable': len(unavailable), 'checked_at': state['checked_at'], 'requests': state['requests_this_execution'],
                                 'namespace': 'static-forever-eu', 'locale': 'en_US',
                                 'build_namespaces': sorted({re.search(r'namespace=([^&]+)', e['data'].get('_links', {}).get('self', {}).get('href', ''))[1] for e in state['responses'].values() if e.get('status') == 200 and isinstance(e.get('data'), dict) and 'namespace=' in e['data'].get('_links', {}).get('self', {}).get('href', '')})}
        for pid in sorted({r['profession_id'] for r in definitions}):
            group = [r for r in definitions if r['profession_id'] == pid]
            eligible = [r for r in group if r['planner_eligible']]
            intervals = sorted({(r['model_start'], min(300, r['grey'])) for r in eligible})
            merged = []
            for a, b in intervals:
                if merged and a <= merged[-1][1]: merged[-1][1] = max(b, merged[-1][1])
                else: merged.append([a, b])
            ranges = {str(b): [r['id'] for r in eligible if r['model_start'] < b + 10 and r['grey'] > b] for b in range(0, 300, 10)}
            compact(out / 'professions' / (str(pid) + '.json'), {'profession_id': pid, 'recipes': group, 'skill_index': ranges, 'intervals': merged})
            manifest['professions'][str(pid)] = {'records': len(group), 'eligible': len(eligible), 'mapped': sum('spell_id' in r for r in group), 'intervals': merged}
        compact(out / 'reconciliation.json', {'rejected': rejected, 'method': 'unique bidirectional exact profession/output/name/complete-reagent signature; derived, not official Blizzard mapping'})
        compact(out / 'native-abilities.json', {'records': native})
        manifest['counts'] = {'native_abilities': len(native), 'definitions': len(definitions), 'eligible': sum(r['planner_eligible'] for r in definitions),
            'derived_exact': sum(r['mapping'] == 'derived_exact' for r in definitions), 'explicit_reference': sum(r['mapping'] == 'explicit_reference' for r in definitions),
            'rejected': len(rejected), 'variable_or_unknown_yield': sum(r['yield'] is None for r in definitions)}
    compact(out / 'manifest.json', manifest)
    print(json.dumps({'professions': manifest['professions'], 'dungeons': len(dungeon), 'npc_ids': len(npcs), 'counts': manifest.get('counts')}))


if __name__ == '__main__': main()
