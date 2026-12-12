// SPDX-License-Identifier: Apache-2.0
using System.Collections.Generic;

namespace BrainEngine.Duel
{
    public enum ArcadeOutcome
    {
        Pending, Released, Hit, Miss, Blocked, Break, Interrupt, Healed, Interrupted, RoundEnd
    }

    /// <summary>An accepted action. EndTick is zero while the result is pending.</summary>
    public sealed class ArcadeCommand
    {
        public int Id { get; internal set; }
        public int Round { get; internal set; }
        public int Tick { get; internal set; }
        public int Turn { get; internal set; }
        public string Side { get; internal set; }
        public ArcadeAction Action { get; internal set; }
        public int Direction { get; internal set; }
        public int ReplyTo { get; internal set; }
        public int EndTick { get; internal set; }
        public ArcadeOutcome Outcome { get; internal set; }
        public int Amount { get; internal set; }
    }

    // This observer has no access to the predictor or the random stream.
    internal sealed class ArcadeTimeline
    {
        internal readonly List<ArcadeCommand> Rows = new List<ArcadeCommand>();
        private readonly ArcadeCommand[] _open = new ArcadeCommand[2];
        private readonly int[] _blocked = new int[2];

        internal void Begin(int side, FighterState f, FightInput input, int round, int tick, int turn)
        {
            if (f.Duration != 0 && (f.Elapsed != 0 || (f.HitFrame == 0 && f.Action != ArcadeAction.Heal)))
                return;
            int direction = f.Action == ArcadeAction.Walk ? ((input & FightInput.Left) != 0 ? -1 : 1) : 0;
            var active = _open[side];
            if (active != null && active.Action == f.Action && active.Direction == direction) return;
            Finish(side, tick, ArcadeOutcome.Released);
            var row = new ArcadeCommand
            {
                Id = Rows.Count + 1, Round = round, Tick = tick, Turn = turn,
                Side = side == 0 ? "player" : "rival", Action = f.Action, Direction = direction,
                ReplyTo = f.Action == ArcadeAction.Counter ? _blocked[side] : 0
            };
            Rows.Add(row);
            _open[side] = row;
        }

        internal void Finish(int side, int tick, ArcadeOutcome outcome, int amount = 0)
        {
            var row = _open[side];
            if (row == null) return;
            if (outcome == ArcadeOutcome.Blocked) _blocked[1 - side] = row.Id;
            row.EndTick = tick;
            row.Outcome = outcome;
            row.Amount = amount;
            _open[side] = null;
        }

        // Both contacts must have resolved before cancelling unfinished actions.
        internal void Resolve(int side, FighterState f, int tick, bool roundOver)
        {
            if (f.Action == ArcadeAction.Stun || f.Action == ArcadeAction.Knockout)
                Finish(side, tick, ArcadeOutcome.Interrupted);
            if (roundOver) Finish(side, tick, ArcadeOutcome.RoundEnd);
        }
    }
}
