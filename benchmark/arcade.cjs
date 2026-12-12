// SPDX-License-Identifier: Apache-2.0
// Node.js 22, no npm packages. Pass another checkout to run these same scripts on an older build.
"use strict";

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { parseArgs } = require("node:util");

const { values } = parseArgs({ options: {
  root: { type: "string", default: path.join(__dirname, "..") },
  seeds: { type: "string", default: "1000" },
  json: { type: "string" },
  compare: { type: "string" },
  timeline: { type: "boolean" },
  help: { type: "boolean" }
} });
if (values.help) {
  console.log("node benchmark/arcade.cjs [--root CHECKOUT] [--seeds 1000] [--json OUTPUT] [--compare BASELINE] [--timeline]");
  process.exit(0);
}
const count = Number(values.seeds);
assert.ok(Number.isInteger(count) && count >= 1 && count <= 1000, "--seeds must be 1 to 1000");
const styles = ["jab", "kick", "chain", "holdCounter", "react", "mix", "balanced", "switch"];
// Standard game, twelve pilot starts, then a fixed permutation of 32-bit seeds.
const seeds = Array.from({ length: count }, (_, i) => i < 13 ? 41 + i : Math.imul(i - 12, 0x9e3779b1) >>> 0);
assert.equal(new Set(seeds).size, count);
const previous = values.compare && JSON.parse(fs.readFileSync(values.compare, "utf8"));
if (previous) {
  assert.deepEqual(previous.seeds, seeds, "Use the same seed set for both builds");
  for (const mode of ["off", "on"]) assert.deepEqual(Object.keys(previous[mode]), [...styles, "total"]);
}
const web = path.resolve(values.root, "web");
require(path.join(web, "engine.js"));
require(path.join(web, "combat.js"));

const Left = 1, Right = 2, Punch = 4, Kick = 8, Guard = 16, Heal = 32;

// The player sees the last completed tick. Random choices restart each round,
// independent of all random draws made by the CPU and the prediction model.
function player(style, seed, round) {
  const mode = style === "switch" ? (round === 1 ? "jab" : "react") : style;
  let n = 0, wait = 0, held = 0;
  let rng = (seed + Math.imul(round - 1, 0x85ebca6b)) ^ 0xd1b54a35;
  function random(max) {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    return (rng >>> 0) % max;
  }
  return ({ player: p, rival: b }) => {
    if (mode === "holdCounter") return p.counterTicks ? Guard | Punch : Guard;
    if (p.duration) return 0;
    if (mode === "jab") return Punch;
    if (mode === "kick") return Kick;
    if (mode === "chain") return [Punch, Punch, Kick][n++ % 3];
    if (mode === "react") {
      if (p.counterTicks && p.counterTicks <= 34) return Punch;
      if (b.hitFrame && b.elapsed >= 14 && b.elapsed < b.hitFrame) return Guard;
      if (b.action === "heal" && b.elapsed >= 14) return Punch;
      return 0;
    }
    if (mode === "mix") {
      if (wait-- > 0) return held;
      const k = random(100);
      if (k < 30) return Punch;
      if (k < 54) return Kick;
      if (k < 64 && p.heals && p.hp <= 76) return Heal;
      held = k < 77 ? Guard : k < 86 ? Left : k < 94 ? Right : 0;
      wait = 14 + random(24);
      return held;
    }
    assert.equal(mode, "balanced");
    if (p.counterTicks) return p.counterTicks <= 33 ? Punch : 0;
    if (b.action === "heal" && b.elapsed >= 12 && b.x - p.x < 360) return Punch;
    if (b.hitFrame && b.elapsed >= 13 && b.elapsed < b.hitFrame && p.guard >= 30) return Guard;
    if (wait-- > 0) return 0;
    wait = 8 + random(24);
    if (p.hp <= 67 && p.heals && !b.hitFrame && b.x - p.x >= 240) return Heal;
    if (b.x - p.x > 360) return Right;
    return random(100) < 55 ? Punch : Kick;
  };
}

function stats() {
  return {
    matches: 0, wins: 0, draws: 0, losses: 0, rounds: 0, ticks: 0,
    punches: 0, kicks: 0, counters: 0, guards: 0, blocks: 0, breaks: 0,
    attempts: 0, interrupted: 0, completed: 0, restored: 0,
    playerCounters: 0, withoutAttackLabel: 0, windows: 0, correct: 0, adaptiveWindows: 0,
    earlyRound2Windows: 0, earlyRound2Correct: 0
  };
}

// Count the CPU command before physics can cancel it. Never pass player input to cpu().
class MeasuredFight extends globalThis.ArcadeFight {
  cpu() {
    const command = super.cpu();
    this.command = command;
    if (command & (Punch | Kick)) {
      if (this.rival.counterTicks) {
        this.stats.counters++;
        this.starts?.add(`rival/${this.round}/${this.tick}`);
      } else if (command & Kick) this.stats.kicks++;
      else this.stats.punches++;
    } else if (command & Heal) this.stats.attempts++;
    else if ((command & Guard) && this.rival.action !== "guard") this.stats.guards++;
    return command;
  }
}

// Compare exact starts by fighter and tick, including counters that never land.
// Keep these checks out of the results so reports with and without logging can be compared byte for byte.
const counterOutcomes = new Set(["hit", "miss", "blocked", "break", "interrupt", "interrupted", "roundEnd"]);
function checkTimeline(g, label) {
  assert.ok(Array.isArray(g.timeline), label + " missing action timeline");
  for (const row of g.timeline) {
    if (row.action !== "counter") continue;
    const key = `${row.side}/${row.round}/${row.tick}`;
    assert.ok(g.starts.delete(key), label + " unexpected or duplicate counter " + key);
    assert.ok(counterOutcomes.has(row.outcome) && Number.isInteger(row.endTick) && row.endTick >= row.tick,
      label + " unresolved counter " + key);
  }
  assert.equal(g.starts.size, 0, label + " missing counters " + [...g.starts].join(", "));
}

function simulate(style, adaptive) {
  const s = stats(), hash = createHash("sha256");
  // Prefix each round with seed, round number and length. Hash both commands and post-tick HP.
  const bytes = Buffer.alloc(7 + 4 * 3600);
  for (const seed of seeds) {
    const g = new MeasuredFight(seed, adaptive, Boolean(values.timeline));
    if (values.timeline) g.starts = new Set();
    g.stats = s;
    do {
      const choose = player(style, seed, g.round);
      let offset = 7, counters = 0, window = 0;
      while (!g.roundOver) {
        const input = choose(g);
        const counter = !g.player.duration && g.player.counterTicks && (input & (Punch | Kick));
        const before = g.history.length;
        g.step(input);
        if (counter) {
          counters++;
          g.starts?.add(`player/${g.round}/${g.tick}`);
        }
        bytes[offset++] = input;
        bytes[offset++] = g.command;
        bytes[offset++] = g.player.hp;
        bytes[offset++] = g.rival.hp;
        for (const event of g.events) {
          const bot = event.actor === g.rival;
          if (bot && event.type === "block") s.blocks++;
          if (!bot && event.type === "break") s.breaks++;
          if (!bot && event.type === "interrupt") s.interrupted++;
          if (bot && event.type === "heal") {
            s.completed++;
            s.restored += event.amount;
          }
        }
        if (before !== g.history.length) {
          const row = g.history.at(-1);
          s.playerCounters += counters;
          if (row.action !== "attack") s.withoutAttackLabel += counters;
          counters = 0;
          const correct = Number(row.top_action === row.action);
          s.windows++;
          s.correct += correct;
          if (row.counter) s.adaptiveWindows++;
          if (g.round === 2 && window < 5) {
            s.earlyRound2Windows++;
            s.earlyRound2Correct += correct;
          }
          window++;
        }
      }
      assert.equal(counters, 0, "Unclosed counter window");
      assert.ok(offset <= bytes.length);
      bytes.writeUInt32LE(seed, 0);
      bytes.writeUInt8(g.round, 4);
      bytes.writeUInt16LE(g.tick, 5);
      hash.update(bytes.subarray(0, offset));
      s.rounds++;
      s.ticks += g.tick;
    } while (g.nextRound());
    if (values.timeline) checkTimeline(g, `${style} adaptive=${adaptive} seed=${seed}`);
    s.matches++;
    if (g.rivalWins > g.playerWins) s.wins++;
    else if (g.rivalWins < g.playerWins) s.losses++;
    else s.draws++;
  }
  // Timeouts can leave an unfinished heal; keep those attempts in the denominator.
  assert.ok(s.interrupted + s.completed <= s.attempts);
  return { ...s, sha256: hash.digest("hex") };
}

function display(style, s, prior) {
  const row = {
    style, "W/D/L": [s.wins, s.draws, s.losses].join("/"),
    "s/match": (s.ticks / (60 * s.matches)).toFixed(2),
    "punch/kick/counter": [s.punches, s.kicks, s.counters].join("/"),
    "blocks/breaks": [s.blocks, s.breaks].join("/"),
    "interrupt/tries": [s.interrupted, s.attempts].join("/"),
    "interrupt %": s.attempts ? (100 * s.interrupted / s.attempts).toFixed(2) : "-",
    "HP/match": (s.restored / s.matches).toFixed(3),
    "unlabelled/counters": [s.withoutAttackLabel, s.playerCounters].join("/")
  };
  if (prior) {
    row["Δ wins"] = s.wins - prior.wins;
    row["Δ seconds"] = ((s.ticks - prior.ticks) / (60 * s.matches)).toFixed(2);
    row["Δ interrupt pp"] = s.attempts && prior.attempts
      ? (100 * (s.interrupted / s.attempts - prior.interrupted / prior.attempts)).toFixed(2) : "-";
    row["Δ HP/match"] = ((s.restored - prior.restored) / s.matches).toFixed(3);
    row["same trace"] = prior.sha256 === s.sha256;
  }
  return row;
}

const report = { seeds };
for (const mode of ["off", "on"]) {
  const total = stats(), hash = createHash("sha256");
  const rows = report[mode] = {};
  for (const style of styles) {
    const s = rows[style] = simulate(style, mode === "on");
    for (const key of Object.keys(total)) total[key] += s[key];
    hash.update(s.sha256);
  }
  rows.total = { ...total, sha256: hash.digest("hex") };
  console.log("Onyx, adaptation", mode, "| player counters missing the attack label in the legacy window");
  console.table(Object.entries(rows).map(([style, s]) => display(style, s, previous?.[mode][style])));
}
if (values.json) fs.writeFileSync(values.json, JSON.stringify(report, null, 2) + "\n");
