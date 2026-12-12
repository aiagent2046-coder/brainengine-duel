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

## Unity target

Select and lock the bot's response before revealing the current player action. A reaction delay can defer execution of the response within that turn. The response must stay tied to the turn that produced it. Replaying an animation must never count as a new decision.

Record the actual bot response separately from the recommendation. The zone alone cannot tell whether the bot performed a counter. Track both the fraction of decisions with an incorrect counter and the fraction of executed counters that were wrong.
