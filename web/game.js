// The view reads completed turns only. The arena locks the next response itself.
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const moves = [...document.querySelectorAll(".move")];
  const names = {attack:"Удар", block:"Блок", dodge:"Уклонение", heal:"Лечение", idle:"Фокус"};
  const zones = {default:"обычная", mixed:"смешанная", counter:"контратака"};
  const reasons = {
    Fixed:"прогноз только для сравнения", Default:"низкая уверенность в прогнозе",
    Mixed:"в смешанной зоне выпала базовая стратегия", PolicyLimit:"лимит рекомендаций модели",
    NoCounter:"для фокуса нет специального ответа", WindowLimit:"уже было пять контратак за девять ходов",
    Prediction:"контратака по прогнозу"
  };
  const scene = createScene($("scene"));
  const modal = $("modal");
  const onlyPilot = document.body.hasAttribute("data-pilot");
  let arena, pilot = null, bonus = false, adaptive = true, busy = false;
  let sound, audible = false;

  function tone(frequency, duration = .09) {
    if (!audible) return;
    const note = sound.createOscillator(), gain = sound.createGain();
    note.type = "triangle";
    note.frequency.value = frequency;
    note.connect(gain).connect(sound.destination);
    gain.gain.value = .09;
    gain.gain.exponentialRampToValueAtTime(.001, sound.currentTime + duration);
    note.start();
    note.stop(sound.currentTime + duration);
  }
  $("sound").hidden = !window.AudioContext;
  $("sound").onclick = () => {
    sound ??= new AudioContext();
    sound.resume();
    audible = !audible;
    $("sound").setAttribute("aria-pressed", String(audible));
    $("sound").setAttribute("aria-label", audible ? "Выключить звук" : "Включить звук");
    tone(720);
  };

  function dialog(title, content, submit, onSubmit, cancel = true) {
    modal.innerHTML = `<form>
      <div class="eyebrow">BrainEngine Duel</div><h2 id="dialogTitle">${title}</h2>
      ${content}
      <div class="buttons">
        ${cancel ? '<button type="button" class="secondary" id="cancel">Отмена</button>' : ""}
        <button class="primary" type="submit" id="confirm">${submit}</button>
      </div></form>`;
    if (cancel) $("cancel").onclick = () => modal.close();
    modal.oncancel = event => { if (cancel === false) event.preventDefault(); };
    modal.querySelector("form").onsubmit = event => {
      event.preventDefault();
      const values = new FormData(event.target);
      modal.close();
      onSubmit(values);
    };
    modal.showModal();
  }

  $("help").onclick = () => dialog("Как играть", `
    <p>Вы управляете голубым роботом. Выберите действие кнопкой или клавишей 1–5. Соперник уже сделал свой выбор.</p>
    <ul>
      <li><b>Удар</b> ловит уклонение, прерывает лечение и фокус. <b>Блок</b> отражает удар. <b>Уклонение</b> обходит блок. Проигравший теряет 12 HP.</li>
      <li><b>Лечение</b> даёт 12 HP. Оба ждут три хода до следующего лечения, даже если его прервали.</li>
      <li><b>Фокус</b> даёт 4 HP и снимает ожидание, если в ответ не было удара или лечения. При встречном лечении остаются 4 HP.</li>
    </ul>
    <p>В раунде побеждает тот, у кого больше здоровья через 12 ходов или кто первым обнулит здоровье соперника. За ничью очков нет. Победит тот, кто выиграет больше раундов.</p>`,
    "К игре", () => {}, null);

  function updateHud() {
    $("round").textContent = bonus ? "Реванш" : `Раунд ${arena.round}/3`;
    $("turn").textContent = `Ход ${String(arena.turn).padStart(2, "0")}/12`;
    for (const [id, hp, wins] of [["left",arena.playerHp,arena.playerWins], ["right",arena.rivalHp,arena.rivalWins]]) {
      const fighter = $(id);
      fighter.querySelector("b").textContent = hp;
      fighter.querySelector(".health span").style.width = hp + "%";
      fighter.querySelector(".wins").innerHTML = '<i class="on"></i>'.repeat(wins) + "<i></i>".repeat(3-wins);
    }
    $("distance").textContent = arena.near ? "Ближняя дистанция" : "Дальняя дистанция";
    $("healText").textContent = arena.cooldown ? `Ждать ${arena.cooldown} х.` : "+12 HP";
    moves[3].classList.toggle("cooldown", arena.cooldown > 0);
    for (const button of moves) {
      button.disabled = busy || arena.roundOver || (button.dataset.move === "heal" && arena.cooldown > 0);
    }
    $("analysis").disabled = arena.decisions === 0 && $("inspector").hidden;
    for (const id of ["pilot", "reset", "adapt"]) $(id).disabled = busy;
  }

  function inspect(index = arena.decisions - 1) {
    const panel = $("inspector");
    if (panel.hidden || pilot) return;
    const history = arena.history, row = history[index];
    if (!row) {
      panel.innerHTML = "<p>Здесь появится прогноз соперника после первого хода.</p>";
      return;
    }
    const counters = history.filter(r => r.counter);
    const wrong = counters.filter(r => r.action !== r.top_action).length;
    const options = history.map((r, i) =>
      `<option value="${i}" ${i === index ? "selected" : ""}>Раунд ${r.round} · Ход ${r.turn}</option>`);
    const bars = Object.entries(row.probabilities).map(([action,p]) =>
      `<div class="${action === row.top_action ? "you" : ""}">${names[action]}<b>${(100*p).toFixed(1)}%</b>
       <i><span style="width:${100*p}%"></span></i></div>`);
    const why = reasons[row.reason];
    panel.innerHTML = `
      <div class="insHead"><h2>Как соперник оценил ваш ход</h2>
        <select aria-label="Выберите ход" id="past">${options.join("")}</select></div>
      <p>${row.features.distance === "near" ? "Близко" : "Далеко"} ·
        Лечение ${row.features.ability === "ready" ? "готово" : "восстанавливается"} ·
        Зона решения — ${zones[row.zone]}</p>
      <div class="probs">${bars.join("")}</div>
      <p>Вы выбрали «${names[row.action]}». Ответ соперника — «${names[row.response]}» (${why}).
         Здоровье после хода — ${row.player_hp} и ${row.rival_hp} HP.</p>
      <small>За серию выполнено контратак — ${counters.length}. Ошибочных — ${wrong}
        (${counters.length ? (100*wrong/counters.length).toFixed(1)+"% контратак, " : ""}${(100*wrong/history.length).toFixed(1)}% всех ходов).</small>`;
    $("past").onchange = event => inspect(Number(event.target.value));
  }
  $("analysis").onclick = () => {
    $("inspector").hidden = !$("inspector").hidden;
    $("analysis").disabled = !arena.decisions && $("inspector").hidden;
    $("analysis").setAttribute("aria-expanded", String(!$("inspector").hidden));
    inspect();
    if (!$("inspector").hidden) $("inspector").scrollIntoView({block:"nearest"});
  };

  function startRound() {
    scene.reset();
    $("finish").hidden = true;
    const change = pilot && arena.round === 3;
    $("feedback").innerHTML = change
      ? "<i></i>Смените привычную комбинацию в этом раунде"
      : "<i></i>Ваш ход <small>Выберите действие. Соперник уже сделал свой выбор.</small>";
    updateHud();
    inspect();
  }

  function newSeries(mode = adaptive, seed = 41) {
    arena = new DuelArena(seed, mode);
    const blind = Boolean(pilot) || onlyPilot;
    for (const id of ["analysis", "reset", "adapt"]) $(id).hidden = blind;
    if (blind) {
      $("inspector").hidden = true;
      $("inspector").replaceChildren();
      $("analysis").setAttribute("aria-expanded", "false");
    }
    $("adapt").setAttribute("aria-checked", String(adaptive));
    $("pilot").querySelector("span").textContent = pilot ? "Выйти" : "Пилот";
    $("series").hidden = !pilot;
    if (pilot) $("series").textContent = bonus ? "Дополнительный раунд" : `Соперник ${pilot.series.length + 1} из 2`;
    startRound();
  }

  function reset(toggle) {
    const restart = () => {
      if (toggle) adaptive = !adaptive;
      newSeries();
    };
    if (!arena.decisions || arena.finished) return restart();
    dialog(toggle ? "Сменить соперника?" : "Начать заново?",
      "<p>Текущая серия завершится. Счёт и история ходов сбросятся.</p>", "Новая серия", restart);
  }
  $("reset").onclick = () => reset(false);
  $("adapt").onclick = () => reset(true);

  function finish() {
    const series = arena.finished;
    const diff = series ? arena.playerWins - arena.rivalWins : arena.playerHp - arena.rivalHp;
    $("roundResult").textContent = bonus ? "Реванш" : series ? "Серия завершена" : `Раунд ${arena.round} завершён`;
    $("verdict").textContent = diff > 0 ? "Вы победили" : diff < 0 ? "Соперник победил" : "Ничья";
    $("score").textContent = bonus ? `Здоровье — ${arena.playerHp} и ${arena.rivalHp} HP` :
      `Счёт по раундам  ${arena.playerWins} : ${arena.rivalWins}`;
    $("advance").textContent = bonus ? "К результатам" : !series ? "Следующий раунд" :
      pilot ? "Оценить соперника" : "Новая серия";
    $("finish").hidden = false;
  }

  $("advance").onclick = () => {
    if (bonus) return complete();
    if (arena.nextRound()) return startRound();
    if (pilot) rate();
    else newSeries();
  };

  function play(button) {
    if (button.disabled || modal.open || busy) return;
    const move = button.dataset.move;
    const old = [arena.playerHp, arena.rivalHp];
    busy = true;
    button.classList.add("selected");
    $("feedback").innerHTML = `<i></i>${names[move]} <small>Ход принят</small>`;
    tone(370);
    updateHud();
    // Same delay as six ticks at 20 Hz in the Unity demo. No game state depends on wall time.
    setTimeout(() => {
      const row = arena.resolve(move);
      scene.play(row, old, arena.near);
      const delta = n => n === 0 ? "" : ` ${n > 0 ? "+" : ""}${n} HP`;
      $("feedback").innerHTML = `<span class="you">${names[move]}${delta(arena.playerHp-old[0])}</span>
        <span class="vs">против</span><span class="them">${names[row.response]}${delta(arena.rivalHp-old[1])}</span>`;
      tone(arena.playerHp < old[0] ? 115 : arena.rivalHp < old[1] ? 660 : 245, .18);
      updateHud();
      inspect();
      setTimeout(() => {
        busy = false;
        button.classList.remove("selected");
        updateHud();
        if (arena.roundOver) finish();
      }, arena.roundOver ? 700 : 440);
    }, 300);
  }
  moves.forEach(button => { button.onclick = () => play(button); });
  document.addEventListener("keydown", event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || modal.open) return;
    if (event.target.tagName === "SELECT") return;
    if (/^[1-5]$/.test(event.key)) play(moves[Number(event.key)-1]);
  });

  // Pilot data lives in this tab until the participant explicitly saves a file.
  function launch() {
    const ids = Array.from({length:12}, (_,i) => `<option>${i+1}</option>`).join("");
    dialog("Два соперника", `
      <p>Сыграйте по три раунда с каждым соперником. После каждой серии оцените игру. В конце можно выбрать реванш.</p>
      <p>У каждого робота 100 HP. За 12 ходов постарайтесь сохранить больше здоровья, чем соперник. Действия выбирайте кнопками или клавишами 1–5.</p>
      <label>Номер участника &nbsp; <select id="participant" name="participant">${ids}</select></label>
      ${!onlyPilot && arena.decisions ? "<p>При запуске пилота текущая тренировка завершится.</p>" : ""}`,
      "Начать", values => {
        pilot = {format:"brainengine-duel/pilot-1", participant:Number(values.get("participant")), series:[]};
        startOpponent();
      }, !onlyPilot);
  }

  function leave() {
    pilot = null;
    bonus = false;
    newSeries();
    if (onlyPilot) launch();
  }
  $("pilot").onclick = () => {
    if (!pilot) return launch();
    if (pilot.rematch) return complete();
    dialog("Выйти из пилота?", "<p>Сыгранные раунды и оценки не сохранятся.</p>", "Выйти", leave);
  };
  function mode() {
    return (pilot.participant % 2 ? "AB" : "BA")[pilot.series.length];
  }
  function startOpponent() {
    newSeries(mode() === "B", 41 + pilot.participant);
  }

  function radios(name, legend, choices) {
    return `<fieldset><legend>${legend}</legend>${Object.entries(choices).map(([value,label]) =>
      `<label><input type="radio" required name="${name}" value="${value}"><span>${label}</span></label>`
    ).join("")}</fieldset>`;
  }

  function rate() {
    const scale = {1:1,2:2,3:3,4:4,5:5};
    dialog(`Соперник ${pilot.series.length+1} из 2`, `
      <p>1 — совсем нет, 5 — да, полностью.</p>
      ${radios("enjoyment","Вам было интересно играть?",scale)}
      ${radios("fairness","Игра показалась честной?",scale)}`,
      pilot.series.length ? "К выбору" : "Ко второму сопернику", data => {
        pilot.series.push({
          mode:mode(), enjoyment:Number(data.get("enjoyment")), fairness:Number(data.get("fairness")), turns:arena.history
        });
        if (pilot.series.length === 1) startOpponent();
        else choice();
      }, false);
  }

  function choice() {
    dialog("С кем сыграете ещё?", `
      ${radios("rematch","Выберите соперника для реванша",{1:"Первый",2:"Второй",none:"Ни с кем"})}
      <label>Почему вы так решили?
        <textarea required maxlength="1600" name="reason" id="reason" rows="4" placeholder="Напишите своими словами"></textarea>
      </label>`, "Завершить", data => {
      const answer = data.get("rematch");
      pilot.rematch = answer === "none" ? "none" : pilot.series[Number(answer)-1].mode;
      pilot.reason = data.get("reason").trim();
      complete();
    }, false);
    $("reason").oninput = event => {
      event.target.setCustomValidity(event.target.value.trim() ? "" : "Напишите причину выбора.");
    };
  }

  function complete() {
    const again = !bonus && pilot.rematch !== "none";
    dialog("Спасибо за игру!", `
      <p>Сохраните ходы и ответы участника № ${pilot.participant} в файл для ведущего. Автоматической отправки нет.</p>
      <button class="primary" type="button" id="download">Скачать JSON</button>
      <p id="saved" role="status"></p>`, again ? "Сыграть реванш" : "Завершить", () => {
        if (!again) return leave();
        bonus = true;
        newSeries(pilot.rematch === "B", 1041 + pilot.participant);
      }, false);
    const finishButton = $("confirm");
    finishButton.disabled = !bonus;
    $("download").onclick = () => {
      const a = document.createElement("a");
      a.download = `brainengine-duel-p${String(pilot.participant).padStart(2,"0")}.json`;
      a.href = URL.createObjectURL(new Blob([JSON.stringify(pilot)], {type:"application/json"}));
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      $("saved").textContent = "Проверьте файл в загрузках браузера.";
      finishButton.disabled = false;
    };
  }

  newSeries();
  if (onlyPilot) launch();
})();
