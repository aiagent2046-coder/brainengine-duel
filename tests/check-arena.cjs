// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
require("../web/engine.js");
require("../web/arena.js");

const matches = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const seeds = new Set(matches.map(match => match.seed));
assert.ok(seeds.has(0xffffffff) && seeds.size > 1, "Missing boundary or comparison seed");
const moves = new Set();
let decisions = 0, knockouts = 0, maxError = 0;

for (const { seed, adaptive, turns } of matches) {
  const series = "seed " + seed + " adaptive=" + adaptive;
  assert.ok(matches.some(m => m.seed === seed && m.adaptive === !adaptive), series + " is unpaired");
  const arena = new globalThis.DuelArena(seed, adaptive);
  for (const expected of turns) {
    const label = series + " decision " + expected.number;
    if (arena.roundOver) assert.ok(arena.nextRound(), label + " failed to start round");
    const row = arena.resolve(expected.action);
    assert.ok(row, label + " rejected " + expected.action);
    for (const key of ["round", "turn", "number", "action", "features", "response", "counter", "reason",
                        "top_action", "zone", "player_hp", "rival_hp", "cooldown"]) {
      assert.deepEqual(row[key], expected[key], label + " " + key);
    }
    for (const key of ["near", "playerWins", "rivalWins", "roundOver", "finished"]) {
      assert.equal(arena[key], expected[key], label + " " + key);
    }
    for (const [action, probability] of Object.entries(expected.probabilities)) {
      const error = Math.abs(row.probabilities[action] - probability);
      assert.ok(error <= 1e-9, label + " probability for " + action + " differs by " + error);
      maxError = Math.max(maxError, error);
    }
    moves.add(row.action);
    if (arena.roundOver && row.turn < 12) knockouts++;
    decisions++;
  }
  assert.ok(arena.finished && arena.decisions === turns.length, series + " incomplete");
}

assert.equal(moves.size, 5, "Did not exercise every player action");
assert.ok(knockouts > 0, "Missing early knockout");
console.log("Web and C# arenas matched", matches.length, "series,", decisions, "decisions,",
  knockouts, "early knockouts. Max absolute error", maxError);
