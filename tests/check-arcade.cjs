// SPDX-License-Identifier: Apache-2.0
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
require("../web/engine.js");
require("../web/combat.js");

const matches = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const sides = ["player", "rival"];
const counters = { player: 0, rival: 0 }, heals = { player: 0, rival: 0 };
let ticks = 0, rounds = 0, interrupts = 0, breaks = 0;

for (const { seed, adaptive, frames, timeline } of matches) {
  const fight = new globalThis.ArcadeFight(seed, adaptive, true);
  const blockedAt = new Map();
  for (const { input, rivalInput, ...expected } of frames) {
    const label = `seed ${seed}, adaptive=${adaptive}, round ${expected.round}, tick ${expected.tick}`;
    if (fight.roundOver) assert.ok(fight.nextRound(), label + " unexpected extra frame");
    const before = { player: fight.player.hp, rival: fight.rival.hp };
    fight.step(input, rivalInput);
    for (const [field, value] of Object.entries(expected))
      assert.deepEqual(fight[field], value, label + " " + field);
    ticks++;
    if (fight.roundOver) rounds++;

    for (const { type, actor, move, amount } of fight.events) {
      const side = actor === fight.player ? "player" : "rival";
      const other = side === "player" ? "rival" : "player";
      if (type === "block") blockedAt.set(actor, fight.tick);
      if (type === "hit" && move === "counter") {
        const delay = fight.tick - actor.hitFrame - blockedAt.get(actor);
        assert.ok(delay > 0 && delay <= 48, label + " counter outside the post-block window");
        assert.ok(fight[other].hp < before[other], label + " counter dealt no damage");
        blockedAt.delete(actor);
        counters[side]++;
      }
      if (type === "heal") {
        assert.ok(amount > 0 && actor.hp === before[side] + amount, label + " ineffective heal");
        heals[side]++;
      }
      if (type === "interrupt") interrupts++;
      if (type === "break") breaks++;
    }
  }
  assert.ok(fight.finished, "Incomplete match for seed " + seed);
  assert.deepEqual(fight.timeline, timeline, "Action timeline differs for seed " + seed);
}

for (const side of sides) {
  assert.ok(counters[side], "Missing post-block counter by " + side);
  assert.ok(heals[side], "Missing successful heal by " + side);
}
assert.ok(interrupts && breaks, "Missing heal interruption or guard break");
console.log("Arcade JS and C# matched", matches.length, "matches,", rounds, "rounds,", ticks, "ticks.",
  { counters, heals, interrupts, breaks });
