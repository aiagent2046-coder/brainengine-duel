using System;
using System.Globalization;
using System.IO;
using System.Text.Json;
using BrainEngine.Duel;

internal static class Program
{
    private const double Tolerance = 1e-9;
    private static readonly string[] Actions = { "attack", "block", "dodge", "heal", "idle" };

    private static void Main(string[] args)
    {
        CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
        if (args.Length < 1 || args.Length > 4)
            throw new ArgumentException("Expected recording.json [extended.json [matches-output.json [arcade-output.json]]].");
        Verify(args[0], extended: false);
        if (args.Length >= 2) Verify(args[1], extended: true);
        SessionChecks.Run();
        ArenaChecks.Run();
        if (args.Length >= 3) MatchTrace.Write(args[2]);
        ArcadeChecks.Run(args.Length == 4 ? args[3] : null);
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new InvalidDataException(message);
    }

    private static void Verify(string path, bool extended)
    {
        using var json = JsonDocument.Parse(File.ReadAllBytes(path));
        JsonElement root = json.RootElement;
        Check(root.GetProperty("schema").GetString() == "duel" && root.GetProperty("version").GetInt32() == 1,
            "Unsupported recording");
        var actions = root.GetProperty("actions");
        Check(actions.GetArrayLength() == Actions.Length, "Action count mismatch");
        for (int i = 0; i < Actions.Length; i++)
            Check(actions[i].GetString() == Actions[i] && ((DuelAction)i).ToString().ToLowerInvariant() == Actions[i],
                $"Action order mismatch at {i}");

        var session = new DuelSession();
        int turn = 0, capped = 0;
        double maxError = 0;
        void Compare(string field, double expected, double actual)
        {
            double error = Math.Abs(actual - expected);
            Check(error <= Tolerance, $"Turn {turn}, {field}: expected {expected:R}, got {actual:R}");
            maxError = Math.Max(maxError, error);
        }

        foreach (JsonElement row in root.GetProperty("turns").EnumerateArray())
        {
            turn++;
            Check(row.GetProperty("turn").GetInt32() == turn, $"Out of order at turn {turn}");
            JsonElement features = row.GetProperty("features");
            string distance = features.GetProperty("distance").GetString();
            string ability = features.GetProperty("ability").GetString();
            Check((distance == "near" || distance == "far") && (ability == "ready" || ability == "cooldown"),
                $"Bad context at turn {turn}");
            var context = new DuelContext(near: distance == "near", abilityReady: ability == "ready");
            DuelTurn locked = session.BeginTurn(turn, context, tick: turn);
            Forecast forecast = locked.Forecast;
            Check(Actions[(int)forecast.TopAction] == row.GetProperty("top_action").GetString(),
                $"Wrong top action at turn {turn}");
            Compare("top_probability", row.GetProperty("top_probability").GetDouble(), forecast.TopProbability);
            Check(locked.Decision.Zone.ToString().ToLowerInvariant() == row.GetProperty("zone").GetString(),
                $"Wrong zone at turn {turn}");
            var probabilities = row.GetProperty("probabilities");
            double total = 0;
            for (int i = 0; i < Actions.Length; i++)
            {
                double probability = forecast[(DuelAction)i];
                Compare(Actions[i], probabilities.GetProperty(Actions[i]).GetDouble(), probability);
                total += probability;
            }
            Check(Math.Abs(1 - total) < 1e-12, $"Distribution is not normalized at turn {turn}");
            Check(session.TryTakeResponse(turn, turn, out _), $"Missing response at turn {turn}");

            // The runtime cannot read the hidden action until after it locks its choice.
            int actual = Array.IndexOf(Actions, row.GetProperty("action").GetString());
            Check(session.Reveal(turn, (DuelAction)actual), $"Missed observation at turn {turn}");
            if (extended)
            {
                if (locked.Decision.Capped) capped++;
                Check(locked.Decision.Capped == row.GetProperty("capped").GetBoolean(),
                    $"Recommendation cap mismatch at turn {turn}");
                Compare("tau_counter", row.GetProperty("tau_counter").GetDouble(), session.CounterThreshold);
                Compare("tau_mixed", row.GetProperty("tau_mixed").GetDouble(), session.MixedThreshold);
            }
        }
        Check(extended ? turn >= 1000 && capped > 0 : turn == 24, "Incomplete fixture");
        Console.WriteLine($"{Path.GetFileName(path)}: {turn} turns, {turn * Actions.Length} probabilities, " +
            $"all top actions and zones matched, max absolute error {maxError:G5}.");
    }
}
