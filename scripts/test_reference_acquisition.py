import copy
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
from scripts import acquire_reference as acq


def state():
    prefix = "/data/wow/profession/164"
    records = {"/data/wow/profession/index": {"professions": [{"id": 164}, {"id": 2933}]},
               prefix: {"id": 164, "skill_tiers": [{"id": 2938, "key": {"href": "https://eu.api.blizzard.com" + prefix + "/skill-tier/2938?namespace=static-forever-eu"}}]},
               prefix + "/skill-tier/2938": {"id": 2938, "categories": [
                   {"name": "Normal", "recipes": [{"id": i, "key": {"href": "https://eu.api.blizzard.com/data/wow/recipe/" + str(i)}} for i in [1, 2, 1]]},
                   {"name": "SEASON OF DISCOVERY", "recipes": [{"id": 3, "key": {"href": "https://eu.api.blizzard.com/data/wow/recipe/3"}}]}]}}
    return {"responses": {k: {"status": 200, "data": v} for k, v in records.items()}, "forever_observed": []}


class Clock:
    def __init__(self): self.t = 0
    def now(self): return self.t
    def sleep(self, seconds): self.t += seconds


class Client:
    def __init__(self, clock, status=200): self.clock, self.status, self.calls = clock, status, []
    def get(self, path, namespace, locale):
        self.calls.append((path, self.clock.now()))
        return SimpleNamespace(status=self.status, ok=self.status == 200, data={"id": int(path.rsplit("/", 1)[1])})


class AcquisitionTests(unittest.TestCase):
    def run_acquisition(self, value, status=200, limit=3500):
        clock = Clock(); client = Client(clock, status)
        with tempfile.TemporaryDirectory() as directory, patch.object(acq, "DIRECTORY", Path(directory)), patch.object(acq, "MAX_GETS", limit):
            result = acq.acquire(client, value, clock=clock.now, sleep=clock.sleep)
            saved = json.loads((Path(directory) / "responses.json").read_text())
        return result, client, saved

    def test_seed_deduplication_rate_and_variant_exclusion(self):
        result, client, saved = self.run_acquisition(state())
        self.assertEqual(len(client.calls), 2)
        self.assertGreaterEqual(client.calls[1][1] - client.calls[0][1], .5)
        self.assertEqual(set(saved["memberships"]["164"]), {"1", "2"})
        self.assertEqual(len(saved["responses"]), 5)
        self.assertTrue(any(x["reason"] == "unsupported_or_test" for x in result["exclusions"]))

    def test_partial_results_resume_without_repeating_completed_requests(self):
        partial, first, saved = self.run_acquisition(state(), limit=1)
        self.assertEqual(partial["status"], "partial_budget")
        complete, second, _ = self.run_acquisition(saved)
        self.assertEqual(complete["status"], "complete")
        self.assertNotEqual(first.calls[0][0], second.calls[0][0])

    def test_auth_and_rate_limit_stop_immediately(self):
        for status in [401, 403, 429]:
            result, client, saved = self.run_acquisition(state(), status)
            self.assertEqual(len(client.calls), 1)
            self.assertEqual(result["status"], "halted_http_" + str(status))
            self.assertEqual(saved["requests_this_execution"], 1)

    def test_source_failures_stop_after_three_without_retry(self):
        value = state(); value['forever_observed'] = [[164, 3]]
        result, client, saved = self.run_acquisition(value, 503)
        self.assertEqual(len(client.calls), 3)
        self.assertEqual(result['status'], 'halted_source_failure')

    def test_isolated_transport_failures_are_reported_as_partial(self):
        result, client, saved = self.run_acquisition(state(), 0)
        self.assertEqual(len(client.calls), 2)
        self.assertEqual(saved['status'], 'partial_sources')

    def test_forever_observed_variant_is_retained(self):
        value = state(); value["forever_observed"] = [[164, 3]]
        result, client, _ = self.run_acquisition(value)
        self.assertEqual(len(client.calls), 3)
        self.assertTrue(result["memberships"]["164"]["3"]["forever_observed"])


if __name__ == "__main__": unittest.main()
