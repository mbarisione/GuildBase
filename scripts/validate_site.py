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
    assert re.search(r"publicJSON\(\s*DATA_ROOT\s*\+\s*[\"']data/site\.json[\"']", js)
    assert '"scans"' not in (root / 'data/site.json').read_text(encoding='utf-8')


if __name__ == '__main__':
    validate()
    print('Public bundle and repository-relative paths valid')
