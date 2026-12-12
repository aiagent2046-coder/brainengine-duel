// SPDX-License-Identifier: Apache-2.0
// node tests/check-decisions.cjs [--baseline] [checkout]
// --baseline reproduces the failures in 901ec01 before the CPU fixes.
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const baseline = process.argv[2] === "--baseline";
const root = path.resolve(process.argv[baseline ? 3 : 2] ?? path.join(__dirname, ".."));
require(path.join(root, "web/engine.js"));
require(path.join(root, "web/combat.js"));

const { ArcadeFight } = globalThis;
const left = 1, right = 2, punch = 4, kick = 8, guard = 16, heal = 32;
const kicks = new Set([1, 64, 127, 190]);

function fourKicks(replayOldHeal) {
  const fight = new ArcadeFight(41, true);
  for (let tick = 1; tick <= 236; tick++) {
    const input = kicks.has(tick) ? kick : 0;
    if (replayOldHeal && tick === 127) {
      // Replay the original decision to isolate guard timing. Scripted inputs don't
      // start a CPU cooldown, so restore the recorded expiry. Never override RNG.
      fight.step(input, heal);
      fight.healAt = 427;
    } else {
      fight.step(input);
    }
    const { player, rival } = fight;
    if (tick === 127)
      assert.equal(rival.action === "heal", baseline || replayOldHeal, "Unsafe heal at close range");

    if (baseline || replayOldHeal) {
      if (tick === 163) assert.ok(fight.events.some(e => e.type === "interrupt"));
      if (tick === 189) assert.deepEqual([player.x, rival.x, rival.hp, rival.heals], [634, 918, 49, 1]);
      if (tick >= 190 && tick <= 226) {
        const held = !baseline || tick < 223;
        assert.equal(rival.action === "guard", held, "Guard at tick " + tick);
      }
      if (tick === 226) {
        assert.deepEqual([rival.hp, rival.guard], baseline ? [32, 100] : [49, 55]);
        assert.ok(fight.events.some(e => e.move === "kick" && e.type === (baseline ? "hit" : "block")));
      }
    } else {
      // Reacting sooner changes the trajectory. The fourth input now falls in recoil.
      if (tick === 163) assert.ok(fight.events.some(e => e.type === "block" && e.actor === rival));
      if (tick === 164) assert.equal(rival.action, "heal", "Missed the safe post-block recovery");
      if (tick === 190) assert.equal(player.action, "recoil");
      if (tick === 236) assert.deepEqual([rival.hp, rival.heals], [90, 1]);
    }
  }
}

function weakGuard(move) {
  const fight = new ArcadeFight(41, true);
  // Script the prefix only. One punch block, 30 ticks of recovery, one kick block.
  for (let tick = 1; tick <= 210; tick++) {
    const input = tick <= 24 ? right : tick === 25 ? punch : tick === 104 ? kick : tick === 201 ? move : 0;
    const reply = tick <= 24 ? left : tick >= 44 && tick <= 73 ? 0 : guard;
    fight.step(input, reply);
  }
  assert.equal(fight.rival.guard, 35); // 100 - 30 + 10 - 45
  assert.equal(fight.player.elapsed, 9);
  fight.step();
  assert.equal(fight.rival.action === "guard", baseline || move === punch,
    "35 guard can absorb a punch (30), not a kick (45)");
  const impact = move === punch ? 219 : 237;
  for (let tick = 212; tick <= impact; tick++) fight.step();
  if (move === punch) assert.deepEqual([fight.rival.hp, fight.rival.guard], [100, 5]);
  else assert.equal(fight.rival.guard === 0, baseline, "Avoidable guard break");
}

function heldGuard(answer) {
  const fight = new ArcadeFight(41, true, !baseline);
  let hits = 0;
  for (let i = 0; i < 450; i++) {
    fight.step(answer && fight.player.counterTicks ? guard | punch : guard);
    for (const e of fight.events)
      if (e.actor === fight.player && e.type === "hit" && e.move === "counter") hits++;
  }
  assert.equal(hits > 0, answer, "Only the active response should deal counter damage");
  if (!baseline) {
    const replies = fight.timeline.filter(e => e.action === "counter" && e.side === "player");
    assert.equal(replies.filter(r => r.outcome === "hit").length, hits);
    for (const row of replies) {
      const attack = fight.timeline[row.replyTo - 1];
      assert.equal(attack.outcome, "blocked");
      assert.equal(attack.side, "rival");
      assert.equal(attack.endTick + 1, row.tick);
      assert.equal(fight.history[row.turn - 1].action, "block");
    }
  }
  assert.equal(fight.history.length, 10, "Expected ten complete 45-tick intervals");
  return fight.history.map(row => row.action);
}

function retreatAfterTwoHits(retreat) {
  const fight = new ArcadeFight(41, true);
  for (let tick = 1; tick <= 126; tick++) fight.step(kicks.has(tick) ? kick : 0, 0);
  for (let i = 0; i < retreat; i++) fight.step(left, 0);
  assert.equal(fight.rival.hp, 66);
  return fight;
}

function reachLimit(retreat, scripted) {
  const fight = retreatAfterTwoHits(retreat);
  const gap = fight.rival.x - fight.player.x;
  assert.equal(gap, retreat === 71 ? 639 : 644);
  // Walk for 54 ticks, then punch. At 639 the hit arrives on the last healing tick.
  for (let i = 0; i <= 72; i++) {
    fight.step(i < 54 ? right : i === 54 ? punch : 0, scripted && !i ? heal : null);
    if (i === 0) {
      assert.equal(fight.rival.action === "heal", scripted || baseline || gap === 644);
      if (fight.rival.action !== "heal") return;
    }
  }
  assert.ok(fight.events.some(e => e.type === (gap === 639 ? "interrupt" : "heal")));
  assert.equal(fight.rival.hp, gap === 639 ? 56 : 90);
}

function roundLimit(remaining) {
  const fight = retreatAfterTwoHits(72);
  // Release control with just enough time to finish, then one tick too late.
  while (fight.ticksLeft > remaining + 1) fight.step(0, 0);
  for (let i = 0; i <= remaining; i++) fight.step();
  assert.ok(fight.roundOver);
  assert.equal(fight.rival.hp, remaining === 72 ? 90 : 66);
  assert.equal(fight.rival.heals, baseline || remaining === 72 ? 1 : 2, "Wasted the last charge");
}

fourKicks(false);
fourKicks(true);
weakGuard(punch);
weakGuard(kick);
assert.deepEqual(heldGuard(false), heldGuard(true), "Counter changed the legacy interval labels");
reachLimit(71, true); // Confirm the physical risk separately from the CPU decision.
reachLimit(71, false);
reachLimit(72, false);
roundLimit(72);
roundLimit(71);
console.log("Onyx replay checks passed:", baseline ? "901ec01 baseline" : "current policy");
