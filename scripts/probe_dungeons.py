"""One-off authenticated discovery; raw API evidence expires with its one-day artifact."""
import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from collector.collect import BlizzardClient, read_json, write_json, utc_now, iso


def main():
    if os.environ.get("PROBE_DATASET") in ("recipe-fields", "recipe-skill-tier-only"):
        from probe_recipes import main as recipe_main
        return recipe_main()
    config = read_json(Path('config.json'), {})
    values = [os.environ.get(key) for key in ('BLIZZARD_CLIENT_ID', 'BLIZZARD_CLIENT_SECRET')]
    if not all(values):
        raise SystemExit('Required credentials are unavailable')
    client = BlizzardClient(*values, 'eu', 20)
    try:
        client.authenticate()
    except Exception:
        raise SystemExit('Authentication failed; no credentials logged')
    observations = []
    if os.environ.get('PROBE_DATASET') == 'moon-audit':
        import urllib.parse
        from collector.collect import display_name, slugify
        roster = client.get('/data/wow/guild/il-magazzino/roster', config['namespace'], 'en_US')
        rows = []
        for entry in (roster.data or {}).get('members', []):
            character = entry.get('character') or {}
            name = display_name(character)
            if name not in ('Moon Nez', 'Wazza Gana'):
                continue
            links = []
            def visit(value):
                if isinstance(value, dict):
                    for key, child in value.items():
                        if key == 'href' and isinstance(child, str):
                            parsed = urllib.parse.urlsplit(child)
                            if parsed.hostname == 'eu.api.blizzard.com' and parsed.path.startswith('/profile/wow/character/'):
                                links.append(parsed.path)
                        else:
                            visit(child)
                elif isinstance(value, list):
                    for child in value:
                        visit(child)
            visit(entry)
            built = '/profile/wow/character/' + slugify(name)
            rows.append({'id': character.get('id'), 'name': name, 'level': character.get('level'),
                         'character_keys': list(character), 'supplied_paths': links, 'collector_path': built})
            for base in dict.fromkeys([built] + links):
                for suffix in ('', '/professions', '/equipment', '/achievements/statistics'):
                    response = client.get(base + suffix, config['namespace'], 'en_US')
                    data = response.data or {}
                    observations.append({'name': name, 'endpoint': base + suffix, 'http_status': response.status,
                                         'returned_id': data.get('id') or data.get('character', {}).get('id'),
                                         'keys': list(data), 'checked_at': iso(utc_now())})
        write_json(Path('state/dungeon-probe.json'), {'roster_http_status': roster.status, 'roster_rows': rows,
                                                    'host': 'eu.api.blizzard.com', 'namespace': config['namespace'],
                                                    'locale': 'en_US', 'observations': observations})
        print('Moon/control audit complete; selected public identifiers only; no baseline changed.')
        return
    if os.environ.get('PROBE_DATASET') == 'item-media':
        for item_id in (4326, 5193, 271098, 273025, 273805, 273825, 7048):
            endpoint = f'/data/wow/media/item/{item_id}'
            response = client.get(endpoint, 'static-forever-eu', 'en_US')
            observations.append({'item_id': item_id, 'endpoint': endpoint, 'http_status': response.status,
                                 'data': response.data})
        write_json(Path('state/dungeon-probe.json'), {'observations': observations})
        print('Item media probe complete; public game assets retained for one day.')
        return
    if os.environ.get('PROBE_DATASET') == 'character-fields':
        for slug in ('muriz-zone', 'wazza-gana'):
            for suffix in ('', '/equipment'):
                endpoint = f'/profile/wow/character/{slug}{suffix}'
                response = client.get(endpoint, config['namespace'], 'en_US')
                data = response.data or {}
                fields = {k: v for k, v in data.items() if any(part in k.lower() for part in ('race', 'gender', 'spec', 'talent', 'experience', 'xp')) or k == 'level'}
                if suffix:
                    fields['equipped_items'] = (data.get('equipped_items') or [])[:2]
                observations.append({'slug': slug, 'endpoint': endpoint, 'http_status': response.status,
                                     'keys': list(data), 'fields': fields})
        write_json(Path('state/dungeon-probe.json'), {'observations': observations})
        print('Character field probe complete; only selected public game fields are retained for one day.')
        return
    routes = [(None, '/data/wow/journal-instance/index', 'static-forever-eu')]
    for achievement in (62031, 62032, 62033):
        routes.append((None, f'/data/wow/achievement/{achievement}', 'static-forever-eu'))
    for slug in ('wazza-gana', 'muriz-zone', 'moon-nez'):
        for suffix in ('encounters', 'encounters/dungeons', 'achievements', 'statistics', 'achievements/statistics'):
            routes.append((slug, f'/profile/wow/character/{slug}/{suffix}', config['namespace']))
    for slug, endpoint, namespace in routes:
        response = client.get(endpoint, namespace, 'en_US')
        observations.append({'slug': slug, 'endpoint': endpoint, 'namespace': namespace,
            'http_status': response.status, 'ok': response.ok,
            'checked_at': iso(utc_now()), 'source_updated_at': response.headers.get('last-modified'),
            'data': response.data, 'error': None if response.ok else f'HTTP {response.status}'})
    write_json(Path('state/dungeon-probe.json'), {'observations': observations})
    print('Probe complete; evidence is retained only in the one-day artifact.')


if __name__ == '__main__':
    main()
