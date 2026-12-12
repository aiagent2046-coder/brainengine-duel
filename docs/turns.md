# Duel v1 turn contract

The recording contains one ordered action vocabulary and a list of turns. Start a recording with a fresh player, population and policy. Number turns from 1. Each turn represents one decision, regardless of animation length or frame rate.

| Field | Meaning |
| --- | --- |
| `actions` | Ordered vocabulary at the root. Ties favor the earliest action. |
| `turn` | Monotonic turn number within the recording. |
| `features.distance` | Visible distance, either `near` or `far`. |
| `features.ability` | Visible readiness, either `ready` or `cooldown`. |
| `probabilities` | Probability by action before this turn is revealed. |
| `top_action`, `top_probability` | Highest-ranked action and its probability. |
| `zone` | Policy recommendation, one of `default`, `mixed` or `counter`. |
| `action` | The player's actual decision, revealed after forecasting. |

The reference fixes distance to `near` and ability to `ready`. This isolates the change of habit from environmental cues. It does not cover every combination of features.

## Playback and verification

Playback reads the captured values. Verification starts from empty state, runs the Python predictor anew and compares every turn. Discrete values must match exactly. Probability differences up to an absolute tolerance of `1e-9` are accepted. Use double precision for cross-language comparisons.

## One series

A series has three rounds of at most 12 turns. Each round starts with 100 HP per robot, near distance and healing ready. A knockout ends the round immediately. More HP at the end earns one point. A tie earns neither robot a point. Round transitions preserve the model, policy, random generator and rolling counter budget. A new series resets all four.

- Attack beats Dodge, Heal and Focus. Block beats Attack. Dodge beats Block. Losing costs 12 HP.
- An uninterrupted Heal restores 12 HP. Attempting Heal starts a shared three-turn cooldown even if the attempt was interrupted. Neither player may heal while it is active.
- Focus (the recorded action `idle`) restores 4 HP when safe and clears the cooldown unless either player used Heal that turn. Attack interrupts both benefits. Recovery stops at 100 HP.
- A Dodge or Focus puts the next turn at far distance. Other combinations return to near distance.

Both modes make one seeded 32-bit draw per decision. A uses an attack, block or dodge at near distance. At far distance its choice is Heal when ready and Focus otherwise. A computes a forecast for analysis only. B follows the same rules unless the policy permits a counter. Both modes start with the same seed for a given pilot participant.

B responds to predicted Attack with Block, to Block with Dodge, and to Dodge or Heal with Attack. Focus has no special response. A mixed recommendation uses the high bit of the draw to choose between strategies. The Python policy can cap recommendations based on its previous 50 decisions. Separately, at most five forecast-based counters may be executed in any ten decisions, including across rounds.

## Execution and logging

Select and lock the bot's response before revealing the current player action. A reaction delay can defer execution of the response within that turn. The response must stay tied to the turn that produced it. Replaying an animation must never count as a new decision.

Record the actual bot response separately from the recommendation. The zone alone cannot tell whether the bot performed a counter. Track both the fraction of decisions with an incorrect counter and the fraction of executed counters that were wrong. Incorrect means the predicted move differed from the actual one, even if the response was still useful.

The lower-level `DuelSession` releases the locked move at or after its ready tick. The interactive `DuelArena` locks the choice at turn start and measures its six-tick delay from accepted input. The default Unity clock runs at 20 Hz. The browser uses the corresponding 300 ms presentation delay.

In an arena export, `number` counts decisions across rounds. `turn` starts at 1 each round. `features` precede the choice, while HP and cooldown describe its outcome. `reason` distinguishes the fixed mode, default or mixed baseline, policy cap, missing counter, rolling limit and actual use of the forecast. Only the last case sets `counter` to true. An identical response selected independently by the baseline does not consume the budget.
