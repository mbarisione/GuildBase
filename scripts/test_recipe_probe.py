"""Focused fixtures only: no Blizzard/GitHub requests or credentials."""
import unittest
from types import SimpleNamespace
from scripts.probe_recipes import probe, sole_skill_tier_path, schema_paths


class Client:
    def __init__(self, tier=None, status=200):
        self.calls = []
        self.tier = tier or {"skill_tiers": [{"id": 7, "key": {"href":
            "https://eu.api.blizzard.com/data/wow/profession/164/skill-tier/7?namespace=static-forever-eu"}}]}
        self.status = status

    def get(self, path, namespace, locale):
        self.calls.append((path, namespace, locale))
        data = self.tier if path == "/data/wow/profession/164" else {
            "id": 4847, "crafted_quantity": {"minimum": 2, "maximum": 2}, "spell": {"id": 8768}}
        return SimpleNamespace(status=self.status, ok=self.status == 200, data=data)


class RecipeProbeTests(unittest.TestCase):
    def test_five_gets_preserve_actual_static_fields_and_namespace(self):
        client = Client()
        report = probe(client)
        self.assertEqual(report["requests_used"], 5)
        self.assertTrue(all(n == "static-forever-eu" and l == "en_US" for _, n, l in client.calls))
        self.assertEqual(client.calls[-1][0], "/data/wow/profession/164/skill-tier/7")
        self.assertEqual(report["observations"][0]["data"]["crafted_quantity"]["minimum"], 2)
        self.assertIn(".spell.id:int", schema_paths(report["observations"][0]["data"]))

    def test_canonical_versioned_forever_link_is_valid(self):
        tier = {"skill_tiers": [{"id": 2938, "key": {"href":
            "https://eu.api.blizzard.com/data/wow/profession/164/skill-tier/2938?namespace=static-1.60.1_70399-forever-eu"}}]}
        self.assertEqual(sole_skill_tier_path(tier), "/data/wow/profession/164/skill-tier/2938")

    def test_remaining_tier_only_does_not_repeat_first_four_requests(self):
        client = Client()
        report = probe(client, tier_only=True)
        self.assertEqual(report["max_requests"], 1)
        self.assertEqual(report["requests_used"], 1)
        self.assertEqual(client.calls, [("/data/wow/profession/164/skill-tier/2938", "static-forever-eu", "en_US")])

    def test_ambiguous_tiers_leave_fifth_request_unused(self):
        client = Client({"skill_tiers": [{"id": 1}, {"id": 2}]})
        self.assertEqual(probe(client)["requests_used"], 4)

    def test_wrong_host_namespace_and_identifier_are_never_followed(self):
        for href in ["https://example.com/data/wow/profession/164/skill-tier/7",
                     "https://eu.api.blizzard.com/data/wow/profession/164/skill-tier/7?namespace=static-eu",
                     "https://eu.api.blizzard.com/data/wow/profession/164/skill-tier/8"]:
            with self.subTest(href=href):
                client = Client({"skill_tiers": [{"id": 7, "key": {"href": href}}]})
                self.assertEqual(probe(client)["requests_used"], 4)

    def test_quota_auth_or_outage_stops_without_retry(self):
        for status in [0, 401, 403, 429, 503]:
            with self.subTest(status=status):
                client = Client(status=status)
                report = probe(client)
                self.assertEqual(report["requests_used"], 1)
                self.assertTrue(report["halted"])
                self.assertIsNone(report["observations"][0]["data"])


if __name__ == "__main__":
    unittest.main()
