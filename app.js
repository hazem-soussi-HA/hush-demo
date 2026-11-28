(() => {
  'use strict';

  // ---------- Seeded RNG ----------
  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  // ---------- Config ----------
  const TILE_W = 64;
  const TILE_H = 32;
  const MAP = 32;
  const DAY_SECONDS = 480; // 8 minutes full cycle
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const promptEl = document.getElementById('prompt');
  const hudSeed = document.getElementById('hud-seed');
  const hudTime = document.getElementById('hud-time');
  const hudWeather = document.getElementById('hud-weather');
  const hudActs = document.getElementById('hud-acts');
  const newSeedBtn = document.getElementById('new-seed-btn');

  let seed = Math.floor(Math.random() * 999999);
  let rng = mulberry32(seed);
  let world = null;
  let player = null;
  let camera = { x: 0, y: 0, zoom: 1 };
  let keys = {};
  let acts = 0;
  let dayTime = 60; // seconds into day, start morning
  let weather = { type: 'Clear', t: 0, next: 90, wind: 0.3 };
  let birds = [];
  let rainDrops = [];
  let last = 0;
  let lean = false;

  // ---------- Noise (simple value noise) ----------
  function makeNoise(r) {
    const perm = Array.from({length: 256}, () => Math.floor(r()*256));
    const p = perm.concat(perm);
    function fade(t){ return t*t*t*(t*(t*6-15)+10); }
    function grad(hash,x,y){ const h=hash&3; const u=h<2?x:y; const v=h<2?y:x; return ((h&1)?-u:u)+((h&2)?-2*v:2*v); }
    function lerp(a,b,t){ return a+(b-a)*t; }
    return (x,y) => {
      const X=Math.floor(x)&255, Y=Math.floor(y)&255;
      x-=Math.floor(x); y-=Math.floor(y);
      const u=fade(x), v=fade(y);
      const A=p[X]+Y, B=p[X+1]+Y;
      return lerp(lerp(grad(p[A],x,y),grad(p[B],x-1,y),u), lerp(grad(p[A+1],x,y-1),grad(p[B+1],x-1,y-1),u), v);
    };
  }

  // ---------- World ----------
  function buildWorld() {
    rng = mulberry32(seed);
    const noise = makeNoise(rng);
    const tiles = [];
    const objects = [];
    for (let y=0;y<MAP;y++) {
      tiles[y]=[];
      for (let x=0;x<MAP;x++) {
        const n = noise(x*0.18, y*0.18)*0.6 + noise(x*0.05,y*0.05)*0.4;
        let type = 'grass';
        if (n < -0.15) type = 'water';
        else if (n < -0.05) type = 'dirt';
        else if (n > 0.35) type = 'tallgrass';
        tiles[y][x] = { type, variant: Math.floor(rng()*3) };
      }
    }
    // path
    for (let x=8;x<24;x++) tiles[20][x].type='dirt';
    for (let y=12;y<=20;y++) tiles[y][16].type='dirt';
    // pond area
    for (let y=22;y<27;y++) for (let x=6;x<11;x++) tiles[y][x].type='water';
    for (let y=21;y<28;y++) for (let x=5;x<12;x++) if (tiles[y][x].type!=='water' && rng()<0.5) tiles[y][x].type='dirt';

    function place(kind, x,y,extra={}) { objects.push({ kind,x,y,...extra }); tiles[y][x].occupied = kind; }
    place('cottage', 16, 13);
    place('well', 14, 18);
    place('radio', 18, 15, { on:false });
    place('lantern', 15, 15, { lit:true });
    place('fence', 12, 16); place('fence', 13, 16); place('fence', 19, 16); place('fence', 20, 16);

    const decoKinds = ['bush','rock','flower','stump','log','tree'];
    let placed=0, tries=0;
    while (placed < 28 && tries < 500) {
      tries++;
      const x=2+Math.floor(rng()*(MAP-4)), y=2+Math.floor(rng()*(MAP-4));
      if (tiles[y][x].occupied || tiles[y][x].type==='water') continue;
      if (Math.abs(x-16)<3 && Math.abs(y-15)<4) continue;
      const kind = decoKinds[Math.floor(rng()*decoKinds.length)];
      place(kind,x,y,{ grown: kind==='flower'?rng()>0.5:false });
      placed++;
    }

    player = { x: 16.5, y: 17.5, dir: 'down', speed: 2.6, moving:false };
    camera.x = player.x; camera.y = player.y;
    acts = 0;
    dayTime = 60;
    weather = { type:'Clear', t:0, next:80+rng()*80, wind:0.2+rng()*0.4 };
    birds = Array.from({length:7}, () => makeBird(rng));
    rainDrops = [];
    world = { tiles, objects };
    hudSeed.textContent = String(seed);
    hudActs.textContent = '0';
  }

  function makeBird(r) {
    return { x: r()*MAP, y: r()*MAP, vx: (0.3+r()*0.5)*(r()>0.5?1:-1), vy: (r()-0.5)*0.15, phase: r()*Math.PI*2 };
  }

  // ---------- Iso projection ----------
  function isoToScreen(x,y) {
    const z = lean ? 1.18 : 1;
    const sx = (x-y) * (TILE_W/2) * z;
    const sy = (x+y) * (TILE_H/2) * z;
    return { x: canvas.width/2 + sx - camera.xs, y: canvas.height/2 + sy - camera.ys };
  }
  function updateCamera(dt) {
    const z = lean ? 1.18 : 1;
    camera.xs = (camera.x - camera.y) * (TILE_W/2) * z;
    camera.ys = (camera.x + camera.y) * (TILE_H/2) * z;
  }

  // ---------- Input ----------
  window.addEventListener('keydown', (e) => {
    keys[e.key.toLowerCase()] = true;
    if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(e.key.toLowerCase())) e.preventDefault();
    if (e.key.toLowerCase() === 'e' || e.key === ' ') tryInteract();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  newSeedBtn.addEventListener('click', () => { seed = Math.floor(Math.random()*999999); buildWorld(); });

  function getNearbyObject() {
    let best=null, bestD=1.4;
    for (const o of world.objects) {
      const dx=o.x+0.5-player.x, dy=o.y+0.5-player.y;
      const d=Math.sqrt(dx*dx+dy*dy);
      if (d<bestD) { bestD=d; best=o; }
    }
    return best;
  }
  function verbFor(o) {
    if (!o) return null;
    if (o.kind==='flower') return o.grown ? 'Pick' : 'Tend';
    if (o.kind==='bush' || o.kind==='stump' || o.kind==='log' || o.kind==='rock') return 'Clear';
    if (o.kind==='well') return 'Fill';
    if (o.kind==='radio') return o.on ? 'Listen' : 'Tune';
    if (o.kind==='lantern') return o.lit ? 'Admire' : 'Light';
    return null;
  }
  function tryInteract() {
    const o = getNearbyObject();
    const v = verbFor(o);
    if (!o || !v) return;
    if (v==='Pick') { o.grown=false; acts++; }
    else if (v==='Tend') { o.grown=true; acts++; }
    else if (v==='Clear') { world.objects = world.objects.filter(x=>x!==o); world.tiles[o.y][o.x].occupied=null; acts++; }
    else if (v==='Fill') { acts++; }
    else if (v==='Tune') { o.on=true; acts++; }
    else if (v==='Listen') { acts++; }
    else if (v==='Light') { o.lit=true; acts++; }
    else if (v==='Admire') { acts++; }
    hudActs.textContent = String(acts);
  }

  // ---------- Update ----------
  function update(dt) {
    lean = keys['shift'];
    let dx=0, dy=0;
    if (keys['w']||keys['arrowup']) dy-=1;
    if (keys['s']||keys['arrowdown']) dy+=1;
    if (keys['a']||keys['arrowleft']) dx-=1;
    if (keys['d']||keys['arrowright']) dx+=1;
    player.moving = dx!==0 || dy!==0;
    if (player.moving) {
      const len=Math.sqrt(dx*dx+dy*dy); dx/=len; dy/=len;
      const nx=player.x+dx*player.speed*dt;
      const ny=player.y+dy*player.speed*dt;
      if (nx>1 && nx<MAP-1) player.x=nx;
      if (ny>1 && ny<MAP-1) player.y=ny;
      if (Math.abs(dx)>Math.abs(dy)) player.dir = dx>0?'right':'left';
      else player.dir = dy>0?'down':'up';
    }
    updateCamera(dt);

    // day
    dayTime = (dayTime + dt) % DAY_SECONDS;
    const phase = getDayPhase(dayTime);
    hudTime.textContent = phase;

    // weather
    weather.t += dt;
    if (weather.t > weather.next) {
      weather.t = 0;
      weather.next = 70 + rng()*90;
      const types = ['Clear','Clear','Cloud','Fog','Rain'];
      weather.type = types[Math.floor(rng()*types.length)];
      weather.wind = 0.15 + rng()*0.5;
    }
    hudWeather.textContent = weather.type;

    // birds
    for (const b of birds) {
      b.x += b.vx*dt; b.y += b.vy*dt; b.phase += dt*2;
      if (b.x < -2) b.x = MAP+2; if (b.x > MAP+2) b.x = -2;
      if (b.y < -2) b.y = MAP+2; if (b.y > MAP+2) b.y = -2;
    }

    // rain
    if (weather.type === 'Rain') {
      if (rainDrops.length < 180) {
        for (let i=0;i<4;i++) rainDrops.push({ x: Math.random()*W, y: Math.random()*H, v: 300+Math.random()*300 });
      }
      for (const r of rainDrops) { r.y += r.v*dt; r.x += weather.wind*30*dt; if (r.y>H) { r.y=-10; r.x=Math.random()*W; } }
    } else {
      rainDrops.length = Math.max(0, rainDrops.length-3);
    }

    // prompt
    const o = getNearbyObject();
    const v = verbFor(o);
    if (o && v) { promptEl.textContent = `[E] ${v} ${o.kind}`; promptEl.classList.remove('hidden'); }
    else promptEl.classList.add('hidden');
  }

  function getDayPhase(t) {
    const p = t / DAY_SECONDS;
    if (p < 0.12) return 'Dawn';
    if (p < 0.28) return 'Morning';
    if (p < 0.45) return 'Midday';
    if (p < 0.62) return 'Afternoon';
    if (p < 0.75) return 'Dusk';
    return 'Night';
  }
  function getDayTint(t) {
    const p = t / DAY_SECONDS;
    if (p < 0.12) return [255,180,140,0.10]; // dawn
    if (p < 0.28) return [255,240,210,0.03];
    if (p < 0.45) return [255,255,255,0.0];
    if (p < 0.62) return [255,220,170,0.05];
    if (p < 0.75) return [255,140,100,0.14]; // dusk
    return [20,30,80,0.28]; // night
  }
  // ---------- Rendering ----------
  function tileColor(type, variant) {
    if (type==='grass') return ['#5a7a4a','#62824f','#527245'][variant%3];
    if (type==='tallgrass') return ['#6a8a52','#739358','#618048'][variant%3];
    if (type==='dirt') return ['#8a7258','#947a60','#806850'][variant%3];
    if (type==='water') return ['#5a8aa8','#6494b0','#50809e'][variant%3];
    return '#666';
  }

  function drawDiamond(x,y,w,h,fill,stroke) {
    ctx.beginPath();
    ctx.moveTo(x, y-h/2);
    ctx.lineTo(x+w/2, y);
    ctx.lineTo(x, y+h/2);
    ctx.lineTo(x-w/2, y);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
  }

  function drawTile(tx,ty,tile) {
    const p = isoToScreen(tx,ty);
    const z = lean ? 1.18 : 1;
    const tw=TILE_W*z, th=TILE_H*z;
    if (p.x < -tw || p.x > W+tw || p.y < -th || p.y > H+th) return;
    const base = tileColor(tile.type, tile.variant);
    drawDiamond(p.x, p.y, tw, th, base);
    // water shimmer
    if (tile.type==='water') {
      ctx.globalAlpha = 0.15;
      drawDiamond(p.x, p.y-2*z, tw*0.6, th*0.4, '#b8d8e8');
      ctx.globalAlpha = 1;
    }
  }

  function drawObject(o) {
    const p = isoToScreen(o.x+0.5, o.y+0.5);
    const z = lean ? 1.18 : 1;
    const x=p.x, y=p.y;
    ctx.save();
    if (o.kind==='cottage') {
      ctx.fillStyle='#7a5a40'; ctx.fillRect(x-28*z,y-52*z,56*z,40*z);
      ctx.fillStyle='#6a4a35'; ctx.beginPath(); ctx.moveTo(x-34*z,y-52*z); ctx.lineTo(x,y-78*z); ctx.lineTo(x+34*z,y-52*z); ctx.closePath(); ctx.fill();
      ctx.fillStyle='#d8c890'; ctx.fillRect(x-8*z,y-32*z,16*z,20*z);
      ctx.fillStyle='#ffe8a0'; ctx.globalAlpha=0.8; ctx.fillRect(x+12*z,y-44*z,10*z,10*z); ctx.globalAlpha=1;
    } else if (o.kind==='well') {
      ctx.fillStyle='#888'; ctx.fillRect(x-10*z,y-18*z,20*z,14*z);
      ctx.strokeStyle='#666'; ctx.lineWidth=2*z; ctx.strokeRect(x-10*z,y-18*z,20*z,14*z);
      ctx.fillStyle='#5a4a3a'; ctx.fillRect(x-12*z,y-34*z,3*z,20*z); ctx.fillRect(x+9*z,y-34*z,3*z,20*z);
      ctx.fillRect(x-12*z,y-36*z,24*z,4*z);
    } else if (o.kind==='radio') {
      ctx.fillStyle='#6a5040'; ctx.fillRect(x-10*z,y-14*z,20*z,12*z);
      ctx.fillStyle=o.on?'#a8e0a0':'#555'; ctx.fillRect(x-6*z,y-10*z,5*z,5*z);
      ctx.strokeStyle='#444'; ctx.beginPath(); ctx.moveTo(x+6*z,y-14*z); ctx.lineTo(x+10*z,y-22*z); ctx.stroke();
      if (o.on) { ctx.strokeStyle='rgba(168,224,160,0.3)'; ctx.beginPath(); ctx.arc(x,y-8*z,18*z,0,Math.PI*2); ctx.stroke(); }
    } else if (o.kind==='lantern') {
      ctx.fillStyle='#555'; ctx.fillRect(x-2*z,y-24*z,4*z,20*z);
      ctx.fillStyle=o.lit?'#ffe8a0':'#777'; ctx.beginPath(); ctx.arc(x,y-28*z,6*z,0,Math.PI*2); ctx.fill();
      if (o.lit) { ctx.globalAlpha=0.15; ctx.fillStyle='#ffe8a0'; ctx.beginPath(); ctx.arc(x,y-28*z,22*z,0,Math.PI*2); ctx.fill(); ctx.globalAlpha=1; }
    } else if (o.kind==='fence') {
      ctx.fillStyle='#8a7058'; ctx.fillRect(x-12*z,y-12*z,24*z,4*z); ctx.fillRect(x-8*z,y-20*z,4*z,18*z); ctx.fillRect(x+4*z,y-20*z,4*z,18*z);
    } else if (o.kind==='tree') {
      ctx.fillStyle='#6a5038'; ctx.fillRect(x-4*z,y-24*z,8*z,24*z);
      ctx.fillStyle='#4a7a3a'; ctx.beginPath(); ctx.arc(x,y-36*z,18*z,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='#5a8a48'; ctx.beginPath(); ctx.arc(x-5*z,y-42*z,12*z,0,Math.PI*2); ctx.fill();
    } else if (o.kind==='bush') {
      ctx.fillStyle='#4a7a3a'; ctx.beginPath(); ctx.arc(x,y-10*z,12*z,0,Math.PI*2); ctx.fill();
    } else if (o.kind==='rock') {
      ctx.fillStyle='#8a8a88'; ctx.beginPath(); ctx.ellipse(x,y-6*z,10*z,7*z,0,0,Math.PI*2); ctx.fill();
    } else if (o.kind==='flower') {
      ctx.strokeStyle='#5a8a48'; ctx.lineWidth=2*z; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(x,y-12*z); ctx.stroke();
      ctx.fillStyle=o.grown?'#f0a8c0':'#7a9a68'; ctx.beginPath(); ctx.arc(x,y-14*z,5*z,0,Math.PI*2); ctx.fill();
    } else if (o.kind==='stump') {
      ctx.fillStyle='#7a6048'; ctx.fillRect(x-8*z,y-10*z,16*z,10*z);
      ctx.fillStyle='#9a8068'; ctx.beginPath(); ctx.ellipse(x,y-10*z,8*z,4*z,0,0,Math.PI*2); ctx.fill();
    } else if (o.kind==='log') {
      ctx.fillStyle='#7a6048'; ctx.fillRect(x-14*z,y-8*z,28*z,8*z);
      ctx.fillStyle='#8a7058'; ctx.beginPath(); ctx.ellipse(x-14*z,y-4*z,4*z,4*z,0,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
  }

  function drawPlayer() {
    const p = isoToScreen(player.x, player.y);
    const z = lean ? 1.18 : 1;
    const x=p.x, y=p.y;
    // shadow
    ctx.fillStyle='rgba(0,0,0,0.2)';
    ctx.beginPath(); ctx.ellipse(x,y+2*z,10*z,5*z,0,0,Math.PI*2); ctx.fill();
    // body
    ctx.fillStyle='#6a8a98';
    ctx.fillRect(x-6*z,y-26*z,12*z,16*z);
    // head
    ctx.fillStyle='#e8c8a0';
    ctx.beginPath(); ctx.arc(x,y-32*z,7*z,0,Math.PI*2); ctx.fill();
    // hat
    ctx.fillStyle='#8a7058';
    ctx.fillRect(x-8*z,y-38*z,16*z,4*z);
    ctx.fillRect(x-5*z,y-42*z,10*z,5*z);
    // legs
    ctx.fillStyle='#5a5a68';
    const step = player.moving ? Math.sin(Date.now()*0.01)*3*z : 0;
    ctx.fillRect(x-5*z,y-10*z+step,4*z,10*z);
    ctx.fillRect(x+1*z,y-10*z-step,4*z,10*z);
  }

  function render() {
    const W=canvas.width, H=canvas.height;
    ctx.clearRect(0,0,W,H);
    // sky bg
    ctx.fillStyle='#b8d4c0';
    ctx.fillRect(0,0,W,H);

    // tiles
    for (let y=0;y<MAP;y++) for (let x=0;x<MAP;x++) drawTile(x,y,world.tiles[y][x]);

    // objects + player sorted by y+x
    const drawables = [];
    for (const o of world.objects) drawables.push({ sy:o.x+o.y+1, draw:()=>drawObject(o) });
    drawables.push({ sy:player.x+player.y, draw:()=>drawPlayer() });
    // birds
    for (const b of birds) drawables.push({ sy:b.x+b.y-2, draw:()=>drawBird(b) });
    drawables.sort((a,b)=>a.sy-b.sy);
    for (const d of drawables) d.draw();

    // weather overlays
    if (weather.type==='Fog') {
      ctx.fillStyle='rgba(220,230,225,0.18)';
      ctx.fillRect(0,0,W,H);
    }
    if (weather.type==='Cloud') {
      ctx.fillStyle='rgba(180,190,200,0.08)';
      ctx.fillRect(0,0,W,H);
    }
    if (weather.type==='Rain') {
      ctx.strokeStyle='rgba(180,210,230,0.35)';
      ctx.lineWidth=1;
      for (const r of rainDrops) {
        ctx.beginPath(); ctx.moveTo(r.x,r.y); ctx.lineTo(r.x+weather.wind*2,r.y+10); ctx.stroke();
      }
      ctx.fillStyle='rgba(100,120,140,0.08)';
      ctx.fillRect(0,0,W,H);
    }

    // day/night tint
    const tint = getDayTint(dayTime);
    if (tint[3]>0) {
      ctx.fillStyle=`rgba(${tint[0]},${tint[1]},${tint[2]},${tint[3]})`;
      ctx.fillRect(0,0,W,H);
    }

    // lantern glow at night
    if (getDayPhase(dayTime)==='Night' || getDayPhase(dayTime)==='Dusk') {
      for (const o of world.objects) {
        if (o.kind==='lantern' && o.lit) {
          const p=isoToScreen(o.x+0.5,o.y+0.5);
          const g=ctx.createRadialGradient(p.x,p.y-28,p.x,p.y-28,90);
          g.addColorStop(0,'rgba(255,232,160,0.18)');
          g.addColorStop(1,'rgba(255,232,160,0)');
          ctx.fillStyle=g; ctx.fillRect(p.x-100,p.y-120,200,200);
        }
      }
    }
  }

  function drawBird(b) {
    const p = isoToScreen(b.x,b.y);
    const z = lean ? 1.18 : 1;
    const flap = Math.sin(b.phase)*4*z;
    ctx.strokeStyle='rgba(60,60,60,0.6)';
    ctx.lineWidth=1.5;
    ctx.beginPath();
    ctx.moveTo(p.x-6*z,p.y-30*z+flap);
    ctx.lineTo(p.x,p.y-28*z);
    ctx.lineTo(p.x+6*z,p.y-30*z+flap);
    ctx.stroke();
  }

  // ---------- Loop ----------
  function loop(ts) {
    if (!last) last=ts;
    const dt = Math.min((ts-last)/1000, 0.05);
    last=ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // ---------- Resize canvas resolution ----------
  function resizeCanvas() {
    // keep internal resolution fixed for pixel look, CSS handles display size
  }

  // Init
  buildWorld();
  resizeCanvas();
  requestAnimationFrame(loop);
})();
