using System;

namespace BrainEngine.Duel
{
    public enum ResponseReason { Fixed, Default, Mixed, PolicyLimit, NoCounter, WindowLimit, Prediction }

    /// <summary>A response locked before this turn's player input is known.</summary>
    public readonly struct DuelTurn
    {
        public int Number { get; }
        public DuelContext Context { get; }
        public Forecast Forecast { get; }
        public CounterDecision Decision { get; }
        public DuelAction Response { get; }
        public ResponseReason Reason { get; }
        public bool IsCounter => Reason == ResponseReason.Prediction;
        public long ReadyTick { get; }

        internal DuelTurn(int number, DuelContext context, Forecast forecast, CounterDecision decision,
            DuelAction response, ResponseReason reason, long readyTick)
        {
            Number = number;
            Context = context;
            Forecast = forecast;
            Decision = decision;
            Response = response;
            Reason = reason;
            ReadyTick = readyTick;
        }
    }

    /// <summary>Single-threaded duel. One locked response and one learning update per turn.</summary>
    public sealed class DuelSession
    {
        private readonly PlayerForecaster _model = new PlayerForecaster();
        private readonly CounterPolicy _policy = new CounterPolicy();
        private readonly uint _seed;
        private readonly int _reactionTicks;
        private readonly bool _adaptive;
        private uint _random;
        private DuelTurn _turn;
        private DuelAction? _revealed;
        private bool _taken;
        private long _lastExecution;
        private int _counterBits;

        public int CompletedObservations => _model.Observations;
        public double CounterThreshold => _policy.TauCounter;
        public double MixedThreshold => _policy.TauMixed;

        public DuelSession(uint seed = 1, int reactionTicks = 0, bool adaptive = true)
        {
            if (reactionTicks < 0) throw new ArgumentOutOfRangeException(nameof(reactionTicks));
            _seed = seed;
            _random = seed;
            _reactionTicks = reactionTicks;
            _adaptive = adaptive;
        }

        public void Reset()
        {
            _model.Reset();
            _policy.Reset();
            _random = _seed;
            _turn = default;
            _revealed = null;
            _taken = false;
            _lastExecution = 0;
            _counterBits = 0;
        }

        public DuelTurn BeginTurn(int number, DuelContext context, long tick)
        {
            if (number <= 0) throw new ArgumentOutOfRangeException(nameof(number));
            if (number == _turn.Number)
            {
                if (context.Slot != _turn.Context.Slot)
                    throw new InvalidOperationException("The turn context is already locked.");
                return _turn;
            }
            if (number != _turn.Number + 1 || (_turn.Number != 0 && (!_taken || !_revealed.HasValue)))
                throw new InvalidOperationException("Finish the current turn before starting the next one in order.");
            if (tick < _lastExecution) throw new ArgumentOutOfRangeException(nameof(tick));
            long ready = checked(tick + _reactionTicks);

            Forecast forecast = _model.Predict(context);
            CounterDecision decision = _policy.Decide(forecast);
            // One deterministic draw per turn keeps the base behavior aligned in both modes.
            _random = unchecked(1664525u * _random + 1013904223u);
            DuelAction baseline = context.Near
                ? (DuelAction)((_random >> 8) % 3)
                : (context.AbilityReady ? DuelAction.Heal : DuelAction.Idle);
            ResponseReason reason = SelectStrategy(decision);
            DuelAction response = reason == ResponseReason.Prediction ? CounterFor(forecast.TopAction) : baseline;
            _turn = new DuelTurn(number, context, forecast, decision, response, reason, ready);
            _taken = false;
            _revealed = null;
            return _turn;
        }

        /// <summary>The game can poll every tick. A ready response is released exactly once.</summary>
        public bool TryTakeResponse(int number, long tick, out DuelAction response)
        {
            response = default;
            if (number <= 0 || number != _turn.Number || _taken || tick < _turn.ReadyTick) return false;
            _taken = true;
            _lastExecution = tick;
            response = _turn.Response;
            _counterBits = ((_counterBits << 1) | (_turn.IsCounter ? 1 : 0)) & 0x1ff;
            return true;
        }

        public bool Reveal(int number, DuelAction actual)
        {
            DuelRules.Validate(actual);
            if (number <= 0 || number != _turn.Number)
                throw new InvalidOperationException("Reveal the current turn only.");
            if (_revealed.HasValue)
            {
                if (_revealed.Value != actual) throw new InvalidOperationException("Conflicting player action.");
                return false;
            }
            _model.Observe(actual, _turn.Context);
            _policy.Feedback(_turn.Decision, actual);
            _revealed = actual;
            return true;
        }

        private ResponseReason SelectStrategy(CounterDecision decision)
        {
            if (!_adaptive) return ResponseReason.Fixed;
            if (decision.Capped) return ResponseReason.PolicyLimit;
            if (decision.Zone == CounterZone.Default) return ResponseReason.Default;
            if (decision.Zone == CounterZone.Mixed && (_random & 0x80000000u) == 0)
                return ResponseReason.Mixed;
            if (decision.PredictedAction == DuelAction.Idle) return ResponseReason.NoCounter;
            // Keep only the last nine executed decisions. Including this one, allow at most five in ten.
            int count = 0;
            for (int bits = _counterBits; bits != 0; bits >>= 1) count += bits & 1;
            return count < 5 ? ResponseReason.Prediction : ResponseReason.WindowLimit;
        }

        private static DuelAction CounterFor(DuelAction predicted) => predicted switch
        {
            DuelAction.Attack => DuelAction.Block,
            DuelAction.Block => DuelAction.Dodge,
            _ => DuelAction.Attack
        };
    }
}
