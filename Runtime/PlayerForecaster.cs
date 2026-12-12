// SPDX-License-Identifier: Apache-2.0
// Adapted from kristina-brain-core forecast.py (Copyright 2026 donjonson-hash).
// Fixed duel v1 vocabulary, isolated per-series population and reusable numeric buffers.
using System;

namespace BrainEngine.Duel
{
    /// <summary>One player's duel v1 predictor. Use one instance per independent series.</summary>
    public sealed class PlayerForecaster
    {
        private const int Actions = DuelRules.ActionCount;
        private const int Slots = 5; // overall plus the four visible contexts
        private const int Depths = 3;
        private const int Histories = 1 + Actions + Actions * Actions;
        private const int ExpertCount = 2 * 2 * Depths; // memories × chains × depths
        private const double FixedShare = 0.01;

        private readonly Memory _population = new Memory(Slots, 2000);
        private readonly Memory[] _memories =
        {
            new Memory(Slots * Histories, 20),
            new Memory(Slots * Histories, null)
        };
        private readonly double[] _logWeights = new double[ExpertCount];
        private readonly double[] _experts = new double[ExpertCount * Actions];
        private int _previous, _last, _cachedSlot;
        private Forecast _cached;

        public int Observations { get; private set; }

        public PlayerForecaster() => Reset();

        public void Reset()
        {
            _population.Clear();
            foreach (var memory in _memories) memory.Clear();
            Observations = _previous = _last = _cachedSlot = 0;
            Array.Fill(_logWeights, -Math.Log(ExpertCount));
        }

        // Within each slot: empty history, one action, then all ordered pairs.
        private int Key(int slot, int depth)
        {
            int offset = slot * Histories;
            if (depth == 0) return offset;
            if (depth == 1) return offset + 1 + _last;
            return offset + 1 + Actions + _previous * Actions + _last;
        }

        private void BuildExperts(int slot)
        {
            Span<double> overall = stackalloc double[Actions];
            overall.Fill(1.0 / Actions);
            _population.Smooth(0, Observations, overall);
            Span<double> contextual = stackalloc double[Actions];
            overall.CopyTo(contextual);
            _population.Smooth(slot, Observations, contextual);

            int index = 0;
            foreach (var memory in _memories)
            {
                AddChain(memory, 0, overall, ref index);
                AddChain(memory, slot, contextual, ref index);
            }
        }

        private void AddChain(Memory memory, int slot, ReadOnlySpan<double> prior, ref int index)
        {
            for (int depth = 0; depth < Depths; depth++)
            {
                var current = _experts.AsSpan(index * Actions, Actions);
                prior.CopyTo(current);
                // At cold start, unavailable depths repeat their parent without smoothing twice.
                if (depth <= Observations) memory.Smooth(Key(slot, depth), Observations, current);
                prior = current;
                index++;
            }
        }

        private void NormalizedWeights(Span<double> weights)
        {
            double peak = _logWeights[0];
            for (int i = 1; i < ExpertCount; i++) peak = Math.Max(peak, _logWeights[i]);
            double sum = 0;
            for (int i = 0; i < ExpertCount; i++)
            {
                weights[i] = Math.Exp(_logWeights[i] - peak);
                sum += weights[i];
            }
            for (int i = 0; i < ExpertCount; i++) weights[i] /= sum;
        }

        /// <summary>Predict without advancing time or learning from the player.</summary>
        public Forecast Predict(DuelContext context)
        {
            if (_cachedSlot == context.Slot) return _cached;
            BuildExperts(context.Slot);
            Span<double> weights = stackalloc double[ExpertCount];
            NormalizedWeights(weights);
            Span<double> mixed = stackalloc double[Actions];
            double total = 0;
            for (int action = 0; action < Actions; action++)
            {
                double p = 0;
                for (int i = 0; i < ExpertCount; i++)
                    p += weights[i] * _experts[i * Actions + action];
                mixed[action] = p;
                total += p;
            }
            for (int a = 0; a < Actions; a++) mixed[a] /= total;
            _cached = new Forecast(mixed);
            _cachedSlot = context.Slot;
            return _cached;
        }

        /// <summary>Return the pre-reveal forecast and learn from one completed decision.</summary>
        public Forecast Observe(DuelAction actual, DuelContext context)
        {
            DuelRules.Validate(actual);
            Forecast forecast = Predict(context);
            int action = (int)actual;
            for (int i = 0; i < ExpertCount; i++)
                _logWeights[i] += Math.Log(Math.Max(_experts[i * Actions + action], 1e-12));
            Span<double> weights = stackalloc double[ExpertCount];
            NormalizedWeights(weights);
            for (int i = 0; i < ExpertCount; i++)
                _logWeights[i] = Math.Log((1 - FixedShare) * weights[i] + FixedShare / ExpertCount);

            int next = checked(Observations + 1);
            for (int depth = 0; depth < Depths && depth <= Observations; depth++)
            {
                foreach (var memory in _memories)
                {
                    memory.Add(Key(0, depth), next, action);
                    memory.Add(Key(context.Slot, depth), next, action);
                }
            }
            _population.Add(0, next, action);
            _population.Add(context.Slot, next, action);
            _previous = _last;
            _last = action;
            Observations = next;
            _cachedSlot = 0;
            return forecast;
        }

        // Decay runs on the player's global decision clock, including time away from a context.
        private sealed class Memory
        {
            private readonly double _gamma;
            private readonly int[] _steps;
            private readonly double[] _counts;

            internal Memory(int size, double? halfLife)
            {
                _gamma = halfLife.HasValue ? Math.Pow(0.5, 1 / halfLife.Value) : 1;
                _steps = new int[size];
                _counts = new double[size * Actions];
            }

            internal void Clear()
            {
                Array.Clear(_steps, 0, _steps.Length);
                Array.Clear(_counts, 0, _counts.Length);
            }

            internal void Add(int key, int now, int action)
            {
                var counts = _counts.AsSpan(key * Actions, Actions);
                double factor = Math.Pow(_gamma, now - _steps[key]);
                for (int i = 0; i < Actions; i++) counts[i] *= factor;
                counts[action]++;
                _steps[key] = now;
            }

            internal void Smooth(int key, int now, Span<double> prior)
            {
                if (_steps[key] == 0) return;
                double factor = Math.Pow(_gamma, now - _steps[key]);
                Span<double> counts = stackalloc double[Actions];
                double total = 0;
                int distinct = 0;
                for (int i = 0; i < Actions; i++)
                {
                    double count = _counts[key * Actions + i] * factor;
                    counts[i] = count;
                    total += count;
                    if (count > 0.05) distinct++;
                }
                double beta = Math.Max(1, distinct);
                for (int i = 0; i < Actions; i++)
                    prior[i] = (counts[i] + beta * prior[i]) / (total + beta);
            }
        }
    }
}
