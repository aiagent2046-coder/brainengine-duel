// Moon pass. The painted layers are cached. Only the light, flames and cinders move.
globalThis.createStage = function createStage(ctx) {
  "use strict";
  const W = 1200, H = 600, TAU = Math.PI * 2;
  const backdrop = document.createElement("canvas");
  const scale = Math.max(1, Math.min(1.5, Math.round(ctx.canvas.width/2)/H));
  backdrop.width = W * scale;
  backdrop.height = H * scale;
  let g = backdrop.getContext("2d", {alpha:false});
  g.scale(scale, scale);
  let state = 651;
  const rand = () => (state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 4294967296;
  const r = (a,b) => a + (b-a) * rand();

  function path(points, fill, stroke, width = 1) {
    g.beginPath();
    g.moveTo(points[0], points[1]);
    for (let i=2; i<points.length; i+=2) g.lineTo(points[i], points[i+1]);
    if (fill) { g.closePath(); g.fillStyle=fill; g.fill(); }
    if (stroke) { g.strokeStyle=stroke; g.lineWidth=width; g.stroke(); }
  }
  function rect(x,y,w,h,c) {
    g.fillStyle=c;
    g.fillRect(x,y,w,h);
  }
  function oval(x,y,w,h,c) {
    g.beginPath();
    g.ellipse(x,y,w,h,0,0,TAU);
    g.fillStyle=c;
    g.fill();
  }
  function wash(x,y,w,h,c) {
    g.save();
    g.translate(x,y);
    g.scale(w,h);
    const a=g.createRadialGradient(0,0,0,0,0,1);
    a.addColorStop(0,c);
    a.addColorStop(1,c.slice(0,7)+"00");
    rect(-1,-1,2,2,a);
    g.restore();
  }
  function fade(y0,y1,...colors) {
    const a=g.createLinearGradient(0,y0,0,y1);
    colors.forEach((v,i)=>a.addColorStop(i/(colors.length-1), v));
    return a;
  }

  // Fractal noise for the moon, ribbons of cloud and mineral grain.
  const noise = Float32Array.from({length:65536},rand);
  const at = (x,y) => noise[(y&255)*256+(x&255)];
  const blend = (a,b,t) => a+(b-a)*t*t*(3-2*t);
  function field(x,y) {
    const i=Math.floor(x), j=Math.floor(y);
    return blend(blend(at(i,j),at(i+1,j),x-i),blend(at(i,j+1),at(i+1,j+1),x-i),y-j);
  }
  const fbm = (x,y) => .54*field(x,y)+.26*field(x*2.1,y*2.1)+.13*field(x*4.4,y*4.4)+.07*field(x*9,y*9);

  function sky() {
    rect(0,0,W,H,fade(0,420,"#080e23","#172848","#335273","#7398b0","#99bcc8"));
    wash(600,230,561,322,"#8cd9ff8c");
    for (let i=0; i<380; i++) {
      const x=r(0,W), y=r(25,220);
      oval(x,y,r(.3,1),r(.3,1),i%3?"#d9eaff7a":"#fffbeaaf");
      if (i%32===0) wash(x,y,6,6,"#c6f4ff9a");
    }
    const mx=600, my=191, radius=81;
    wash(mx,my,233,233,"#78d4ffd0");
    wash(mx,my,141,141,"#d3fbffbf");
    oval(mx,my,radius+1,radius+1,"#f7ffff");
    g.save();
    g.clip();
    rect(510,100,180,182,fade(100,278,"#c5eaff","#f4fffe","#ceecf6"));
    const texture=document.createElement("canvas");
    texture.width=800;
    texture.height=168;
    const brush=texture.getContext("2d");
    const moon=brush.createImageData(170,168);
    for (let x=515; x<685; x++) {
      for (let y=107; y<275; y++) {
        const shade=fbm(x/22,y/21)+.26*fbm(x/5,y/6)+rand()*.09;
        const p=4*((y-107)*170+x-515);
        moon.data[p]=101;
        moon.data[p+1]=157;
        moon.data[p+2]=195;
        moon.data[p+3]=(shade-.54)*200;
      }
    }
    brush.putImageData(moon,0,0);
    g.drawImage(texture,0,0,170,168,515,107,170,168);
    g.restore();
    // Winding wisps at distinct altitudes, with a blue rim nearest the moon.
    const pixels=brush.createImageData(800,140);
    for (let j=0; j<pixels.height; j++) {
      const y=j*1.5;
      for (let i=0; i<pixels.width; i++) {
        const x=i*1.5;
        const flow=y-20*field(x/235,33+y/70)-12*field(x/95,55+y/58);
        const n=fbm(x/131,flow/22)+.22*fbm(x/43,flow/3.4);
        const opacity=(n-.62)*4*Math.min(1,y/30,(210-y)/28);
        if (opacity<=0) continue;
        const light=Math.max(0,1-Math.abs(x-600)/560);
        const level=35+57*light+32*y/210+50*Math.max(0,1-opacity*1.9)*light;
        const p=(j*pixels.width+i)*4;
        pixels.data[p]=level;
        pixels.data[p+1]=level+22+15*light;
        pixels.data[p+2]=level+50+18*light;
        pixels.data[p+3]=Math.min(208,220*opacity);
      }
    }
    brush.putImageData(pixels,0,0);
    g.drawImage(texture,0,0,800,140,0,70,W,210);
    for (let i=0; i<6; i++) {
      const x=527+i*6+r(-1,1), y=180-i*3+r(-3,4), s=r(2.5,5);
      path([x-s,y-2,x-1,y-1,x,y,x+s*.52,y-2.2,x+s,y-2.5,x,y+1.5],"#263c53");
    }
  }

  function pine(x,y,h,c) {
    g.save();
    g.translate(x,y);
    g.rotate(r(-.1,.1));
    path([-h*.026,0,0,-h,h*.025,0],c);
    g.beginPath();
    for (let i=1; i<=12; i++) {
      const b=h*(.062*i-1), w=h*(i+3)*.014;
      for (const sign of [-1,1]) {
        const l=sign*w*r(.45,1.1);
        g.moveTo(0,b-h*.095);
        g.lineTo(l*.43,b);
        g.lineTo(l,b+h*.044);
        g.lineTo(l*.56,b+h*.035);
        g.lineTo(l*.74,b+h*.067);
        g.lineTo(0,b+h*.024);
        g.closePath();
      }
    }
    g.fillStyle=c;
    g.fill();
    g.restore();
  }

  // Irregular ridges, shaded facets and a few pale seams facing the moon.
  function ridge(points, floor, top, low, lit, scale, trees=0) {
    let line=[];
    function split(x,y,u,v) {
      if (u-x<4) { line.push(x,y); return; }
      const m=r(.39,.61);
      const h=y+(v-y)*m + r(-1,1)*Math.pow(u-x,.76)*scale;
      const z=x+(u-x)*m;
      split(x,y,z,h);
      split(z,h,u,v);
    }
    for (let i=0; i<points.length-2; i+=2) split(...points.slice(i,i+4));
    line.push(...points.slice(-2));
    path([...line,W,floor,0,floor],fade(Math.min(...points.filter((_,i)=>i%2)),floor,top,low));
    g.save();
    g.clip();
    for (let i=2; i<line.length-2; i+=2) {
      const [x,y]=line.slice(i,i+2), d=x<600?1:-1;
      if ((y-line[i-1])*d<0 || rand()<.5) continue;
      const len=r(8,84)*scale, w=d*r(.04,.46)*len;
      g.globalAlpha=r(.08,.37);
      path([x,y-1,x+w*.8,y+len*.37,x+w,y+len*.81,x+w*.57,y+len*.62,x+w*.91,y+len*1.32,x-.3*w,y+len*.44],lit);
    }
    g.restore();
    if (trees) for (let i=0; i<line.length-2; i+=2) {
      if (rand()<.28) pine(line[i],line[i+1]+2,r(.13,1)*trees,top);
    }
  }

  function pagoda(x,y,s,far=false) {
    const ink=far?"#304965":"#16253d", dark=far?"#243c58":"#0b152b";
    const edge=far?"#769ab4":"#496783";
    g.save();
    g.translate(x,y);
    g.scale(s,s);
    path([-15,0,-4,-149,0,-196,4,-149,15,0],dark);
    for (let i=0; i<4; i++) oval(0,-178+5*i,2+i*.6,1.9,dark);
    for (let i=0; i<4; i++) {
      const w=41-i*5, h=-40*i;
      rect(-w,h-42,w*2,45,ink);
      rect(-w,h-37,w*2,18,dark);
      const light=fade(h-21,h-7,"#b35728","#ffdf8b","#df7732");
      for (let j=-4; j<=4; j++) {
        const a=j*w/5;
        rect(a-w*.089,h-20,w*.17,12,dark);
        if (rand()>.20) {
          rect(a-w*.067,h-19,w*.13,10,light);
          rect(a-w*.089,h-15,w*.17,1,ink);
          wash(a,h-14,10,13,"#ff892b52");
        }
      }
      rect(-w*1.15,h-7,w*2.3,2,edge);
      for (const side of [-1,1]) {
        g.save();
        g.scale(side,1);
        const roof=w*1.76;
        const peak=i===3?-53:-45;
        const a=h-27;
        // Each eave slopes in a shallow arc, breaking upwards at its ridge end.
        g.beginPath();
        g.moveTo(-1,a+peak);
        g.bezierCurveTo(w*.4,a-28,w,a-4,roof-3,a-14);
        g.lineTo(roof+2,a-20);
        g.quadraticCurveTo(roof-3,a-7,w,a-1);
        g.lineTo(-1,a+1);
        g.fillStyle=dark;g.fill();
        g.strokeStyle=edge;g.lineWidth=1.3;
        g.beginPath();
        g.moveTo(0,a+peak);
        g.bezierCurveTo(w*.4,a-28,w,a-4,roof-3,a-14);
        g.stroke();
        path([w,a-1,w*1.27,a,w*1.04,a+3,w*.92,a+8,w*.78,a-1],dark);
        rect(roof-9,a-8,1,10,dark);
        oval(roof-8,a+4,2.5,4,"#ffac4d");
        wash(roof-9,a+5,11,12,"#ff723590");
        g.restore();
      }
    }
    g.restore();
  }

  function landscape() {
    ridge([0,166,175,171,211,199,276,164,350,217,405,154,442,208,472,188,551,258,
      607,289,682,232,738,245,805,168,889,221,930,196,1101,179,1200,215],
      338,"#345577","#8dafc1","#e7f8ff",.91);
    wash(598,315,488,120,"#caeaf9b0");
    pagoda(720,318,.53,true);
    pagoda(786,321,.29,true);
    ridge([0,180,159,200,254,221,318,183,372,230,418,256,460,238,516,273,592,318,
      643,343,684,318,713,303,755,314,800,295,859,241,949,171,1051,232,1200,202],
      404,"#263a5a","#789ab5","#a6c9d3",.63,10);
    rect(0,271,W,131,fade(271,402,"#8fb4d000","#aacbe492","#7194b485"));
    pagoda(515,338,.32,true);
    pagoda(250,307,.59);
    pagoda(174,316,1);
    pagoda(987,320,.55);
    pagoda(1052,307,.80);
    ridge([0,240,94,284,124,322,177,294,265,303,299,281,317,303,384,340,481,356,
      517,334,562,357,626,393,662,354,720,363,778,352,906,286,953,301,987,310,
      1058,294,1110,270,1156,296,1200,195],451,"#121d34","#577796","#5483a7",1,24);
    wash(600,403,489,109,"#8ab3d4bf");
    for(let i=0;i<50;i++) {
      wash(r(200,1000),r(345,426),r(44,201),r(4,18),"#a8cee023");
    }
    ridge([0,226,36,214,78,293,135,304,190,333,236,388,335,417,454,466,703,485,856,453,
      972,404,1013,375,1089,339,1138,263,1200,252],456,"#091226","#182b45","#355072",.94,38);
    for (const side of [-1,1]) {
      g.save();
      g.translate(side===1?0:W,0);
      g.scale(side,1);
      pine(41,312,176,"#091225");
      pine(74,313,100,"#091225");
      pine(151,341,73,"#0e192e");
      // Wind-blown pine boughs frame the distant temples.
      for(let b=0; b<3; b++) {
        const y=94+b*34, span=(3-b)*48+(side<0?52:0);
        path([0,y+23,span*.41,y,span*.63,y-1,span*.77,y-11,span,y-6,
          span*.78,y-7,span*.6,y+6,span*.33,y+12,0,y+43],"#081125");
        for(let i=0;i<40;i++) {
          const x=r(0,span), z=y+10-22*x/span+r(-8,5);
          const w=r(2,19);
          path([x-w,z+5,x-w*.6,z-2,x-w*.36,z-3,x,z-r(4,14),x+1,z-6,x+w*.8,z-9,
            x+w*.6,z-4,x+w*1.4,z,x+w*.6,z+2,x+w*.7,z+5],"#081225");
        }
      }
      g.restore();
    }
  }

  function rail() {
    // Two broken sets of railings, low enough to leave the valley unobstructed.
    for(let i=0; i<12; i++) {
      const x=48+i*100;
      if (i!==11) {
        g.beginPath();
        g.moveTo(x,399);
        g.quadraticCurveTo(x+50,431,x+100,399);
        g.strokeStyle="#17243bdd";g.lineWidth=3;g.stroke();
      }
      path([x-10,447,x-7,397,x+7,397,x+10,447],"#172339");
      rect(x-10,390,20,8,"#17243b");
      rect(x-7,387,14,3,"#344962");
      rect(x-10,390,20,1,"#698299");
      rect(x-6,403,12,2,"#35465f");
      rect(x-6,407,12,18,"#0f1e32");
      rect(x-6,407,1,19,"#394866");
      rect(x-13,431,26,13,"#18243b");
      rect(x-13,431,26,2,"#435774");
    }
  }

  function paving() {
    rect(0,440,W,160,fade(440,593,"#15223a","#425268","#26334b","#181e34","#0a1123"));
    rect(0,439,W,3,"#111a2b");
    rect(0,442,W,1.4,"#62748b");
    rect(0,446,W,4,"#0a1426");
    rect(0,451,W,1,"#576780");
    wash(600,463,406,121,"#9ad6ef61");
    const edge=(i,y)=>600+(i-.5)*(y-369)*1.07;
    const lines=[452,468,495,540,613];
    const grout="#0d1325";
    for(let i=1;i<lines.length;i++) {
      const y=lines[i-1], z=lines[i], shift=i%2*.5;
      for(let j=-8;j<10;j++) {
        const a=edge(j+shift,y), b=edge(j+shift+1,y),
          c=edge(j+shift+1,z), d=edge(j+shift,z);
        path([a+2,y,b-3,y,b,y+2,c-2,z-2,c-6,z,d+4,z,d,z-3,a,y+2],
          i%2?"#0b183421":"#8fafd010",grout,1+i*.4);
        path([a+4,y+2,b-5,y+2,b-2,y+4,c-3,z-3],null,"#b2c8d25c",1);
        path([a,y+1,a+4,y+5,d+7,z-2,d,z-4],"#10193377");
        if (rand()<.64) {
          const x=r(a+10,b-10), w=r(9,23);
          path([x,y,x+w*.58,y+6,x+w,y+7,x+w*.7,y+11,x+w,y+16,x+w*.44,y+10,
            x+w*.7,y+8,x+w*.3,y+8,x-3,y],"#10172c96");
        }
      }
    }
    // Flattened compass rose inlaid into the center of the ring.
    g.save();
    g.translate(600,502);
    g.scale(1,.195);
    for(const rad of [248,224,215,132]) {
      g.beginPath();
      g.arc(0,0,rad,0,TAU);
      g.lineWidth=rad===224?7:3;
      g.strokeStyle=rad===224?"#e6ba757a":"#e5ce9f69";
      g.stroke();
    }
    for(let i=0;i<24;i++) {
      g.rotate(TAU/24);
      path([-21,141,0,i%3?164:208,21,141,0,152],"#d8ba8c70");
      path([-9,237,0,243,9,237,0,231],"#e7ca8b9c");
    }
    for(let i=0;i<8;i++) {
      g.rotate(TAU/8);
      path([0,118,-18,43,-74,74,0,0,22,52],"#cfb68b66");
    }
    g.restore();
    for(let i=0;i<2250;i++) {
      const x=r(0,W), y=r(452,600), w=r(.5,16);
      path([x,y,x+w,y+.2,x+w*.33,y+r(.2,2)],i%3?"#0b152530":"#c6dbea36");
    }
    rect(0,500,W,100,fade(500,600,"#05091800","#060c1bcd"));
    const shade=g.createLinearGradient(0,0,W,0);
    for (const [a,b] of [[0,"#04091596"],[.33,"#09102400"],[.67,"#09102400"],[1,"#04091596"]]) shade.addColorStop(a,b);
    rect(0,0,W,H,shade);
  }

  const braziers=[103,1097];
  function iron(x) {
    g.save();
    g.translate(x,365);
    const steel="#070c19", copper="#965437", rim="#ed944a";
    wash(0,-33,157,146,"#ff5c1447");
    oval(0,94,68,8,"#070d20ca");
    path([-42,95,-40,86,-30,82,-30,76,-18,72,-13,32,13,32,18,72,30,76,30,82,40,86,42,95],steel);
    rect(-40,86,80,2,copper);
    rect(-29,75,58,2,"#653d31");
    rect(-21,71,42,2,"#482c27");
    rect(-16,41,32,3,copper);
    for(const side of [-1,1]) {
      g.save();g.scale(side,1);
      path([13,45,9,48,12,67,16,72],"#412b2b");
      path([0,31,22,37,40,27,52,9,58,-1,64,-25,54,-20,55,-11,42,0,0,0],steel);
      path([23,28,44,14,53,-4,39,10,24,14,14,23],copper);
      path([5,12,16,14,11,22],rim);
      path([54,-20,63,-24,58,-7,58,-18],rim);
      path([17,46,16,65,19,72,30,76,22,69],steel);
      g.restore();
    }
    rect(-55,-2,110,10,steel);
    rect(-55,-2,110,3,rim);
    rect(-49,5,98,2,copper);
    path([0,15,-7,24,0,39,7,24],copper);
    path([0,18,-4,24,0,32,4,24],rim);
    wash(0,-12,88,70,"#ff642f77");
    g.restore();
  }

  const sparks=Array.from({length:35},()=>[rand(),r(.23,.58),r(-35,35),r(40,133),r(1,3)]);
  function fire(x,t) {
    const breeze=2*Math.sin(t*3.2);
    g.save();
    g.translate(x,365);
    const flare=1+.06*Math.sin(t*9)+.04*Math.sin(t*17);
    g.globalCompositeOperation="lighter";
    wash(0,104,176,27,"#ef571c36");
    wash(0,-36,104*flare,106*flare,"#ee450e4b");
    wash(0,-18,71*flare,65*flare,"#fa450e81");
    g.globalCompositeOperation="source-over";
    for (let layer=0;layer<3;layer++) {
      const colors=["#f45914","#ffb523","#fffacf"];
      for(let k=-4;k<=4;k++) {
        const a=t*10+k*2.1+layer*.7;
        const p=k*9+Math.sin(a*1.4)*1.8;
        const w=12-layer*2;
        const h=(59-7*Math.abs(k))*(1+.28*Math.sin(a*.7)+.22*Math.sin(a*.35))*(1-layer*.27);
        const lean=Math.cos(a*.41)*7+breeze;
        g.beginPath();
        g.moveTo(p-w,-1);
        g.bezierCurveTo(p-w*1.7,-h*.44,p+lean*1.6,-h*.51,p+lean-6,-h);
        g.bezierCurveTo(p+lean+9,-h*.68,p+lean-2,-h*.45,p+w,-h*.28);
        g.quadraticCurveTo(p+w*1.15,-h*.14,p+w*.74,-1);
        g.fillStyle=colors[layer];g.fill();
      }
    }
    for(const [offset,speed,base,height,size] of sparks) {
      const progress=(offset+t*speed)%1;
      const x=base+Math.sin(offset*35+progress*8)*10+progress*18;
      const y=-13-progress*height;
      g.globalAlpha=1-progress;
      path([x,y,x-1,y-size,x+size*.47,y-size*1.9,x+1,y-1],size>1.8?"#ffac43":"#ff6c17");
    }
    g.restore();
  }

  sky();
  landscape();
  rail();
  paving();
  braziers.forEach(iron);

  g=ctx;
  return function drawStage(t) {
    g.drawImage(backdrop,0,0,W,H);
    fire(braziers[0],t);
    fire(braziers[1],t+1.87);
  };
};
