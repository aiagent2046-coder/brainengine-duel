"""Summarize paired BrainEngine Duel playtests without printing player comments."""

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
from statistics import median


ACTIONS = ("attack", "block", "dodge", "heal", "idle")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def probability(value):
    return type(value) in (int, float) and 0 <= value <= 1


def validate_turns(turns):
    require(isinstance(turns, list), "missing turn list")
    round_id = turn = 1
    for row in turns:
        require(isinstance(row, dict) and round_id <= 3
                and integer(row.get("round"), round_id, round_id)
                and integer(row.get("turn"), turn, turn), "unexpected round or turn sequence")
        require(all(row.get(k) in ACTIONS for k in ("top_action", "action", "response")), "unknown action")
        require(row.get("zone") in ("default", "mixed", "counter") and type(row.get("counter")) is bool,
                "invalid decision")
        p = row.get("probabilities")
        require(isinstance(p, dict) and p.keys() == set(ACTIONS)
                and all(map(probability, p.values())) and abs(sum(p.values()) - 1) <= 1e-9,
                "invalid probability distribution")
        require(probability(row.get("top_probability")) and row["top_action"] == max(ACTIONS, key=p.get)
                and abs(p[row["top_action"]] - row["top_probability"]) <= 1e-9, "inconsistent prediction")
        require(all(integer(row.get(k), 0, 100) for k in ("player_hp", "rival_hp")), "invalid HP")
        if turn == 12 or min(row["player_hp"], row["rival_hp"]) == 0:
            round_id += 1
            turn = 1
        else:
            turn += 1
    require(round_id == 4, "incomplete series")


def validate(record):
    require(isinstance(record, dict) and record.get("format") == "brainengine-duel/pilot-1", "unknown format")
    participant = record.get("participant")
    require(integer(participant, 1, 12), "participant must be 1–12")
    require(record.get("rematch") in ("A", "B", "none") and isinstance(record.get("reason"), str),
            "missing rematch choice or explanation field")
    pair = record.get("series")
    require(isinstance(pair, list) and len(pair) == 2, "expected two series")
    for mode, series in zip("AB" if participant % 2 else "BA", pair):
        require(isinstance(series, dict) and series.get("mode") == mode, "unexpected series order")
        require(all(integer(series.get(k), 1, 5) for k in ("enjoyment", "fairness")), "ratings must be 1–5")
        validate_turns(series.get("turns"))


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


def predictions(games):
    windows = {"First 30 turns": [], "Round 3 (max 12)": []}
    for game in games:
        for i, (row, values) in enumerate(zip(game, scores(game))):
            if i < 30:
                windows["First 30 turns"].append(values)
            if row["round"] == 3:
                windows["Round 3 (max 12)"].append(values)
    for name, rows in windows.items():
        for model in rows[0]:
            hits, probs = zip(*(values[model] for values in rows))
            loss = -sum(math.log(max(p, 1e-12)) for p in probs) / len(rows)
            yield f"  {model} | {name}: accuracy {rate(sum(hits), len(rows))}, log loss {loss:.4f}"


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
    for record in records:
        validate(record)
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
    fairness = {}
    for mode, group in groups.items():
        fairness[mode] = median(series["fairness"] for series in group)
        enjoyment = median(series["enjoyment"] for series in group)
        games = [s["turns"] for s in group]
        counters = [row for game in games for row in game if row["counter"]]
        wrong = sum(row["action"] != row["top_action"] for row in counters)
        lines.extend([
            f"Mode {mode} | players {n}, median enjoyment {enjoyment:g}/5, "
            f"median fairness {fairness[mode]:g}/5, rematch {votes[mode]}/{n}",
            f"  Wrong / executed counters: {rate(wrong, len(counters))}",
            f"  Wrong counters / decisions: {rate(wrong, sum(map(len, games)))}",
            *predictions(games),
        ])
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
