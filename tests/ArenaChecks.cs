using System;
using BrainEngine.Duel;
using static BrainEngine.Duel.DuelAction;

internal static class ArenaChecks
{
    public static void Run()
    {
        DelayedInput();
        RecoveryAndDistance();
        Results();
        SeriesMemory();
        Console.WriteLine("Arena timing, recovery, scoring and series isolation passed.");
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidOperationException(message);
    }

    private static void Play(DuelArena arena, DuelAction action, long tick)
    {
        Check(arena.Submit(action, tick) && arena.Resolve(tick), $"Turn {arena.Current.Number} did not resolve.");
    }

    private static void DelayedInput()
    {
        var arena = new DuelArena();
        DuelTurn locked = arena.Current;
        Check(locked.Number == 1 && !arena.Resolve(99) && !arena.NextRound(99), "Unprompted transition.");
        Check(arena.Submit(Heal, 100) && !arena.Submit(Attack, 101), "A second input replaced the first.");
        Check(!arena.Resolve(105) && arena.Pending && arena.Decisions == 0 && arena.PlayerHp == 100,
            "Reaction delay must start at submission, even when the player waited.");
        Check(arena.Resolve(106) && !arena.Resolve(107) && !arena.Pending && arena.Decisions == 1,
            "Each submission must produce exactly one observation.");
        Check(arena.LastPlayerAction == Heal && arena.LastTurn.Number == 1 &&
              arena.LastTurn.Response == locked.Response && arena.Current.Number == 2,
            "The response was not tied to the original turn.");
        Check(!arena.Submit(Block, 105) && !arena.Submit(Heal, 107) && !arena.Pending,
            "A stale input or unavailable heal took the next turn.");
    }

    private static void RecoveryAndDistance()
    {
        var arena = new DuelArena(seed: 1, adaptive: false, reactionTicks: 0);
        Play(arena, Heal, 1);
        Check(arena.PlayerHp == 88 && arena.Cooldown == 3 && !arena.Current.Context.AbilityReady,
            "An interrupted heal must still spend the shared cooldown.");
        Play(arena, Idle, 2);
        Check(arena.PlayerHp == 76 && arena.Cooldown == 2 && !arena.Current.Context.Near,
            "Interrupted focus restored health or readiness.");
        Play(arena, Idle, 3);
        Check(arena.PlayerHp == 80 && arena.Cooldown == 0 && arena.Current.Response == Heal,
            "Successful focus must restore four HP and let the rival heal at range.");
        Play(arena, Attack, 4);
        Check(arena.RivalHp == 88 && arena.Cooldown == 3 && arena.Near && !arena.Submit(Heal, 5),
            "Interrupting the rival's heal must put both fighters on cooldown.");
        Play(arena, Attack, 5);
        Play(arena, Block, 6);
        Check(arena.Cooldown == 1 && !arena.Submit(Heal, 7), "Healing became available one turn early.");
        Play(arena, Block, 7);
        Play(arena, Heal, 8);
        Check(arena.PlayerHp == 80 && !arena.Near && arena.Cooldown == 3,
            "An uninterrupted heal must recover 12 HP while the rival dodges away.");
    }

    private static void Results()
    {
        var arena = new DuelArena(seed: 8, adaptive: false, reactionTicks: 0);
        for (int i = 1; i <= 12; i++) Play(arena, Attack, i);
        Check(arena.RoundOver && arena.RivalWins == 1 && arena.PlayerHp > 0 && arena.PlayerHp < arena.RivalHp,
            "Higher remaining HP must win after twelve exchanges.");
        Check(!arena.NextRound(11) && arena.NextRound(13) && arena.RivalWins == 1,
            "Between-round timing or cumulative score is wrong.");

        // Force a knockout by playing the winning reply to each locked rival move.
        for (int i = 1; i <= 9; i++)
        {
            DuelAction move = arena.Current.Response switch
            {
                Attack => Block,
                Block => Dodge,
                _ => Attack
            };
            Play(arena, move, 13 + i);
        }
        Check(arena.RoundOver && arena.Turn == 9 && arena.RivalHp == 0 && arena.PlayerHp == 100 &&
              arena.PlayerWins == 1 && arena.RivalWins == 1 && !arena.Submit(Attack, 23),
            "Knockout should clamp health to zero and end the round immediately.");
        Check(arena.NextRound(23) && arena.Current.Number == 22 && arena.Turn == 1,
            "A short round left a gap in global turn numbers.");
    }

    private static void SeriesMemory()
    {
        var arena = new DuelArena(reactionTicks: 0);
        var reference = new PlayerForecaster();
        for (int round = 1; round <= 3; round++)
        {
            if (round > 1) Check(arena.NextRound(arena.Decisions), "Cannot start another round.");
            Check(arena.Round == round && arena.Turn == 1 && arena.PlayerHp == 100 && arena.RivalHp == 100 &&
                  arena.Near && arena.Cooldown == 0 && !arena.RoundOver, "New round did not reset combat state.");
            Forecast expected = reference.Predict(new DuelContext(true, true));
            for (int i = 0; i < 5; i++)
                Check(Math.Abs(expected[(DuelAction)i] - arena.Current.Forecast[(DuelAction)i]) < 1e-9,
                    "Learning was lost between rounds.");
            for (int turn = 1; turn <= 12; turn++)
            {
                DuelTurn locked = arena.Current;
                // Matching moves give a draw, including recovery at full HP.
                Play(arena, locked.Response, locked.Number);
                reference.Observe(locked.Response, locked.Context);
            }
            Check(arena.RoundOver && arena.Finished == (round == 3) && arena.Turn == 12 &&
                  arena.PlayerHp == 100 && arena.RivalHp == 100 && arena.PlayerWins + arena.RivalWins == 0,
                "A drawn round awarded a win or changed health.");
        }
        Check(arena.Decisions == 36 && !arena.NextRound(37) && !arena.Submit(Attack, 37),
            "The series must stop after three rounds.");
        var fresh = new DuelArena();
        Check(fresh.Decisions == 0 && Math.Abs(fresh.Current.Forecast.TopProbability - 0.2) < 1e-9,
            "A separate series inherited the opponent's memory.");
    }
}
