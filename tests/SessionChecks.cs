using System;
using System.Collections.Generic;
using BrainEngine.Duel;

internal static class SessionChecks
{
    private static readonly DuelContext Near = new DuelContext(true, true);
    private static readonly DuelContext Far = new DuelContext(false, false);

    private static void Require(bool ok, string reason)
    {
        if (!ok) throw new InvalidOperationException(reason);
    }

    private static void Reject(Action invalid)
    {
        try { invalid(); }
        catch (InvalidOperationException) { return; }
        throw new Exception("Unexpectedly accepted an invalid turn transition.");
    }

    public static void Run()
    {
        RevealAndTiming();
        RepeatabilityAndCap();
        ContextAndReset();
        Console.WriteLine("Locked responses, idempotence, timing, cap and series isolation passed.");
    }

    private static void RevealAndTiming()
    {
        var duel = new DuelSession(reactionTicks: 3);
        var locked = duel.BeginTurn(1, Near, 40);
        Require(locked.ReadyTick == 43 && !duel.TryTakeResponse(1, 42, out _), "Response released too early.");
        Reject(() => duel.BeginTurn(1, Far, 42));
        Reject(() => duel.Reveal(2, DuelAction.Idle));
        Require(duel.Reveal(1, DuelAction.Dodge), "Missing reveal.");
        Require(!duel.Reveal(1, DuelAction.Dodge) && duel.CompletedObservations == 1, "Duplicate training.");
        Reject(() => duel.Reveal(1, DuelAction.Block));
        Reject(() => duel.BeginTurn(2, Near, 43));
        var same = duel.BeginTurn(1, Near, 43);
        Require(locked.Equals(same), "Input or frame polling changed a locked response.");
        Require(duel.TryTakeResponse(1, 43, out var move) && move == locked.Response, "Lost locked response.");
        Require(!duel.TryTakeResponse(1, 44, out _), "Duplicate execution.");
        var next = duel.BeginTurn(2, Near, 44);
        Require(next.Forecast.TopAction == DuelAction.Dodge, "Second turn did not learn.");
        Reject(() => duel.Reveal(1, DuelAction.Heal));
        Require(duel.TryTakeResponse(2, 47, out _), "Missing second move.");
        Reject(() => duel.BeginTurn(3, Near, 48));
    }

    private static void RepeatabilityAndCap()
    {
        var session = new DuelSession(seed: 731);
        var fixedBot = new DuelSession(seed: 731, adaptive: false);
        var prior = new List<DuelTurn>();
        for (int pass = 0; pass < 2; pass++)
        {
            var recent = new Queue<bool>();
            int total = 0, count = 0;
            session.Reset();
            fixedBot.Reset();
            for (int n = 1; n <= 180; n++)
            {
                var context = n <= 100 || n % 3 == 0 ? Near : Far;
                var move = n <= 100 ? DuelAction.Attack : (DuelAction)(n % 5);
                var turn = session.BeginTurn(n, context, n);
                var shadow = fixedBot.BeginTurn(n, context, n);
                Require(!shadow.IsCounter && shadow.Forecast.Equals(turn.Forecast), "Baseline lost shadow parity.");
                if (pass == 0) prior.Add(turn);
                else Require(prior[n - 1].Equals(turn), $"Reset changed turn {n}.");
                recent.Enqueue(turn.IsCounter);
                if (turn.IsCounter) { count++; total++; }
                if (recent.Count > 10 && recent.Dequeue()) count--;
                Require(count <= 5, "More than five executed counters in ten decisions.");
                Require(session.TryTakeResponse(n, n, out _) && fixedBot.TryTakeResponse(n, n, out _), "Missing move.");
                session.Reveal(n, move);
                fixedBot.Reveal(n, move);
            }
            Require(total > 30, "The cap check did not exercise a predictable opponent.");
        }
    }

    private static void ContextAndReset()
    {
        var model = new PlayerForecaster();
        var first = model.Predict(Near);
        for (int i = 0; i < 80; i++)
        {
            model.Observe(DuelAction.Block, Near);
            model.Observe(DuelAction.Dodge, Far);
            model.Observe(DuelAction.Dodge, Far);
        }
        Require(model.Predict(Near).TopAction == DuelAction.Block &&
                model.Predict(Far).TopAction == DuelAction.Dodge, "Context did not distinguish styles.");
        var before = model.Predict(Near);
        model.Predict(Far);
        Require(before.Equals(model.Observe(DuelAction.Idle, Near)), "Forecast cache leaked across contexts.");
        model.Reset();
        Require(model.Predict(Near).Equals(first) && first.TopAction == DuelAction.Attack &&
                Math.Abs(first.TopProbability - 0.2) < 1e-12, "Cold start or population reset failed.");
    }
}
