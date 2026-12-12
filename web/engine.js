// SPDX-License-Identifier: Apache-2.0
// Adapted from kristina-brain-core forecast.py (Copyright 2026 donjonson-hash)
// and BrainEngine Duel's C# runtime. One isolated player per series.
(() => {
  "use strict";

  const actions = ["attack", "block", "dodge", "heal", "idle"];
  const uniform = actions.map(() => 1 / actions.length);
  const expertCount = 12; // Two memories, two context chains, three history depths.

  // Counts age on the global decision clock, even while a context is absent.
  class Memory {
    constructor(halfLife) {
      this.gamma = halfLife ? Math.pow(0.5, 1 / halfLife) : 1;
      this.cells = [];
    }

    add(key, step, action) {
      const cell = this.cells[key] ??= { step, counts: new Float64Array(actions.length) };
      const factor = Math.pow(this.gamma, step - cell.step);
      for (let i = 0; i < actions.length; i++) cell.counts[i] *= factor;
      cell.counts[action]++;
      cell.step = step;
    }

    smooth(key, step, prior) {
      const cell = this.cells[key];
      if (!cell) return prior;
      const factor = Math.pow(this.gamma, step - cell.step);
      let total = 0;
      let distinct = 0;
      for (const count of cell.counts) {
        total += count * factor;
        if (count * factor > 0.05) distinct++;
      }
      const beta = Math.max(1, distinct);
      return prior.map((p, i) => (cell.counts[i] * factor + beta * p) / (total + beta));
    }
  }

  function weights(logs) {
    const peak = Math.max(...logs);
    const values = logs.map(x => Math.exp(x - peak));
    const total = values.reduce((sum, x) => sum + x, 0);
    return values.map(x => x / total);
  }

  class PlayerForecaster {
    population = new Memory(2000);
    memories = [new Memory(20), new Memory()];
    logs = Array(expertCount).fill(-Math.log(expertCount));
    step = 0;
    last = 0;
    previous = 0;

    // Each slot holds an empty history, five singletons and 25 ordered pairs.
    key(slot, depth) {
      const offset = slot * 31;
      if (depth === 0) return offset;
      if (depth === 1) return offset + 1 + this.last;
      return offset + 6 + 5 * this.previous + this.last;
    }

    predict(slot) {
      const overall = this.population.smooth(0, this.step, uniform);
      const contextual = this.population.smooth(slot, this.step, overall);
      this.experts = [];
      for (const memory of this.memories) {
        for (const context of [0, slot]) {
          let prior = context === 0 ? overall : contextual;
          for (let depth = 0; depth < 3; depth++) {
            if (depth <= this.step) prior = memory.smooth(this.key(context, depth), this.step, prior);
            this.experts.push(prior);
          }
        }
      }
      const w = weights(this.logs);
      const mixed = actions.map((_, a) => w.reduce((sum, p, i) => sum + p * this.experts[i][a], 0));
      const total = mixed.reduce((sum, p) => sum + p, 0);
      const probabilities = {};
      let top = actions[0];
      actions.forEach((name, i) => {
        probabilities[name] = mixed[i] / total;
        if (probabilities[name] > probabilities[top]) top = name;
      });
      return { top_action: top, top_probability: probabilities[top], probabilities: Object.freeze(probabilities) };
    }

    observe(slot, action) {
      const logs = this.logs.map((x, i) => x + Math.log(Math.max(this.experts[i][action], 1e-12)));
      this.logs = weights(logs).map(w => Math.log(0.99 * w + 0.01 / expertCount));
      for (const context of [0, slot]) {
        for (let depth = 0; depth <= Math.min(2, this.step); depth++) {
          const key = this.key(context, depth);
          for (const memory of this.memories) memory.add(key, this.step + 1, action);
        }
        this.population.add(context, this.step + 1, action);
      }
      this.previous = this.last;
      this.last = action;
      this.step++;
    }
  }

  class CounterPolicy {
    tauCounter = 0.7;
    tauMixed = 0.45;
    recent = [];

    decide(probability) {
      if (probability >= this.tauCounter) {
        const capped = this.recent.filter(Boolean).length >= 30;
        return { zone: capped ? "mixed" : "counter", capped };
      }
      return { zone: probability >= this.tauMixed ? "mixed" : "default", capped: false };
    }

    feedback(turn, action) {
      const wrong = turn.top_action !== action;
      const counter = turn.zone === "counter";
      this.tauCounter = Math.max(0, this.tauCounter + 0.02 * (Number(counter && wrong) - 0.05));
      this.tauMixed = Math.max(0, this.tauMixed + 0.02 * (Number(turn.zone !== "default" && wrong) - 0.15));
      this.recent.push(counter);
      if (this.recent.length > 50) this.recent.shift();
    }
  }

  globalThis.DuelEngine = class DuelEngine {
    #model = new PlayerForecaster();
    #policy = new CounterPolicy();
    #random;
    #adaptive;
    #turn = null;
    #slot;
    #executed = [];

    constructor(seed = 1, adaptive = true) {
      this.#random = seed >>> 0;
      this.#adaptive = Boolean(adaptive);
    }

    get tauCounter() { return this.#policy.tauCounter; }
    get tauMixed() { return this.#policy.tauMixed; }

    begin(near, ready) {
      const slot = 1 + (near ? 0 : 2) + (ready ? 0 : 1);
      if (this.#turn) {
        if (this.#slot !== slot) throw new Error("The turn context is already locked.");
        return this.#turn;
      }
      this.#slot = slot;
      const forecast = this.#model.predict(slot);
      const decision = this.#policy.decide(forecast.top_probability);
      const draw = this.#random = (Math.imul(1664525, this.#random) + 1013904223) >>> 0;
      const baseline = near ? actions[(draw >>> 8) % 3] : (ready ? "heal" : "idle");
      const top = forecast.top_action;
      const reason = this.#strategy(decision, draw, top);
      const counter = reason === "Prediction";
      const reply = top === "attack" ? "block" : top === "block" ? "dodge" : "attack";
      this.#turn = Object.freeze({
        number: this.#model.step + 1, ...forecast, ...decision, response: counter ? reply : baseline, counter, reason,
      });
      return this.#turn;
    }

    #strategy(decision, draw, top) {
      if (!this.#adaptive) return "Fixed";
      if (decision.capped) return "PolicyLimit";
      if (decision.zone === "default") return "Default";
      if (decision.zone === "mixed" && draw < 0x80000000) return "Mixed";
      if (top === "idle") return "NoCounter";
      return this.#executed.filter(Boolean).length < 5 ? "Prediction" : "WindowLimit";
    }

    reveal(action) {
      if (!this.#turn) return false;
      const index = actions.indexOf(action);
      if (index < 0) throw new RangeError("Unknown duel action.");
      this.#model.observe(this.#slot, index);
      this.#policy.feedback(this.#turn, action);
      this.#executed.push(this.#turn.counter);
      if (this.#executed.length > 9) this.#executed.shift();
      this.#turn = null;
      return true;
    }
  };
})();
