"""Optional local integration checks; run with an environment providing SciPy."""
import importlib.util
from pathlib import Path
import random
import unittest

spec = importlib.util.spec_from_file_location("event_schedule_milp", Path(__file__).with_name("event-schedule-milp.py"))
model = importlib.util.module_from_spec(spec)
spec.loader.exec_module(model)


def exact_oracle(operations):
    """Independent exhaustive topological order enumeration for small fixtures."""
    best = float("inf")
    def visit(done, free):
        nonlocal best
        if len(done) == len(operations):
            best = min(best, max(done.values(), default=0))
            return
        for op in operations:
            if op["id"] in done or any(d not in done for d in op["dependencies"]):
                continue
            end = max([0] + [done[d] for d in op["dependencies"]]
                      + [free.get(r, 0) for r in op["resources"]]) + op["durationCycles"]
            visit({**done, op["id"]: end}, {**free, **{r: end for r in op["resources"]}})
    visit({}, {})
    return best


class EventMilpTest(unittest.TestCase):
    def test_known_tight_and_nontight_integer_bounds(self):
        ops = [
            {"id": "0", "durationCycles": 1, "resources": ["a", "b"]},
            {"id": "1", "durationCycles": 2, "resources": ["a", "b"]},
            {"id": "2", "durationCycles": 2, "resources": ["a", "b"], "dependencies": ["1"]},
            {"id": "3", "durationCycles": 4, "resources": ["a"]},
            {"id": "4", "durationCycles": 2, "resources": ["b"], "dependencies": ["0"]},
        ]
        result = model.solve({"operations": ops})
        self.assertEqual(result["objective"], 9)
        self.assertTrue(result["provenOptimal"])
        self.assertTrue(result["solverReportedOptimal"])
        reversed_ops = [{**op, "resources": list(reversed(op["resources"]))} for op in reversed(ops)]
        self.assertEqual(model.solve({"operations": reversed_ops})["problemDigest"], result["problemDigest"])
        normalized, _ = model.normalize(ops)
        self.assertTrue(model.verify_incumbent(normalized, result["schedule"]))
        damaged = {"makespanCycles": 8, "scheduled": result["schedule"]["scheduled"]}
        self.assertFalse(model.verify_incumbent(normalized, damaged))
        harder = [
            {"id": "0", "durationCycles": 5, "resources": ["a"]},
            {"id": "1", "durationCycles": 4, "resources": ["a", "b"]},
            {"id": "2", "durationCycles": 2, "resources": ["a", "b"]},
            {"id": "3", "durationCycles": 1, "resources": ["b"], "dependencies": ["0"]},
            {"id": "4", "durationCycles": 4, "resources": ["a", "b"], "dependencies": ["2"]},
        ]
        result = model.solve({"operations": harder})
        self.assertEqual(result["objective"], 16)
        self.assertTrue(result["solverReportedOptimal"])
        self.assertFalse(result["provenOptimal"])  # numerical solver status is not exact proof

    def test_seeded_small_cross_solver_results(self):
        rng = random.Random(20261228)
        for trial in range(24):
            ops = [{"id": str(i), "durationCycles": rng.randint(1,5),
                    "resources": rng.choice([["a"], ["b"], ["a","b"]]),
                    "dependencies": [str(j) for j in range(i) if rng.random() < .25]}
                   for i in range(5)]
            result = model.solve({"operations": ops})
            with self.subTest(trial=trial):
                self.assertTrue(result["solverReportedOptimal"])
                self.assertEqual(result["objective"], exact_oracle(ops))
                self.assertLessEqual(result["objectiveBound"], result["objective"])

    def test_rejects_unsafe_numerical_horizon_and_cycles(self):
        basic = {"id": "a", "durationCycles": 1, "resources": ["a"]}
        with self.assertRaises(ValueError):
            model.solve({"operations": [{**basic, "durationCycles": 1_000_001}]})
        with self.assertRaises(ValueError):
            model.solve({"operations": [{**basic, "dependencies": ["a"]}]})
        with self.assertRaises(ValueError):
            model.solve({"operations": [basic], "timeLimitSeconds": 0})


if __name__ == "__main__":
    unittest.main()
