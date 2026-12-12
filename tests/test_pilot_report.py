"""Synthetic, in-memory checks for pilot decisions and pooled per-player windows."""

import unittest

from tools.pilot_report import ACTIONS, parse_noticed, report, scores


def playtest(number):
    def series(mode):
        turns = [
            dict(round=r, turn=t, top_action="attack", top_probability=0.6,
                 probabilities=dict.fromkeys(ACTIONS, 0.1) | {"attack": 0.6},
                 zone="mixed", action="block" if r == 3 else "attack", response="block",
                 counter=mode == "B" and t == 2, player_hp=100, rival_hp=100)
            for r in range(1, 4) for t in range(1, 13)
        ]
        return dict(mode=mode, enjoyment=5, fairness=4, turns=turns)

    return dict(format="brainengine-duel/pilot-1", participant=number,
                series=[series(mode) for mode in ("AB" if number % 2 else "BA")],
                rematch="B" if number <= 8 else "none", reason="PRIVATE COMMENT")


class PilotReportTests(unittest.TestCase):
    def test_metrics_aggregate_windows_per_player_and_distinguish_executed_counters(self):
        summary = report([playtest(1), playtest(2)], {1, 2})
        self.assertIn("First 30 turns: accuracy 48/60 (80.0%), log loss 0.8692", summary)
        self.assertIn("Round 3 (max 12): accuracy 0/24 (0.0%), log loss 2.3026", summary)
        self.assertIn("Wrong / executed counters: 2/6", summary)
        self.assertIn("Wrong counters / decisions: 2/72", summary)
        self.assertIn("Wrong / executed counters: 0/0 (n/a)", summary)
        self.assertIn("incomplete sample", summary)
        self.assertNotIn("PRIVATE COMMENT", summary)

    def test_baselines_use_only_previous_actions_and_retain_memory_in_round_three(self):
        turns = playtest(1)["series"][0]["turns"]
        for row in turns[:24]:
            row["action"] = "block" if row["turn"] % 2 else "dodge"
        results = list(scores(turns))
        for name in ("Frequency", "Markov-1"):
            self.assertEqual(results[0][name], (False, 1/5))
        # Twelve ties favor block. Dodge -> block was observed eleven times, never twelve.
        self.assertEqual(results[24]["Frequency"], (True, 13/29))
        self.assertEqual(results[24]["Markov-1"], (True, 12/16))
        self.assertFalse(results[25]["Markov-1"][0])

    def test_vote_and_round_results_follow_assigned_order_even_for_early_ko(self):
        even = playtest(2)
        even["rematch"] = "A"
        turns = even["series"][0]["turns"]
        turns[8]["rival_hp"] = 0
        turns[-1]["player_hp"] = 88
        del turns[9:12]
        summary = report([even, playtest(1)])
        self.assertIn("AB | players 1, rematch A/B/none: 0/1/0", summary)
        self.assertIn("BA | players 1, rematch A/B/none: 1/0/0", summary)
        self.assertIn("#02 | B 1/1/1 | A 0/3/0 | rematch A", summary)

    def test_short_round_requires_a_knockout(self):
        game = playtest(1)
        turns = game["series"][0]["turns"]
        del turns[9:12]
        with self.assertRaises(ValueError):
            report([game])
        turns[8]["player_hp"] = 0
        self.assertIn("decisions: 0/33", report([game]))
        turns.pop()
        with self.assertRaisesRegex(ValueError, "incomplete series"):
            report([game])

    def test_reject_duplicates_order_and_invalid_numbers(self):
        game = playtest(2)
        with self.assertRaisesRegex(ValueError, "duplicate participant"):
            report([game, game])
        with self.assertRaisesRegex(ValueError, "noticed IDs"):
            report([game], {1})
        game["series"].reverse()
        with self.assertRaisesRegex(ValueError, "series order"):
            report([game])
        for field, value in (("top_probability", float("nan")), ("rival_hp", False), ("turn", 2)):
            game = playtest(1)
            game["series"][0]["turns"][0][field] = value
            with self.assertRaises(ValueError):
                report([game])

    def test_thresholds_require_all_three_conditions_and_manual_review(self):
        games = [playtest(i) for i in range(1, 13)]
        positive = parse_noticed("1,2,3,4,5,6")
        self.assertIn("incomplete sample", report(games[:-1], positive))
        self.assertIn("manual review required", report(games))
        self.assertIn("repeat the pilot", report(games, parse_noticed("none")))
        self.assertIn("repeat the pilot", report(games, positive - {6}))
        self.assertIn("advance", report(games, positive))
        games[0]["rematch"] = "A"
        self.assertIn("repeat the pilot", report(games, positive))
        games[0]["rematch"] = "B"
        for game in games:
            for series in game["series"]:
                if series["mode"] == "B":
                    series["fairness"] = 3
        self.assertIn("repeat the pilot", report(games, positive))
