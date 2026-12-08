"""Validate the public bundle and relative paths before uploading to Pages."""
import json
import re
from pathlib import Path


def validate(root=Path('dist')):
    allowed = {'index.html', 'app.js', 'growth.js', 'guides.js', 'styles.css', 'favicon.svg', 'service.json', 'data/site.json', 'data/players.json', 'data/dungeons.json', 'logo-light.svg', 'logo-dark.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'}
    # Only the reviewed, vendored game icons belong in the public bundle.
    manifest = json.loads((Path(__file__).resolve().parents[1] / 'docs/game-assets.json').read_text(encoding='utf-8'))
    allowed.update('assets/game/' + name + '.jpg' for name in manifest['assets'])
    import hashlib
    for name, item in manifest['assets'].items():
        assert hashlib.sha256((root / 'assets/game' / (name + '.jpg')).read_bytes()).hexdigest() == item['sha256']
    html=(root/'index.html').read_text(encoding='utf-8')
    version=re.search(r'name="magaz-reference-version" content="([a-f0-9]{12})"',html)
    if version:
        allowed.add('data/catalog.json')
        allowed.add('data/dashboard.json')
        dashboard=json.loads((root/'data/dashboard.json').read_text(encoding='utf-8'))
        feature=dashboard['craftable_catalog']
        assert re.fullmatch(r'data/craftables\.[a-f0-9]{12}\.json',feature)
        allowed.add(feature)
        body=(root/feature).read_bytes()
        assert hashlib.sha256(body).hexdigest()[:12] in feature
        recipes=json.loads(body)['recipes']
        assert all('crafters' not in r for r in recipes)
        assert all(set(r.get('crafted_item',{}))<=set(('combat_stats_observed_at','combat_stats_checked_at')) for r in dashboard['craftables'])
        ids=[(r['profession_id'],r['recipe_id']) for r in recipes]
        assert len(set(ids))==len(ids)
        assert all(set(r)<=set(('recipe_id','profession_id','crafters','crafted_item')) for r in dashboard['craftables'])
        reference=json.loads((root/'data/catalog.json').read_text(encoding='utf-8'))
        assert reference['reference_version']==version[1] and len(reference['dungeons'])==35
        assert len({d['id'] for d in reference['coverage']})==35
        partitioned=reference.get('reference') or {}
        paths=[info['path'] for kind in ('professions','dungeons') for info in partitioned.get(kind,{}).values()]
        paths += [source['license_path'] for source in partitioned.get('sources',{}).values()]
        for path in paths:
            assert re.fullmatch(r'data/reference/(?:profession-\d+|dungeon-[a-z0-9-]+|license-(?:libprofessiondb|allthethings|everythingquests|norgannondb|eglink|wowsimsforever|classicitems))\.[a-f0-9]{12}\.(?:json|txt)',path)
            body=(root/path).read_bytes()
            assert hashlib.sha256(body).hexdigest()[:12] in path
            allowed.add(path)
        assert 'reference' not in dashboard  # no full catalog in initial observations

        for name in ('growth.js','guides.js'):
            stamp=hashlib.sha256((root/name).read_bytes()).hexdigest()[:12]
            assert f'src="{name}?v={stamp}"' in html
    actual = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    if actual != allowed:
        raise ValueError('Unexpected or missing public files')
    data = json.loads((root / 'data/site.json').read_text(encoding='utf-8'))
    if data['scan']['status'] not in {'ok', 'partial'} or not data['members']:
        raise ValueError('No usable roster')
    if data['member_count'] != len(data['members']):
        raise ValueError('Roster count mismatch')
    catalog = json.loads((root / 'data/dungeons.json').read_text(encoding='utf-8'))
    assert len({d['id'] for d in catalog['dungeons']}) == len(catalog['dungeons'])
    assert all(d['source'] in catalog['sources'] for d in catalog['dungeons'])
    html = (root / 'index.html').read_text(encoding='utf-8')
    js = (root / 'app.js').read_text(encoding='utf-8')
    assert re.search(r'href="styles\.css(?:\?v=[a-f0-9]+)?"', html)
    assert re.search(r'src="app\.js(?:\?v=[a-f0-9]+)?"', html)
    assert "publicJSON(DATA_ROOT + SNAPSHOT_PATH)" in js or re.search(r"publicJSON\(\s*DATA_ROOT\s*\+\s*[\"']data/site\.json[\"']", js)
    assert '"scans"' not in (root / 'data/site.json').read_text(encoding='utf-8')


if __name__ == '__main__':
    validate()
    print('Public bundle and repository-relative paths valid')
