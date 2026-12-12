// SPDX-License-Identifier: Apache-2.0
// Adapted from kristina-brain-core forecast.py (Copyright 2026 donjonson-hash).
using System;

namespace BrainEngine.Duel
{
    public enum CounterZone { Default, Mixed, Counter }

    public readonly struct CounterDecision
    {
        public CounterZone Zone { get; }
        public DuelAction PredictedAction { get; }
        public double TopProbability { get; }
        public bool Capped { get; }

        internal CounterDecision(CounterZone zone, Forecast forecast, bool capped = false)
        {
            Zone = zone;
            PredictedAction = forecast.TopAction;
            TopProbability = forecast.TopProbability;
            Capped = capped;
        }
    }

    /// <summary>Chooses a response zone and adapts its thresholds after each revealed action.</summary>
    public sealed class CounterPolicy
    {
        private readonly double _alphaCounter, _alphaMixed, _learningRate;
        private readonly double _initialCounterThreshold, _initialMixedThreshold, _maxCounterShare;
        private readonly bool[] _recent;
        private int _cursor, _counterCount;

        public double TauCounter { get; private set; }
        public double TauMixed { get; private set; }
        public int Decisions { get; private set; }
        public int WrongCounters { get; private set; }

        public CounterPolicy(double alphaCounter = 0.05, double alphaMixed = 0.15,
            double learningRate = 0.02, double initialCounterThreshold = 0.7,
            double initialMixedThreshold = 0.45, double maxCounterShare = 0.6, int shareWindow = 50)
        {
            if (!(alphaCounter > 0 && alphaCounter < 1))
                throw new ArgumentOutOfRangeException(nameof(alphaCounter));
            if (!(alphaMixed > 0 && alphaMixed < 1))
                throw new ArgumentOutOfRangeException(nameof(alphaMixed));
            if (!(learningRate > 0 && learningRate <= 1))
                throw new ArgumentOutOfRangeException(nameof(learningRate));
            if (!(initialCounterThreshold >= 0 && initialCounterThreshold <= 1))
                throw new ArgumentOutOfRangeException(nameof(initialCounterThreshold));
            if (!(initialMixedThreshold >= 0 && initialMixedThreshold <= 1))
                throw new ArgumentOutOfRangeException(nameof(initialMixedThreshold));
            if (!(maxCounterShare >= 0 && maxCounterShare <= 1))
                throw new ArgumentOutOfRangeException(nameof(maxCounterShare));
            if (shareWindow < 1)
                throw new ArgumentOutOfRangeException(nameof(shareWindow));

            _alphaCounter = alphaCounter;
            _alphaMixed = alphaMixed;
            _learningRate = learningRate;
            _initialCounterThreshold = initialCounterThreshold;
            _initialMixedThreshold = initialMixedThreshold;
            _maxCounterShare = maxCounterShare;
            _recent = new bool[shareWindow];
            Reset();
        }

        public void Reset()
        {
            TauCounter = _initialCounterThreshold;
            TauMixed = _initialMixedThreshold;
            Decisions = WrongCounters = 0;
            _cursor = _counterCount = 0;
            Array.Clear(_recent, 0, _recent.Length);
        }

        public CounterDecision Decide(Forecast forecast)
        {
            DuelRules.Validate(forecast.TopAction);
            double p = forecast.TopProbability;
            if (!(p >= 0 && p <= 1))
                throw new ArgumentOutOfRangeException(nameof(forecast));
            if (p >= TauCounter)
            {
                // The Python policy counts completed decisions over a full window, even at startup.
                bool capped = (double)_counterCount / _recent.Length >= _maxCounterShare;
                return new CounterDecision(capped ? CounterZone.Mixed : CounterZone.Counter, forecast, capped);
            }
            return new CounterDecision(p >= TauMixed ? CounterZone.Mixed : CounterZone.Default, forecast);
        }

        public void Feedback(CounterDecision decision, DuelAction actual)
        {
            DuelRules.Validate(actual);
            bool wrong = decision.PredictedAction != actual;
            bool counter = decision.Zone == CounterZone.Counter;
            double counterError = counter && wrong ? 1.0 : 0.0;
            double mixedError = decision.Zone != CounterZone.Default && wrong ? 1.0 : 0.0;
            // The thresholds may rise above one to pause counters after a run of errors.
            TauCounter = Math.Max(0.0, TauCounter + _learningRate * (counterError - _alphaCounter));
            TauMixed = Math.Max(0.0, TauMixed + _learningRate * (mixedError - _alphaMixed));

            if (_recent[_cursor]) _counterCount--;
            _recent[_cursor] = counter;
            if (counter) _counterCount++;
            _cursor = (_cursor + 1) % _recent.Length;
            Decisions++;
            if (counter && wrong) WrongCounters++;
        }

        /// <summary>Upper bound on wrong counters divided by all completed decisions.</summary>
        public double WrongCounterBound()
        {
            if (Decisions == 0) return 1.0;
            double slack = (1.0 + _learningRate - _initialCounterThreshold) / (_learningRate * Decisions);
            return _alphaCounter + Math.Max(0.0, slack);
        }
    }
}
