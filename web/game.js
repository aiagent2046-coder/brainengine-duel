(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const g = $("scene").getContext("2d", {alpha:false});
  g.scale(1.5,1.5);
  const paintStage = createStage(g), drawFighter = createFighters(g);
  const pilot = document.body.hasAttribute("data-pilot");
  const narrow = matchMedia("(max-width:610px) and (orientation:portrait)");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const teal="#67ede6", amber="#ffda83", red="#ff966e", green="#89efb1";
  const keys = {KeyA:1, ArrowLeft:1, KeyD:2, ArrowRight:2, KeyJ:4, Digit1:4,
    KeyK:8, Digit2:8, Space:16, Digit3:16, KeyL:32, Digit4:32};
  const moves = [...document.querySelectorAll("[data-key]")];
  const modal = $("modal");
  const holding = new Map();
  let pressed=0, buffer=0, bufferAge=0;
  let match, stats, adaptive=true, state="menu", training=0, participant;
  let time=0, lastFrame=null, remainder=0, after=0, focus=0;
  let notice, particles=[], sound, audible=false;
  const blank = () => ({blocks:0,counters:0,heals:0,interrupts:0});
  const survey = pilot ? createSurvey({dialog, start:options=>start(false,options),leave:menu}) : null;

  function text(el, value) {
    if (el.textContent !== String(value)) el.textContent = value;
  }

  function clearInput() {
    holding.clear();
    pressed = buffer = bufferAge = 0;
    moves.forEach(b=>b.classList.remove("pressed"));
  }

  function dialog(title, html, label, submit, cancel=true) {
    clearInput();
    modal.innerHTML = `<form>
      <div class="eyebrow">BrainEngine Duel</div><h2 id="dialogTitle">${title}</h2>
      ${html}<div class="buttons">
      ${cancel ? '<button type="button" class="secondary" id="cancel">Отмена</button>' : ""}
      <button class="primary" type="submit" id="confirm">${label}</button></div></form>`;
    if (cancel) $("cancel").onclick=()=>modal.close();
    modal.oncancel=e=>{if(cancel===false)e.preventDefault();};
    modal.querySelector("form").onsubmit=e=>{
      e.preventDefault();
      const values=new FormData(e.target);
      modal.close();
      submit(values);
    };
    modal.showModal();
  }

  function tone(hz,end,duration,volume=.1,shape="triangle") {
    if (!audible) return;
    const note=sound.createOscillator(),vol=sound.createGain(),at=sound.currentTime;
    note.type=shape;
    note.frequency.setValueAtTime(hz,at);
    note.frequency.exponentialRampToValueAtTime(end,at+duration);
    note.connect(vol).connect(sound.destination);
    vol.gain.setValueAtTime(volume,at);
    vol.gain.exponentialRampToValueAtTime(.0001,at+duration);
    note.start();note.stop(at+duration);
  }
  $("sound").hidden=!window.AudioContext;
  $("sound").onclick=()=>{
    sound ??= new AudioContext();
    sound.resume(); audible=!audible;
    $("sound").setAttribute("aria-pressed", String(audible));
    $("sound").setAttribute("aria-label", audible?"Выключить звук":"Включить звук");
    tone(430,840,.18);
  };

  function flash(e) {
    const own=e.actor===match.player;
    const side=own?stats.player:stats.rival;
    const target=e.type==="block" || e.type==="heal" || e.type==="miss" ? e.actor : own ? match.rival : match.player;
    const counter=e.move==="counter" && e.amount;
    let title, color, label;
    if(e.type==="block") {
      side.blocks++;
      title=own?"Блок":"Оникс заблокировал удар";
      label="БЛОК";color=teal;
      tone(820,230,.25,.16);
      tone(1500,510,.15,.07,"sine");
    } else if(e.type==="heal") {
      side.heals++;
      title=own?"Вы восстановили здоровье":"Оникс восстановил здоровье";
      label="+"+e.amount;color=green;
      tone(320,940,.36);
    } else if(e.type==="miss") {
      title=own?"Слишком далеко":"Оникс промахнулся";
      label="МИМО";color="#e3ebff";
      tone(120,65,.15);
    } else {
      if(counter)side.counters++;
      if(e.type==="interrupt")side.interrupts++;
      color=counter?amber:own?teal:red;
      label="−"+e.amount;
      title=e.type==="break" ? (own?"Блок Оникса пробит":"Ваш блок пробит") :
        e.type==="interrupt" ? (own?"Лечение Оникса сорвано":"Ваше лечение сорвано") :
        counter ? (own?"Ваша контратака":"Контратака Оникса") : (own?"Попадание":"Удар Оникса");
      tone(counter?240:160,32,counter ? .35 : .2,.34);
      tone(510,60,.1,.09,"sawtooth");
    }
    notice={title,color,until:time+.64};
    particles.push({x:target.x,face:target===match.player?1:-1,y:e.move==="kick"?366:322,label,color,
      at:time,impact:e.type!=="heal"&&e.type!=="miss",counter});
  }

  function paint(frac) {
    const p=match.player, b=match.rival;
    if (narrow.matches) {
      // Keep both fighters visible as their distance changes on a narrow screen.
      const zoom=Math.min(1.5,1200/(b.x-p.x+220));
      const bound=(zoom-1)*50;
      const pan=Math.max(-bound,Math.min(bound,(.5-(p.x+b.x)/2400)*zoom*100));
      $("scene").style.setProperty("--zoom",zoom);
      $("scene").style.setProperty("--pan",pan+"%");
    }
    const latest=particles.at(-1);
    const kick=!calm && latest?.impact ? Math.max(0,1-(time-latest.at)*7)*(latest.counter?6:3):0;
    g.save();
    if (kick)g.translate(Math.sin(time*153)*kick,Math.cos(time*99)*kick*.52);
    paintStage(calm?0:time);
    function actor(f,op,side) {
      drawFighter(f,op,side,calm?0:time,after>0?after:frac);
    }
    if (b.hitFrame && b.elapsed<=b.hitFrame+5) { actor(p,b,0);actor(b,p,1); }
    else { actor(b,p,1);actor(p,b,0); }
    for(const f of [p,b]) {
      if(f.action!=="heal")continue;
      g.fillStyle="#0a1421";g.fillRect(f.x-56,238,112,10);
      g.fillStyle=green;g.fillRect(f.x-54,240,108*f.elapsed/f.duration,6);
    }
    for (const fx of particles) {
      const age=time-fx.at;
      const cx=fx.x+fx.face*40;
      if (age<.24 && fx.impact) {
        const k=age/.24;
        g.globalAlpha=1-k;
        for(let i=0;i<19;i++) {
          const a=i*2.4,len=(fx.counter?83:59)*(1+i%4/4);
          const start=5+len*k,stop=start+(1-k)*(i%2?21:40);
          g.strokeStyle=i%3?fx.color:"#fffbe2";g.lineWidth=1+(1-k)*(i%3?3:6);
          g.beginPath();
          g.moveTo(cx+Math.cos(a)*start,fx.y+Math.sin(a)*start);
          g.lineTo(cx+Math.cos(a)*stop,fx.y+Math.sin(a)*stop);g.stroke();
        }
        g.beginPath();g.arc(cx,fx.y,5+42*k,0,Math.PI*2);
        g.lineWidth=3;g.strokeStyle="#fff0bf";g.stroke();
      }
      g.globalAlpha=Math.min(1,Math.max(0,(.78-age)*4));
      const x=Math.max(82,Math.min(1118,fx.x-fx.face*68)), y=256-(calm?0:age*89);
      g.textAlign="center";g.font="italic 1000 "+(fx.label.length>3?26:40)+"px Arial, sans-serif";
      g.fillStyle=fx.color;g.strokeStyle="#071020";g.lineWidth=6;g.lineJoin="round";
      g.strokeText(fx.label,x,y);g.fillText(fx.label,x,y);
      g.globalAlpha=1;
    }
    g.restore();
  }

  function tip(cue,hint,color=amber,key=0) {
    text($("cue"),cue);text($("hint"),hint);
    $("tip").style.setProperty("--tone",color);
    if(focus!==key) {
      focus=key;
      moves.forEach(b=>b.classList.toggle("focus",Number(b.dataset.key)===key));
    }
  }
  function signal(label="",color=amber,progress=1) {
    $("signal").hidden=!label;
    if(!label)return;
    text($("signal").firstElementChild,label);
    $("signal").style.setProperty("--tone",color);
    $("signal").lastElementChild.style.transform="scaleX("+progress+")";
  }

  function guide() {
    const p=match.player,b=match.rival;
    if(training){
      const lesson=[
        null,
        ["1 / 4  Блок","Удерживайте пробел или кнопку «Блок» до удара.",16,"Зажмите блок"],
        ["2 / 4  Ответ","Блок сработал. Нажмите J или «Рука», чтобы контратаковать.",4,"Ваш ответ!"],
        ["3 / 4  Прерывание","Оникс лечится. Ударьте рукой, чтобы сорвать лечение.",4,"Нажмите J"],
        ["4 / 4  Лечение","Вам не хватает здоровья. Нажмите L или «Лечение» и дождитесь +24 HP.",32,"Восстановитесь"]
      ][training];
      if (training===3 && b.action!=="heal") {
        signal("Контратака!",amber);return tip("Попадание","Вы сняли 24 HP. Следите за Ониксом.");
      }
      if (training===4 && p.action==="heal") {
        signal("Лечение",green,p.elapsed/p.duration);return tip("Восстановление","Пока идёт лечение, удар может его прервать.",green);
      }
      signal(lesson[3],amber);return tip(lesson[0],lesson[1],amber,lesson[2]);
    }
    if(p.counterTicks){
      signal("Контратака!",amber,p.counterTicks/48);
      return tip("Сейчас!","Нажмите J или «Рука» для ответа. Пробел можно отпустить.",amber,4);
    }
    if (p.action==="recoil") {
      signal("Блок Оникса",red);
      return tip("Вы открыты","Оникс отразил удар и может контратаковать. Дождитесь возврата в стойку.",red);
    }
    if (p.action==="heal") {
      signal("Восстановление",green,p.elapsed/p.duration);
      return tip("Лечение","Оникс может прервать восстановление ударом.",green);
    }
    if (b.action==="heal") {
      signal("Оникс лечится",green,1-b.elapsed/b.duration);
      return tip("Пора ударить","Нажмите J, чтобы прервать его лечение.",green,4);
    }
    if (b.hitFrame>b.elapsed && b.action!=="counter" && !p.duration) {
      const cost=b.action==="kick"?45:30;
      if (p.guard<cost) {
        signal("Слабый блок",red);
        return tip("Отступайте","Блок не выдержит. Отпустите защиту и отойдите назад.",red,1);
      }
      signal(b.action==="kick"?"Удар ногой":"Удар рукой",red,1-b.elapsed/b.hitFrame);
      return tip("Замах Оникса","Удерживайте пробел или «Блок» до попадания.",red,16);
    }
    if(notice && notice.until>time)signal(notice.title,notice.color);
    else signal();
    if (p.action==="guard" || p.guard<40 && !p.duration)
      return tip("Защита","Отпустите блок между ударами, чтобы восстановить его прочность.",teal);
    if (p.action==="counter")return tip("Контратака","Сразу после блока ваш удар наносит 24 урона.",amber);
    if (pilot && match.round===2 && match.tick < 270) return tip("Раунд 2","Попробуйте изменить привычную комбинацию.");
    if (b.action==="guard")return tip("Оникс в блоке","Дождитесь, когда он откроется. Сильный удар быстрее ослабляет блок.",red);
    if (p.hp<=76 && p.heals && !p.duration)return tip("Можно лечиться","Отойдите или дождитесь блока. Нажмите L, чтобы вернуть до 24 HP.",green);
    if (b.x-p.x>375)return tip("Далеко","Двигайтесь вправо клавишей D, чтобы достать соперника.",teal,2);
    tip("В бой","J — быстрый удар, K — сильный. Сразу после блока нажмите J.",teal);
  }

  function hud() {
    const p=match.player,b=match.rival;
    for (const [el,f,wins] of [[$("left"),p,match.playerWins],[$("right"),b,match.rivalWins]]) {
      text(el.querySelector("b"),f.hp);
      for(const bar of el.querySelectorAll(".health span,.health i"))bar.style.width=f.hp+"%";
      el.querySelector(".meter i").style.width=f.guard+"%";
      el.querySelector(".meter").classList.toggle("low",f.guard<45);
      const charges=el.querySelector(".charges"), lights=el.querySelector(".wins");
      if(charges.dataset.value!==String(f.heals)){
        charges.dataset.value=f.heals;
        charges.innerHTML="<i></i>".repeat(f.heals)+'<i class="spent"></i>'.repeat(2-f.heals);
        charges.setAttribute("aria-label","Лечений осталось "+f.heals);
      }
      if(lights.dataset.value!==String(wins)) {
        lights.dataset.value=wins;
        lights.innerHTML='<i class="on"></i>'.repeat(wins)+"<i></i>".repeat(2-wins);
        lights.setAttribute("aria-label","Побед "+wins);
      }
    }
    text($("timer"),training?"∞":String(Math.ceil(match.ticksLeft/60)).padStart(2,"0"));
    text($("round"),training?"Урок":"Раунд "+match.round);
    text($("healText"),p.heals?"+24 HP · "+p.heals+(p.heals===2?" заряда":" заряд"):"Нет зарядов");
    $("heal").classList.toggle("empty",!p.heals);
    $("analysis").disabled=!match.tick || !!training;
    if(state==="live")guide();
  }

  // Freeze at each teachable moment. The same combat rules resolve every contact.
  function lessonStep(input) {
    const p=match.player,b=match.rival;
    if(training===1) {
      if (b.elapsed>=25 && !(input&16))return;
      match.step(input&16,match.tick===0?8:0);
      if (p.counterTicks)training=2;
    } else if(training===2) {
      if (p.counterTicks && !(input&12))return;
      match.step(input&12,0);
      if (b.hp<100)training=3;
    } else if(training===3) {
      if (b.action==="heal" && b.elapsed>=13 && !p.hitFrame && !(input&4))return;
      match.step(b.action==="heal" && !p.duration ? input&4 : 0,32);
      if (match.events.some(e=>e.type==="interrupt"))training=4;
    } else {
      if (!p.duration && !(input&32))return;
      match.step(input&32,0);
      if (match.events.some(e=>e.type==="heal"))endRound();
    }
  }

  function step() {
    if(state==="ending") {
      after++;
      if(after>=52)showResult();
      return;
    }
    if(state!=="live")return;
    const ready=match.player.duration===0 || match.player.elapsed+1>=match.player.duration;
    const input=pressed | (ready ? buffer : 0);
    if(ready || --bufferAge<=0)buffer=0;
    if(training)lessonStep(input);
    else match.step(input);
    for (const event of match.events)flash(event);
    match.events.length=0;
    if(match.roundOver)endRound();
  }

  function endRound() {
    state="ending";after=0;clearInput();
    signal(training?"Готово!":match.ticksLeft?"Нокаут!":"Время!");
    tip(training?"Урок пройден":"Раунд завершён",training?"Вы провели контратаку, сорвали лечение и восстановили здоровье.":"Счёт  "+match.playerWins+" : "+match.rivalWins);
    $("pause").disabled=true;
  }

  function frame(now) {
    const dt=Math.min(200,Math.max(0,now-(lastFrame??now)));
    lastFrame=now;
    if(!modal.open && !document.hidden && state!=="paused" && state!=="over") {
      time+=dt/1000;
      if(state!=="menu") {
        remainder+=dt*.06;
        while(remainder>=1) {step();remainder--;}
        hud();
      }
      particles=particles.filter(e=>time-e.at<.79);
      paint(remainder);
    }
    requestAnimationFrame(frame);
  }

  function panel(title,subtitle,info,action) {
    $("overlay").hidden=false;
    $("overlay").classList.add("full");
    $("result").hidden=false;
    $("start").hidden=$("train").hidden=true;
    $("advance").hidden=false;
    $("back").hidden=pilot;
    text($("outcome"),subtitle);
    text($("verdict"),title);
    text($("summary"),info);
    text($("advance"),action);
    signal();
  }

  function showResult() {
    state="over";
    if(training) {
      panel("Вы готовы к бою","Обучение пройдено","После блока у вас будет 0,8 с на ответ.","Начать бой");
      return;
    }
    const p=match.playerWins,b=match.rivalWins,done=match.finished;
    const score=done ? p-b : match.player.hp-match.rival.hp;
    const title=score>0?"Ваша победа":score<0?"Оникс победил":"Ничья";
    const action=!done?"Следующий раунд":pilot?(participant.rematch?"Завершить":"Оценить соперника"):"Ещё бой";
    let info="Раунды   "+p+" : "+b+"    ·    Ваши контратаки   "+stats.player.counters;
    if(pilot && match.round===1)info="Во втором раунде попробуйте сменить привычную комбинацию.";
    panel(title,done?"Итог матча":"Раунд "+match.round,info,action);
  }

  function controls() {
    const blind=pilot||!!training;
    $("adapt").hidden=$("analysis").hidden=blind;
    $("adapt").setAttribute("aria-checked",String(adaptive));
    $("mode").hidden=!blind;
    text($("mode"),training?"Обучение":participant?.rematch?"Реванш":"Соперник "+(participant?.number??1)+" из 2");
    $("reset").disabled=state==="menu";
    $("pause").disabled=state!=="live"&&state!=="paused";
    $("pause").setAttribute("aria-label",state==="paused"?"Продолжить":"Пауза");
    $("inspector").hidden=true;
    $("analysis").setAttribute("aria-expanded","false");
  }

  function begin() {
    state="live";after=remainder=0;
    clearInput();
    notice=null;particles=[];
    $("overlay").hidden=true;
    $("advance").hidden=true;
    controls();hud();
    tone(185,465,.27);
    $("start").blur();$("advance").blur();
  }

  function menu() {
    clearInput();
    training=0;state="menu";after=remainder=0;participant=null;
    particles=[];notice=null;
    stats={player:blank(),rival:blank()};
    match=new ArcadeFight(41,adaptive);
    $("overlay").hidden=false;$("overlay").classList.remove("full");
    $("result").hidden=$("advance").hidden=$("back").hidden=true;
    $("start").hidden=$("train").hidden=pilot;
    controls();hud();paint(0);signal();
    tip("Ваша цель","Выиграйте два раунда. В обучении можно потренировать блок и ответный удар.");
    if(pilot)survey.launch();
  }

  function start(lesson=false,options=null) {
    training=lesson?1:0;
    participant=options;
    stats={player:blank(),rival:blank()};
    match=new ArcadeFight(options?.seed??41,options?.adaptive??adaptive,!lesson);
    // Practice begins injured so the player can learn recovery without taking a scripted hit.
    if(lesson)match.player.hp=64;
    begin();
  }

  function pause() {
    if (modal.open)return;
    if (state==="paused") {
      $("overlay").hidden=true;
      $("advance").hidden=true;
      state="live";controls();hud();
    } else if (state==="live") {
      state="paused";
      clearInput();
      panel("Пауза",training?"Обучение":"Раунд "+match.round,"Нажмите P или кнопку ниже.","Продолжить");
      $("pause").setAttribute("aria-label","Продолжить");
      tip("Пауза","Игра остановлена.");
    }
  }

  $("start").onclick=()=>start();
  $("train").onclick=()=>start(true);
  $("back").onclick=menu;
  $("pause").onclick=pause;
  $("advance").onclick=()=>{
    if(state==="paused")return pause();
    if(state!=="over")return;
    if(!training && match.nextRound())return begin();
    if(pilot)return survey.rate(match.history,stats,match.timeline);
    start();
  };
  $("reset").onclick=()=>{
    if(pilot)return survey.exit();
    if(state==="over")return menu();
    dialog("Вернуться в меню?","<p>Текущий бой и его счёт сбросятся.</p>","В меню",menu);
  };
  $("adapt").onclick=()=>{
    const toggle=()=>{
      adaptive=!adaptive;
      menu();
      tip(adaptive?"Адаптация включена":"Адаптация выключена",adaptive?
        "Оникс учитывает ваши прошлые действия.":"Оникс играет по базовым правилам и реагирует на видимые замахи.");
    };
    if(state==="menu"||state==="over")toggle();
    else dialog("Сменить режим?","<p>Текущий бой завершится. Новый соперник начнёт с чистой памятью.</p>","Сменить режим",toggle);
  };
  $("help").onclick=()=>dialog("Как выиграть бой",`
    <p>Вы слева. Отнимите у Оникса все 100 HP или сохраните больше здоровья за 60 секунд. Побеждает первый, кто выиграл два раунда. Всего до трёх раундов.</p>
    <p><b>A / D или стрелки</b> — двигайтесь. <b>J</b> — быстрый удар рукой (10 урона). <b>K</b> — удар ногой (17), он медленнее, но достаёт дальше.</p>
    <p><b>Удерживайте пробел</b> во время удара. При успешном блоке у вас есть <b>0,8 секунды</b> на J или K. Контратака снимает 24 HP.</p>
    <p>Белая шкала показывает прочность блока. Удар рукой расходует 30 единиц, ногой — 45. Если не хватает защиты, удар пройдёт. Отпускайте блок между атаками.</p>
    <p><b>L</b> — восстановите до 24 HP за 1,2 с. По два заряда на раунд у каждого. Попадание прерывает лечение, заряд сгорает. Соперника тоже можно прервать.</p>
    <p>Можно использовать кнопки на экране. Пауза — P или Esc.</p>`,
    "Понятно",()=>{},null);

  function showActions(turn) {
    const moves={stand:"Пауза",guard:"Блок",punch:"Удар рукой",kick:"Удар ногой",
      counter:"Контратака",heal:"Лечение"};
    const outcomes={pending:"в процессе",released:"завершено",hit:"попадание",blocked:"удар отражён",
      break:"блок пробит",interrupt:"лечение соперника сорвано",miss:"промах",healed:"здоровье восстановлено",
      interrupted:"прервано",roundEnd:"конец раунда"};
    const start=turn.tick-(turn.tick-1)%45;
    const items=match.timeline.filter(e=>e.round===turn.round && e.tick<=turn.tick && (!e.endTick || e.endTick>=start));
    if(!items.length) {
      const note=document.createElement("li");
      note.textContent="Новых действий пока нет. Бойцы завершают предыдущие движения.";
      note.className="empty";
      $("timeline").replaceChildren(note);
      return;
    }
    $("timeline").replaceChildren(...items.map(e=>{
      const li=document.createElement("li");
      const name=e.side==="player"?"Вега":"Оникс";
      const action=moves[e.action] || (e.direction===-1?"Шаг влево":"Шаг вправо");
      const stamp=t=>(t/60).toFixed(2).replace(".",",");
      const hp=e.amount?" · "+(e.outcome==="healed"?"+":"−")+e.amount+" HP":"";
      const begin=document.createElement("time"), actor=document.createElement("b"), result=document.createElement("span");
      begin.textContent=stamp(e.tick)+(e.endTick?"–"+stamp(e.endTick):"…")+" с";
      actor.textContent=name;actor.className=e.side;
      result.textContent=action+" · "+outcomes[e.outcome]+hp;
      li.append(begin,actor,result);
      return li;
    }));
  }

  $("analysis").onclick=()=>{
    const panel=$("inspector");
    if(!panel.hidden) {
      panel.hidden=true;$("analysis").setAttribute("aria-expanded","false");return;
    }
    if(state==="live")pause();
    panel.hidden=false;$("analysis").setAttribute("aria-expanded","true");
    const names={attack:"Удар",block:"Блок",dodge:"Отход",heal:"Лечение",idle:"Без действия"};
    const history=match.history.slice();
    const hits=history.filter(f=>f.top_action===f.action).length;
    const closed=history.length;
    if(!match.roundOver && match.tick%45)history.push({...match.forecast,round:match.round,tick:match.tick,
      player_hp:match.player.hp,rival_hp:match.rival.hp});
    const totals=s=>`блоков — ${s.blocks}, попаданий в ответ — ${s.counters}, восстановлений — ${s.heals}, прерванных лечений соперника — ${s.interrupts}`;
    panel.innerHTML=`<h2>Разбор боя</h2><p><b>Вега</b> · ${totals(stats.player)}.</p>
      <p><b>Оникс</b> · ${totals(stats.rival)}.</p>
      <p>За каждые 0,75 с бот запоминает одну метку. Верных прогнозов за завершённые интервалы — ${hits} из ${closed}.
      ${adaptive?"Прогноз влияет на выбор тактики.":"В этом режиме прогноз служит только для сравнения."}</p>
      <select aria-label="Интервал боя" id="moment">${history.map((r,i)=>
        `<option value="${i}">Раунд ${r.round} · ${(r.tick/60).toFixed(2)} с</option>`).reverse().join("")}</select>
      <p id="detail"></p><h3>Действия в этом интервале</h3>
      <ol id="timeline" aria-label="Действия бойцов"></ol>`;
    $("moment").onchange=()=>{
      const r=history[Number($("moment").value)];
      const label=r.action?`Метка игрока — «${names[r.action]}».`:"Интервал ещё не завершён.";
      text($("detail"),`Прогноз — «${names[r.top_action]}» (${Math.round(r.top_probability*100)}%). ${label} Здоровье — ${r.player_hp} и ${r.rival_hp} HP.`);
      showActions(r);
    };
    if(closed && history.length>closed && history[closed-1].round===match.round)
      $("moment").value=String(closed-1);
    $("moment").onchange();
    panel.scrollIntoView({block:"nearest"});
  };

  function updateHeld() {
    pressed=0;
    for(const key of holding.values())pressed|=key;
    for(const btn of moves)btn.classList.toggle("pressed",Boolean(pressed & Number(btn.dataset.key)));
  }
  function down(id,key) {
    if(state!=="live"||modal.open)return;
    if(key===32 && (!match.player.heals || match.player.hp===100)) {
      notice={title:!match.player.heals?"Заряды закончились":"Здоровье полное",color:green,until:time+.85};
      return;
    }
    if(key & (4|8|32)) {
      buffer=key;
      bufferAge=7;
    }
    holding.set(id,key & (1|2|16));updateHeld();
  }
  function up(id) {if(holding.delete(id))updateHeld();}
  for(const btn of moves) {
    const key=Number(btn.dataset.key);
    btn.addEventListener("pointerdown",e=>{
      if(e.button!==0)return;
      if(state==="menu"&&!pilot)start();
      e.preventDefault();
      btn.setPointerCapture(e.pointerId);
      down(e.pointerId,key);
    });
    for(const ev of ["lostpointercapture","pointerup","pointercancel"])btn.addEventListener(ev,e=>up(e.pointerId));
    btn.oncontextmenu=e=>e.preventDefault();
    btn.onclick=e=>{
      if(e.detail===0 && !(key&19)){down("keyboard",key);up("keyboard");}
    };
  }
  document.addEventListener("keydown",e=>{
    if(modal.open || e.altKey || e.ctrlKey || e.metaKey)return;
    if(e.code==="KeyP"||e.code==="Escape"){
      if(!e.repeat)pause();
      return;
    }
    if(e.code==="Enter" && state==="menu" && e.target===document.body && !pilot) {
      start();return;
    }
    const key=keys[e.code];
    if(!key || state!=="live")return;
    e.preventDefault();
    if(!e.repeat)down(e.code,key);
  });
  document.addEventListener("keyup",e=>up(e.code));
  function away() {
    clearInput();
    if(state==="live"&&!modal.open)pause();
  }
  window.addEventListener("blur",away);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)away();lastFrame=null;});
  menu();
  requestAnimationFrame(frame);
})();
