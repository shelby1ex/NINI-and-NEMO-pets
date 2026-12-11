/* Nemo & Nini — character renderer, extracted from the original prototype.
   Canvas only: no DOM, no app shell. One class draws either companion
   (Nemo the white puppy, Nini the pink one with her butterfly) with its
   walk cycle, eyes, emotes and particle system. */

const NOW=()=>performance.now();
function isTyping(e){ const t=e.target; return !!t&&(t.tagName==='INPUT'||t.tagName==='TEXTAREA'||t.isContentEditable) }
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)), lerp=(a,b,t)=>a+(b-a)*t;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const E={out:t=>1-Math.pow(1-t,3),in:t=>t*t,inOut:t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2,back:t=>{const c1=1.7,c3=c1+1;return 1+c3*Math.pow(t-1,3)+c1*Math.pow(t-1,2)},lin:t=>t};
const hexRgb=h=>{h=h.replace('#','');return[parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]};
const rgba=(c,a)=>`rgba(${c[0]|0},${c[1]|0},${c[2]|0},${a})`;
const mix=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t),lerp(a[2],b[2],t)];

/* ---------------- SON ---------------- */
const Snd={ctx:null,on:false,vol:.7,
  init(){ if(this.ctx)return; const C=window.AudioContext||window.webkitAudioContext; if(!C)return; const c=this.ctx=new C();
    this.master=c.createGain(); this.master.gain.value=this.vol; const comp=c.createDynamicsCompressor(); comp.threshold.value=-18;
    this.master.connect(comp); comp.connect(c.destination);
    const len=Math.floor(c.sampleRate*1.3), ir=c.createBuffer(2,len,c.sampleRate);
    for(let ch=0;ch<2;ch++){const d=ir.getChannelData(ch); for(let i=0;i<len;i++) d[i]=(Math.random()*2-1)*Math.pow(1-i/len,3.4);}
    const rev=c.createConvolver(); rev.buffer=ir; const wet=c.createGain(); wet.gain.value=.2; rev.connect(wet); wet.connect(this.master);
    this.bus=c.createGain(); this.bus.connect(this.master); this.bus.connect(rev);
    const nb=c.createBuffer(1,c.sampleRate,c.sampleRate), nd=nb.getChannelData(0); for(let i=0;i<nd.length;i++) nd[i]=Math.random()*2-1; this.nb=nb;
  },
  setVol(v){this.vol=v; if(this.master) this.master.gain.value=v},
  tone({f=440,to=0,d=.2,type='sine',g=.1,a=.006,delay=0,vib=0,vibf=6,h=0}){ const c=this.ctx,t=c.currentTime+delay;
    const o=c.createOscillator(); o.type=type; o.frequency.setValueAtTime(f,t); if(to) o.frequency.exponentialRampToValueAtTime(to,t+d*.9);
    const gn=c.createGain(); gn.gain.setValueAtTime(.0001,t); gn.gain.exponentialRampToValueAtTime(g,t+a); gn.gain.exponentialRampToValueAtTime(.0001,t+d);
    if(vib){const l=c.createOscillator(),lg=c.createGain(); l.frequency.value=vibf; lg.gain.value=vib; l.connect(lg); lg.connect(o.frequency); l.start(t); l.stop(t+d+.05);}
    o.connect(gn); gn.connect(this.bus); o.start(t); o.stop(t+d+.05);
    if(h){const o2=c.createOscillator(); o2.frequency.setValueAtTime(f*h,t); const g2=c.createGain(); g2.gain.setValueAtTime(.0001,t); g2.gain.exponentialRampToValueAtTime(g*.3,t+a); g2.gain.exponentialRampToValueAtTime(.0001,t+d*.35); o2.connect(g2); g2.connect(this.bus); o2.start(t); o2.stop(t+d);}
  },
  noise({d=.2,g=.04,f=1500,to=0,q=.9,type='bandpass',delay=0}){ const c=this.ctx,t=c.currentTime+delay;
    const s=c.createBufferSource(); s.buffer=this.nb; const fl=c.createBiquadFilter(); fl.type=type; fl.Q.value=q; fl.frequency.setValueAtTime(f,t); if(to) fl.frequency.exponentialRampToValueAtTime(to,t+d);
    const gn=c.createGain(); gn.gain.setValueAtTime(.0001,t); gn.gain.exponentialRampToValueAtTime(g,t+d*.35); gn.gain.exponentialRampToValueAtTime(.0001,t+d);
    s.connect(fl); fl.connect(gn); gn.connect(this.bus); s.start(t); s.stop(t+d+.05);
  },
  play(n){ if(!this.on)return; this.init(); if(!this.ctx)return; if(this.ctx.state==='suspended') this.ctx.resume(); const f=this.lib[n]; if(f) try{f.call(this)}catch(e){} },
  lib:{
    peek(){this.tone({f:1320,d:.09,g:.04});this.tone({f:1760,d:.12,g:.035,delay:.07})},
    open(){this.tone({f:300,to:560,d:.24,g:.06});this.noise({d:.28,g:.018,f:900,to:3200})},
    close(){this.tone({f:540,to:300,d:.2,g:.05});this.noise({d:.2,g:.014,f:2600,to:800})},
    hover(){this.tone({f:2100,d:.05,g:.014})},
    blip(){this.tone({f:1480,d:.07,g:.035})},
    slap(){this.tone({f:280,to:110,d:.18,type:'triangle',g:.16});this.noise({d:.06,g:.06,f:900,q:.6})},
    annoyed(){this.tone({f:240,to:185,d:.2,type:'triangle',g:.07,delay:.06})},
    sick(){this.tone({f:520,to:170,d:.36,type:'triangle',g:.055,vib:22,vibf:11})},
    dizzy(){this.tone({f:640,to:380,d:1,g:.06,vib:45,vibf:9});this.tone({f:960,to:560,d:1,g:.025,vib:70,vibf:7,delay:.06})},
    greet(){[523.25,659.25,783.99].forEach((f,i)=>this.tone({f,d:.32,g:.06,delay:i*.085,h:4}))},
    work(){this.tone({f:880,d:.14,g:.028});this.tone({f:1174.7,d:.18,g:.022,delay:.07})},
    finish(){this.tone({f:783.99,d:.6,g:.08,h:4});this.tone({f:1046.5,d:.9,g:.08,h:4,delay:.11});this.tone({f:1318.5,d:1.1,g:.045,h:3,delay:.22})},
    error(){this.tone({f:392,d:.35,type:'triangle',g:.09});this.tone({f:311.1,d:.55,type:'triangle',g:.09,delay:.16})},
    approval(){this.tone({f:987.8,d:.35,g:.07,h:2.76});this.tone({f:987.8,d:.5,g:.07,h:2.76,delay:.18})},
    question(){this.tone({f:659.3,d:.24,g:.06,h:3});this.tone({f:880,d:.4,g:.06,h:3,delay:.12})},
    approve(){this.tone({f:660,d:.18,g:.05});this.tone({f:990,d:.3,g:.05,delay:.08,h:3})},
    gulp(){this.tone({f:340,to:120,d:.16,g:.11});this.tone({f:210,to:80,d:.22,g:.09,delay:.1})},
    tick(){this.tone({f:2400,d:.03,g:.012})},
    send(){this.noise({d:.38,g:.04,f:700,to:4200});this.tone({f:600,to:1250,d:.26,g:.035})},
    love(){this.tone({f:1046.5,d:.32,g:.045,vib:14,vibf:8});this.tone({f:1318.5,d:.5,g:.045,vib:14,vibf:8,delay:.14})},
    pop(){this.tone({f:480,to:1150,d:.11,g:.07})},
    proud(){[784,988,1175,1568].forEach((f,i)=>this.tone({f,d:.4,g:.045,delay:i*.06,h:4}))},
    wink(){this.tone({f:1400,to:1900,d:.09,g:.035})},
    yawn(){this.tone({f:430,to:250,d:.8,g:.045,vib:9,vibf:4})},
    attach(){[1568,1976,2349,2637,3136].forEach((f,i)=>this.tone({f,d:.7,g:.022,delay:i*.05}));this.noise({d:.7,g:.02,f:3000,to:6000})},
    think(){this.tone({f:520,d:.2,g:.03});this.tone({f:620,d:.25,g:.03,delay:.12})},
    search(){this.tone({f:740,d:.12,g:.025});this.tone({f:990,d:.12,g:.025,delay:.1});this.tone({f:1245,d:.2,g:.025,delay:.2})},
    rate(){this.tone({f:500,to:420,d:.3,g:.04});this.tone({f:420,to:350,d:.4,g:.04,delay:.18})},
    sleep(){this.tone({f:330,to:290,d:.5,g:.03})}
  }
};

/* ---------------- PERSONNAGE ---------------- */
const PISTES={
  nemo:{name:'Nemo',desc:"A tiny all-soft white puppy: snow-white fur, big shiny round eyes, baby body. The only one who leaves the island and walks on your desk.",shape:'soft',legs:true,fluff:.95,sparkle:1,eye:{w:.3,h:.31,sp:.35,p:-.1},base:['#FFFFFF','#D9E0EA'],ink:'#2B303A'},
  nini:{name:'Nini',desc:"The little pink companion: a simple round body like Nemo, big sparkly eyes and a yellow butterfly on her head. She lives in the island and walks out when you drag her.",shape:'soft',legs:true,fluff:.8,sparkle:1,lash:1,butterfly:1,eye:{w:.34,h:.4,sp:.34,p:-.1},base:['#FFF4F8','#FFD0E2'],ink:'#4A2A3C'}
};
const STATES={
  idle:{label:'Idle',col:'#E6E9EE',tint:0,eye:'pill',badge:null,glow:'rgba(255,255,255,.35)',go:.25},
  working:{label:'Working',col:'#3B9EFF',tint:.72,eye:'pill',badge:['dots','#3B9EFF'],glow:'#3B9EFF',go:.55,snd:'work'},
  finished:{label:'Done',col:'#34D399',tint:.35,eye:'happy',badge:['dot','#34D399'],glow:'#34D399',go:.5,snd:'finish'},
  error:{label:'Error',col:'#F4505E',tint:.78,eye:'flat',badge:['dot','#F4505E'],glow:'#F4505E',go:.55,snd:'error'},
  dizzy:{label:'Dizzy',col:'#F472B6',tint:.7,eye:'spiral',badge:null,glow:'#F472B6',go:.55,snd:'dizzy'},
  thinking:{label:'Thinking',col:'#8B5CF6',tint:.72,eye:'pill',badge:['dots','#8B5CF6'],glow:'#8B5CF6',go:.5,look:[.55,.55],snd:'think',nu:1},
  searching:{label:'Searching',col:'#6366F1',tint:.72,eye:'pill',badge:['dots','#6366F1'],glow:'#6366F1',go:.55,scan:1,snd:'search',nu:1},
  approval:{label:'Needs your go-ahead',col:'#F5A524',tint:.78,eye:'wide',badge:['bang','#F5A524'],glow:'#F5A524',go:.6,bounce:1,snd:'approval',nu:1},
  question:{label:'Asks a question',col:'#22D3EE',tint:.75,eye:'pill',badge:['q','#22D3EE'],glow:'#22D3EE',go:.55,tilt:.17,snd:'question',nu:1},
  ratelimit:{label:'Rate limited',col:'#FB923C',tint:.72,eye:'tired',badge:['dot','#FB923C'],glow:'#FB923C',go:.45,sweat:1,snd:'rate',nu:1},
  sleeping:{label:'Asleep',col:'#94A3B8',tint:.32,eye:'closed',badge:null,glow:'#94A3B8',go:.2,breathe:1,zz:1,snd:'sleep',nu:1}
};
const EMOTES={love:{label:'Love',eye:'heart',snd:'love',c:'#FF4D6D'},surprised:{label:'Surprised',eye:'dot',snd:'pop',c:'#FFFFFF'},proud:{label:'Proud',eye:'star',snd:'proud',c:'#F7B32B'},wink:{label:"Wink",eye:'wink',snd:'wink',c:'#A78BFA'},yawn:{label:'Yawn',eye:'tired',snd:'yawn',c:'#94A3B8'},
  happy:{label:'Happy',eye:'happy',snd:'love',c:'#34D399'},
  annoyed:{label:'Annoyed',eye:'line',snd:'annoyed',c:'#A855F7'}};
/* Le vocabulaire des yeux pendant la parole — repris des emotes du prototype,
   penché vers le sourire, avec des accents (clin d'œil, étoile, cœur rare). */
const TALK_EYES=['happy','wide','happy','wink','happy','dot','happy','star','happy','wide','happy','heart'];

function rr(x,X,Y,W,H,R){R=Math.max(0,Math.min(R,W/2,H/2));x.beginPath();x.moveTo(X+R,Y);x.arcTo(X+W,Y,X+W,Y+H,R);x.arcTo(X+W,Y+H,X,Y+H,R);x.arcTo(X,Y+H,X,Y,R);x.arcTo(X,Y,X+W,Y,R);x.closePath()}
function heart(x,s){x.beginPath();x.moveTo(0,s*.38);x.bezierCurveTo(-s*1.05,-s*.15,-s*.5,-s*.95,0,-s*.38);x.bezierCurveTo(s*.5,-s*.95,s*1.05,-s*.15,0,s*.38);x.closePath()}
function star(x,ro,ri){x.beginPath();for(let i=0;i<10;i++){const r=i%2?ri:ro,a=-Math.PI/2+i*Math.PI/5;x.lineTo(Math.cos(a)*r,Math.sin(a)*r)}x.closePath()}

class Bot{
  constructor(canvas,{mini=false,bodyColor=null,size=null,piste=null,ah=1,noBf=false}={}){
    this.piste=piste;   // la piste que CE canevas dessine (carte du choix, compagnon)
    this.noBf=noBf;     // parked mini: skip the butterfly's rapid flight, elle pompait le frame
    this.c=canvas; this.x=canvas.getContext('2d'); this.mini=mini; this.bodyColor=bodyColor?hexRgb(bodyColor):null;
    this.style=null; this.eyeInk=null; this.eyeBase='pill'; this.sparkle=null;
    this.s={yaw:0,pitch:0,roll:0,tilt:0,open:1,sx:1,sy:1,oy:0,ox:0,tint:0,morph:0,hands:0,blush:0,es:1,badgeS:0,legs:0,gait:0,walk:0,face:1,point:0,sit:0,cry:0,hold:0,lean:0,stretch:0,asleep:0,shiver:0};
    this.tg={...this.s}; this.tw=[]; this.lock={};
    this.col=[230,233,238]; this.colT=[230,233,238];
    this.state='idle'; this.cfg=STATES.idle; this.eyeOv=null; this.ovUntil=0; this.badge=null; this.badgeCol='#fff'; this._bk='none'; this._bt=0;
    this.parts=[]; this.nextBlink=NOW()+1500+Math.random()*2000; this.look={x:0,y:0}; this.t0=NOW()-Math.random()*5000; this.waveUntil=0; this.lastAmb=0; this.last=NOW(); this.legLen=1; this.talkUntil=0; this.talkNext=0; this.talkIdx=0;
    /* Le papillon de Nini vit ici : posé sur la tête, il vole un peu, il redescend.
       `next` est l'instant de la prochaine étape — sans lui il décide à chaque frame
       et reste planté en l'air. */
    this.bf={mode:'perch',x:0,y:-1.5,t0:NOW(),next:NOW()+2600};
    /* `ah` : la boîte est plus haute que large. Sans ça, tout ce qui vit AU-DESSUS du
       personnage — le papillon, les cœurs, le duvet — n'a nulle part où aller et
       est rogné au bord du canevas. */
    const dpr=Math.min(2,window.devicePixelRatio||1); const px=size||(mini?76:230);
    canvas.width=px*dpr; canvas.height=px*dpr*(ah||1);
  }
  /* La piste que ce canevas dessine. `main` suit l'île (piste courante) ; les cartes
     du choix et le compagnon de bureau sont figés sur la leur. */
  get P(){ return PISTES[this.piste||'nemo'] }
  /* A look from the wardrobe: fur colour, base eye style, ink, and the outfit.
     Everything is optional; a null fur keeps the pet's own gradient. */
  setLook(st={}){
    this.style=st||{};
    this.bodyColor=st.fur?hexRgb(st.fur):null;
    this.eyeInk=st.eyeInk?hexRgb(st.eyeInk):null;
    const eyes=st.eyes||'natural';
    this.eyeBase=({natural:'pill',sparkle:'pill',big:'wide',sleepy:'tired',happy:'happy',dot:'dot'})[eyes]||'pill';
    this.sparkle=eyes==='sparkle'?1:(eyes==='natural'?null:0);
  }
  anim(p,keys,after){ this.tw=this.tw.filter(t=>t.p!==p); this.tw.push({p,keys,i:0,from:this.s[p],t0:NOW(),after}); this.lock[p]=1 }
  setState(n,force){ if(!STATES[n])return; if(this.state===n&&!force)return; const prev=this.state; this.state=n; const c=this.cfg=STATES[n];
    this.colT=hexRgb(c.col); this.tg.tint=c.tint; this.tg.tilt=c.tilt||0; this.setBadge(c.badge);
    if(n==='finished'){ this.roll(950,1); setTimeout(()=>this.emit('spark',5),500) }
    else if(n==='error'){ this.anim('ox',[[.08,50,E.out],[-.08,70,E.inOut],[.05,70,E.inOut],[0,90,E.out]]) }
    else if(n==='approval'){ this.anim('oy',[[-.2,150,E.out],[0,300,E.back]]) }
    else if(n==='dizzy'){ this.roll(1300,2) }
    else if(n==='question'){ this.blink() }
    else if(n==='ratelimit'){ this.emit('sweat',1) }
    else if(prev!=='idle'||n!=='idle') this.blink();
  }
  setBadge(b){ const key=b?b.join():'none'; if(key===this._bk)return; this._bk=key; const tok=++this._bt;
    this.anim('badgeS',[[0,90,E.inOut]]); setTimeout(()=>{ if(tok!==this._bt)return; this.badge=b?b[0]:null; this.badgeCol=b?b[1]:null; if(b) this.anim('badgeS',[[1,280,E.back]]) },100) }
  blink(){ if(this.lock.open)return; this.anim('open',[[.06,70,E.inOut],[1,130,E.out]]) }
  /* La parole : pas de bouche — les yeux seuls racontent la phrase. Chaque
     appel prolonge la réplique en cours (voir talkEyes dans update). */
  talk(ms=700){ this.talkUntil=Math.max(this.talkUntil,NOW()+ms) }
  squash(){ this.anim('sy',[[.78,70,E.out],[1.1,130,E.out],[1,170,E.inOut]]); this.anim('sx',[[1.16,70,E.out],[.95,130,E.out],[1,170,E.inOut]]) }
  roll(d=900,turns=1){ this.s.roll=0; this.anim('roll',[[Math.PI*2*turns,d,E.inOut]],()=>{this.s.roll=0;this.tg.roll=0}) }
  greet(){ this.anim('hands',[[1,280,E.back]]); this.waveUntil=NOW()+1500; this.emote('happy',1500,true); setTimeout(()=>this.anim('hands',[[0,240,E.inOut]]),1550) }
  emote(n,d=1800,silent){ const em=EMOTES[n]; if(!em)return; this.eyeOv=em.eye; this.ovUntil=NOW()+d;
    if(n==='love'){ this.anim('blush',[[1,300,E.out],[1,d-600,E.lin],[0,300,E.inOut]]); this.emit('heart',4); this.anim('oy',[[-.1,160,E.out],[0,300,E.back]]) }
    if(n==='surprised'){ this.anim('oy',[[-.3,140,E.out],[0,380,E.back]]); this.anim('es',[[1.25,120,E.out],[1,500,E.inOut]]) }
    if(n==='proud'){ this.emit('star',5); this.anim('tilt',[[-.14,220,E.out],[-.14,d-500,E.lin],[0,280,E.inOut]]) }
    if(n==='wink'){ this.anim('tilt',[[.12,160,E.out],[.12,d-400,E.lin],[0,240,E.inOut]]) }
    if(n==='yawn'){ this.anim('sy',[[1.12,500,E.inOut],[1,500,E.inOut]]); this.anim('sx',[[.94,500,E.inOut],[1,500,E.inOut]]); setTimeout(()=>{this.eyeOv='closed';this.emit('z',2)},700) }
    if(n==='happy'){ this.anim('blush',[[.6,200,E.out],[0,600,E.inOut]]) }
    if(!silent&&em.snd) Snd.play(em.snd);
  }
  emit(type,n){ for(let i=0;i<n;i++) this.parts.push({type,x:(Math.random()-.5)*.9+(type==='z'?.55:0),y:-.7-Math.random()*.2,vx:(Math.random()-.5)*.35+(type==='z'?.18:0),vy:-(.45+Math.random()*.35),age:-i*.14,life:1.3+Math.random()*.5,rot:Math.random()*6,sz:.15+Math.random()*.08}) }
  update(){
    const n=NOW(), dt=Math.min(.05,(n-this.last)/1000); this.last=n; const s=this.s, tg=this.tg, c=this.cfg, t=(n-this.t0)/1000;
    for(const tw of [...this.tw]){ const k=tw.keys[tw.i]; const p=clamp((n-tw.t0)/k[1],0,1); s[tw.p]=tw.from+(k[0]-tw.from)*k[2](p);
      if(p>=1){ tw.from=k[0]; tw.i++; tw.t0=n; if(tw.i>=tw.keys.length){ this.tw.splice(this.tw.indexOf(tw),1); delete this.lock[tw.p]; this.tg[tw.p]=tw.keys[tw.keys.length-1][0]; if(tw.after) tw.after() } } }
    let ty=this.look.x*.62, tp=this.look.y*.5;
    if(c.look){ ty=ty*.35+c.look[0]*.55; tp=tp*.3+c.look[1]*.5 }
    if(c.scan){ ty=Math.sin(t*2.6)*.6; tp=-.06 }
    if(this.state==='sleeping'){ ty=0; tp=-.14 }
    if(this.state==='dizzy'){ ty=Math.sin(t*9)*.25 }
    tg.yaw=ty; tg.pitch=tp; tg.tilt=c.tilt||0; tg.oy=c.bounce?-Math.abs(Math.sin(t*5.2))*.07:(-Math.abs(Math.sin(s.gait*Math.PI*2))*.035*s.walk+(this.mini?0:Math.sin(t*1.7)*.008));
    tg.sy=c.breathe?1+Math.sin(t*1.8)*.035:1+Math.sin(t*1.9)*.012; tg.sx=c.breathe?1-Math.sin(t*1.8)*.02:1-Math.sin(t*1.9)*.008;
    const kLook=1-Math.pow(.0025,dt), kGen=1-Math.pow(.0008,dt);
    for(const k in tg){ if(this.lock[k])continue; s[k]+=(tg[k]-s[k])*((k==='yaw'||k==='pitch')?kLook:kGen) }
    this.col=mix(this.col,this.colT,1-Math.pow(.002,dt));
    if(n>this.nextBlink){ if(this.state!=='sleeping'&&this.state!=='dizzy'){ this.blink(); if(Math.random()<.22) setTimeout(()=>this.blink(),230) } this.nextBlink=n+2200+Math.random()*3200 }
    if(this.eyeOv&&n>this.ovUntil) this.eyeOv=null;
    /* Parole : les yeux seuls racontent la phrase — une expression toutes
       les ~700 ms, jamais par-dessus un emote() posé par ailleurs. */
    if(n<this.talkUntil&&this.state!=='sleeping'&&n>this.talkNext){
      this.talkNext=n+480+Math.random()*420;
      if(!this.eyeOv||this.ovUntil<=n){ this.eyeOv=TALK_EYES[(this.talkIdx++)%TALK_EYES.length]; this.ovUntil=n+340+Math.random()*180 }
    }
    if(this.P.butterfly&&!this.noBf) this.bfUpdate(dt,n);
    if(!this.mini&&n-this.lastAmb>1300){ this.lastAmb=n; if((c.zz||s.asleep>.5)&&!this.lock.zz) this.emit('z',1); if(c.sweat&&Math.random()<.5) this.emit('sweat',1) }
    for(const p of this.parts) p.age+=dt; this.parts=this.parts.filter(p=>p.age<p.life);
  }
  draw(){
    const x=this.x, W=this.c.width, H=this.c.height, s=this.s, P=this.P;
    x.clearRect(0,0,W,H);
    const R=W*.3; let rx=R, ry=R; if(P.shape==='soft'){rx=R*1.14; ry=R*.88}
    const cx=W/2+s.ox*R, cy=H/2+s.oy*R+(P.shape==='soft'?R*.06:0)+R*.13*s.sit;
    const col=this.col;
    const ink=this.eyeInk?rgba(this.eyeInk,1):P.ink;
    const sparkle=this.sparkle==null?P.sparkle:this.sparkle;
    x.save(); x.translate(cx,cy);
    // `lean` fait basculer tout le personnage (corps + pattes) dans le sens de
    // l'accélération, `stretch` l'étire. Ce sont les deux canaux qui font qu'il a un
    // poids : sans eux il glisse au sol comme une image, avec eux il se précipite.
    const shiver=s.shiver>0?Math.sin(NOW()/1000*46)*s.shiver*R*.05:0;
    x.rotate(s.tilt+s.lean*.17); x.translate(shiver,0);
    x.scale((s.sx+s.stretch)*s.face, s.sy-s.stretch*.7);
    // Pattes derrière le corps : les hanches disparaissent sous la silhouette.
    if(P.legs&&!this.mini) this.drawLegs(x,rx,ry,R,P);
    if(P.legs&&!this.mini&&s.point>.01) this.drawPoint(x,rx,ry,R,P,s.yaw*1.9,s.pitch*1.9);
    if(P.ears&&!this.mini) this.drawEars(x,rx,ry,R,P);
    const path=new Path2D(), m=s.morph;
    if(m<.01){ if(P.shape==='soft'){ for(let i=0;i<=72;i++){const a=i/72*Math.PI*2,ca=Math.cos(a),sa=Math.sin(a); const px=rx*Math.sign(ca)*Math.pow(Math.abs(ca),2/2.7), py=ry*Math.sign(sa)*Math.pow(Math.abs(sa),2/2.7); i?path.lineTo(px,py):path.moveTo(px,py)} path.closePath() } else path.ellipse(0,0,rx,ry,0,0,Math.PI*2) }
    else { const w=lerp(rx,R*1.02,m), h=lerp(ry,R*.94,m), r=lerp(Math.min(rx,ry),R*.34,m); path.roundRect(-w,-h,2*w,2*h,r) }
    // body
    const bc=this.bodyColor;
    /* Le duvet : un halo souple de la couleur du corps, posé SOUS le remplissage.
       Aucune pastille, aucun cercle détaché — la fourrure est une bordure floue de
       la même teinte, jamais des perles blanches collées sur la silhouette. */
    if(P.fluff){ const e=this.bodyColor?mix(this.bodyColor,[255,255,255],.25):mix(hexRgb(P.base[0]),hexRgb(P.base[1]),.35);
      x.save(); x.shadowColor=rgba(e,1); x.shadowBlur=R*.16; x.fillStyle=rgba(e,1);
      x.fill(path); x.fill(path); x.restore() }
    if(P.shape==='orb'&&!bc){
      const k=Math.max(s.tint,.25); const inner=mix([255,255,255],col,.12*k), outer=mix([214,222,232],col,.9*k);
      const g=x.createRadialGradient(-rx*.3,-ry*.38,R*.05,0,0,R*1.05); g.addColorStop(0,rgba(inner,1)); g.addColorStop(.55,rgba(mix(inner,outer,.55),1)); g.addColorStop(1,rgba(outer,1));
      x.save(); if(!this.mini){x.shadowColor=rgba(col,.45*k+.1); x.shadowBlur=R*.55} x.fillStyle=g; x.fill(path); x.restore();
    } else {
      let c0,c1; if(bc){ c0=mix(bc,[255,255,255],.35); c1=mix(bc,[0,0,0],.18) } else { c0=hexRgb(P.base[0]); c1=hexRgb(P.base[1]) }
      const g=x.createLinearGradient(rx*.7,-ry*.85,-rx*.8,ry*.9); g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1)); x.fillStyle=g; x.fill(path);
      if(!bc&&s.tint>.01){ const tg2=x.createLinearGradient(0,ry,0,-ry*.25); tg2.addColorStop(0,rgba(col,.92*s.tint)); tg2.addColorStop(1,rgba(col,0)); x.fillStyle=tg2; x.fill(path) }
      const sh=x.createRadialGradient(rx*.25,-ry*.32,R*.15,0,0,R*1.25); sh.addColorStop(0,'rgba(255,255,255,0)'); sh.addColorStop(.6,'rgba(0,0,0,0)'); sh.addColorStop(1,'rgba(0,0,0,.2)'); x.fillStyle=sh; x.fill(path);
      const hl=x.createRadialGradient(rx*.34,-ry*.46,0,rx*.34,-ry*.46,R*.42); hl.addColorStop(0,'rgba(255,255,255,.55)'); hl.addColorStop(1,'rgba(255,255,255,0)'); x.fillStyle=hl; x.fill(path);
    }
    /* the wardrobe: a fur pattern, then the outfit, then a little neck accessory */
    this.drawPattern(x,rx,ry,R,path,P);
    this.drawClothes(x,rx,ry,R,path,P);
    this.drawNeck(x,rx,ry,R,P);
    // blush
    const bl=Math.max(s.blush,P.shape==='soft'?(P.cute?.75:.35):0)*(1-m);
    if(bl>.01){ x.save(); x.clip(path); const yo=Math.sin(s.yaw)*rx*.8; x.fillStyle=`rgba(255,120,150,${.4*bl})`; for(const sd of[-1,1]){ x.beginPath(); x.ellipse(sd*rx*.62+yo,ry*.3,R*.14,R*.085,0,0,Math.PI*2); x.fill() } x.restore() }
    // mouth: from the wardrobe (Nini still starts with her little cat smile)
    this.drawMouth(x,rx,ry,R,P,path);
    // eyes
    x.save(); x.clip(path); x.fillStyle=ink; x.strokeStyle=ink;
    const shape=s.asleep>.5?'blink':(this.eyeOv||(this.cfg.eye==='pill'?this.eyeBase:this.cfg.eye));
    /* Les étincelles et les cils n'ont de sens que sur un œil plein : sur un œil en
       arc (content, triste, fermé) elles flotteraient dans le vide. */
    const roundEye=!['closed','happy','sad','line','flat','tired','wink','spiral','heart','star','blink'].includes(shape);
    for(const sd of[-1,1]){
      const yaw=sd*P.eye.sp+s.yaw; let pitch=P.eye.p+s.pitch+s.roll; pitch=((pitch+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI;
      const cp=Math.cos(pitch); if(Math.cos(yaw)*cp<.04) continue;
      let px=Math.sin(yaw)*cp*rx, py=-Math.sin(pitch)*ry; if(m>0) py+=ry*.14*m;
      const fx=lerp(Math.max(.18,Math.cos(yaw)),1,m*.7), fy=lerp(Math.max(.18,cp),1,m*.7);
      const ew=R*P.eye.w*s.es, eh=R*P.eye.h*s.es;
      x.save(); x.translate(px,py); x.scale(fx,fy); this.eye(shape,ew,eh,s.open,sd,P);
      if(sparkle&&s.open>.35&&roundEye) this.drawSparkle(x,ew);
      if(P.lash&&s.open>.35&&roundEye) this.drawLash(x,ew,eh,sd);
      x.restore();
    }
    x.restore();
    if(m>.02){ const sw=R*1.5*m, sh=R*.22*m; x.fillStyle=P.ink; rr(x,-sw/2,-R*.94*1+R*.14,sw,sh,sh/2); x.fill() }
    this.drawHat(x,rx,ry,R,P);
    if(!this.mini) this.drawTears(x,rx,ry,R,P);
    x.restore();
    /* Le papillon : dans le repère du canevas, pas dans celui du corps — il ne doit
       pas suivre le squash quand elle gigote. Parsévin tranquille chez la parked. */
    if(P.butterfly&&!this.mini&&!this.noBf&&(!this.style||!this.style.hat||this.style.hat==='none')) this.drawButterfly(x,cx,cy,R,P);
    // hands
    if(s.hands>.01){ const hr=R*.15*s.hands, c0=bc?mix(bc,[255,255,255],.35):hexRgb(P.base[0]), c1=bc?bc:hexRgb(P.base[1]); const tt=NOW()/1000;
      /* Collés à la silhouette et petits : détachés à rx*1.25 avec un rayon de .2R,
         c'était deux boules flottantes qui passaient pour des mains géantes. */
      for(const sd of[-1,1]){ let hx=cx+sd*rx*1.0*s.sx*s.face, hy=cy+ry*.5; if(sd===s.face&&NOW()<this.waveUntil){ hy-=R*.34+Math.sin(tt*13)*R*.14; hx+=Math.cos(tt*13)*R*.05 }
        const g=x.createLinearGradient(hx+hr,hy-hr,hx-hr,hy+hr); g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1)); x.fillStyle=g; x.beginPath(); x.arc(hx,hy,hr,0,Math.PI*2); x.fill() } }
    // badge
    if(this.badge&&s.badgeS>.01){ const bs=s.badgeS*(this.mini?1.25:1); const bx=cx-rx*.76*s.sx*s.face, by=cy-ry*.72*s.sy; x.save(); x.translate(bx,by); x.scale(bs,bs);
      const bcol=this.badgeCol;
      if(this.badge==='dots'&&!this.mini){ const w=R*.74,h=R*.42; x.fillStyle='#000'; rr(x,-w/2-R*.07,-h/2-R*.07,w+R*.14,h+R*.14,(h+R*.14)/2); x.fill(); x.fillStyle=bcol; rr(x,-w/2,-h/2,w,h,h/2); x.fill();
        const tt=NOW()/1000; for(let i=0;i<3;i++){ const ph=((tt*2.4-i*.22)%1+1)%1; const r=R*.06*(1+.4*Math.max(0,Math.sin(ph*Math.PI*2))); x.fillStyle='rgba(255,255,255,.95)'; x.beginPath(); x.arc((i-1)*R*.19,0,r,0,Math.PI*2); x.fill() } }
      else if(this.badge==='bang'||this.badge==='q'){ x.fillStyle='#000'; x.beginPath(); x.arc(0,0,R*.3,0,Math.PI*2); x.fill(); x.fillStyle=bcol; x.beginPath(); x.arc(0,0,R*.23,0,Math.PI*2); x.fill();
        if(!this.mini){ x.fillStyle='#fff'; x.font=`800 ${R*.32}px -apple-system,system-ui,sans-serif`; x.textAlign='center'; x.textBaseline='middle'; x.fillText(this.badge==='bang'?'!':'?',0,R*.02) } }
      else { x.fillStyle='#000'; x.beginPath(); x.arc(0,0,R*.2,0,Math.PI*2); x.fill(); x.fillStyle=bcol; x.beginPath(); x.arc(0,0,R*.135,0,Math.PI*2); x.fill() }
      x.restore() }
    // particules
    for(const p of this.parts){ if(p.age<0)continue; const k=p.age/p.life, a=k<.2?k/.2:1-(k-.2)/.8; const px=cx+(p.x+p.vx*p.age)*R*1.3, py=cy+(p.y+p.vy*p.age)*R*1.3; const sz=R*p.sz*(1+k*.4);
      x.save(); x.translate(px,py); x.globalAlpha=clamp(a,0,1);
      if(p.type==='heart'){ x.fillStyle='#FF4D6D'; x.rotate(Math.sin(p.age*6)*.3); heart(x,sz); x.fill() }
      else if(p.type==='star'){ x.fillStyle='#F7B32B'; x.rotate(p.rot+p.age*2); star(x,sz,sz*.45); x.fill() }
      else if(p.type==='spark'){ x.fillStyle='#fff'; x.rotate(p.rot); star(x,sz*.8,sz*.18); x.fill() }
      else if(p.type==='sweat'){ x.fillStyle='#7CC7FF'; x.beginPath(); x.moveTo(0,-sz); x.quadraticCurveTo(sz*.8,sz*.2,0,sz*.6); x.quadraticCurveTo(-sz*.8,sz*.2,0,-sz); x.fill() }
      else if(p.type==='z'){ x.fillStyle='rgba(210,220,235,1)'; x.font=`700 ${sz*1.9}px -apple-system,system-ui,sans-serif`; x.fillText('z',0,0) }
      x.restore() }
  }
  /* ── wardrobe pieces ─────────────────────────────────────────────────
     All optional, all drawn in the body's own reference frame so they squash,
     tilt and walk with the pet. Colours come from the look object; nothing here
     changes the pet unless a style was actually chosen. */
  drawPattern(x,rx,ry,R,path,P){
    const st=this.style||{}; const kind=st.pattern||'plain';
    if(kind==='plain') return;
    const base=this.bodyColor||hexRgb(P.base[1]);
    const lum=base[0]*.3+base[1]*.59+base[2]*.11;
    const tint=lum>150?mix(base,[0,0,0],.24):mix(base,[255,255,255],.55);
    x.save(); x.clip(path); x.globalAlpha=.5; x.fillStyle=rgba(tint,1);
    if(kind==='spots'){
      const pts=[[-.48,-.46,.16],[-.14,-.7,.11],[.38,-.52,.18],[.55,-.08,.12],[-.58,-.02,.12],
        [.22,-.3,.09],[-.7,.14,.1],[.64,.3,.14],[-.2,.2,.09],[.06,.56,.12]];
      for(const q of pts){ x.beginPath(); x.ellipse(q[0]*rx,q[1]*ry,q[2]*R,q[2]*R*.86,0,0,Math.PI*2); x.fill() }
    } else if(kind==='stripes'){
      x.strokeStyle=rgba(tint,1); x.lineWidth=R*.16;
      for(let i=-3;i<=3;i++){ x.beginPath(); x.moveTo((-1.3+i*.42)*R,-ry*1.15); x.lineTo((-.1+i*.42)*R,ry*1.15); x.stroke() }
    } else if(kind==='heart'){
      for(const q of [[-.42,-.5,.18],[.34,-.32,.14],[-.12,.36,.17],[.56,.4,.11]]){
        x.save(); x.translate(q[0]*rx,q[1]*ry); x.rotate(-.2); heart(x,q[2]*R); x.fill(); x.restore() }
    }
    x.restore();
  }
  drawClothes(x,rx,ry,R,path,P){
    const st=this.style||{}; const kind=st.clothes||'none';
    if(kind==='none') return;
    const fallback={tee:'#4C8DFF',hoodie:'#FF8FAB',dress:'#B794F6',vest:'#34D399',pjs:'#FFD166'};
    const cloth=hexRgb(st.cloth||fallback[kind]||'#4C8DFF');
    const c0=mix(cloth,[255,255,255],.3), c1=mix(cloth,[0,0,0],.16);
    const fur0=this.bodyColor?mix(this.bodyColor,[255,255,255],.35):hexRgb(P.base[0]);
    const top=ry*.42;
    x.save(); x.clip(path);
    const g=x.createLinearGradient(-rx,top,rx,ry*1.05);
    g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1));
    x.fillStyle=g;
    if(kind==='dress'){
      x.beginPath(); x.moveTo(-rx*.62,top); x.quadraticCurveTo(0,top-ry*.08,rx*.62,top);
      x.lineTo(rx*1.02,ry*1.05); x.quadraticCurveTo(0,ry*1.16,-rx*1.02,ry*1.05); x.closePath(); x.fill();
      x.strokeStyle=rgba(c1,1); x.lineWidth=Math.max(1,R*.03);
      x.beginPath(); x.moveTo(-rx*.96,ry*.98); x.quadraticCurveTo(0,ry*1.09,rx*.96,ry*.98); x.stroke();
    } else {
      rr(x,-rx*1.12,top,rx*2.24,ry*1.06,R*.16); x.fill();
      // neckline: a little dip of fur at the top edge
      x.fillStyle=rgba(fur0,1);
      x.beginPath(); x.ellipse(0,top,rx*.34,ry*.1,0,0,Math.PI); x.fill();
      if(kind==='vest'){
        x.fillStyle=rgba(fur0,1); x.fillRect(-rx*.14,top-rx*.02,rx*.28,ry*1.2);
        x.strokeStyle=rgba(c1,1); x.lineWidth=Math.max(1,R*.025);
        x.beginPath(); x.moveTo(-rx*.14,top); x.lineTo(-rx*.14,ry*1.32);
        x.moveTo(rx*.14,top); x.lineTo(rx*.14,ry*1.32); x.stroke();
      } else if(kind==='hoodie'){
        x.strokeStyle=rgba(c0,1); x.lineWidth=Math.max(1,R*.03); x.lineCap='round';
        x.beginPath(); x.moveTo(-rx*.12,top+ry*.08); x.lineTo(-rx*.17,top+ry*.34);
        x.moveTo(rx*.12,top+ry*.08); x.lineTo(rx*.17,top+ry*.34); x.stroke();
        x.beginPath(); x.moveTo(-rx*.32,ry*.86); x.lineTo(-rx*.32,ry*1.1);
        x.quadraticCurveTo(0,ry*1.18,rx*.32,ry*1.1); x.lineTo(rx*.32,ry*.86); x.stroke();
      } else if(kind==='pjs'){
        x.fillStyle='rgba(255,255,255,.55)';
        for(const q of [[-.3,.64],[.26,.76],[-.1,.9],[.34,.52]]){ x.beginPath(); x.arc(q[0]*rx,q[1]*ry,R*.035,0,Math.PI*2); x.fill() }
      }
      x.strokeStyle=rgba(c1,.6); x.lineWidth=Math.max(1,R*.02);
      x.beginPath(); x.moveTo(-rx*.96,ry*1.05); x.quadraticCurveTo(0,ry*1.14,rx*.96,ry*1.05); x.stroke();
    }
    x.restore();
  }
  drawNeck(x,rx,ry,R,P){
    const st=this.style||{}; const kind=st.neck||'none';
    if(kind==='none') return;
    const fallback={collar:'#FFFFFF',scarf:'#FF6B81',bowtie:'#B794F6',bell:'#FFC94D'};
    const col=hexRgb(st.neckCol||fallback[kind]||'#FF6B81');
    const c0=mix(col,[255,255,255],.25), c1=mix(col,[0,0,0],.18);
    const y=ry*.46, w=rx*.52;
    const g=x.createLinearGradient(0,y-R*.1,0,y+R*.18);
    g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1));
    x.save();
    if(kind==='collar'){
      x.fillStyle=g; x.beginPath(); x.ellipse(0,y,w,R*.12,0,0,Math.PI*2); x.fill();
      x.fillStyle='#FFD166'; x.beginPath(); x.arc(0,y+R*.14,R*.075,0,Math.PI*2); x.fill();
      x.strokeStyle='rgba(150,105,20,.7)'; x.lineWidth=Math.max(1,R*.02);
      x.beginPath(); x.moveTo(0,y+R*.13); x.lineTo(0,y+R*.19); x.stroke();
    } else if(kind==='scarf'){
      x.fillStyle=g; x.beginPath(); x.ellipse(0,y,w,R*.14,0,0,Math.PI*2); x.fill();
      x.beginPath(); x.moveTo(w*.5,y); x.quadraticCurveTo(w*.82,y+R*.4,w*.55,y+R*.62);
      x.lineTo(w*.22,y+R*.5); x.quadraticCurveTo(w*.4,y+R*.3,w*.2,y); x.closePath(); x.fill();
    } else if(kind==='bowtie'){
      x.fillStyle=g;
      for(const sd of [-1,1]){ x.beginPath(); x.moveTo(sd*R*.08,y); x.lineTo(sd*R*.34,y-R*.16); x.lineTo(sd*R*.34,y+R*.16); x.closePath(); x.fill() }
      x.fillStyle=rgba(c1,1); x.beginPath(); x.arc(0,y,R*.09,0,Math.PI*2); x.fill();
    } else if(kind==='bell'){
      x.strokeStyle='rgba(180,140,50,.7)'; x.lineWidth=Math.max(1,R*.035);
      x.beginPath(); x.arc(0,y,R*.19,Math.PI*.08,Math.PI*.92); x.stroke();
      x.fillStyle=g; x.beginPath(); x.arc(0,y+R*.2,R*.11,0,Math.PI*2); x.fill();
      x.strokeStyle='rgba(120,90,30,.75)'; x.lineWidth=Math.max(1,R*.02);
      x.beginPath(); x.moveTo(0,y+R*.2); x.lineTo(0,y+R*.28); x.stroke();
    }
    x.restore();
  }
  drawMouth(x,rx,ry,R,P,path){
    const s=this.s, st=this.style||{};
    const kind=st.mouth||(P.cute?'cat':'none');
    if(kind==='none'||s.asleep>.5||s.open<=.3) return;
    const yo=Math.sin(s.yaw)*rx*.8, my=ry*.38, mw=R*.105;
    const fur=this.bodyColor;
    const lum=fur?fur[0]*.3+fur[1]*.59+fur[2]*.11:200;
    const col=lum<110?'rgba(255,246,250,.96)':(P.cute?'#C2587F':'#4A3A40');
    x.save(); x.clip(path);
    x.strokeStyle=col; x.lineCap='round'; x.lineJoin='round'; x.lineWidth=Math.max(1,R*.042);
    const cx=yo;
    if(kind==='smile'){
      x.beginPath(); x.moveTo(cx-mw,my); x.quadraticCurveTo(cx,my+mw*1.15,cx+mw,my); x.stroke();
    } else if(kind==='cat'){
      x.beginPath(); x.moveTo(cx-mw*1.6,my); x.quadraticCurveTo(cx-mw*.8,my+mw*.9,cx,my);
      x.quadraticCurveTo(cx+mw*.8,my+mw*.9,cx+mw*1.6,my); x.stroke();
    } else if(kind==='open'){
      x.fillStyle=col; x.beginPath(); x.ellipse(cx,my+mw*.35,mw*1.05,mw*.82,0,0,Math.PI*2); x.fill();
      x.fillStyle='#F2789B'; x.beginPath(); x.ellipse(cx,my+mw*.72,mw*.66,mw*.34,0,0,Math.PI*2); x.fill();
    } else if(kind==='tongue'){
      x.beginPath(); x.moveTo(cx-mw,my); x.quadraticCurveTo(cx,my+mw*1.15,cx+mw,my); x.stroke();
      x.fillStyle='#F2789B'; x.beginPath(); x.ellipse(cx,my+mw*.82,mw*.42,mw*.34,0,0,Math.PI*2); x.fill();
    } else if(kind==='tiny'){
      x.beginPath(); x.moveTo(cx-mw*.35,my); x.quadraticCurveTo(cx,my+mw*.5,cx+mw*.35,my); x.stroke();
    }
    x.restore();
  }
  drawHat(x,rx,ry,R,P){
    const st=this.style||{}; const kind=st.hat||'none';
    if(kind==='none') return;
    const fallback={beanie:'#FF8FAB',crown:'#FFC94D',flower:'#FF7BA9',bow:'#FF7BA9'};
    const col=hexRgb(st.hatCol||fallback[kind]||'#FF8FAB');
    const c0=mix(col,[255,255,255],.28), c1=mix(col,[0,0,0],.18);
    const y=-ry*.92;
    const g=x.createLinearGradient(0,y-R*.4,0,y+R*.1);
    g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1));
    x.save();
    if(kind==='beanie'){
      x.fillStyle=g; x.beginPath(); x.ellipse(0,y,rx*.68,R*.36,0,Math.PI,Math.PI*2); x.fill();
      x.fillStyle=rgba(c1,1); rr(x,-rx*.7,y-R*.02,rx*1.4,R*.16,R*.08); x.fill();
      x.fillStyle=rgba(mix(col,[255,255,255],.45),1); x.beginPath(); x.arc(0,y-R*.34,R*.13,0,Math.PI*2); x.fill();
    } else if(kind==='crown'){
      x.fillStyle=g; x.strokeStyle=rgba(c1,1); x.lineWidth=Math.max(1,R*.025);
      x.beginPath(); x.moveTo(-rx*.5,y-R*.02); x.lineTo(-rx*.5,y-R*.34); x.lineTo(-rx*.25,y-R*.14);
      x.lineTo(0,y-R*.42); x.lineTo(rx*.25,y-R*.14); x.lineTo(rx*.5,y-R*.34);
      x.lineTo(rx*.5,y-R*.02); x.closePath(); x.fill(); x.stroke();
      x.fillStyle='#FFF3B0';
      for(const sd of [-1,0,1]){ x.beginPath(); x.arc(sd*rx*.25,y-R*.1,R*.035,0,Math.PI*2); x.fill() }
    } else if(kind==='flower'){
      x.fillStyle=g;
      for(let i=0;i<5;i++){ const a=-Math.PI/2+i*Math.PI*2/5;
        x.beginPath(); x.ellipse(Math.cos(a)*R*.17,y+Math.sin(a)*R*.17,R*.13,R*.1,a,0,Math.PI*2); x.fill() }
      x.fillStyle='#FFE08A'; x.beginPath(); x.arc(0,y,R*.09,0,Math.PI*2); x.fill();
    } else if(kind==='bow'){
      x.fillStyle=g;
      for(const sd of [-1,1]){ x.beginPath(); x.moveTo(sd*R*.03,y+R*.02); x.lineTo(sd*R*.3,y-R*.12); x.lineTo(sd*R*.3,y+R*.16); x.closePath(); x.fill() }
      x.fillStyle=rgba(c1,1); x.beginPath(); x.arc(0,y+R*.02,R*.075,0,Math.PI*2); x.fill();
    }
    x.restore();
  }
drawEars(x,rx,ry,R,P){
    const bc=this.bodyColor;
    const c0=bc?mix(bc,[255,255,255],.35):hexRgb(P.base[0]), c1=bc?bc:hexRgb(P.base[1]);
    for(const sd of[-1,1]){ x.save(); x.translate(sd*rx*.6,-ry*.8); x.rotate(sd*.42);
      const g=x.createLinearGradient(0,-R*.3,0,R*.15); g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1)); x.fillStyle=g;
      x.beginPath(); x.ellipse(0,-R*.1,R*.2,R*.26,0,0,Math.PI*2); x.fill();
      x.fillStyle='rgba(255,150,185,.65)'; x.beginPath(); x.ellipse(0,-R*.06,R*.1,R*.15,0,0,Math.PI*2); x.fill(); x.restore() } }
/* Les pattes : deux rectangles à coins vifs. `sit` les replie vers l'avant pour
     qu'il s'assoie, `hold` les laisse pendre quand on le porte. Dessinées dans le
     repère du corps — le squash et le tilt les suivent — mais pendulées par `gait`,
     que le contrôleur de Nemo avance à sa vitesse de marche. `gait` est écrit
     directement dans `s` (et `tg` avec la même valeur) : passer par le lissage de
     `update()` amortirait le cycle et les pattes traîneraient. */
  drawLegs(x,rx,ry,R,P){
    const s=this.s; if(s.legs<=.01) return;
    const bc=this.bodyColor;
    const c0=bc?mix(bc,[255,255,255],.35):hexRgb(P.base[0]);
    const c1=bc?bc:hexRgb(P.base[1]);
    const wid=R*.13, sit=s.sit, hold=s.hold;
    const len=R*.27*this.legLen*(1-.62*sit)*(1+.3*hold);
    x.save(); x.globalAlpha=clamp(s.legs,0,1);
    for(const sd of[-1,1]){
      const ph=s.gait+(sd>0?.5:0);
      const swing=Math.sin(ph*Math.PI*2)*s.walk*(1-sit)*(1-hold);
      const lift=Math.max(0,Math.cos(ph*Math.PI*2))*s.walk*(1-sit)*(1-hold);
      const shank=len*(1-lift*.3);
      x.save(); x.translate(sd*rx*.33, ry*.82);
      // assis : la cuisse part vers l'avant. Porté : la patte pend, légèrement écartée.
      x.rotate(swing*.34*sd + sit*1.5 + hold*sd*.22);
      const g=x.createLinearGradient(-wid,-wid,wid,shank);
      g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1)); x.fillStyle=g;
      x.fillRect(-wid*.42,-wid*.9,wid*.84,shank+wid*.9);
      x.fillRect(-wid*.62,shank,wid*1.24,wid*.62);   // pied
      x.restore() }
    x.restore() }
  /* Les mains n'existent que le temps du « viens jouer ». Deux bras qui sortent des
     flancs et vont pointer la cible, une main ronde au bout. Le mirroring de `face`
     est fait à la main : le corps est retourné par `scale`, un angle ne l'est pas. */
  drawPoint(x,rx,ry,R,P,ax,ay){
    const s=this.s; if(s.point<=.01) return;
    const bc=this.bodyColor;
    const c0=bc?mix(bc,[255,255,255],.35):hexRgb(P.base[0]);
    const c1=bc?bc:hexRgb(P.base[1]);
    let a=Math.atan2(ay,ax); if(s.face<0) a=Math.PI-a;   // le repère local est retourné
    const k=clamp(s.point,0,1), wob=Math.sin(NOW()/1000*7)*.06*k;
    x.save(); x.globalAlpha=k; x.lineCap='butt';
    for(const sd of[-1,1]){
      const aa=a+(sd>0?wob:-wob), len=R*.44*k;
      const bx=sd*rx*.74, by=ry*.1, ex=bx+Math.cos(aa)*len, ey=by+Math.sin(aa)*len;
      x.strokeStyle=c1; x.lineWidth=R*.085;
      x.beginPath(); x.moveTo(bx,by); x.lineTo(ex,ey); x.stroke();
      const g=x.createRadialGradient(ex-R*.04,ey-R*.05,0,ex,ey,R*.12);
      g.addColorStop(0,rgba(c0,1)); g.addColorStop(1,rgba(c1,1));
      x.fillStyle=g; x.beginPath(); x.arc(ex,ey,R*.12*k,0,Math.PI*2); x.fill() }
    x.restore() }
  /* Les larmes : deux gouttes par oeil, en cascade, qui glissent et grossissent.
     Volontairement hors du clip du corps — une larme doit pouvoir déborder du menton. */
  /* Les larmes : une seule goutte par œil, qui perle au coin de l'œil puis roule
     le long de la joue. Petite, lente (~3 s par tour), douce — jamais une
     cascade qui flotte au-dessus de la tête. */
  drawTears(x,rx,ry,R,P){
    const s=this.s; if(s.cry<=.01) return;
    const t=NOW()/1000;
    x.save(); x.fillStyle='#9FD4EA';
    for(const sd of[-1,1]){
      const ex=sd*P.eye.sp*rx, ey=-P.eye.p*ry+s.pitch*ry*.4;
      const ph=(((t*.35+(sd>0?.5:0))%1)+1)%1;
      const yy=ey+ph*ry*1.05; if(yy>ry*.95) continue;
      const sz=R*.042*(1+ph*.35), al=clamp(ph*4,0,1)*clamp((1-ph)*2.2,0,1);
      const xx=ex+Math.sin(ph*9+sd)*R*.02+sd*ph*rx*.12;
      x.globalAlpha=clamp(s.cry,0,1)*.8*al;
      x.beginPath(); x.moveTo(xx,yy-sz*1.7);
      x.quadraticCurveTo(xx+sz,yy+sz*.15,xx,yy+sz*.45);
      x.quadraticCurveTo(xx-sz,yy+sz*.15,xx,yy-sz*1.7); x.fill() }
    x.restore(); }
  /* ── le papillon ── Jaune, posé sur la tête. Deux ailes qui battent, deux antennes.
     Le battement est une sinusoïde : lent posé, rapide en vol, à peine perceptible
     endormi. */
  drawButterfly(x,cx,cy,R,P){
    const b=this.bf, t=NOW()/1000;
    const beat=b.mode==='sleep'?.2:b.mode==='perch'?.45+.55*Math.abs(Math.sin(t*6)):.35+.65*Math.abs(Math.sin(t*22));
    x.save(); x.translate(cx+b.x*R,cy+b.y*R); x.rotate(Math.sin(t*3)*.13);
    const w=R*.34, h=R*.36, lw=Math.max(1,R*.022);
    const wing=sd=>{ x.save(); x.scale(sd*beat,1);
      const up=new Path2D(); up.moveTo(0,0); up.bezierCurveTo(-w*.4,-h*1.2,-w*1.75,-h*1.1,-w*1.6,-h*.2); up.bezierCurveTo(-w*1.4,h*.25,-w*.5,h*.15,0,0);
      const lo=new Path2D(); lo.moveTo(0,h*.05); lo.bezierCurveTo(-w*.9,h*.1,-w*1.4,h*.5,-w*1.05,h*.98); lo.bezierCurveTo(-w*.6,h*1.25,-w*.2,h*.7,0,h*.05);
      const g=x.createRadialGradient(-w*.6,-h*.35,0,-w*.8,-h*.3,w*1.5); g.addColorStop(0,'#FFF6B0'); g.addColorStop(.55,'#FFDD55'); g.addColorStop(1,'#FFC22E');
      x.fillStyle=g; x.strokeStyle='rgba(184,124,20,.8)'; x.lineWidth=lw; x.lineJoin='round';
      x.fill(lo); x.stroke(lo); x.fill(up); x.stroke(up);
      x.fillStyle='rgba(255,255,255,.8)'; x.beginPath(); x.arc(-w*1.0,-h*.5,R*.05,0,6.3); x.fill();
      x.beginPath(); x.arc(-w*1.3,-h*.15,R*.03,0,6.3); x.fill();
      x.fillStyle='#FFB3CC'; x.beginPath(); x.arc(-w*.75,h*.62,R*.035,0,6.3); x.fill(); x.restore() };
    wing(1); wing(-1);
    x.fillStyle='#8A6128'; x.beginPath(); x.ellipse(0,h*.05,R*.04,R*.17,0,0,6.3); x.fill();
    x.strokeStyle='#8A6128'; x.lineWidth=Math.max(1,R*.02); x.lineCap='round';
    for(const s2 of[-1,1]){ x.beginPath(); x.moveTo(s2*R*.015,-R*.12); x.quadraticCurveTo(s2*R*.12,-R*.27,s2*R*.2,-R*.3); x.stroke();
      x.fillStyle='#FFB3CC'; x.beginPath(); x.arc(s2*R*.2,-R*.3,R*.03,0,6.3); x.fill() }
    x.restore() }
  /* ── sa vie ── Posé sur la tête, il se met à voleter de temps en temps, puis il
     revient. Quand elle est caressée, il dessine un cœur autour d'elle. Il ne décide
     de rien d'autre : c'est un papillon. */
  bfUpdate(dt,n){
    const b=this.bf, t=n/1000;
    if(this.s.asleep>.5&&b.mode!=='sleep'){ b.mode='sleep'; b.next=n+2600 }
    if(this.s.asleep<=.5&&b.mode==='sleep'){ b.mode='perch'; b.next=n+2400 }
    if(b.mode==='heart'&&n-b.t0>3600){ b.mode='perch'; b.next=n+2400 }
    let tx=0, ty=-1.5;
    if(b.mode==='perch'){
      ty=-1.52+Math.sin(t*2.6)*.035;
      if(n>b.next){ b.mode='fly'; b.next=n+2600+Math.random()*4200; b.t0=n } }
    else if(b.mode==='fly'){
      tx=Math.sin(t*1.6)*1.55; ty=-2.15+Math.cos(t*2.2)*.55;
      if(n>b.next){ b.mode='perch'; b.next=n+3400+Math.random()*3800; b.t0=n } }
    else if(b.mode==='heart'){
      const k=(n-b.t0)/3600*Math.PI*4;
      tx=Math.pow(Math.sin(k),3)*2.1;
      ty=-1.75-(13*Math.cos(k)-5*Math.cos(2*k)-2*Math.cos(3*k)-Math.cos(4*k))/16*1.5 }
    /* Lent pour revenir se poser, rapide pour la chasse : une seule constante de     temps lui suffit, il n'a pas de vitesse à respecter. */
    const adv=1-Math.pow(.004,dt);
    b.x+=(tx-b.x)*adv; b.y+=(ty-b.y)*adv }
  /* ── l'étincelle ── Deux reflets dans l'œil, le grand en haut à gauche. Sans ça,
     un grand œil rond est une pastille morte. */
  drawSparkle(x,w){
    x.save(); x.fillStyle='rgba(255,255,255,.95)';
    x.beginPath(); x.arc(-w*.3,-w*.32,w*.24,0,Math.PI*2); x.fill();
    x.globalAlpha=.6; x.beginPath(); x.arc(w*.26,w*.3,w*.12,0,Math.PI*2); x.fill();
    x.restore() }
  /* ── les cils ── Trois traits fins qui rayonnent du bord HAUT-EXTÉRIEUR de l'œil.
     Plutôt que trois bâtons posés à côté (ça fait des moustaches), on part du contour
     et on allonge dans la normale : les cils suivent le globe. */
  drawLash(x,w,h,sd){
    x.save(); x.lineWidth=Math.max(1,w*.1); x.lineCap='round';
    for(const deg of[-34,-64,-94]){ const a=deg*Math.PI/180;
      const px=Math.cos(a)*w*.5*sd, py=Math.sin(a)*h*.5, L=w*.3;
      x.beginPath(); x.moveTo(px,py);
      x.lineTo(px+Math.cos(a)*L*sd, py+Math.sin(a)*L); x.stroke() }
    x.restore() }
  eye(shape,w,h,open,sd,P){ const x=this.x, t=NOW()/1000;
    switch(shape){
      case 'wide': w*=1.16; h*=1.12; /* fallthrough */
      case 'pill': { const hh=Math.max(h*open,w*.3); rr(x,-w/2,-hh/2,w,hh,Math.min(w/2,hh/2)); x.fill(); break }
      case 'dot': x.beginPath(); x.arc(0,0,w*.45,0,Math.PI*2); x.fill(); break;
      case 'line': x.rotate(-sd*.2); rr(x,-w*.78,-w*.21,w*1.56,w*.42,w*.21); x.fill(); break;
      case 'flat': rr(x,-w*.72,-w*.2,w*1.44,w*.4,w*.2); x.fill(); break;
      case 'happy': x.lineWidth=w*.5; x.lineCap='round'; x.beginPath(); x.arc(0,h*.18,w*.82,Math.PI*1.12,Math.PI*1.88); x.stroke(); break;
      case 'sad': x.lineWidth=w*.5; x.lineCap='butt'; x.beginPath(); x.arc(0,-h*.5,w*.84,Math.PI*.1,Math.PI*.9); x.stroke(); break;
      case 'closed': x.lineWidth=w*.36; x.lineCap='round'; x.beginPath(); x.arc(0,-h*.08,w*.78,Math.PI*.15,Math.PI*.85); x.stroke(); break;
      case 'blink': x.lineWidth=w*.4; x.lineCap='round'; x.beginPath(); x.arc(0,-h*.02,w*.8,Math.PI*.12,Math.PI*.88); x.stroke(); break;
      case 'spiral': { x.lineWidth=w*.22; x.lineCap='round'; x.beginPath(); for(let a=0;a<4.4*Math.PI;a+=.2){ const r=w*.06+a*w*.058, aa=a+t*9*sd; const px=Math.cos(aa)*r, py=Math.sin(aa)*r; a?x.lineTo(px,py):x.moveTo(px,py) } x.stroke(); break }
      case 'heart': x.fillStyle='#FF4D6D'; heart(x,w*.8); x.fill(); x.fillStyle=P.ink; break;
      case 'star': x.fillStyle='#F7B32B'; x.rotate(t*1.5*sd); star(x,w*1.05,w*.46); x.fill(); x.fillStyle=P.ink; break;
      case 'tired': rr(x,-w/2,-h*.02,w,h*.38,w/2); x.fill(); rr(x,-w*.62,-h*.1,w*1.24,w*.22,w*.11); x.fill(); break;
      case 'wink': if(sd<0){ rr(x,-w/2,-h/2,w,h,w/2); x.fill() } else { x.lineWidth=w*.5; x.lineCap='round'; x.beginPath(); x.arc(0,h*.18,w*.82,Math.PI*1.12,Math.PI*1.88); x.stroke() } break;
      default: rr(x,-w/2,-h/2,w,h,w/2); x.fill();
    }
  }
}
export { Bot, PISTES, STATES, EMOTES, TALK_EYES, Snd, NOW, clamp, lerp, E, hexRgb, rgba, mix };
