"""Play the recorded duel, or regenerate and verify it with kristina-brain-core."""

import argparse
import json
import math
from pathlib import Path


RECORDING = Path(__file__).resolve().with_name("duel-v1.json")
ACTIONS = ["attack", "block", "dodge", "heal", "idle"]
OPENING = ("attack", "attack", "dodge") * 4
MOVES = OPENING + ("block", "block", "attack") * 4
TOLERANCE = 1e-9


def generate():
    try:
        from kristina_brain.forecast import CounterPolicy, PlayerForecaster
    except ImportError as exc:
        raise SystemExit(
            f"Checking or writing requires kristina-brain-core and its dependencies ({exc})."
        ) from exc

    model = PlayerForecaster(ACTIONS)
    policy = CounterPolicy()
    turns = []
    for index in range(len(MOVES)):
        # Keep the context fixed so the switch cannot be inferred from a new feature.
        features = {"distance": "near", "ability": "ready"}
        forecast = model.predict("player", features)
        decision = policy.decide(forecast)

        # Reveal this turn's move only after the decision is locked.
        action = MOVES[index]
        turns.append({
            "turn": index + 1,
            "features": features,
            "top_action": forecast.top_action,
            "top_probability": forecast.top_probability,
            "zone": decision.zone,
            "probabilities": forecast.probabilities,
            "action": action,
        })
        model.observe("player", action, features)
        policy.feedback(decision, action)

    return {"schema": "duel", "version": 1, "actions": ACTIONS, "turns": turns}


def compare(expected, actual, path="duel"):
    """Compare every field. Only floating-point probabilities allow a tolerance."""
    if isinstance(expected, dict) and isinstance(actual, dict):
        if expected.keys() != actual.keys():
            raise SystemExit(f"{path} has unexpected or missing fields")
        for key in expected:
            compare(expected[key], actual[key], f"{path}.{key}")
    elif isinstance(expected, list) and isinstance(actual, list):
        if len(expected) != len(actual):
            raise SystemExit(f"{path} has {len(actual)} items, expected {len(expected)}")
        for index, value in enumerate(expected):
            compare(value, actual[index], f"{path}[{index}]")
    elif isinstance(expected, float) and type(actual) in (float, int):
        if not math.isclose(expected, actual, abs_tol=TOLERANCE, rel_tol=0):
            raise SystemExit(f"{path} differs. Expected {expected}, got {actual}")
    elif type(expected) is not type(actual) or expected != actual:
        raise SystemExit(f"{path} differs. Expected {expected!r}, got {actual!r}")


def replay(recording):
    print("BrainEngine Duel | Recorded forecasts | Fixed context: near, ability ready")
    print("Turn   Prediction    Confidence   Zone      Actual   Hit")
    for row in recording["turns"]:
        if row["turn"] == len(OPENING) + 1:
            print("--- Player changes style ---")
        hit = "yes" if row["top_action"] == row["action"] else "no"
        print(f"{row['turn']:4}   {row['top_action']:<12}  {row['top_probability']:>8.1%}"
              f"     {row['zone']:<9} {row['action']:<8} {hit}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="compare the recording with the Python core")
    mode.add_argument("--write", action="store_true", help="replace the recording using the Python core")
    args = parser.parse_args()
    if args.write:
        data = json.dumps(generate(), indent=2, allow_nan=False)
        RECORDING.write_text(data + "\n", encoding="utf-8")
        print(f"Wrote {len(MOVES)} turns to {RECORDING.name}")
        return
    recording = json.loads(RECORDING.read_text(encoding="utf-8"))
    if args.check:
        compare(generate(), recording)
        print(f"Verified {len(MOVES)} turns with absolute tolerance {TOLERANCE:g}")
    else:
        replay(recording)


if __name__ == "__main__":
    main()
