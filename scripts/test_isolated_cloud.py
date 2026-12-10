"""Guardrails for write acceptance on a separately provisioned synthetic Worker/D1.

No production credentials are read. Isolated acceptance now signs in with Battle.net,
so the browser write journey is run manually after these checks pass.
"""
import json
import os
from pathlib import Path
import re

config_path = Path('state/acceptance/wrangler.json')
config = json.loads(config_path.read_text(encoding='utf-8'))
production = Path('backend/wrangler.toml').read_text(encoding='utf-8')
assert config['name'] == 'guildbase-acceptance'
assert config['d1_databases'][0]['database_id'] not in re.findall(r'database_id\s*=\s*"([^"]+)"', production)
assert config['vars']['ALLOWED_ORIGINS'] == 'http://127.0.0.1:8082'
assert {m['id'] for m in config['vars']['TEST_ROSTER']['members']} == {'1', '2', '3', '4'}
url = os.environ['GUILDBASE_ACCEPTANCE_API_URL'].rstrip('/')
assert url.startswith('https://guildbase-acceptance.') and url.endswith('.workers.dev')
print('Isolated cloud acceptance ready; production credentials untouched.', flush=True)
print('Sign in with Battle.net at ' + url + '/app/ to run the write journey.', flush=True)
