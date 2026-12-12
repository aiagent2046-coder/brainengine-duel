"""Summarize paired BrainEngine Duel playtests without printing player comments."""

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median


ACTIONS = ("attack", "block", "dodge", "heal", "idle")
CLASSIC = "brainengine-duel/pilot-1"
ARCADE = "brainengine-duel/arcade-1"
STATS = ("blocks", "counters", "heals", "interrupts")
HITS = ("hit", "break", "interrupt")
OUTCOMES = {
    **dict.fromkeys(("stand", "walk", "guard"), ("released",)),
    **dict.fromkeys(("punch", "kick", "counter"), (*HITS, "miss", "blocked")),
    "heal": ("healed",),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def probability(value):
    return type(value) in (int, float) and 0 <= value <= 1


def validate_turns(turns, arcade):
    require(isinstance(turns, list), "missing turn list")
    round_id = turn = 1
    wins = [0, 0]
    finished = False
    for number, row in enumerate(turns, start=1):
        require(not finished and isinstance(row, dict)
                and integer(row.get("round"), round_id, round_id), "unexpected round sequence")
        require(all(row.get(k) in ACTIONS for k in ("top_action", "action")), "unknown action")
        require(row.get("zone") in ("default", "mixed", "counter") and type(row.get("counter")) is bool,
                "invalid decision")
        p = row.get("probabilities")
        require(isinstance(p, dict) and p.keys() == set(ACTIONS)
                and all(map(probability, p.values())) and abs(sum(p.values()) - 1) <= 1e-9,
                "invalid probability distribution")
        require(probability(row.get("top_probability")) and row["top_action"] == max(ACTIONS, key=p.get)
                and abs(p[row["top_action"]] - row["top_probability"]) <= 1e-9, "inconsistent prediction")
        require(all(integer(row.get(k), 0, 100) for k in ("player_hp", "rival_hp")), "invalid HP")
        player, rival = row["player_hp"], row["rival_hp"]
        knockout = min(player, rival) == 0
        if arcade:
            # An early knockout closes the current interval, even between 45-tick samples.
            tick = row.get("tick")
            require(integer(row.get("number"), number, number)
                    and integer(tick, 45 * (turn - 1) + 1, 45 * turn)
                    and (knockout or tick == 45 * turn), "unexpected sample number or tick")
            timeout = tick == 3600
        else:
            require(integer(row.get("turn"), turn, turn) and row.get("response") in ACTIONS,
                    "unexpected turn or response")
            timeout = turn == 12
        if knockout or timeout:
            wins[0] += player > rival
            wins[1] += rival > player
            finished = round_id == 3 or (arcade and max(wins) == 2)
            round_id += 1
            turn = 1
        else:
            turn += 1
    require(finished, "incomplete series")
    return round_id - 1


def validate_stats(stats, rounds):
    require(isinstance(stats, dict), "missing combat stats")
    for side in ("player", "rival"):
        counts = stats.get(side)
        require(isinstance(counts, dict) and all(integer(counts.get(k), 0, rounds * 3600) for k in STATS),
                "invalid combat stats")
        require(counts["counters"] <= counts["blocks"], "counter hit without a block")
    for fighter, opponent in (("player", "rival"), ("rival", "player")):
        require(stats[fighter]["heals"] + stats[opponent]["interrupts"] <= 2 * rounds,
                "too many healing attempts")


def validate_timeline(rows, turns, stats):
    """Match accepted actions to their start interval, even when contact comes later."""
    require(isinstance(rows, list) and rows, "missing timeline actions")
    final = {row["round"]: row["tick"] for row in turns}
    counts = {"player": Counter(), "rival": Counter()}
    answered = set()
    for i, row in enumerate(rows, 1):
        require(isinstance(row, dict) and integer(row.get("id"), i, i)
                and integer(row.get("turn"), 1, len(turns)), "invalid timeline id or turn")
        n = row["turn"]
        sample = turns[n - 1]
        r = sample["round"]
        start = turns[n - 2]["tick"] + 1 if n > 1 and turns[n - 2]["round"] == r else 1
        require(integer(row.get("round"), r, r) and integer(row.get("tick"), start, sample["tick"])
                and integer(row.get("endTick"), row["tick"], final[r]), "invalid timeline interval")
        side, action, outcome = row.get("side"), row.get("action"), row.get("outcome")
        require(side in ("player", "rival") and isinstance(action, str) and action in OUTCOMES,
                "invalid timeline action")
        require(outcome in (*OUTCOMES[action], "interrupted", "roundEnd")
                and integer(row.get("amount"), 0, 100), "invalid timeline outcome")
        if action == "counter":
            reply = row.get("replyTo")
            require(integer(reply, 1, i - 1) and reply not in answered, "invalid counter link")
            attack = rows[reply - 1]
            require(attack["side"] != side and attack["outcome"] == "blocked" and attack["round"] == r
                    and 1 <= row["tick"] - attack["endTick"] <= 48, "counter outside block window")
            answered.add(reply)
            counts[side]["counters"] += outcome in HITS
        else:
            require(integer(row.get("replyTo"), 0, 0), "unexpected counter link")
        if outcome == "blocked":
            counts["rival" if side == "player" else "player"]["blocks"] += 1
        if outcome == "healed":
            counts[side]["heals"] += 1
        if outcome == "interrupt":
            counts[side]["interrupts"] += 1
    require(all(counts[side][key] == stats[side][key] for side in counts for key in STATS),
            "timeline disagrees with combat stats")


def validate(record):
    require(isinstance(record, dict) and record.get("format") in (CLASSIC, ARCADE), "unknown format")
    arcade = record["format"] == ARCADE
    participant = record.get("participant")
    require(integer(participant, 1, 12), "participant must be 1–12")
    require(record.get("rematch") in ("A", "B", "none") and isinstance(record.get("reason"), str),
            "missing rematch choice or explanation field")
    pair = record.get("series")
    require(isinstance(pair, list) and len(pair) == 2, "expected two series")
    for mode, series in zip("AB" if participant % 2 else "BA", pair):
        require(isinstance(series, dict) and series.get("mode") == mode, "unexpected series order")
        require(all(integer(series.get(k), 1, 5) for k in ("enjoyment", "fairness")), "ratings must be 1–5")
        rounds = validate_turns(series.get("turns"), arcade)
        if arcade:
            validate_stats(series.get("stats"), rounds)
            if "timeline" in series:
                validate_timeline(series["timeline"], series["turns"], series["stats"])


def rate(n, total):
    return f"{n}/{total} ({n / total:.1%})" if total else "0/0 (n/a)"


def scores(turns):
    """Use the same stream for all three predictors. Keep memory across rounds."""
    frequencies = Counter()
    transitions = defaultdict(Counter)
    previous = None
    for row in turns:
        actual = row["action"]
        values = {"BrainEngine": (row["top_action"] == actual, row["probabilities"][actual])}
        for name, counts in (("Frequency", frequencies), ("Markov-1", transitions[previous])):
            best = max(ACTIONS, key=counts.__getitem__)
            values[name] = (best == actual, (counts[actual] + 1) / (counts.total() + len(ACTIONS)))
        yield values
        frequencies[actual] += 1
        transitions[previous][actual] += 1
        previous = actual


def predictions(games, arcade):
    opening, switch = [], []
    for game in games:
        after_prompt = 0
        for i, (row, values) in enumerate(zip(game, scores(game))):
            if i < 30:
                opening.append(values)
            if row["round"] >= (2 if arcade else 3) and after_prompt < 20:
                switch.append(values)
                after_prompt += 1
    labels = ("First 30 samples", "From round 2 (max 20)") if arcade else ("First 30 turns", "Round 3 (max 12)")
    for name, rows in zip(labels, (opening, switch)):
        for model in rows[0]:
            hits, probs = zip(*(values[model] for values in rows))
            loss = -sum(math.log(max(p, 1e-12)) for p in probs) / len(rows)
            yield f"  {model} | {name}: accuracy {rate(sum(hits), len(rows))}, log loss {loss:.4f}"


def combat_summary(group):
    for side in ("player", "rival"):
        totals = [sum(s["stats"][side][key] for s in group) for key in STATS]
        yield (f"  {side.capitalize()} | blocks {totals[0]}, counter hits {totals[1]}, "
               f"heals {totals[2]}, heals interrupted on opponent {totals[3]}")
    recorded = [s for s in group if "timeline" in s]
    if recorded:
        starts = hits = hidden = 0
        for series in recorded:
            for row in series["timeline"]:
                if row["side"] == "player" and row["action"] == "counter":
                    starts += 1
                    hits += row["outcome"] in HITS
                    hidden += series["turns"][row["turn"] - 1]["action"] != "attack"
        yield (f"  Player timeline ({len(recorded)}/{len(group)} series) | counter starts {starts}, "
               f"hits {hits}, without attack label {rate(hidden, starts)}")


def round_results(series):
    # Validation ensures the last observation in each round is a terminal state.
    final = {row["round"]: row for row in series["turns"]}
    margins = [row["player_hp"] - row["rival_hp"] for row in final.values()]
    return (sum(d > 0 for d in margins), margins.count(0), sum(d < 0 for d in margins))


def order_summary(pairs):
    yield "Player round wins/draws/losses, grouped by opponent order"
    for order in ("AB", "BA"):
        group = [record for i, record in sorted(pairs.items()) if record["series"][0]["mode"] == order[0]]
        votes = Counter(record["rematch"] for record in group)
        yield (f"  {order} | players {len(group)}, rematch A/B/none: "
               f"{votes['A']}/{votes['B']}/{votes['none']}")
        for record in group:
            scores_by_mode = [s["mode"] + " " + "/".join(map(str, round_results(s))) for s in record["series"]]
            yield f"    #{record['participant']:02d} | {' | '.join(scores_by_mode)} | rematch {record['rematch']}"


def report(records, noticed=None):
    pairs = {}
    groups = {"A": [], "B": []}
    votes = Counter()
    generation = None
    for record in records:
        validate(record)
        if generation is None:
            generation = record["format"]
        require(record["format"] == generation, "cannot mix arcade and classic playtests")
        participant = record["participant"]
        require(participant not in pairs, f"duplicate participant {participant}")
        pairs[participant] = record
        votes[record["rematch"]] += 1
        for series in record["series"]:
            groups[series["mode"]].append(series)
    n = len(pairs)
    require(n, "no playtests supplied")
    require(noticed is None or noticed <= pairs.keys(), "noticed IDs must belong to submitted players")
    lines = [f"Paired playtests: {n}/12. No rematch: {votes['none']}/{n}."]
    arcade = generation == ARCADE
    fairness = {}
    for mode, group in groups.items():
        fairness[mode] = median(series["fairness"] for series in group)
        enjoyment = median(series["enjoyment"] for series in group)
        games = [s["turns"] for s in group]
        selected = [row for game in games for row in game if row["counter"]]
        wrong = sum(row["action"] != row["top_action"] for row in selected)
        lines.append(f"Mode {mode} | players {n}, median enjoyment {enjoyment:g}/5, "
                     f"median fairness {fairness[mode]:g}/5, rematch {votes[mode]}/{n}")
        if arcade:
            lines.extend(combat_summary(group))
            lines.append(f"  Forecast errors / strategy selections: {rate(wrong, len(selected))}")
        else:
            lines.append(f"  Wrong / executed counters: {rate(wrong, len(selected))}")
            lines.append(f"  Wrong counters / decisions: {rate(wrong, sum(map(len, games)))}")
        lines.extend(predictions(games, arcade))
    lines.extend(order_summary(pairs))
    score = "unscored" if noticed is None else f"{len(noticed)}/{n}"
    lines.append(f"Players who described adaptation without prompting: {score}")
    if n < 12:
        result = "pending (incomplete sample)"
    elif noticed is None:
        result = "pending (manual review required)"
    elif votes["B"] >= 8 and fairness["B"] >= fairness["A"] and len(noticed) >= 6:
        result = "advance to a larger playtest"
    else:
        result = "review feedback and repeat the pilot"
    return "\n".join(lines + [f"Pilot decision: {result}."])


def parse_noticed(value):
    if value == "none":
        return set()
    ids = [int(item) for item in value.split(",")]
    if len(set(ids)) != len(ids):
        raise argparse.ArgumentTypeError("duplicate noticed ID")
    return set(ids)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("files", type=Path, nargs="+", help="one JSON export per participant")
    parser.add_argument("--noticed", type=parse_noticed, metavar="IDS",
                        help="after manual review, list positive participant IDs (1,3,7) or 'none'")
    args = parser.parse_args()
    try:
        print(report((json.loads(path.read_text(encoding="utf-8")) for path in args.files), args.noticed))
    except (OSError, ValueError) as exc:
        parser.error(str(exc))
