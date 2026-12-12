// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using BrainEngine.Duel;
using static BrainEngine.Duel.DuelAction;

internal static class MatchTrace
{
    // Constant pressure exercises early knockouts. The third round changes the player's pattern.
    private static readonly DuelAction[] Pressure = { Attack };
    private static readonly DuelAction[] Combo = { Attack, Attack, Dodge };
    private static readonly DuelAction[] Switch = { Heal, Block, Block, Idle, Attack, Dodge };

    public static void Write(string path)
    {
        var matches = new List<object>();
        foreach (uint seed in new uint[] { 0, 1, 27, uint.MaxValue })
        {
            foreach (bool adaptive in new[] { false, true })
                matches.Add(new { seed, adaptive, turns = Play(seed, adaptive) });
        }
        File.WriteAllText(path, JsonSerializer.Serialize(matches));
        Console.WriteLine($"Wrote {matches.Count} C# series to {Path.GetFileName(path)}.");
    }

    private static string Name(DuelAction action) => action.ToString().ToLowerInvariant();

    private static List<object> Play(uint seed, bool adaptive)
    {
        var arena = new DuelArena(seed, adaptive, reactionTicks: 0);
        var opening = seed == 0 || seed == 27 ? Pressure : Combo;
        var rows = new List<object>();
        for (int tick = 1; tick <= 36 && !arena.Finished; tick++)
        {
            if (arena.RoundOver && !arena.NextRound(tick))
                throw new InvalidOperationException("Could not start the next round.");
            int turn = arena.Turn;
            var pattern = arena.Round == 3 ? Switch : opening;
            DuelAction action = pattern[(turn - 1) % pattern.Length];
            if (action == Heal && arena.Cooldown > 0) action = Idle;
            if (!arena.Submit(action, tick) || !arena.Resolve(tick))
                throw new InvalidOperationException($"Rejected {action} at decision {tick}.");

            DuelTurn locked = arena.LastTurn;
            rows.Add(new
            {
                round = arena.Round, turn, number = locked.Number, action = Name(arena.LastPlayerAction),
                features = new
                {
                    distance = locked.Context.Near ? "near" : "far",
                    ability = locked.Context.AbilityReady ? "ready" : "cooldown"
                },
                response = Name(locked.Response), counter = locked.IsCounter, reason = locked.Reason.ToString(),
                top_action = Name(locked.Forecast.TopAction),
                zone = locked.Decision.Zone.ToString().ToLowerInvariant(),
                probabilities = Enum.GetValues<DuelAction>().ToDictionary(Name, a => locked.Forecast[a]),
                player_hp = arena.PlayerHp, rival_hp = arena.RivalHp, cooldown = arena.Cooldown,
                near = arena.Near, playerWins = arena.PlayerWins, rivalWins = arena.RivalWins,
                roundOver = arena.RoundOver, finished = arena.Finished
            });
        }
        if (!arena.Finished) throw new InvalidOperationException("The series exceeded 36 decisions.");
        return rows;
    }
}
