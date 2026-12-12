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


def arcade_playtest(number, rounds):
    """Each round has (end tick, player HP, rival HP). Only its final sample can be off-grid."""
    game = playtest(number)
    game["format"] = "brainengine-duel/arcade-1"
    for series in game["series"]:
        sample = series["turns"][0]
        rows = []
        for r, (end, hp, rival_hp) in enumerate(rounds, 1):
            for tick in [*range(45, end, 45), end]:
                rows.append(dict(sample, round=r, tick=tick, number=len(rows) + 1,
                                 action="block" if r == 2 else "attack",
                                 counter=series["mode"] == "B" and tick == 90,
                                 player_hp=hp if tick == end else 100,
                                 rival_hp=rival_hp if tick == end else 100))
        series["turns"] = rows
        series["stats"] = {
            "player": dict(blocks=3, counters=2, heals=1, interrupts=1),
            "rival": dict(blocks=1, counters=1, heals=1, interrupts=0),
        }
    return game


class ArcadeReportTests(unittest.TestCase):
    sweep = [(1599, 24, 0), (718, 45, 0)]

    def with_timeline(self):
        game = arcade_playtest(1, self.sweep)
        series = game["series"][0]
        series["stats"] = {side: dict(blocks=0, counters=0, heals=0, interrupts=0)
                           for side in ("player", "rival")}
        series["stats"]["player"].update(blocks=2, counters=1)
        series["turns"][0]["action"] = "block"
        # The first counter begins in the guard sample and lands in the next sample.
        series["timeline"] = [
            dict(id=1, round=1, turn=1, tick=1, endTick=37, side="rival",
                 action="kick", outcome="blocked", amount=0, replyTo=0),
            dict(id=2, round=1, turn=1, tick=44, endTick=54, side="player",
                 action="counter", outcome="hit", amount=24, replyTo=1),
            dict(id=3, round=1, turn=3, tick=101, endTick=119, side="rival",
                 action="punch", outcome="blocked", amount=0, replyTo=0),
            dict(id=4, round=1, turn=4, tick=140, endTick=150, side="player",
                 action="counter", outcome="miss", amount=0, replyTo=3),
        ]
        return game

    def test_counter_coverage_uses_start_turn_and_only_logged_series(self):
        legacy = arcade_playtest(2, self.sweep)
        self.assertNotIn("Player timeline", report([legacy]))
        summary = report([self.with_timeline(), legacy])
        self.assertEqual(summary.count("Player timeline"), 1)
        self.assertIn("Player timeline (1/2 series) | counter starts 2, hits 1, "
                      "without attack label 1/2 (50.0%)", summary)

    def test_timeline_rejects_wrong_turn_duplicate_block_and_inconsistent_counts(self):
        for index, changes, error in ((1, {"turn": 2}, "timeline interval"),
                                      (3, {"replyTo": 1}, "counter link"),
                                      (1, {"outcome": "miss"}, "combat stats")):
            game = self.with_timeline()
            game["series"][0]["timeline"][index].update(changes)
            with self.assertRaisesRegex(ValueError, error):
                report([game])

    def test_two_rounds_and_three_rounds_have_separate_windows_and_hit_counts(self):
        sweep = arcade_playtest(1, self.sweep)
        split = arcade_playtest(2, [(3600, 40, 40), (735, 30, 0), (675, 0, 50)])
        summary = report([sweep, split])
        self.assertIn("BrainEngine | First 30 samples: accuracy 60/60", summary)
        # Round two covers 16 samples for #1 and 17 for #2. Only #2 has a third round.
        self.assertIn("BrainEngine | From round 2 (max 20): accuracy 3/36", summary)
        self.assertIn("Player | blocks 6, counter hits 4, heals 2, heals interrupted on opponent 2", summary)
        self.assertIn("Rival | blocks 2, counter hits 2, heals 2, heals interrupted on opponent 0", summary)
        self.assertIn("Forecast errors / strategy selections: 2/5", summary)
        self.assertIn("Forecast errors / strategy selections: 0/0 (n/a)", summary)
        self.assertNotIn("executed counters", summary)
        self.assertIn("#01 | A 2/0/0 | B 2/0/0", summary)
        self.assertIn("#02 | B 1/1/1 | A 1/1/1", summary)

    def test_reject_unfinished_or_extra_round_wrong_cadence_and_mixed_formats(self):
        with self.assertRaisesRegex(ValueError, "incomplete series"):
            report([arcade_playtest(1, [self.sweep[0], (675, 0, 50)])])
        with self.assertRaisesRegex(ValueError, "round sequence"):
            report([arcade_playtest(1, [*self.sweep, (675, 0, 50)])])
        game = arcade_playtest(1, self.sweep)
        with self.assertRaisesRegex(ValueError, "cannot mix"):
            report([playtest(2), game])
        game["series"][0]["turns"][3]["tick"] -= 1
        with self.assertRaisesRegex(ValueError, "tick"):
            report([game])

    def test_reject_impossible_counters_and_spent_heals(self):
        game = arcade_playtest(1, self.sweep)
        stats = game["series"][0]["stats"]
        stats["player"]["blocks"] = 1
        with self.assertRaisesRegex(ValueError, "without a block"):
            report([game])
        stats["player"]["blocks"] = 2
        stats["rival"]["heals"] = 4
        with self.assertRaisesRegex(ValueError, "healing attempts"):
            report([game])
