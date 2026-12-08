import contextlib
import copy
import io
import json
import os
import shutil
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urljoin

from collector.collect import prune_state
from scripts import cloud_run
from scripts.validate_site import validate
from scripts.build import validate_players
import test_collector as fixtures
from test_collector import FakeClient, CONFIG, NOW, result

ROOT = Path(__file__).resolve().parents[1]


class DeploymentTests(unittest.TestCase):
    def test_shared_player_configuration_rejects_ambiguous_assignments(self):
        player = {"id": "p1", "nickname": "Test", "character_ids": ["101"], "main_character_id": "101"}
        validate_players({"version": 1, "players": [player]})
        with self.assertRaises(ValueError):
            validate_players({"version": 1, "players": [player, {**player, "id": "p2"}]})
        with self.assertRaises(ValueError):
            validate_players({"version": 1, "players": [{**player, "main_character_id": "missing"}]})

    def test_state_survives_partial_then_outage_and_publication_is_preserved(self):
        factory = fixtures.CollectorTests()
        with tempfile.TemporaryDirectory() as directory:
            old_cwd = Path.cwd()
            try:
                os.chdir(directory)
                Path('config.json').write_text(json.dumps(CONFIG), encoding='utf-8')
                responses = factory.scan_responses()
                responses['/profile/wow/character/muriz-zone'] = result({}, ok=False)
                with patch.dict(os.environ, {'BLIZZARD_CLIENT_ID': 'fixture', 'BLIZZARD_CLIENT_SECRET': 'fixture'}), patch.object(cloud_run, 'BlizzardClient', return_value=FakeClient(responses)), patch.object(cloud_run, 'utc_now', return_value=NOW), contextlib.redirect_stdout(io.StringIO()):
                    cloud_run.main()
                baseline = Path('dist/data/site.json').read_bytes()
                self.assertEqual(json.loads(baseline)['scan']['status'], 'partial')
                responses = factory.scan_responses()
                responses['/data/wow/guild/il-magazzino/roster'].data['members'][0]['character']['level'] = 27
                responses['/profile/wow/character/muriz-zone'].data['level'] = 27
                with patch.dict(os.environ, {'BLIZZARD_CLIENT_ID': 'fixture', 'BLIZZARD_CLIENT_SECRET': 'fixture'}), patch.object(cloud_run, 'BlizzardClient', return_value=FakeClient(responses)), patch.object(cloud_run, 'utc_now', return_value=NOW + timedelta(hours=3)), contextlib.redirect_stdout(io.StringIO()):
                    cloud_run.main()
                state = json.loads(Path('state/latest.json').read_text(encoding='utf-8'))
                self.assertEqual(len(state['events']), 1)
                working = Path('dist/data/site.json').read_bytes()
                with patch.dict(os.environ, {'BLIZZARD_CLIENT_ID': 'fixture', 'BLIZZARD_CLIENT_SECRET': 'fixture'}), patch.object(cloud_run, 'BlizzardClient', return_value=FakeClient({})), patch.object(cloud_run, 'utc_now', return_value=NOW + timedelta(hours=6)), contextlib.redirect_stdout(io.StringIO()):
                    cloud_run.main()
                self.assertEqual(Path('dist/data/site.json').read_bytes(), working)
                state = json.loads(Path('state/latest.json').read_text(encoding='utf-8'))
                self.assertEqual(state['scans'][-1]['requests'][0]['http_status'], 503)
            finally:
                os.chdir(old_cwd)

    def test_stale_datasets_expire_despite_fresh_roster(self):
        state = fixtures.CollectorTests().first_state()
        state['members']['101']['last_seen_at'] = (NOW + timedelta(days=31)).isoformat()
        prune_state(state, NOW + timedelta(days=31), 29)
        self.assertEqual(state['members']['101']['primary_professions'], [])
        self.assertEqual(state['members']['101']['equipment'], [])

    def test_repository_subpath_bundle_and_upload_allowlist(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in ('index.html', 'app.js', 'growth.js', 'guides.js', 'styles.css', 'favicon.svg', 'service.json', 'logo-light.svg', 'logo-dark.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest'):
                shutil.copy2(ROOT / 'web' / name, root / name)
            (root / 'data').mkdir()
            shutil.copytree(ROOT / 'web/assets', root / 'assets')
            shutil.copy2(ROOT / 'tests/fixtures/site.json', root / 'data/site.json')
            shutil.copy2(ROOT / 'players.json', root / 'data/players.json')
            shutil.copy2(ROOT / 'dungeons.json', root / 'data/dungeons.json')
            validate(root)
            for path in ('styles.css', 'app.js', 'data/site.json'):
                self.assertEqual(urljoin('https://example.github.io/GuildBase/', path),
                                 'https://example.github.io/GuildBase/' + path)
            (root / 'latest.json').write_text('{}')
            with self.assertRaises(ValueError):
                validate(root)

    def test_no_data_or_blocked_result_cannot_publish(self):
        for status in ('error', 'blocked'):
            self.assertFalse(cloud_run.publishable({'scan': {'status': status}, 'members': [{}]}, None))
        self.assertFalse(cloud_run.publishable({'scan': {'status': 'partial'}, 'members': []}, None))
