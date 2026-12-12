// SPDX-License-Identifier: Apache-2.0
using System;
using System.Collections.Generic;

namespace BrainEngine.Duel
{
    [Flags]
    public enum FightInput
    {
        None = 0, Left = 1, Right = 2, Punch = 4, Kick = 8, Guard = 16, Heal = 32
    }

    public enum ArcadeAction
    {
        Stand, Walk, Punch, Kick, Guard, Counter, Heal, Stun, Recoil, Knockout
    }

    public sealed class FighterState
    {
        public int X { get; internal set; }
        public int Hp { get; internal set; }
        public int Guard { get; internal set; }
        public int Heals { get; internal set; }
        public int CounterTicks { get; internal set; }
        public int Elapsed { get; internal set; }
        public int Duration { get; internal set; }
        public int HitFrame { get; internal set; }
        public ArcadeAction Action { get; internal set; }

        internal FighterState() { }

        internal void Reset(int x)
        {
            X = x;
            Hp = Guard = 100;
            Heals = 2;
            CounterTicks = 0;
            Action = ArcadeAction.Stand;
            Elapsed = Duration = HitFrame = 0;
        }

        internal void Start(ArcadeAction action, int duration = 0, int hitFrame = 0)
        {
            if (duration == 0 && action == Action) return;
            Action = action;
            Elapsed = 0;
            Duration = duration;
            HitFrame = hitFrame;
            if (duration > 0) CounterTicks = 0;
        }
    }

    /// <summary>One offline match. Step advances exactly one tick at 60 Hz.</summary>
    public sealed class ArcadeFight
    {
        public const int TicksPerSecond = 60;
        public const int RoundTicks = 60 * TicksPerSecond;
        private const int HealTicks = 72, WalkSpeed = 5;

        public FighterState Player { get; } = new FighterState();
        public FighterState Rival { get; } = new FighterState();
        public int Round { get; private set; }
        public int PlayerWins { get; private set; }
        public int RivalWins { get; private set; }
        public int Tick { get; private set; }
        public int TicksLeft => RoundTicks - Tick;
        public bool RoundOver { get; private set; }
        public bool Finished => RoundOver && (Round == 3 || PlayerWins == 2 || RivalWins == 2);

        // Contact frame, duration, reach, step-in speed, HP damage and guard cost.
        private sealed class Move
        {
            internal readonly int Hit, Duration, Reach, Speed, Damage, Cost;

            internal Move(int hit, int duration, int reach, int speed, int damage, int cost)
            {
                Hit = hit;
                Duration = duration;
                Reach = reach;
                Speed = speed;
                Damage = damage;
                Cost = cost;
            }
        }

        private static readonly Move Punch = new Move(18, 37, 189, 10, 10, 30);
        private static readonly Move Kick = new Move(36, 62, 234, 6, 17, 45);
        private static readonly Move Counter = new Move(10, 39, 210, 13, 24, 45);

        private static Move Spec(ArcadeAction action) => action switch
        {
            ArcadeAction.Punch => Punch,
            ArcadeAction.Kick => Kick,
            ArcadeAction.Counter => Counter,
            _ => null
        };

        private readonly DuelSession _brain;
        private DuelTurn _forecast;
        private DuelAction _observed;
        private uint _random;
        private int _nextAttack, _guardUntil, _counterAt, _healAt;
        private bool _opener;
        private readonly ArcadeTimeline _timeline;

        /// <summary>Accepted commands by start tick, or null when recording is disabled.</summary>
        public IReadOnlyList<ArcadeCommand> Timeline => _timeline?.Rows;

        public ArcadeFight(uint seed = 41, bool adaptive = true) : this(seed, adaptive, false) { }

        public ArcadeFight(uint seed, bool adaptive, bool recordTimeline)
        {
            if (recordTimeline) _timeline = new ArcadeTimeline();
            _random = seed;
            _brain = new DuelSession(seed, adaptive: adaptive);
            StartRound();
        }

        public bool NextRound()
        {
            if (!RoundOver || Finished) return false;
            StartRound();
            return true;
        }

        private void StartRound()
        {
            Round++;
            Tick = 0;
            RoundOver = false;
            Player.Reset(428);
            Rival.Reset(772);
            _nextAttack = 28;
            _guardUntil = _counterAt = _healAt = 0;
            _opener = true;
            _observed = DuelAction.Idle;
            LockForecast();
        }

        private int Draw(int range)
        {
            _random = unchecked(1664525u * _random + 1013904223u);
            return (int)(_random >> 8) % range;
        }

        // DuelSession tracks recommendations across rounds. A real counter still requires a block.
        private void LockForecast()
        {
            int number = _brain.CompletedObservations + 1;
            var context = new DuelContext(Rival.X - Player.X <= 300, Player.Heals > 0);
            _forecast = _brain.BeginTurn(number, context, tick: number);
        }

        private void Observe(FightInput input)
        {
            // Learn an accepted action, never an ignored button press during hit stun.
            if (_observed == DuelAction.Idle || _observed == DuelAction.Dodge)
            {
                if (Player.HitFrame > 0 && Player.Elapsed == 0) _observed = DuelAction.Attack;
                else if (Player.Action == ArcadeAction.Heal && Player.Elapsed == 0) _observed = DuelAction.Heal;
                else if (Player.Action == ArcadeAction.Guard) _observed = DuelAction.Block;
                else if (Player.Action == ArcadeAction.Walk && (input & FightInput.Left) != 0)
                    _observed = DuelAction.Dodge;
            }
            if (Tick % 45 != 0 && !RoundOver) return;
            int number = _forecast.Number;
            _brain.TryTakeResponse(number, number, out _);
            _brain.Reveal(number, _observed);
            _observed = DuelAction.Idle;
            if (!RoundOver) LockForecast();
        }

        // Include both walking and the forward steps during a strike. A hit on the
        // last tick still interrupts recovery because contacts resolve first.
        private static bool CanReach(Move move, int gap, int ticks) =>
            ticks >= move.Hit &&
            gap <= (ticks - move.Hit) * WalkSpeed + move.Hit * move.Speed + move.Reach;

        private static bool SafeToHeal(FighterState player, int gap)
        {
            if (player.HitFrame > 0 && player.Elapsed <= player.HitFrame)
            {
                Move move = Spec(player.Action);
                gap -= (player.HitFrame - player.Elapsed) * move.Speed;
                if (gap <= move.Reach) return false;
            }
            // Healing releases its fighter one tick after the final contact check.
            int busy = player.Duration == 0 ? 0 :
                player.Duration - player.Elapsed + (player.Action == ArcadeAction.Heal ? 1 : 0);
            int ticks = HealTicks - busy;
            return !CanReach(Punch, gap, ticks) && !CanReach(Kick, gap, ticks) &&
                (player.CounterTicks == 0 || !CanReach(Counter, gap, ticks));
        }

        private FightInput ChooseRivalInput()
        {
            if (Rival.Duration != 0) return FightInput.None;
            int gap = Rival.X - Player.X;
            DuelAction? prediction = _forecast.IsCounter ? _forecast.Forecast.TopAction : null;
            // A fresh block can buy time to heal. Keep a finishing counter instead.
            if (Rival.Hp <= 69 && Rival.Heals > 0 && Tick >= _healAt &&
                TicksLeft >= HealTicks && (Rival.CounterTicks == 0 || Player.Hp > Counter.Damage))
            {
                // A sustained defensive pause is tempting but the player can punish this read.
                bool takeRisk = Player.CounterTicks == 0 && prediction != DuelAction.Attack && Player.Elapsed >= 15 &&
                    (Player.Action == ArcadeAction.Guard || (Rival.Hp <= 45 && Player.Action == ArcadeAction.Stand));
                if (SafeToHeal(Player, gap) || takeRisk)
                {
                    _healAt = Tick + 300;
                    return FightInput.Heal;
                }
            }
            if (Rival.CounterTicks > 0)
            {
                if (_counterAt == 0) _counterAt = Tick + 14 + Draw(13);
                return Tick >= _counterAt ? FightInput.Punch : FightInput.Guard;
            }
            _counterAt = 0;
            // After ten visible frames, commit an existing guard through contact without
            // rolling a second reaction. A weak guard would still take the full hit.
            if (Player.HitFrame > 0 && Player.Elapsed >= 10 && Player.Elapsed <= Player.HitFrame)
            {
                if (Rival.Guard < Spec(Player.Action).Cost) _guardUntil = 0;
                else if (Rival.Action == ArcadeAction.Guard ||
                    (Player.Elapsed == 10 && Player.HitFrame > 10 && gap < 385 &&
                     Draw(100) < (prediction == DuelAction.Attack ? 86 : 30)))
                    _guardUntil = Math.Max(_guardUntil, Tick + Player.HitFrame - Player.Elapsed + 1);
            }
            if (Tick < _guardUntil) return FightInput.Guard;
            if (gap > 292) return FightInput.Left;
            if (Tick < _nextAttack) return gap > 242 ? FightInput.Left : FightInput.None;
            if (prediction == DuelAction.Attack && Rival.Guard >= 45 && Draw(100) < 65)
            {
                _guardUntil = Tick + 33;
                _nextAttack = _guardUntil + 6;
                return FightInput.Guard;
            }
            bool heavy = _opener || prediction == DuelAction.Block ||
                (prediction != DuelAction.Heal && Draw(100) < 45);
            _opener = false;
            _nextAttack = Tick + (heavy ? 86 : 63) + Draw(31);
            return heavy ? FightInput.Kick : FightInput.Punch;
        }

        private static void Advance(FighterState f)
        {
            f.Elapsed++;
            if (f.Duration != 0 && f.Elapsed >= f.Duration && f.Action != ArcadeAction.Heal)
                f.Start(ArcadeAction.Stand);
        }

        private void Apply(FighterState f, FightInput input, int direction, int gap)
        {
            if (f.Duration == 0)
            {
                if ((input & (FightInput.Punch | FightInput.Kick)) != 0)
                {
                    ArcadeAction action = f.CounterTicks > 0 ? ArcadeAction.Counter :
                        (input & FightInput.Kick) != 0 ? ArcadeAction.Kick : ArcadeAction.Punch;
                    var move = Spec(action);
                    f.Start(action, move.Duration, move.Hit);
                }
                else if ((input & FightInput.Heal) != 0 && f.Hp < 100 && f.Heals > 0)
                {
                    f.Heals--;
                    f.Start(ArcadeAction.Heal, HealTicks);
                }
                else if ((input & FightInput.Guard) != 0 && f.Guard > 0)
                    f.Start(ArcadeAction.Guard);
                else
                {
                    int dx = ((input & FightInput.Right) != 0 ? WalkSpeed : 0) -
                        ((input & FightInput.Left) != 0 ? WalkSpeed : 0);
                    f.Start(dx != 0 ? ArcadeAction.Walk : ArcadeAction.Stand);
                    f.X += dx;
                }
            }
            Move spec = Spec(f.Action);
            if (spec != null && f.Elapsed < spec.Hit)
                f.X += direction * Math.Clamp(gap - spec.Reach + 22, 0, spec.Speed);
            else if ((f.Action == ArcadeAction.Stun || f.Action == ArcadeAction.Recoil) && f.Elapsed < 10)
                f.X -= direction * (f.Action == ArcadeAction.Stun ? 8 : 5);
            f.X = Math.Clamp(f.X, 84, 1116);
            if (f.Action != ArcadeAction.Guard && f.Action != ArcadeAction.Stun && Tick % 3 == 0)
                f.Guard = Math.Min(100, f.Guard + 1);
        }

        private static Move Strike(FighterState f) =>
            f.HitFrame > 0 && f.Elapsed == f.HitFrame ? Spec(f.Action) : null;

        private void Contact(Move move, FighterState attacker, FighterState victim, int gap, int side)
        {
            if (move == null) return;
            if (gap > move.Reach)
            {
                _timeline?.Finish(side, Tick, ArcadeOutcome.Miss);
                return;
            }
            ArcadeAction before = victim.Action;
            if (victim.Action == ArcadeAction.Guard)
            {
                if (victim.Guard >= move.Cost)
                {
                    victim.Guard -= move.Cost;
                    victim.CounterTicks = 48;
                    attacker.Start(ArcadeAction.Recoil, 60);
                    _timeline?.Finish(side, Tick, ArcadeOutcome.Blocked);
                    return;
                }
                victim.Guard = 0;
            }
            int damage = Math.Min(victim.Hp, move.Damage);
            victim.Hp -= damage;
            victim.Start(victim.Hp > 0 ? ArcadeAction.Stun : ArcadeAction.Knockout, move == Punch ? 17 : 27);
            _timeline?.Finish(side, Tick, before == ArcadeAction.Guard ? ArcadeOutcome.Break :
                before == ArcadeAction.Heal ? ArcadeOutcome.Interrupt : ArcadeOutcome.Hit, damage);
        }

        private void FinishHeal(FighterState f, int side)
        {
            if (f.Action != ArcadeAction.Heal || f.Elapsed < f.Duration) return;
            int amount = Math.Min(100 - f.Hp, 24);
            f.Hp += amount;
            f.Start(ArcadeAction.Stand);
            _timeline?.Finish(side, Tick, ArcadeOutcome.Healed, amount);
        }

        /// <summary>Hold movement and guard. Pass attacks and heal only on the press tick.</summary>
        public void Step(FightInput input) => Simulate(input, null);

        /// <summary>Direct both fighters for scripted play or a deterministic replay.</summary>
        public void Step(FightInput input, FightInput rivalInput) => Simulate(input, rivalInput);

        private void Simulate(FightInput input, FightInput? rivalInput)
        {
            if (RoundOver) return;
            Tick++;
            Advance(Player);
            Advance(Rival);
            // Decide before applying either fighter's input for this frame.
            FightInput reply = rivalInput ?? ChooseRivalInput();
            int gap = Rival.X - Player.X;
            Apply(Player, input, 1, gap);
            Apply(Rival, reply, -1, gap);
            _timeline?.Begin(0, Player, input, Round, Tick, _forecast.Number);
            _timeline?.Begin(1, Rival, reply, Round, Tick, _forecast.Number);
            // A counter is still available on its last displayed tick.
            if (Player.CounterTicks > 0) Player.CounterTicks--;
            if (Rival.CounterTicks > 0) Rival.CounterTicks--;
            if (Rival.X - Player.X < 126)
            {
                Player.X = Math.Clamp((Player.X + Rival.X - 126) / 2, 84, 990);
                Rival.X = Player.X + 126;
            }

            // Snapshot both contacts before hit stun can cancel either strike.
            Move first = Strike(Player), second = Strike(Rival);
            gap = Rival.X - Player.X;
            Contact(first, Player, Rival, gap, 0);
            Contact(second, Rival, Player, gap, 1);
            FinishHeal(Player, 0);
            FinishHeal(Rival, 1);

            if (TicksLeft == 0 || Player.Hp == 0 || Rival.Hp == 0)
            {
                RoundOver = true;
                if (Player.Hp > Rival.Hp) PlayerWins++;
                if (Player.Hp < Rival.Hp) RivalWins++;
            }
            _timeline?.Resolve(0, Player, Tick, RoundOver);
            _timeline?.Resolve(1, Rival, Tick, RoundOver);
            Observe(input);
        }
    }
}
