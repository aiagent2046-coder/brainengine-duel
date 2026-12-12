// SPDX-License-Identifier: Apache-2.0
// Synchronous port of Runtime/DuelArena.cs. The UI owns the reaction delay.
(() => {
  "use strict";

  const actions = ["attack", "block", "dodge", "heal", "idle"];
  const maxHp = 100;
  const turnLimit = 12;
  const roundLimit = 3;

  function movesAway(move) {
    return move === "dodge" || move === "idle";
  }

  function healthAfter(hp, move, opponent) {
    const hit = (opponent === "attack" && (movesAway(move) || move === "heal"))
      || (opponent === "block" && move === "attack")
      || (opponent === "dodge" && move === "block");
    if (hit) return Math.max(0, hp - 12);
    if (move === "heal") return Math.min(maxHp, hp + 12);
    if (move === "idle") return Math.min(maxHp, hp + 4);
    return hp;
  }

  globalThis.DuelArena = class DuelArena {
    #engine;
    history = [];
    round = 0;
    playerWins = 0;
    rivalWins = 0;

    constructor(seed = 1, adaptive = true) {
      this.#engine = new globalThis.DuelEngine(seed, adaptive);
      this.#startRound();
    }

    get finished() { return this.roundOver && this.round === roundLimit; }
    get decisions() { return this.history.length; }

    #startRound() {
      this.round++;
      this.turn = 1;
      this.playerHp = this.rivalHp = maxHp;
      this.cooldown = 0;
      this.near = true;
      this.roundOver = false;
      this.current = this.#engine.begin(this.near, true);
    }

    nextRound() {
      if (!this.roundOver || this.finished) return false;
      this.#startRound();
      return true;
    }

    resolve(action) {
      if (this.roundOver || !actions.includes(action) || (action === "heal" && this.cooldown > 0)) {
        return false;
      }
      const features = Object.freeze({
        distance: this.near ? "near" : "far",
        ability: this.cooldown === 0 ? "ready" : "cooldown",
      });
      const rival = this.current.response;
      if (!this.#engine.reveal(action)) return false;

      this.playerHp = healthAfter(this.playerHp, action, rival);
      this.rivalHp = healthAfter(this.rivalHp, rival, action);
      this.near = !movesAway(action) && !movesAway(rival);
      if (action === "heal" || rival === "heal") {
        this.cooldown = 3;
      } else if ((action === "idle" && rival !== "attack") || (rival === "idle" && action !== "attack")) {
        this.cooldown = 0;
      } else {
        this.cooldown = Math.max(0, this.cooldown - 1);
      }

      const record = Object.freeze({
        round: this.round, turn: this.turn, ...this.current, features, action,
        player_hp: this.playerHp, rival_hp: this.rivalHp, cooldown: this.cooldown,
      });
      this.history.push(record);
      this.roundOver = this.playerHp === 0 || this.rivalHp === 0 || this.turn === turnLimit;
      if (this.roundOver) {
        if (this.playerHp > this.rivalHp) this.playerWins++;
        else if (this.rivalHp > this.playerHp) this.rivalWins++;
      } else {
        this.turn++;
        this.current = this.#engine.begin(this.near, this.cooldown === 0);
      }
      return record;
    }
  };
})();
