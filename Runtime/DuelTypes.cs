using System;

namespace BrainEngine.Duel
{
    // Numeric order is the duel v1 vocabulary and the tiebreaker for equal forecasts.
    public enum DuelAction { Attack, Block, Dodge, Heal, Idle }

    internal static class DuelRules
    {
        internal const int ActionCount = 5;

        internal static void Validate(DuelAction action)
        {
            if ((uint)action >= ActionCount)
                throw new ArgumentOutOfRangeException(nameof(action));
        }
    }

    public readonly struct DuelContext
    {
        public bool Near { get; }
        public bool AbilityReady { get; }

        public DuelContext(bool near, bool abilityReady)
        {
            Near = near;
            AbilityReady = abilityReady;
        }

        // Slot zero is reserved for the feature-free history.
        internal int Slot => 1 + (Near ? 0 : 2) + (AbilityReady ? 0 : 1);
    }

    /// <summary>An immutable snapshot, safe to retain across subsequent predictions.</summary>
    public readonly struct Forecast
    {
        private readonly double _attack, _block, _dodge, _heal, _idle;
        public DuelAction TopAction { get; }
        public double TopProbability { get; }

        internal Forecast(ReadOnlySpan<double> probabilities)
        {
            _attack = probabilities[0];
            _block = probabilities[1];
            _dodge = probabilities[2];
            _heal = probabilities[3];
            _idle = probabilities[4];

            int best = 0;
            for (int i = 1; i < DuelRules.ActionCount; i++)
                if (probabilities[i] > probabilities[best]) best = i;
            TopAction = (DuelAction)best;
            TopProbability = probabilities[best];
        }

        public double this[DuelAction action] => action switch
        {
            DuelAction.Attack => _attack,
            DuelAction.Block => _block,
            DuelAction.Dodge => _dodge,
            DuelAction.Heal => _heal,
            DuelAction.Idle => _idle,
            _ => throw new ArgumentOutOfRangeException(nameof(action))
        };
    }
}
