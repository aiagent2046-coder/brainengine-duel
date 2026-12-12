// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;
using BrainEngine.Duel;
using static BrainEngine.Duel.FightInput;

internal static class ArcadeChecks
{
    public static void Run(string path)
    {
        TimedRounds();
        BlockingAndCounter();
        Recovery();
        RepeatKickRecovery();
        if (path != null) WriteTraces(path);
        Console.WriteLine("Arcade timing, guard, counters and healing passed.");
    }

    private static void Check(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }

    private static void TimedRounds()
    {
        var fight = new ArcadeFight();
        Check(!fight.NextRound(), "An active round was skipped.");
        for (int round = 1; round <= 3; round++)
        {
            if (round > 1) Check(fight.NextRound(), "Missing next round after a draw.");
            Check(fight.Round == round && fight.Tick == 0 && fight.TicksLeft == 3600, "Wrong round clock.");
            for (int i = 0; i < 3599; i++) fight.Step(None, None);
            Check(!fight.RoundOver && fight.TicksLeft == 1, "Round ended a tick early.");
            fight.Step(None, None);
            fight.Step(Punch, Kick);
            Check(fight.RoundOver && fight.TicksLeft == 0 && fight.PlayerWins == 0 && fight.RivalWins == 0,
                "A draw or post-round input changed the score.");
            Check(fight.Finished == (round == 3), "Wrong match length for drawn rounds.");
        }
        Check(!fight.NextRound(), "The match ran past the third round.");
    }

    private static ArcadeFight InReach()
    {
        var fight = new ArcadeFight();
        for (int i = 0; i < 60; i++) fight.Step(Right, Left);
        Check(fight.Player.X < fight.Rival.X, "Fighters crossed through one another.");
        return fight;
    }

    private static void BlockingAndCounter()
    {
        foreach (bool defendLeft in new[] { true, false })
        {
            var fight = InReach();
            FighterState defender = defendLeft ? fight.Player : fight.Rival;
            FighterState attacker = defendLeft ? fight.Rival : fight.Player;
            void Step(FightInput defense, FightInput attack = None)
            {
                if (defendLeft) fight.Step(defense, attack);
                else fight.Step(attack, defense);
            }

            Step(Guard, Kick);
            Check(defender.CounterTicks == 0, "The wind-up alone enabled a counter.");
            for (int i = 0; i < 60 && defender.CounterTicks == 0; i++) Step(Guard);
            Check(defender.CounterTicks == 48 && defender.Hp == 100 && defender.Guard < 100 && attacker.Hp == 100,
                "Blocking should spend guard, protect HP and open a timed counter without automatic damage.");
            if (defendLeft)
                for (int i = 0; i < 47; i++) Step(Guard);
            Step(Guard | Punch);
            Check(defender.Action == ArcadeAction.Counter && defender.CounterTicks == 0,
                "A valid response while guarding did not consume the counter window.");
            for (int i = 0; i < 60; i++) Step(None);
            Check(attacker.Hp == 76 && defender.Hp == 100, "The counter must connect once, for 24 damage.");
        }

        var late = InReach();
        late.Step(Guard, Punch);
        for (int i = 0; i < 18 + 48; i++) late.Step(Guard, None);
        late.Step(Kick, None);
        Check(late.Player.Action == ArcadeAction.Kick, "A late response was upgraded to a counter.");
    }

    private static void Recovery()
    {
        var fight = InReach();
        fight.Step(Heal, Heal);
        Check(fight.Player.Heals == 2 && fight.Rival.Heals == 2, "Healing at full health consumed a charge.");
        fight.Step(Punch, Punch);
        for (int i = 0; i < 60; i++) fight.Step(None, None);
        Check(fight.Player.Hp == 90 && fight.Rival.Hp == 90, "Simultaneous hits must not favor either fighter.");
        fight.Step(Heal, Heal);
        Check(fight.Player.Action == ArcadeAction.Heal && fight.Rival.Action == ArcadeAction.Heal,
            "Recovery must be independent for both fighters.");
        for (int i = 0; i < 72; i++) fight.Step(None, None);
        Check(fight.Player.Hp == 100 && fight.Rival.Hp == 100 && fight.Player.Heals == 1 && fight.Rival.Heals == 1,
            "Successful recovery must consume one charge for each fighter and cap HP at 100.");

        var interrupted = InReach();
        interrupted.Step(None, Kick);
        for (int i = 0; i < 66; i++) interrupted.Step(None, Left);
        interrupted.Step(Heal, None);
        for (int i = 0; i < 53; i++) interrupted.Step(None, None);
        interrupted.Step(None, Punch);
        for (int i = 0; i < 18; i++) interrupted.Step(None, None);
        Check(interrupted.Player.Hp == 73 && interrupted.Player.Heals == 1 &&
            interrupted.Player.Action == ArcadeAction.Stun,
            "A hit on the final healing frame must cancel recovery without refunding a charge.");
    }

    private static FightInput Script(ArcadeFight fight, bool defensive)
    {
        var self = fight.Player;
        var rival = fight.Rival;
        // One match tests guard breaks, giving the rival room to heal, then retreating to heal.
        if (defensive && fight.Round == 1) return Guard;
        if (defensive && fight.Round == 3)
        {
            if (self.Hp <= 75 && self.Heals > 0 && self.Duration == 0)
                return self.X > 100 ? Left : Heal;
            if (fight.Tick < 320) return Left;
            return fight.Tick % 32 == 0 ? Punch : Right;
        }
        if (self.CounterTicks > 0) return Guard | Punch;
        if (fight.Round == 2 && rival.HitFrame > rival.Elapsed && (!defensive || self.Guard > 45)) return Guard;
        if (self.Hp <= 66 && self.Heals > 0 && fight.Tick % 97 == 0) return Heal;
        if (defensive && rival.Action == ArcadeAction.Heal) return Left;
        if (fight.Tick % 21 == 0) return fight.Tick % 63 == 0 ? Kick : Punch;
        return Right;
    }

    private static void RepeatKickRecovery()
    {
        var fight = new ArcadeFight(41, true, recordTimeline: true);
        for (int t = 1; t <= 236; t++)
        {
            fight.Step((t - 1) % 63 == 0 ? Kick : None);
            if (t == 163) Check(fight.Rival.CounterTicks == 48, "Missed the third kick.");
            if (t == 164) Check(fight.Rival.Action == ArcadeAction.Heal, "Lost recovery window.");
        }
        Check(fight.Rival.Hp == 90 && fight.Rival.Heals == 1, "Recovery did not finish as expected.");
        int accepted = 0;
        foreach (ArcadeCommand row in fight.Timeline)
            if (row.Side == "player" && row.Action == ArcadeAction.Kick) accepted++;
        Check(accepted == 3, "The ignored press in recoil became an accepted attack.");
    }

    private static object Snapshot(FighterState f) => new
    {
        f.X, f.Hp, f.Guard, f.Heals, f.CounterTicks, f.Elapsed, f.Duration, f.HitFrame,
        action = f.Action.ToString().ToLowerInvariant()
    };

    private static void WriteTraces(string path)
    {
        var matches = new List<object>();
        var scenarios = new[] { (41u, false, false), (41u, true, false), (uint.MaxValue, true, true), (42u, true, true) };
        foreach (var (seed, adaptive, defensive) in scenarios)
        {
            var fight = new ArcadeFight(seed, adaptive, recordTimeline: true);
            var frames = new List<object>();
            while (!fight.Finished)
            {
                if (fight.RoundOver) Check(fight.NextRound(), "Broken match transition.");
                FightInput input = Script(fight, defensive);
                fight.Step(input);
                frames.Add(new
                {
                    input = (int)input, rivalInput = (int?)null,
                    player = Snapshot(fight.Player), rival = Snapshot(fight.Rival),
                    fight.Tick, fight.Round, fight.PlayerWins, fight.RivalWins, fight.RoundOver, fight.Finished
                });
            }
            matches.Add(new { seed, adaptive, frames, fight.Timeline });
        }
        using var stream = File.Create(path);
        var options = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
        JsonSerializer.Serialize(stream, matches, options);
    }
}
