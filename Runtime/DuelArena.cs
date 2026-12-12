using System;

namespace BrainEngine.Duel
{
    /// <summary>Three rounds with one opponent memory. Create a new arena for each series.</summary>
    public sealed class DuelArena
    {
        private const int MaxHp = 100;
        private const int TurnLimit = 12;
        private const int RoundLimit = 3;
        private readonly DuelSession _session;
        private readonly int _reactionTicks;
        private DuelAction _submitted;
        private long _resolveAt, _lastResolution;

        public int Round { get; private set; }
        public int Turn { get; private set; }
        public int PlayerHp { get; private set; }
        public int RivalHp { get; private set; }
        public int Cooldown { get; private set; }
        public bool Near { get; private set; }
        public bool RoundOver { get; private set; }
        public bool Finished => RoundOver && Round == RoundLimit;
        public int PlayerWins { get; private set; }
        public int RivalWins { get; private set; }
        public int Decisions => _session.CompletedObservations;
        public DuelTurn Current { get; private set; }
        public bool Pending { get; private set; }
        public DuelAction LastPlayerAction { get; private set; }
        public DuelTurn LastTurn { get; private set; }

        public DuelArena(uint seed = 1, bool adaptive = true, int reactionTicks = 6)
        {
            if (reactionTicks < 0) throw new ArgumentOutOfRangeException(nameof(reactionTicks));
            // The session locks its move immediately. The arena delays execution from Submit.
            _session = new DuelSession(seed, reactionTicks: 0, adaptive: adaptive);
            _reactionTicks = reactionTicks;
            StartRound(0);
        }

        private void StartRound(long tick)
        {
            Round++;
            Turn = 1;
            PlayerHp = RivalHp = MaxHp;
            Cooldown = 0;
            Near = true;
            RoundOver = false;
            LockTurn(tick);
        }

        private void LockTurn(long tick)
        {
            Current = _session.BeginTurn(Decisions + 1, new DuelContext(Near, Cooldown == 0), tick);
        }

        public bool Submit(DuelAction action, long tick)
        {
            if (Pending || RoundOver || tick < Current.ReadyTick || tick > long.MaxValue - _reactionTicks)
                return false;
            if ((uint)action >= DuelRules.ActionCount || (action == DuelAction.Heal && Cooldown > 0))
                return false;
            _submitted = action;
            _resolveAt = tick + _reactionTicks;
            Pending = true;
            return true;
        }

        public bool Resolve(long tick)
        {
            if (!Pending || tick < _resolveAt) return false;
            if (!_session.TryTakeResponse(Current.Number, tick, out DuelAction rival)) return false;
            _session.Reveal(Current.Number, _submitted);
            LastTurn = Current;
            LastPlayerAction = _submitted;
            _lastResolution = tick;
            Pending = false;

            PlayerHp = HealthAfter(PlayerHp, _submitted, rival);
            RivalHp = HealthAfter(RivalHp, rival, _submitted);
            Near = !MovesAway(_submitted) && !MovesAway(rival);
            if (_submitted == DuelAction.Heal || rival == DuelAction.Heal)
                Cooldown = 3;
            else if ((_submitted == DuelAction.Idle && rival != DuelAction.Attack) ||
                     (rival == DuelAction.Idle && _submitted != DuelAction.Attack))
                Cooldown = 0;
            else
                Cooldown = Math.Max(0, Cooldown - 1);

            RoundOver = PlayerHp == 0 || RivalHp == 0 || Turn == TurnLimit;
            if (RoundOver)
            {
                if (PlayerHp > RivalHp) PlayerWins++;
                else if (RivalHp > PlayerHp) RivalWins++;
            }
            else
            {
                Turn++;
                LockTurn(tick);
            }
            return true;
        }

        public bool NextRound(long tick)
        {
            if (!RoundOver || Finished || tick < _lastResolution) return false;
            StartRound(tick);
            return true;
        }

        private static bool MovesAway(DuelAction move) => move == DuelAction.Dodge || move == DuelAction.Idle;

        private static int HealthAfter(int hp, DuelAction move, DuelAction opponent)
        {
            bool hit = opponent switch
            {
                DuelAction.Attack => move is DuelAction.Dodge or DuelAction.Heal or DuelAction.Idle,
                DuelAction.Block => move == DuelAction.Attack,
                DuelAction.Dodge => move == DuelAction.Block,
                _ => false
            };
            if (hit) return Math.Max(0, hp - 12);
            if (move == DuelAction.Heal) return Math.Min(MaxHp, hp + 12);
            if (move == DuelAction.Idle) return Math.Min(MaxHp, hp + 4);
            return hp;
        }
    }
}
