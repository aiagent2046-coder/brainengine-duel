// Fixed 60 Hz simulation. Inputs contain held directions / guard and one-tick action pulses.
// The CPU reads the last completed frame. Resolve simultaneous contacts from one snapshot.
(() => {
  "use strict";
  const Left = 1, Right = 2, Punch = 4, Kick = 8, Guard = 16, Heal = 32;
  const RoundTicks = 3600, HealTicks = 72, WalkSpeed = 5;
  const moves = {
    // contact frame, total frames, reach, advance per tick, HP damage, guard damage
    punch:   { hit: 18, duration: 37, reach: 189, speed: 10, damage: 10, cost: 30 },
    kick:    { hit: 36, duration: 62, reach: 234, speed:  6, damage: 17, cost: 45 },
    counter: { hit: 10, duration: 39, reach: 210, speed: 13, damage: 24, cost: 45 }
  };
  const free = f => f.duration === 0;
  const clamp = x => Math.max(84, Math.min(1116, x));

  function change(f, action, duration = 0) {
    if (!duration && f.action === action) return;
    f.action = action;
    f.elapsed = 0;
    f.duration = duration;
    f.hitFrame = moves[action]?.hit ?? 0;
    if (duration) f.counterTicks = 0;
  }

  function fighter(x) {
    return { x, hp:100, guard:100, heals:2, counterTicks:0, action:"stand",
      elapsed:0, duration:0, hitFrame:0 };
  }

  function advance(f) {
    f.elapsed++;
    if (f.duration && f.elapsed >= f.duration && f.action !== "heal") change(f, "stand");
  }

  function move(f, input, direction, gap, tick) {
    if (free(f)) {
      if (input & (Punch | Kick)) {
        const action = f.counterTicks ? "counter" : (input & Kick) ? "kick" : "punch";
        change(f, action, moves[action].duration);
      } else if (input & Heal && f.hp < 100 && f.heals > 0) {
        f.heals--;
        change(f, "heal", HealTicks);
      } else if (input & Guard && f.guard > 0) {
        change(f, "guard");
      } else {
        const dx = ((input & Right) ? WalkSpeed : 0) - ((input & Left) ? WalkSpeed : 0);
        change(f, dx ? "walk" : "stand");
        f.x = clamp(f.x + dx);
      }
    }
    const spec = moves[f.action];
    if (spec && f.elapsed < spec.hit) {
      // A step-in helps a novice connect. Retreating beyond reach still avoids the strike.
      f.x = clamp(f.x + direction * Math.min(spec.speed, Math.max(0, gap - spec.reach + 22)));
    } else if ((f.action === "stun" || f.action === "recoil") && f.elapsed < 10) {
      f.x = clamp(f.x - direction * (f.action === "stun" ? 8 : 5));
    }
    if (f.action !== "guard" && f.action !== "stun" && tick % 3 === 0)
      f.guard = Math.min(100, f.guard + 1);
  }

  // Include both walking and the forward steps during a strike. A hit on the
  // last tick still interrupts recovery because contacts resolve first.
  function canReach(move, gap, ticks) {
    return ticks >= move.hit &&
      gap <= (ticks - move.hit) * WalkSpeed + move.hit * move.speed + move.reach;
  }

  function safeToHeal(p, gap) {
    if (p.hitFrame && p.elapsed <= p.hitFrame) {
      const move = moves[p.action];
      gap -= (p.hitFrame - p.elapsed) * move.speed;
      if (gap <= move.reach) return false;
    }
    // Healing releases its fighter one tick after the final contact check.
    const busy = p.duration ? p.duration - p.elapsed + (p.action === "heal" ? 1 : 0) : 0;
    const ticks = HealTicks - busy;
    return !canReach(moves.punch, gap, ticks) && !canReach(moves.kick, gap, ticks) &&
      (!p.counterTicks || !canReach(moves.counter, gap, ticks));
  }

  // Snapshot the attacking move before either hit can cancel an animation.
  function strike(f) {
    return f.hitFrame && f.elapsed === f.hitFrame ? f.action : null;
  }

  // Action lifetimes are independent of the 45-tick forecast windows.
  // Log accepted moves before contact, including those cancelled on the same tick.
  class ActionLog {
    rows = [];
    open = { player:null, rival:null };
    blocked = { player:0, rival:0 };

    begin(game, side, input) {
      const f = game[side];
      if (f.duration && (f.elapsed || (!f.hitFrame && f.action !== "heal"))) return;
      const direction = f.action === "walk" ? (input & Left ? -1 : 1) : 0;
      const active = this.open[side];
      if (active && active.action === f.action && active.direction === direction) return;
      this.finish(side, game.tick, "released");
      const row = { id:this.rows.length + 1, round:game.round, tick:game.tick,
        turn:game.forecast.number, side, action:f.action, direction,
        replyTo:f.action === "counter" ? this.blocked[side] : 0,
        endTick:0, outcome:"pending", amount:0 };
      this.rows.push(row);
      this.open[side] = row;
    }

    finish(side, tick, outcome, amount = 0) {
      const row = this.open[side];
      if (!row) return;
      row.endTick = tick;
      row.outcome = outcome;
      row.amount = amount;
      this.open[side] = null;
    }

    resolve(game) {
      for (const {actor, type, amount} of game.events) {
        const side = actor === game.player ? "player" : "rival";
        if (type === "block") {
          const other = side === "player" ? "rival" : "player";
          this.blocked[side] = this.open[other].id;
          this.finish(other, game.tick, "blocked");
        } else this.finish(side, game.tick, type === "heal" ? "healed" : type, amount);
      }
      // Resolve both contacts before cancelling a wind-up on a simultaneous hit.
      for (const side of ["player", "rival"]) {
        const f = game[side];
        if (f.action === "stun" || f.action === "knockout")
          this.finish(side, game.tick, "interrupted");
        if (game.roundOver) this.finish(side, game.tick, "roundEnd");
      }
    }
  }

  globalThis.ArcadeFight = class ArcadeFight {
    constructor(seed = 41, adaptive = true, recordTimeline = false) {
      this.seed = seed >>> 0;
      this.adaptive = adaptive;
      this.engine = new DuelEngine(seed, adaptive);
      this.playerWins = this.rivalWins = this.round = 0;
      this.history = [];
      this.log = recordTimeline ? new ActionLog() : null;
      this.timeline = this.log?.rows ?? null;
      this.startRound();
    }

    startRound() {
      this.round++;
      this.tick = 0;
      this.ticksLeft = RoundTicks;
      this.roundOver = this.finished = false;
      this.player = fighter(428);
      this.rival = fighter(772);
      this.events = [];
      this.nextAttack = 28;
      this.guardUntil = this.counterAt = this.healAt = 0;
      this.opener = true;
      this.observed = "idle";
      this.lock();
    }
    nextRound() {
      if (!this.roundOver || this.finished) return false;
      this.startRound();
      return true;
    }

    random(n) {
      this.seed = (Math.imul(1664525, this.seed) + 1013904223) >>> 0;
      return (this.seed >>> 8) % n;
    }

    lock() {
      this.near = this.rival.x - this.player.x <= 300;
      this.ready = this.player.heals > 0;
      this.forecast = this.engine.begin(this.near, this.ready);
    }

    observe(input) {
      // Learn the first deliberate move of each 0.75 s interval, never a button press during stun.
      const p = this.player;
      if (this.observed === "idle" || this.observed === "dodge") {
        if (moves[p.action] && !p.elapsed) this.observed = "attack";
        else if (p.action === "heal" && !p.elapsed) this.observed = "heal";
        else if (p.action === "guard") this.observed = "block";
        else if (p.action === "walk" && input & Left) this.observed = "dodge";
      }
      if (this.tick % 45 && !this.roundOver) return;
      this.history.push({ ...this.forecast, round:this.round, tick:this.tick, action:this.observed,
        near:this.near, ready:this.ready, player_hp:p.hp, rival_hp:this.rival.hp });
      this.engine.reveal(this.observed);
      this.observed = "idle";
      if (!this.roundOver) this.lock();
    }

    cpu() {
      const p = this.player, bot = this.rival, gap = bot.x - p.x;
      const read = this.forecast.counter ? this.forecast.top_action : "";
      if (!free(bot)) return 0;
      // A fresh block can buy time to heal. Keep a finishing counter instead.
      if (bot.hp <= 69 && bot.heals && this.tick >= this.healAt &&
          RoundTicks - this.tick >= HealTicks && (!bot.counterTicks || p.hp > moves.counter.damage)) {
        // A sustained defensive pause is tempting but the player can punish this read.
        const takeRisk = !p.counterTicks && read !== "attack" && p.elapsed >= 15 &&
          (p.action === "guard" || (bot.hp <= 45 && p.action === "stand"));
        if (safeToHeal(p, gap) || takeRisk) {
          this.healAt = this.tick + 300;
          return Heal;
        }
      }
      if (bot.counterTicks) {
        if (!this.counterAt) this.counterAt = this.tick + 14 + this.random(13);
        return this.tick >= this.counterAt ? Punch : Guard;
      }
      this.counterAt = 0;
      // After ten visible frames, commit an existing guard through contact without
      // rolling a second reaction. A weak guard would still take the full hit.
      if (p.hitFrame && p.elapsed >= 10 && p.elapsed <= p.hitFrame) {
        if (bot.guard < moves[p.action].cost) this.guardUntil = 0;
        else if (bot.action === "guard" || (p.elapsed === 10 && p.hitFrame > 10 && gap < 385 &&
            this.random(100) < (read === "attack" ? 86 : 30)))
          this.guardUntil = Math.max(this.guardUntil, this.tick + p.hitFrame - p.elapsed + 1);
      }
      if (this.tick < this.guardUntil) return Guard;
      if (gap > 292) return Left;
      if (this.tick < this.nextAttack) return gap > 242 ? Left : 0;
      if (read === "attack" && bot.guard >= 45 && this.random(100) < 65) {
        this.guardUntil = this.tick + 33;
        this.nextAttack = this.guardUntil + 6;
        return Guard;
      }
      const heavy = this.opener || read === "block" || (read !== "heal" && this.random(100) < 45);
      this.opener = false;
      this.nextAttack = this.tick + (heavy ? 86 : 63) + this.random(31);
      return heavy ? Kick : Punch;
    }

    contact(name, attacker, victim, gap) {
      if (!name) return;
      const spec = moves[name];
      if (gap > spec.reach) {
        this.events.push({type:"miss", actor:attacker, move:name});
        return;
      }
      const blocking = victim.action === "guard";
      const healing = victim.action === "heal";
      if (blocking && victim.guard >= spec.cost) {
        victim.guard -= spec.cost;
        victim.counterTicks = 48;
        change(attacker, "recoil", 60);
        this.events.push({type:"block", actor:victim, move:name});
        return;
      }
      if (blocking) victim.guard = 0;
      const damage = Math.min(victim.hp, spec.damage);
      victim.hp -= damage;
      change(victim, victim.hp ? "stun" : "knockout", name === "punch" ? 17 : 27);
      this.events.push({type:blocking ? "break" : healing ? "interrupt" : "hit",
        actor:attacker, move:name, amount:damage});
    }

    finishHeal(f) {
      if (f.action !== "heal" || f.elapsed < f.duration) return;
      const amount = Math.min(100 - f.hp, 24);
      f.hp += amount;
      change(f, "stand");
      this.events.push({type:"heal", actor:f, amount});
    }

    step(input = 0, rivalInput = null) {
      this.events.length = 0;
      if (this.roundOver) return;
      this.tick++;
      this.ticksLeft--;
      const p = this.player, b = this.rival;
      advance(p);
      advance(b);
      const ai = rivalInput ?? this.cpu();
      const gap = b.x - p.x;
      move(p, input, 1, gap, this.tick);
      move(b, ai, -1, gap, this.tick);
      this.log?.begin(this, "player", input);
      this.log?.begin(this, "rival", ai);
      // Let the defender use the last frame of the window before ticking it down.
      if (p.counterTicks) p.counterTicks--;
      if (b.counterTicks) b.counterTicks--;
      if (b.x - p.x < 126) {
        p.x = Math.max(84, Math.min(990, Math.floor((p.x + b.x - 126) / 2)));
        b.x = p.x + 126;
      }
      const hand = strike(p), reply = strike(b);
      this.contact(hand, p, b, b.x - p.x);
      this.contact(reply, b, p, b.x - p.x);
      this.finishHeal(p);
      this.finishHeal(b);
      if (!p.hp || !b.hp || !this.ticksLeft) {
        if (p.hp > b.hp) this.playerWins++;
        if (p.hp < b.hp) this.rivalWins++;
        this.roundOver = true;
        this.finished = this.playerWins === 2 || this.rivalWins === 2 || this.round === 3;
      }
      this.log?.resolve(this);
      this.observe(input);
    }
  };
})();
