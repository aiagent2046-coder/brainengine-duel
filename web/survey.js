"use strict";
// The pilot controls the opponent order. The game only receives the current one.
globalThis.createSurvey = function createSurvey({dialog, start, leave}) {
  const $ = id => document.getElementById(id);
  let record, order;

  function play(number, rematch = false) {
    start({ seed: 41 + record.participant, adaptive: order[number - 1] === "B", number, rematch });
  }

  function launch() {
    const ids = Array.from({length:12}, (_, i) => `<option>${i + 1}</option>`).join("");
    dialog("Два соперника", `
      <p>Сыграйте по одному матчу с каждым соперником. Матч идёт до двух побед, максимум три раунда. После каждого матча оцените игру.</p>
      <p>Двигайтесь клавишами <b>A / D</b>. <b>J</b> — удар рукой, <b>K</b> — ногой. Для лечения нажмите <b>L</b>. Можно играть кнопками на экране.</p>
      <p>Когда соперник замахивается, удерживайте <b>пробел</b>. Сразу после успешного блока нажмите <b>J</b> для контратаки. Отпустите блок, чтобы восстановить защиту.</p>
      <label>Номер участника <select id="participant" name="participant">${ids}</select></label>`,
      "Начать", values => {
        record = { format:"brainengine-duel/arcade-1", participant:Number(values.get("participant")), series:[] };
        order = record.participant % 2 ? "AB" : "BA";
        play(1);
      }, false);
  }

  function exit() {
    const message = record.rematch ? "Результаты двух матчей останутся в скачанном файле." :
      "Сыгранные раунды и оценки не сохранятся.";
    dialog("Начать сначала?", `<p>${message}</p>`, "Сначала", leave);
  }

  function radios(name, legend, choices) {
    return `<fieldset><legend>${legend}</legend>${Object.entries(choices).map(([value, label]) =>
      `<label><input type="radio" required name="${name}" value="${value}"><span>${label}</span></label>`
    ).join("")}</fieldset>`;
  }

  function rate(history, stats, timeline) {
    if (record.rematch) return complete(true);
    const index = record.series.length;
    // Snapshot both data sets before the next match resets the live counters.
    const match = structuredClone({ mode:order[index], turns:history, stats, timeline });
    const scale = {1:1, 2:2, 3:3, 4:4, 5:5};
    dialog(`Соперник ${index + 1} из 2`, `
      <p>1 — совсем нет, 5 — да, полностью.</p>
      ${radios("enjoyment", "Вам было интересно играть?", scale)}
      ${radios("fairness", "Игра показалась честной?", scale)}`,
      index ? "К выбору" : "Ко второму сопернику", values => {
        match.enjoyment = Number(values.get("enjoyment"));
        match.fairness = Number(values.get("fairness"));
        record.series.push(match);
        if (index === 0) play(2);
        else choose();
      }, false);
  }

  function choose() {
    dialog("С кем сыграете ещё?", `
      ${radios("rematch", "Выберите соперника для реванша", {1:"Первый", 2:"Второй", none:"Ни с кем"})}
      <label>Почему вы так решили?
        <textarea required maxlength="1600" name="reason" id="reason" rows="4" placeholder="Напишите своими словами"></textarea>
      </label>`, "Завершить опрос", values => {
        const answer = values.get("rematch");
        record.rematch = answer === "none" ? "none" : order[Number(answer) - 1];
        record.reason = values.get("reason").trim();
        complete(false);
      }, false);
    $("reason").oninput = event => {
      event.target.setCustomValidity(event.target.value.trim() ? "" : "Напишите причину выбора.");
    };
  }

  function complete(afterRematch) {
    const again = !afterRematch && record.rematch !== "none";
    dialog("Спасибо за игру!", `
      <p>${afterRematch ? "Реванш не меняет оценки. Файл можно скачать повторно." :
        `Сохраните результаты двух матчей и ответы участника № ${record.participant} для ведущего. Автоматической отправки нет.`}</p>
      <button class="primary" type="button" id="download">Скачать JSON</button>
      <p id="saved" role="status"></p>`, again ? "Сыграть реванш" : "Завершить", () => {
        if (again) play(order.indexOf(record.rematch) + 1, true);
        else leave();
      }, false);
    const finish = $("confirm");
    finish.disabled = !afterRematch;
    $("download").onclick = () => {
      const link = document.createElement("a");
      link.download = `brainengine-duel-p${String(record.participant).padStart(2, "0")}.json`;
      link.href = URL.createObjectURL(new Blob([JSON.stringify(record)], {type:"application/json"}));
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      $("saved").textContent = "Проверьте файл в загрузках браузера.";
      finish.disabled = false;
    };
  }

  return {launch, rate, exit};
};
