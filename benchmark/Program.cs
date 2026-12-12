// SPDX-License-Identifier: Apache-2.0
// From the repository root: dotnet run -c Release --project benchmark
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using BrainEngine.Duel;
using static BrainEngine.Duel.DuelAction;

internal static class Program
{
    private const int Seeds = 64, WarmupPasses = 32, MeasuredPasses = 64;
    private static readonly DuelAction[] Opening = { Attack, Attack, Dodge };
    private static readonly DuelAction[] Switch = { Heal, Block, Block, Idle, Attack, Dodge };

    private static void Main()
    {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        Console.WriteLine($"{RuntimeInformation.FrameworkDescription}, {RuntimeInformation.RuntimeIdentifier}");
        Console.WriteLine($"BeginTurn + TryTakeResponse + Reveal, zero delay. " +
            $"{Seeds * WarmupPasses} warmup and {Seeds * MeasuredPasses} measured series per mode.");
        Measure(adaptive: false);
        Measure(adaptive: true);
    }

    // Capture reachable contexts and outcomes first, including round boundaries and knockouts.
    private static (DuelContext context, DuelAction action, DuelAction response)[] Record(uint seed, bool adaptive)
    {
        var arena = new DuelArena(seed, adaptive, reactionTicks: 0);
        var rows = new List<(DuelContext, DuelAction, DuelAction)>();
        for (int tick = 1; !arena.Finished; tick++)
        {
            if (arena.RoundOver) arena.NextRound(tick);
            var moves = arena.Round == 3 ? Switch : Opening;
            DuelAction action = moves[(arena.Turn - 1) % moves.Length];
            if (action == Heal && arena.Cooldown > 0) action = Idle;
            if (!arena.Submit(action, tick) || !arena.Resolve(tick))
                throw new InvalidOperationException("Invalid scripted input.");
            rows.Add((arena.LastTurn.Context, action, arena.LastTurn.Response));
        }
        return rows.ToArray();
    }

    private static void Measure(bool adaptive)
    {
        var sessions = new DuelSession[Seeds];
        var series = new (DuelContext context, DuelAction action, DuelAction response)[Seeds][];
        int turns = 0;
        for (uint seed = 0; seed < Seeds; seed++)
        {
            sessions[seed] = new DuelSession(seed, reactionTicks: 0, adaptive: adaptive);
            series[seed] = Record(seed, adaptive);
            turns += series[seed].Length;
        }

        var samples = new long[turns * MeasuredPasses];
        int count = 0;
        for (int pass = -WarmupPasses; pass < MeasuredPasses; pass++)
        {
            for (int seed = 0; seed < Seeds; seed++)
            {
                var session = sessions[seed];
                session.Reset();
                int number = 0;
                foreach (var row in series[seed])
                {
                    number++;
                    long start = Stopwatch.GetTimestamp();
                    session.BeginTurn(number, row.context, number);
                    bool taken = session.TryTakeResponse(number, number, out var response);
                    bool learned = session.Reveal(number, row.action);
                    long elapsed = Stopwatch.GetTimestamp() - start;
                    if (!taken || !learned || response != row.response)
                        throw new InvalidOperationException("Replay diverged from arena.");
                    if (pass >= 0) samples[count++] = elapsed;
                }
            }
        }

        Array.Sort(samples);
        double us = 1_000_000.0 / Stopwatch.Frequency;
        double median = (samples[(count - 1) / 2] + samples[count / 2]) * 0.5 * us;
        double p95 = samples[(int)Math.Ceiling(count * 0.95) - 1] * us;
        Console.WriteLine($"{(adaptive ? "B adaptive" : "A fixed")}: {count} decisions, " +
            $"median {median:F3} us, p95 {p95:F3} us per decision.");
    }
}
