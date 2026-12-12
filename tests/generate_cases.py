"""Emit a single extended duel for C# parity checks using the pinned Python core."""

import json
import random

from kristina_brain.forecast import CounterPolicy, PlayerForecaster


ACTIONS = ["attack", "block", "dodge", "heal", "idle"]
CONTEXTS = [
    {"distance": distance, "ability": ability}
    for distance in ("near", "far")
    for ability in ("ready", "cooldown")
]


def generate():
    rng = random.Random(271828)
    model = PlayerForecaster(ACTIONS)
    policy = CounterPolicy()
    turns = []

    for index in range(1600):
        # Keep near/ready out of the stream for 700 decisions, then revisit it.
        if 400 <= index < 1100:
            features = CONTEXTS[1 + index % 3]
        elif index >= 1200:
            features = rng.choice(CONTEXTS)
        else:
            features = CONTEXTS[0]

        forecast = model.predict("player", features)
        decision = policy.decide(forecast)

        # Reveal the move only once the policy has locked its recommendation.
        if index < 200:
            action = "attack"
        elif index < 400:
            action = ("block", "block", "dodge")[(index - 200) % 3]
        elif index < 800:
            action = ("dodge", "heal", "idle")[index % 3]
        elif 1100 <= index < 1200:
            action = "attack"
        else:
            action = rng.choice(ACTIONS)

        model.observe("player", action, features)
        policy.feedback(decision, action)
        turns.append({
            "turn": index + 1,
            "features": features,
            "top_action": forecast.top_action,
            "top_probability": forecast.top_probability,
            "zone": decision.zone,
            "probabilities": forecast.probabilities,
            "action": action,
            "capped": decision.capped,
            "tau_counter": policy.tau_counter,
            "tau_mixed": policy.tau_mixed,
        })

    if {row["zone"] for row in turns} != {"default", "mixed", "counter"}:
        raise RuntimeError("Expected all three policy zones")
    if not any(row["capped"] for row in turns):
        raise RuntimeError("Expected the counter cap to activate")
    return {"schema": "duel", "version": 1, "actions": ACTIONS, "turns": turns}


if __name__ == "__main__":
    print(json.dumps(generate(), allow_nan=False, separators=(",", ":")))
