// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
require("../web/engine.js");
const { DuelEngine } = globalThis;
const actions = ["attack", "block", "dodge", "heal", "idle"];

function verify(path, extended) {
  const recording = JSON.parse(fs.readFileSync(path, "utf8"));
  assert.equal(recording.schema, "duel");
  assert.equal(recording.version, 1);
  assert.deepEqual(recording.actions, actions);
  const rows = recording.turns;
  assert.ok(extended ? rows.length >= 1000 : rows.length === 24);
  const engine = new DuelEngine();
  const fixed = new DuelEngine(1, false);
  const counters = [];
  let capped = 0;
  let maxError = 0;

  for (const [index, row] of rows.entries()) {
    const label = path + " turn " + (index + 1);
    function compare(field, actual, expected) {
      const error = Math.abs(actual - expected);
      assert.ok(Number.isFinite(expected) && Number.isFinite(actual) && error <= 1e-9,
        label + " " + field + " expected " + expected + ", got " + actual);
      maxError = Math.max(maxError, error);
    }
    const { distance, ability } = row.features;
    assert.ok(["near", "far"].includes(distance) && ["ready", "cooldown"].includes(ability), label);
    const near = distance === "near";
    const ready = ability === "ready";
    const turn = engine.begin(near, ready);
    const baseline = fixed.begin(near, ready);
    assert.equal(engine.begin(near, ready), turn, label);
    assert.equal(row.turn, index + 1, label);
    assert.equal(turn.number, row.turn, label);
    assert.equal(turn.top_action, row.top_action, label);
    assert.equal(turn.zone, row.zone, label);
    compare("top_probability", turn.top_probability, row.top_probability);
    for (const a of actions) compare(a, turn.probabilities[a], row.probabilities[a]);
    assert.deepEqual(baseline.probabilities, turn.probabilities, label);
    assert.equal(baseline.counter, false, label);
    if (!near) assert.equal(baseline.response, ready ? "heal" : "idle", label);
    if (!turn.counter) assert.equal(turn.response, baseline.response, label);
    if (turn.capped || turn.top_action === "idle") assert.equal(turn.counter, false, label);
    counters.push(turn.counter);
    assert.ok(counters.slice(-10).filter(Boolean).length <= 5, label);

    assert.equal(engine.reveal(row.action), true, label);
    assert.equal(engine.reveal(row.action), false, label);
    assert.equal(fixed.reveal(row.action), true, label);
    if (extended) {
      assert.equal(turn.capped, row.capped, label);
      if (turn.capped) capped++;
      compare("tau_counter", engine.tauCounter, row.tau_counter);
      compare("tau_mixed", engine.tauMixed, row.tau_mixed);
    }
  }
  if (extended) assert.ok(capped > 0, "The policy cap was never tested");
  console.log("Web engine matched", rows.length, "turns. Max absolute error", maxError);
  return rows;
}

// DuelSession's seeded response sequences for the original 24 turns.
// Uppercase means the bot used a counter, even if the baseline would pick the same move.
function checkResponses(rows, seed, adaptive, expected) {
  const engine = new DuelEngine(seed, adaptive);
  assert.equal(engine.reveal("attack"), false);
  let responses = "";
  for (const row of rows) {
    const turn = engine.begin(true, true);
    assert.ok(actions.includes(turn.response));
    const initial = turn.response[0];
    responses += turn.counter ? initial.toUpperCase() : initial;
    engine.reveal(row.action);
  }
  assert.equal(responses, expected);
}

const paths = process.argv.slice(2);
assert.ok(paths.length === 1 || paths.length === 2, "Expected the recording and optionally the extended fixture");
const rows = verify(paths[0], false);
checkResponses(rows, 1, true, "aBBBbbBBddaABBdaBaaDadDB");
checkResponses(rows, 1, false, "aaddbbbdddadaadabaadadda");
checkResponses(rows, 0xffffffff, true, "bBBBBBaaabaABBbbBdaDdDDB");
if (paths.length === 2) verify(paths[1], true);
