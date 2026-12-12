// Two original sparring androids. Joint targets are in local arena coordinates, feet at y=0.
globalThis.createFighters = function createFighters(g) {
  "use strict";
  const ink="#080b17", joint="#141b2b", shade="#29334a", steel="#596681", rim="#a5b5c9";
  const kits = [
    {dark:"#0e3d55",mid:"#08768e",base:"#17bcc8",light:"#60fff4",hot:"#d1fff9",shell:"#b9cddc",shine:"#edfaff",trim:"#29dee1"},
    {dark:"#561e2b",mid:"#a6382b",base:"#e75826",light:"#ff9e49",hot:"#fff3b1",shell:"#667188",shine:"#acb6c9",trim:"#ff6b32"}
  ];
  const rad=Math.PI/180;
  const limit=x=>Math.max(0,Math.min(1,x));
  function ramp(t,a,b) {const x=limit((t-a)/(b-a));return x*x*(3-2*x);}
  function poly(fill,p,edge=ink,lw=2.4) {
    g.beginPath();g.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);
    g.closePath();g.fillStyle=fill;g.fill();
    if(edge){g.strokeStyle=edge;g.lineWidth=lw;g.stroke();}
  }
  function line(fill,lw,...p) {
    g.strokeStyle=fill;g.lineWidth=lw;g.beginPath();g.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2)g.lineTo(p[i],p[i+1]);
    g.stroke();
  }
  function ring(x,y,r,fill,edge=ink,lw=2) {
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=fill;g.fill();
    if(edge){g.strokeStyle=edge;g.lineWidth=lw;g.stroke();}
  }
  function glow(x,y,r,color) {
    const grad=g.createRadialGradient(x,y,0,x,y,r);
    grad.addColorStop(0,color+"9a");grad.addColorStop(1,color+"00");
    g.fillStyle=grad;g.fillRect(x-r,y-r,r*2,r*2);
  }

  // Analytic two-bone IK. Preserve the contour of the elbow/knee at full extension.
  function bend(a,b,m,n,side) {
    const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.max(1,Math.hypot(dx,dy));
    const q=Math.min(d,m+n-.15);
    const t=(q*q+m*m-n*n)/(2*q);
    const h=side*Math.sqrt(Math.max(0,m*m-t*t));
    return [a[0]+(dx*t-dy*h)/d,a[1]+(dy*t+dx*h)/d];
  }
  function segment(a,b,width,c,gauntlet,lit) {
    const w=width,h=Math.hypot(b[0]-a[0],b[1]-a[1]);
    g.save();g.translate(...a);g.rotate(Math.atan2(b[1]-a[1],b[0]-a[0])-Math.PI/2);
    poly(joint,[-w*.74,-2,w*.86,-2,w*.84,h*.5,w*.55,h+3,-w*.57,h+3,-w*.77,h*.56]);
    const face=gauntlet?c.mid:lit?shade:joint;
    poly(face,[-w,.12*h,-w*.55,.02*h,w*.83,.1*h,w,.34*h,w*.57,h*.82,-w*.52,h*.87,-w*.96,.54*h]);
    poly(gauntlet?c.base:steel,[-w*.8,h*.2,-w*.48,h*.1,w*.65,h*.19,w*.21,h*.33,-w*.65,h*.41],null);
    poly(ink,[w*.32,h*.36,w*.89,h*.27,w*.52,h*.81,-w*.12,h*.84],null);
    line(gauntlet?c.light:rim,1.6,-w*.81,h*.27,-w*.53,h*.13,w*.34,h*.2);
    if(gauntlet) {
      poly(c.dark,[-w*.72,h*.5,w*.23,h*.39,w*.59,h*.68,0,h*.9,-w*.54,h*.82],ink,1.6);
      line(c.light,2,-w*.53,h*.55,w*.12,h*.5);
      line(c.light,1.5,-w*.43,h*.65,w*.17,h*.6);
    } else line(steel,1.8,-w*.63,h*.48,-w*.38,h*.7,w*.12,h*.8);
    g.restore();
  }
  function hinge(p,r,c) {
    ring(...p,r,shade,ink,3);
    ring(...p,r*.62,ink,steel,1.3);
    ring(...p,r*.31,c.mid,c.light,1.3);
  }

  function leg(hip,foot,c,angle,near) {
    const knee=bend(hip,foot,65,68,-1);
    segment(hip,knee,21,c,false,near);
    segment(knee,foot,17,c,true,near);
    hinge(knee,12,c);
    g.save();g.translate(...foot);g.rotate(angle*rad);
    poly(joint,[-14,-10,1,-15,13,-6,28,-1,32,9,27,12,-14,12,-17,5]);
    poly(near?c.shell:steel,[-14,-8,-4,-12,6,-7,11,1,-10,3],ink,1.6);
    poly(c.dark,[14,-4,26,0,29,6,10,5],ink,1.4);
    line(c.light,2,-12,7,2,7,7,5,24,7);
    line(rim,1.3,9,-4,14,0);
    g.restore();
  }

  function arm(shoulder,fist,c,near,angle,charged) {
    const elbow=bend(shoulder,fist,52,52,1);
    segment(shoulder,elbow,15,c,false,near);
    hinge(elbow,10,c);
    segment(elbow,fist,17.5,c,true,near);
    g.save();g.translate(...fist);g.rotate(angle*rad);
    poly(joint,[-11,-9,-2,-15,11,-14,18,-8,17,6,11,13,-5,12,-13,5]);
    poly(c.base,[-9,-9,-2,-14,11,-13,15,-8,11,1,-3,0,-9,-4],ink,1.6);
    line(c.hot,2,-3,-11,9,-10);
    for(let i=0;i<3;i++)line(c.dark,2,2+i*5,-8,1+i*5,-4);
    poly(shade,[-9,0,2,0,7,5,2,10,-6,8,-11,4],ink,1.5);
    if(charged)glow(3,-3,40,c.light);
    g.restore();
    g.save();g.translate(...shoulder);
    poly(near?c.shell:steel,[-23,-4,-16,-17,1,-21,16,-12,18,6,7,16,-11,13,-22,6]);
    poly(near?c.shine:rim,[-20,-5,-13,-15,1,-18,9,-12,-9,-10],null);
    poly(c.dark,[-21,0,-3,-9,13,-6,12,4,5,11,-11,9],ink,1.5);
    line(c.light,2.5,-15,1,-3,-4,7,-3);
    g.restore();
  }

  function head(c,side) {
    // Independent helmets and profiles, with a luminous inset for the visor.
    if(!side) {
      poly(c.shell,[-20,-8,-31,-30,-13,-19,1,-25,18,-19,27,-8,23,3,18,22,6,28,-8,21,-23,8]);
      poly(c.shine,[-17,-10,-10,-19,1,-22,14,-17,21,-10,3,-13,-5,-8],null);
      poly(c.mid,[-17,-12,-10,-24,-1,-31,3,-22,-1,-13,-11,-6]);
      poly(shade,[-22,-8,-32,-16,-25,0,-17,6,-9,8,-8,-2]);
    } else {
      poly(c.dark,[-16,-9,-32,-38,-12,-28,-4,-31,14,-22,26,-7,24,8,14,25,0,27,-20,11]);
      poly(shade,[-20,-4,-28,-25,-10,-19,-1,-23,16,-16,24,-4,11,12,-9,7]);
      poly(steel,[-16,-16,-25,-34,-4,-25,5,-17,16,-10,-4,-12],ink,1.3);
      poly(c.base,[-4,-11,-12,-34,-3,-27,9,-13,14,-5],ink,1.7);
      line(c.light,1.6,-7,-26,2,-16);
    }
    poly(ink,[-12,-6,9,-4,26,-8,24,6,16,11,0,7,-8,4]);
    poly(c.light,[-6,-3,8,0,23,-5,20,2,12,5,1,2],null);
    line(c.hot,2,5,1,12,2,20,-1);
    glow(15,1,13,c.base);
    poly(side?joint:steel,[-4,6,9,8,20,4,23,12,15,23,5,23,-3,16],ink,1.8);
    poly(side?c.mid:rim,[7,11,18,7,19,12,14,19,11,19],null);
    line(ink,1.5,12,12,20,10);
    line(ink,1.5,13,16,18,14);
    hinge([-13,3],8,c);
  }

  function torso(hip,lean,c,side,t,nod) {
    g.save();g.translate(...hip);g.rotate(lean*rad);
    const flap=Math.sin(t*5+side)*6;
    const tail=side?74:100;
    poly(c.dark,[-1,-92,-37,-85,-76,-93+flap,-tail-26,-75+flap,-78,-82+flap,-50,-70,-8,-73]);
    poly(c.mid,[-5,-91,-38,-87,-74,-99+flap,-tail-15,-94+flap,-tail-31,-103+flap,
      -tail-16,-82+flap,-74,-88+flap,-42,-77,-5,-77],ink,1.5);
    line(c.base,1.6,-20,-86,-39,-83,-76,-94+flap,-tail-15,-89+flap);
    poly(joint,[-21,0,-26,-38,-38,-65,-13,-88,17,-87,35,-75,37,-57,21,-32,20,3]);
    for(let i=0;i<3;i++) {
      const y=-41+i*12;
      poly(i===0?steel:shade,[-14,y,6,y+4,24,y-2,21,y+8,6,y+13,-11,y+9],ink,1.6);
      line(rim,1,-9,y+2,5,y+6,19,y+2);
    }
    poly(c.dark,[-26,-71,-7,-85,18,-83,37,-72,34,-48,11,-34,-16,-42,-25,-57]);
    poly(c.base,[-22,-69,-5,-80,20,-78,36,-68,18,-69,7,-55,-12,-62],null);
    poly(c.shell,[-17,-60,-9,-77,7,-71,14,-62,34,-70,31,-54,14,-42,0,-47],ink,1.8);
    poly(c.shine,[-6,-72,5,-68,13,-59,29,-65,15,-54,7,-57],null);
    poly(joint,[-8,-60,12,-51,29,-59,15,-44,4,-47],ink,1.3);
    line(c.light,2.5,0,-54,13,-48,22,-53);
    poly(ink,[-26,-8,-12,-13,21,-10,27,1,14,19,-7,18,-25,7]);
    poly(c.mid,[-25,-10,1,-5,24,-9,25,0,-6,4,-27,0]);
    poly(c.shell,[-6,-9,7,-9,12,-1,5,6,-7,4,-12,-2],ink,1.5);
    line(ink,2,-4,-3,5,-3);
    poly(c.dark,[-17,-2,-5,0,-16,34,-31,54+flap,-39,42,-24,20]);
    line(c.base,2,-16,8,-21,26,-33,45+flap);
    poly(c.mid,[-17,-90,-4,-98,15,-94,25,-87,15,-76,-5,-77,-24,-83]);
    line(c.light,1.7,-19,-86,1,-81,17,-84);
    g.translate(7,-109);g.rotate((-lean*.66+nod)*rad);
    head(c,side);
    g.restore();
  }

  function pose(f,op,side,t,frac) {
    const c=kits[side], a=f.action, age=f.elapsed+frac, dir=side?-1:1;
    const stride=a==="walk" ? Math.sin(age*.31)*23 : 0;
    const breath=Math.sin(t*3.5+side)*2.5;
    const wind=f.hitFrame ? ramp(age,0,f.hitFrame*.55)*(1-ramp(age,f.hitFrame*.60,f.hitFrame)) : 0;
    const power=f.hitFrame ? ramp(age,f.hitFrame*.55,f.hitFrame)*(1-ramp(age,f.hitFrame+3,f.duration-3)) : 0;
    const hit=a==="punch"||a==="counter" ? power:0;
    const kick=a==="kick"?power:0;
    const defend=a==="guard"?1:0;
    const recover=a==="heal"?1:0;
    const falling=f.hp===0 ? ramp(age,0,28):0;
    const hurt=a==="stun"||a==="recoil"||f.hp===0 ? 1-ramp(age,3,f.duration||30):0;
    const crouch=defend*11+wind*10+recover*22+hurt*8;
    const hip=[-6+18*hit+19*kick-13*wind-10*hurt, -114+crouch+breath+Math.abs(stride)*.21];
    const lean=9+17*hit-28*kick-16*wind-23*hurt+defend*5;
    const root=[hip[0]+66*Math.sin(rad*lean),hip[1]-66*Math.cos(rad*lean)];
    const back=[root[0]-13+hit*20,root[1]+3], front=[root[0]+20,root[1]-2];
    const distant=Math.min(a==="kick"?224:204,Math.abs(f.x-op.x));
    const frontHand=[root[0]+75-36*wind+defend*-6-21*recover-28*hurt,root[1]-16+8*wind-30*defend-4*recover+42*hurt];
    const backHand=[root[0]+35-62*wind-21*kick-19*recover-35*hurt,
                    root[1]-23+36*wind+51*kick-15*defend+1*recover+56*hurt];
    backHand[0]+=hit*(Math.min(distant-24,a==="counter"?168:153)-backHand[0]);
    backHand[1]+=hit*((a==="counter"?-205:-185)-backHand[1]);
    const shin=kick*(Math.min(distant-28,161)-65);
    const forwardFoot=[65+stride+shin-45*wind*(a==="kick"),-12-kick*148-64*wind*(a==="kick")-Math.max(0,-stride)*.5];
    const backFoot=[-67-stride+29*kick+13*hit,-12-Math.max(0,stride)*.5];
    g.save();g.translate(f.x,510);g.scale(dir,1);
    g.lineJoin="round";g.lineCap="round";
    g.fillStyle="#050819a6";g.beginPath();g.ellipse(-1,1,99,10,0,0,Math.PI*2);g.fill();
    if (falling) {
      // Fall around the pelvis. Fold the rear leg and keep the helmet inside the ring.
      const room=side?1200-f.x:f.x;
      const slip=Math.max(0,154-room);
      backFoot[0]+=56*falling;
      backFoot[1]-=19*falling;
      forwardFoot[0]-=61*falling;
      frontHand[0]-=64*falling;
      frontHand[1]+=66*falling;
      backHand[0]-=42*falling;
      backHand[1]+=63*falling;
      g.translate(hip[0]+slip*falling,hip[1]+(-32-hip[1])*falling);
      g.rotate(-falling*rad*89);g.translate(-hip[0],-hip[1]);
    }
    if(recover) {
      glow(0,-130,146,"#36ffa5");
      for(let i=0;i<12;i++) {
        const y=-((age*3+29*i)%202)-10, x=73*Math.sin(i*13+age*.045);
        line("#8affcc",2,x-4,y,x+4,y);line("#8affcc",2,x,y-4,x,y+4);
      }
    }
    if (power>.1) {
      const x=hit?backHand[0]:forwardFoot[0],y=hit?backHand[1]:forwardFoot[1];
      const light=a==="counter"?"#ffe397":c.light;
      glow(x,y,55,light);
      g.globalAlpha=.76*power;
      for(let n=0;n<3;n++) line(light,5-n,x-117+n*23,y+16*n+(kick?72:12),x-36,y+9*n-5,x,y);
      g.globalAlpha=1;
    }
    leg([hip[0]-9,hip[1]+4],backFoot,c,0,false);
    leg([hip[0]+9,hip[1]+4],forwardFoot,c,hip[1]<-50?kick*69:0,true);
    arm(front,frontHand,c,false,-43-28*defend,false);
    torso(hip,lean,c,side,t,-hurt*18+recover*16);
    arm(back,backHand,c,true,-47+hit*48+wind*49-25*defend,hit>.55||f.counterTicks);
    if (defend) {
      const light=f.counterTicks?"#ffd872":c.light;
      g.beginPath();g.moveTo(57,-247);g.quadraticCurveTo(139,-170,67,-90);
      g.quadraticCurveTo(113,-172,57,-247);g.fillStyle=light+"4f";g.fill();
      g.strokeStyle=light;g.lineWidth=3;g.stroke();
      line(light,2,64,-208,74,-191,74,-155,63,-132);
    }
    if (wind && side)glow(kick?45:backHand[0],kick?-80:backHand[1],34,"#ff8028");
    g.restore();
  }
  return pose;
};
