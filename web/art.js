// Hand-drawn pixel robots. This animation only consumes completed decisions.
globalThis.createScene = function createScene(canvas) {
  "use strict";
  const ctx = canvas.getContext("2d", {alpha:false});
  const sky = document.createElement("canvas");
  sky.width = canvas.width;
  sky.height = canvas.height;
  paintSkyline(sky.getContext("2d"));
  ctx.imageSmoothingEnabled = false;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const ink = "#08091d", steel = "#263050", rim = "#58628b";
  const colors = [
    ["#115074", "#1c8eae", "#2fd3d6", "#80fff0", "#dafffb", "#b5a0ff"],
    ["#782b46", "#c54b3c", "#ff8054", "#ffbf73", "#fff3c5", "#ffeb90"]
  ];
  function rect(x,y,w,h,c) {
    ctx.fillStyle=c;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  // Chamfered plates with a dark outline and a strip of reflected light.
  function plate(x,y,w,h,fill,hi,lo) {
    rect(x+1,y,w-2,h,ink);
    rect(x,y+1,w,h-2,ink);
    rect(x+1,y+1,w-2,h-2,fill);
    rect(x+2,y+1,w-4,1,hi);
    rect(x+1,y+h-3,w-2,2,lo);
    rect(x+1,y+1,1,h-3,lo);
    rect(x+w-2,y+2,1,h-5,hi);
  }

  function fighter(side, x, time, move, amount, hurt, hp) {
    const [shadow,dark,body,light,white,trim]=colors[side];
    const bounce = calm ? 0 : Math.sin(time*3.2 + side*2.3);
    const dodge = move==="dodge" ? amount : 0;
    const hit = move==="attack" ? amount : 0;
    const block = move==="block" ? amount : 0;
    const repair = move==="heal" || move==="idle";
    const up = Math.round(dodge*9);
    ctx.save();
    ctx.translate(Math.round(x),162);
    ctx.scale(side ? -2:2,2);
    rect(-15,0,31,2,"#090c1c");
    rect(-11,2,23,1,"#0e152d");
    rect(1,1,11,1,shadow);
    ctx.translate(0,-up);
    if (hp===0) ctx.translate(0,6);
    if (hp===0) ctx.scale(1,.5);
    // Back strut, front knee and separated feet.
    plate(-10,-12,8,10,steel,rim,ink);
    plate(1,-12,8,10,steel,rim,ink);
    plate(-12,-9,8,8,dark,light,shadow);
    plate(3,-10,8,9,body,light,shadow);
    rect(6,-8,3,2,white);
    plate(-13,-4,11,5,steel,body,ink);
    plate(3,-4,12,5,steel,light,ink);
    rect(-10,-2,5,1,dark);
    rect(6,-2,5,1,body);
    ctx.translate(Math.round(hit*2 - dodge*2 - hurt*2), Math.round(bounce*.75 + block + hurt));
    // Reactor pack with articulated exhaust fins.
    plate(-12,-23,7,14,steel,rim,ink);
    rect(-11,-20,2,6,body);
    for(let k=0;k<3;k++) rect(-10-k,-14+k*2,2,1,light);
    plate(-7,-20,15,12,steel,rim,ink);
    plate(-6,-22,16,9,body,light,shadow);
    rect(-4,-19,8,2,dark);
    rect(0,-18,7,3,ink);
    rect(2,-18,3,2,white);
    rect(-1,-12,6,1,rim);
    rect(-1,-10,6,1,dark);
    // Forward arm and gauntlet.
    const arm = Math.round(hit*7 - block*3);
    const lift = Math.round(4*block + 2*hit);
    plate(7,-18-lift,7+arm,6,steel,rim,ink);
    plate(10+arm,-22-lift,8,10,body,white,dark);
    rect(12+arm,-19-lift,4,1,light);
    rect(12+arm,-17-lift,4,1,light);
    // Helmet variants: an aerial and twin vents versus a swept crown.
    const nod = Math.round(bounce*.65);
    ctx.save();
    ctx.translate(0,nod);
    if (!side) {
      rect(-6,-38,2,7,ink);
      rect(-6,-37,1,5,body);
      rect(-7,-39,3,3,light);
      rect(-6,-39,1,2,white);
    } else {
      for(let i=0;i<6;i++) rect(-10+i,-38+i,4,3,shadow);
      for(let i=0;i<5;i++) rect(-9+i,-38+i,3,2,light);
      rect(-1,-36,6,4,ink);
      rect(0,-35,4,2,dark);
    }
    plate(-7,-34,17,13,body,light,shadow);
    rect(-3,-32,8,1,white);
    rect(3,-33,4,1,light);
    rect(-2,-30,13,6,ink);
    rect(0,-25,9,1,"#253256");
    rect(1,-29,9,3,shadow);
    rect(3,-28,6,1,white);
    rect(7,-29,3,1,light);
    rect(2,-23,6,1,dark);
    rect(-5,-30,1,3,shadow);
    plate(-9,-29,6,7,dark,body,shadow);
    rect(-7,-27,2,2,white);
    rect(-5,-22,12,1,trim);
    for(let i=0;i<10;i++){
      const y=-23-Math.round(Math.sin((calm ? 0 : time*5)+i*.46)*1.3);
      rect(-7-i,y,1,2,i<6?trim:dark);
    }
    ctx.restore();
    // Near shoulder and heavy forearm.
    plate(-11,-21,10,9,body,light,dark);
    rect(-8,-19,2,3,white);
    rect(-5,-19,1,3,white);
    plate(-9,-15,7,6,steel,rim,ink);
    plate(-6+Math.round(hit*3),-16-lift,10,8,dark,light,shadow);
    rect(-3+Math.round(hit*3),-14-lift,4,2,body);
    if (block>.12) {
      for(let i=-12;i<=12;i++) {
        const j=22-Math.floor(i*i/24);
        rect(j,-18+i,1,1,white);
        rect(j-1,-18+i,1,1,body);
      }
    }
    if(repair&&amount>.05) {
      for(let k=0;k<4;k++) {
        const y=-10-Math.round(18*amount)-k*4;
        const a=k%2===0?-16:14;
        rect(a-1,y,3,1,trim);rect(a,y-1,1,3,trim);
      }
    }
    ctx.restore();
  }

  let near=true, active=null, delta=null, last=0, health=[100,100];
  function draw(now) {
    if (now-last < 32 && !active) return;
    last=now;
    const t=calm ? 0 : now/1000;
    const elapsed=active?now-active.at:Infinity;
    const ramp=calm ? 0 : Math.min(1,Math.max(0,(elapsed-40)/170));
    const k=elapsed>215 ? Math.max(0,1-(elapsed-215)/205):ramp;
    const shock=elapsed>165 && !calm ? Math.max(0,1-(elapsed-165)/280):0;
    ctx.drawImage(sky,0,0);
    for(let i=0;i<20;i++) {
      const x=(83*i+6*t)%480, y=130-((i*41+10*t)%82);
      rect(x,y,1,1,i%2?"#ddd2feaa":"#ffe3beaa");
    }
    // Distant traffic across the skyline.
    for(let i=0;i<3;i++){
      const x=(120+i*163+t*(9+i*4))%500-12, y=54+i*18;
      rect(x,y,9,1,"#9880b1");rect(x+7,y-1,4,2,ink);rect(x+10,y,2,1,"#ffdcaf");
    }
    const both=active && active.moves.every(m=>m==="attack");
    for(let i=0;i<2;i++) {
      const move=active?.moves[i];
      const base=near?132:106;
      const lunge=move==="attack" ? (both?204:480-base-76)-base : move==="dodge"?-17:0;
      const x=base+k*lunge;
      const cx = i?480-x:x;
      const change=delta?delta[i]:0;
      fighter(i,cx,t,move,k,change<0?shock:0,health[i]);
      if(change&&elapsed>=155&&elapsed<690){
        const y=Math.round(80-(elapsed-155)*.043);
        ctx.textAlign="center";
        ctx.font="bold 11px monospace";
        ctx.fillStyle=ink;
        ctx.fillText((change>0?"+":"")+change,cx,y+1);
        ctx.fillStyle=change>0?"#8affbc":"#ffcec6";
        ctx.fillText((change>0?"+":"")+change,cx,y);
        if(change<0&&shock){
          for(let j=0;j<13;j++) {
            const a=j*2.4,r=6+(1-shock)*(40+j%5*5);
            rect(cx+(i?-26:26)+Math.cos(a)*r,126+Math.sin(a)*r,2,2,j%2?"#ffdb81":"#fffbef");
          }
        }
      }
    }
    if(elapsed>=690) active=null;
  }
  function loop(now) {
    if (!document.hidden && (!calm || active)) draw(now);
    requestAnimationFrame(loop);
  }
  draw(performance.now()+40);
  requestAnimationFrame(loop);
  return {
    reset() { near=true; active=null; delta=null; health=[100,100]; last=-100; draw(performance.now()); },
    play(row, previous, nextNear) {
      near=nextNear;
      active={at:performance.now(),moves:[row.action,row.response]};
      health=[row.player_hp,row.rival_hp];
      delta=health.map((v,i)=>v-previous[i]);
    }
  };
};
