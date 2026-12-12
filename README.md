# BrainEngine Duel

Fight a computer opponent in a real-time, single-player arena. Both fighters can close the distance, block, counter and interrupt a heal. The opponent can learn your habits across rounds. The game runs offline without a server, account, API key or LLM.

## Play

Download and extract the `brainengine-duel` artifact from a [successful build](https://github.com/aiagent2046-coder/brainengine-duel/actions/workflows/replay.yml). Open **BrainEngine-Duel.html** in a modern browser. From a local checkout, you can also open [web/index.html](web/index.html) with the other web files alongside it.

The controls are labelled in Russian. Choose **Обучение** for a guided practice that waits for you to block, counter, interrupt a rival's heal and restore your own health. Choose **Начать бой** to start a match.

**Try your first counter.** Hold **Space** as Onyx approaches. Wait for the strike to hit your guard. Then tap **J** or **K** within **0.8 seconds**. You can keep holding Space. A successful block protects your HP and spends guard. The follow-up deals 24 damage if it connects.

| Input | Action |
| --- | --- |
| A / D or ← / → | Hold to move back or forward. |
| J or 1 | Punch for 10 damage. |
| K or 2 | Kick for 17 damage. A kick reaches farther and takes longer to land. |
| Space or 3 | Hold to block. Release to let guard recover. A hit breaks a weak guard. |
| L or 4 | Spend one of two charges per round to recover up to 24 HP over 1.2 seconds. A hit interrupts the heal and the charge stays spent. |
| P or Esc | Pause or resume. |

You can also use the on-screen controls. Tap once per strike or heal. Hold a direction or block. If the rival starts healing, move in and land a hit before the heal finishes.

A knockout ends the round. At 60 seconds, higher HP wins. A draw awards no point. A match ends at two wins or after round three. The [combat rules](docs/turns.md) explain timing and how the bot learns.

Use **Разбор боя** to review the fight. Switch **Адаптация** off to compare the same rules without forecast-based adjustments. Choose **Сначала** to restart with a fresh memory.

Fight review now shows both the forecast label and the accepted moves that overlap each interval. A single `block` label can include an entire counterattack. See the [paired replays and practical limits](docs/onyx-replay.md) for the guard and recovery changes.

## Build the offline packages

Run from the repository root with Python 3.11 or newer. Packaging uses only the standard library. Playing the HTML files needs only a browser.

```sh
python3 tools/build.py
```

| Output in `dist/` | Purpose |
| --- | --- |
| `BrainEngine-Duel.html` | Single-player arena, guided practice and fight review. |
| `BrainEngine-Duel-Pilot.html` | Participant entry point with opponent identities hidden. |
| `BrainEngine-Duel-Pilot.zip` | Both HTML files, [facilitator guide](docs/pilot.md) and local report tool. |
| `BrainEngine-Duel-Unity.zip` | C# sources and editor menu to create the arena and build a player. [Unity setup](docs/unity.md). |

Use the participant file for a blind comparison. Each player rates two opponents and can request a rematch. An explicit download saves the paired sessions as one JSON file. Keep completed forms outside Git. The report keeps real-time and archived turn-based playtests separate.

## Use the C# opponent

[Runtime](Runtime) targets .NET Standard 2.1 with C# 9. It has no Unity or network dependencies. In Unity, import the source kit and choose **BrainEngine Duel → 1. Create or open arena**. The editor builds the scene locally. The archive contains sources, so you need Unity Editor to play the Unity version.

```csharp
using BrainEngine.Duel;

var fight = new ArcadeFight(seed: 41, adaptive: true);

// Simulate up to two seconds of holding guard against the opening attack.
while (!fight.RoundOver && fight.Tick < 2 * ArcadeFight.TicksPerSecond && fight.Player.CounterTicks == 0)
    fight.Step(FightInput.Guard);

if (fight.Player.CounterTicks > 0)
{
    fight.Step(FightInput.Guard | FightInput.Punch);
    int contact = fight.Player.HitFrame;
    for (int i = 0; i < contact; i++)
        fight.Step(FightInput.None);
    System.Console.WriteLine($"Rival HP after contact: {fight.Rival.Hp}");
}
```

In a game loop, call [ArcadeFight.Step](Runtime/ArcadeFight.cs) once per simulation tick at 60 Hz. Pass held controls every tick and attack or heal only on the press tick. Use `Step(playerInput, rivalInput)` to script both fighters. When `RoundOver` is true and `Finished` is false, call `NextRound()` to retain the opponent's memory. Construct a new fight for a fresh match.

## Replay the original prediction example

The original 24-turn recording still checks the predictor used by the arcade game. [DuelSession](Runtime/DuelSession.cs) manages forecasts and policy history. [DuelArena](Runtime/DuelArena.cs) preserves the turn-based rules for existing integrations and replay checks.

From the repository root, run the recorded example with Python 3.11 or newer. Playback uses only the standard library and runs offline.

```sh
python3 reference/replay.py
```

The player repeats `attack → attack → dodge` four times. At turn 13 the sequence changes to `block → block → attack`. Watch what happens to the forecast as the new pattern takes over.

| Turn | Predicted | Probability | Actual |
| ---: | --- | ---: | --- |
| 12 | dodge | 76.1% | dodge |
| 13 | attack | 96.3% | block |
| 20 | block | 53.6% | block |
| 24 | attack | 82.8% | attack |

These are scripted decisions. The table illustrates one sequence and cannot establish how well a bot will perform against people.

## Verify the reference

The [recording](reference/duel-v1.json) is generated by the [Python core](https://github.com/donjonson-hash/kristina-brain-core/blob/a96cb11ab09f22425df01c9e3c62f46bae94e605/src/kristina_brain/forecast.py). To recompute every forecast, install the pinned revision into a virtual environment. Installation needs Git and network access. The check runs locally without an API key.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r reference/requirements.txt
.venv/bin/python reference/replay.py --check
```

Use `--write` only when intentionally updating the reference. Review the change to the JSON alongside the model or input changes.

## Verify both runtimes

After installing the pinned Python model above, use .NET 8 SDK and Node 22 from the repository root. These commands use a temporary directory on Linux.

```sh
work=$(mktemp -d)
.venv/bin/python tests/generate_cases.py > "$work/extended.json"
dotnet run -c Release --project tests -- reference/duel-v1.json "$work/extended.json" "$work/matches.json" "$work/arcade.json"
node tests/check-web.cjs reference/duel-v1.json "$work/extended.json"
node tests/check-arena.cjs "$work/matches.json"
node tests/check-arcade.cjs "$work/arcade.json"
node tests/check-decisions.cjs
node benchmark/arcade.cjs --timeline --seeds 12
python3 -m unittest discover -s tests -p 'test_*.py'
```

Both implementations compare 24 recorded turns and 1,600 generated turns with Python. The browser engine replays eight archived C# series and compares real-time matches tick by tick, including positions, attacks, HP, guard, healing charges, counter windows and scores. The [workflow](.github/workflows/replay.yml) builds the packages and plays a synthetic pilot in offline Chrome through JSON export and analysis. Unity Editor and standalone Unity players require separate verification.

Run `dotnet run -c Release --project benchmark` to measure the median and 95th percentile of a warmed-up `DuelSession` decision on your machine. It times selection, release and feedback at zero delay. Rendering, arena scoring and session creation are outside the measurement.

## Related projects

- [kristina-brain-core](https://github.com/donjonson-hash/kristina-brain-core) maintains the reference predictor and counter policy.
- [Brainengine](https://github.com/aiagent2046-coder/Brainengine) maintains the SDK, server gateway and networked Unity examples.
- **BrainEngine Duel** owns the arena, offline implementations, replay checks and pilot. See the [upstream notice](Runtime/NOTICE.txt) and [Apache 2.0 text](Runtime/Apache-2.0.txt) for the adapted model.
