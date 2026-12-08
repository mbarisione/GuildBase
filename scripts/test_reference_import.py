import copy
import unittest
from scripts.import_reference import reconcile, quantity, signature, dungeon_records
from scripts.reference_lua import Reader, walk


def native():
    return {"profession_id": 171, "spell_id": 9001, "item_id": 2001, "name": "Test Elixir", "materials": [(1001, 2)],
            "difficulty": [1, 25, 40, 50], "learn_skill": 1, "required_skill_status": "forever_verified",
            "required_spec": None, "teaching_item_id": None, "vendors": [], "client_build": "fixture"}


def state():
    return {"memberships": {"171": {"101": {"tier_id": 3, "category": "Elixirs", "forever_observed": True}}},
            "responses": {"/data/wow/recipe/101": {"status": 200, "data": {"id": 101, "name": "Test Elixir",
            "crafted_item": {"id": 2001}, "crafted_quantity": {"value": 2.0},
            "reagents": [{"reagent": {"id": 1001, "name": "Test Herb"}, "quantity": 2}]}}}}


class ImportTests(unittest.TestCase):
    def test_exact_crosswalk_is_derived_and_uses_actual_quantity(self):
        rows, rejected = reconcile(state(), [native()], [])
        self.assertEqual(rejected, [])
        self.assertEqual((rows[0]["id"], rows[0]["spell_id"], rows[0]["item_id"]), (101, 9001, 2001))
        self.assertEqual(rows[0]["yield"], 2)
        self.assertEqual(rows[0]["mapping"], "derived_exact")
        self.assertTrue(rows[0]["planner_eligible"])

    def test_ambiguity_on_either_side_rejects_all_matches(self):
        a, b = native(), native(); b["spell_id"] = 9002
        rows, rejected = reconcile(state(), [a, b], [])
        self.assertEqual(len(rejected), 1)
        self.assertFalse(rows[0]["planner_eligible"])
        value = state(); value["memberships"]["171"]["102"] = copy.deepcopy(value["memberships"]["171"]["101"])
        value["responses"]["/data/wow/recipe/102"] = copy.deepcopy(value["responses"]["/data/wow/recipe/101"])
        value["responses"]["/data/wow/recipe/102"]["data"]["id"] = 102
        rows, rejected = reconcile(value, [a], [])
        self.assertEqual(len(rejected), 2)
        self.assertTrue(all(not r["planner_eligible"] for r in rows))

    def test_existing_explicit_learning_observation_and_verified_zero_fee_survive(self):
        previous = {'id': 101, 'profession_id': 171, 'spell_id': 9001, 'learn_skill': 5,
                    'learning': {'verified': True, 'method': 'trainer', 'fee_verified': True, 'fee_copper': 0}}
        row = reconcile(state(), [native()], [previous])[0][0]
        self.assertEqual(row['mapping'], 'explicit_reference')
        self.assertEqual(row['learn_skill'], 5)
        self.assertEqual(row['learning']['fee_copper'], 0)

    def test_explicit_mapping_conflict_is_not_silently_replaced(self):
        rows, rejected = reconcile(state(), [native()], [{'id': 101, 'profession_id': 171, 'spell_id': 9999}])
        self.assertEqual(rows[0]['mapping'], 'conflicting')
        self.assertFalse(rows[0]['planner_eligible'])
        self.assertEqual(rejected[0]['reason'], 'explicit_reference_conflict')

    def test_missing_and_variable_output_never_assume_one(self):
        self.assertEqual(quantity({}), (None, None))
        self.assertEqual(quantity({"crafted_quantity": {"minimum": 1, "maximum": 3}}), (1, 3))
        value = state(); value["responses"]["/data/wow/recipe/101"]["data"].pop("crafted_quantity")
        rows, _ = reconcile(value, [native()], [])
        self.assertIsNone(rows[0]["yield"])
        self.assertFalse(rows[0]["planner_eligible"])

    def test_gathering_and_unverified_specializations_are_not_routes(self):
        n = native(); n["required_spec"] = 500
        self.assertFalse(reconcile(state(), [n], [])[0][0]["planner_eligible"])
        value = state(); value["memberships"]["182"] = value["memberships"].pop("171");n = native();n["profession_id"] = 182
        self.assertFalse(reconcile(value, [n], [])[0][0]["planner_eligible"])

    def test_instance_entrance_is_not_invented_as_npc_location(self):
        class Archive:
            def namelist(self): return ["db/Camelot/Categories/Instances.lua"]
            def read(self, name): return b"categories.Instances=inst(63,{coords={[1453]={{1,2}}},g={q(1,{qgs={123}})}})"
        records, npcs = dungeon_records(Archive(), {"dungeons": [{"id": "the-deadmines"}]})
        self.assertNotIn("coordinates", npcs["123"])
        self.assertEqual(records["the-deadmines"]["entrance_coordinates"], {1453: {1: {1: 1, 2: 2}}})

    def test_forever_npc_evidence_takes_precedence_over_inherited_entity_origin(self):
        class Archive:
            def namelist(self): return ["db/Camelot/Categories/Instances.lua"]
            def read(self, name): return b"categories.Instances=inst(63,{g={q(1,{qgs={123}}),q(2,{awp=16001,qgs={123}})}})"
        records, npcs = dungeon_records(Archive(), {"dungeons": [{"id": "the-deadmines"}]})
        self.assertEqual(npcs['123']['status'], 'forever_verified')
        self.assertEqual(records['the-deadmines']['quests'][0]['status'], 'classic_inherited')
        self.assertEqual(records['the-deadmines']['quests'][1]['status'], 'forever_verified')

    def test_addon_shorthand_header_arrays_are_not_lost(self):
        root = Reader('h(-45,{q(96395,{qgs={265002}}),q(96403,{qgs={265003}})})').value()
        self.assertEqual([n['args'][0] for n, _ in walk(root) if n.get('call') == 'q'], [96395, 96403])

    def test_forever_observation_overrides_compatible_classic_hidden_flag(self):
        n = native(); n['hidden_classic'] = True
        value = state(); value['memberships']['171']['101']['forever_observed'] = False
        self.assertFalse(reconcile(value, [n], [])[0][0]['planner_eligible'])
        value['memberships']['171']['101']['forever_observed'] = True
        self.assertTrue(reconcile(value, [n], [])[0][0]['planner_eligible'])

    def test_reader_never_executes_callbacks_or_calls(self):
        value = Reader('{x=function(t) if t then dangerous() end end,y=unsafe(5)}').value()
        self.assertEqual(value["x"], {"excluded": "executable_callback"})
        self.assertEqual(value["y"], {"call": "unsafe", "args": [5]})


if __name__ == "__main__": unittest.main()
