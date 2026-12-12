# Real-time combat and prediction

[ArcadeFight](../Runtime/ArcadeFight.cs) and [the browser simulation](../web/combat.js) run at 60 ticks per second. Each tick resolves movement and contact. The predictor groups those ticks into longer observation intervals. A successful block opens a counterattack window regardless of the forecast.

## One match

Each fighter starts every round with 100 HP, 100 guard and two healing charges. A knockout or 3,600 ticks ends the round. The fighter with more HP earns one point. Equal HP earns neither fighter a point. The match ends when a fighter wins twice or when the third round ends.

`NextRound()` resets both fighters and the round clock. It preserves the score, the opponent's learned history, the policy thresholds, the recent decisions and the seeded random sequences. A new `ArcadeFight` starts a new match.

## Blocking, countering and healing

Hold guard before contact. If enough guard remains, the defender spends the listed amount and loses no HP. Otherwise the hit breaks the guard, empties it and inflicts normal damage. Guard recovers one point every third tick while outside guard and hit stun, up to 100.

| Move | Ticks to contact | Reach in arena units | HP damage | Guard cost |
| --- | ---: | ---: | ---: | ---: |
| Punch | 18 | 189 | 10 | 30 |
| Kick | 36 | 234 | 17 | 45 |
| Counter | 10 | 210 | 24 | 45 |

A strike steps toward the opponent during its wind-up. The distance on the contact tick decides whether it reaches. A miss costs no guard and gives neither fighter a counter window.

A successful block puts the attacker in recoil for 60 ticks. For the next 48 ticks (0.8 seconds), either attack button starts a counter. The defender may keep holding guard. The final tick still counts. The counter has its own contact check and consumes the window when it starts. After the window expires, either button produces its usual strike.

Healing spends a charge at the start and restores up to 24 HP after 72 ticks. An incoming hit on or before the final tick cancels recovery. The charge stays spent. At full HP, pressing heal uses no charge. Each fighter has an independent supply.

## Tick order

1. Advance the clock and finish expired actions. Healing completes later in the tick.
2. The computer chooses its input from visible state before either fighter receives new input. A reactive block can start after ten ticks of a visible punch or kick wind-up. The bot can also guard in anticipation.
3. Apply both inputs and movement, then count down existing counter windows. Attacks and healing use a single press. Movement and guard use held inputs. A fighter committed to an action must wait until free.
4. Capture both strikes due on this tick before applying either hit. Simultaneous strikes can both land. Resolve contact before completing uninterrupted heals.
5. Check for a knockout or timeout, update the score and record the player's observed action.

## What the opponent learns

At the start of each interval, the game locks a forecast using the distance and the player's remaining healing charges. A gap of 300 arena units or less counts as near. The ability flag records whether at least one charge remains. Each interval ends after 45 ticks (0.75 seconds) or at the end of the round, whichever comes first.

The predictor uses the same five labels as the original Python recording. It records the first accepted attack, guard or heal in the interval. A retreat can be superseded by one of those actions. Ignored presses during hit stun do not teach the model a move.

| Label | Observation in the arcade game |
| --- | --- |
| `attack` | A punch, kick or counter starts. |
| `block` | The player is guarding, including a held guard. |
| `dodge` | The player walks back without a higher-priority action. |
| `heal` | Healing starts, even if interrupted later. |
| `idle` | No other label applies, including walking forward alone. |

Both modes learn from completed intervals. Mode A follows the base rules. Mode B can also use the current prediction to guard against a likely attack, favor a kick against repeated blocking or favor a punch against healing. The computer still needs to block a strike to earn a counter.

### Guard and recovery

After ten visible wind-up ticks, Onyx holds a chosen guard through contact if the remaining guard covers the cost of that move. He can drop a weak guard. A punch needs 30 guard and a kick needs 45. The same costs apply to both fighters.

The opponent estimates whether an incoming strike or a later approach and strike can connect during the next 72 ticks. This includes the remaining commitment time, movement and the advance during wind-up. Onyx can heal immediately after a block when the attacker needs 59 more ticks to recover and another 18 to connect. A potentially decisive counter takes priority. At low HP, Onyx can also gamble on a sustained defensive pause. A player who notices this can still interrupt the heal.

### Action log

Use `new ArcadeFight(41, true, true)` in either runtime to record the match. Read `fight.Timeline` in C# or `fight.timeline` in JavaScript. The default constructor skips recording. The browser enables the log for regular and pilot matches. It only exports data on the participant's download action.

Each row has a one-based match-wide `id`, a side, an accepted action, its walking direction, its starting `round` and `tick`, and the `turn` number of the forecast in force at that tick. Stun and recoil do not create voluntary actions. A continuous guard spans intervals. A counter's `replyTo` identifies the opposing strike that was blocked, even if the counter misses. Other actions use zero.

The same row gains an `outcome`, `endTick` and HP `amount`. While pending the end tick is zero. A release records the tick that replaces a held command. Contact records its actual tick. Both simultaneous strikes resolve before unfinished actions are cancelled. A round ending during an action produces `roundEnd`. The log is observational and never feeds actions back into the predictor.

### Thresholds and history

[CounterPolicy](../Runtime/CounterPolicy.cs) starts with thresholds of 0.45 for `mixed` and 0.70 for `counter`. Lower confidence gives `default`. Each completed observation updates the thresholds once. With the default learning rate of 0.02, the counter threshold moves up by 0.019 on an incorrect counter recommendation and down by 0.001 otherwise. The mixed threshold moves up by 0.017 on an incorrect non-default recommendation and down by 0.003 otherwise. Both have a floor of zero.

The policy downgrades a counter recommendation when the previous 50 observations already contain 30 such recommendations. [DuelSession](../Runtime/DuelSession.cs) also limits forecast-based selections to five per rolling ten intervals, even across rounds. A seeded draw determines whether a mixed recommendation uses the forecast. The cap applies to the strategy choice. Either fighter can still earn a counter on every successful block.

In an `arcade-1` export, `number` counts observations across rounds and `tick` counts simulation ticks within the current round. The `counter` flag identifies a forecast-based strategy selection. The per-fighter `stats.counters` counts landed counterattacks. A correct prediction can produce no hit, and a base-strategy guard can lead to a successful counter. The [pilot guide](pilot.md) explains how to compare both modes.

## Archived turn-based replay

The original [duel v1 recording](../reference/duel-v1.json) still tests the prediction contract. Each record represents one discrete choice. The ordered `actions` list breaks probability ties in favor of the earliest label. Numbering starts at one. The recording holds `features.distance` at `near` and `features.ability` at `ready` to isolate a change in the scripted player's pattern.

For each recorded turn, `probabilities`, `top_action`, `top_probability` and `zone` describe the forecast before the player reveals `action`. Verification starts from empty state. Discrete values must match exactly. The absolute tolerance for each probability is `1e-9`.

[DuelArena](../Runtime/DuelArena.cs) retains the older three rounds of up to 12 turns, shared healing cooldown and six-tick presentation delay. Its `Submit` and `Resolve` methods serve existing integrations and regression checks. The arcade game uses `ArcadeFight.Step` and its own timing rules. Analyze old `pilot-1` and new `arcade-1` exports in separate runs.
