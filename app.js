(() => {
  'use strict';
  // Hush 3D Thriller Demo - encapsulated
  const THREE_REF = window.THREE;
  if (!THREE_REF) return;

  const $ = (id) => document.getElementById(id);
  const container = $('game');
  const promptEl = $('prompt');
  const hudSeed = $('hud-seed');
  const hudZone = $('hud-time');
  const hudThreat = $('hud-weather');
  const hudActs = $('hud-acts');
  const newSeedBtn = $('new-seed-btn');
  const overlay = $('overlay');
  const playBtn = $('play-btn');
  const crosshair = $('crosshair');

  // Seeded RNG
  function mulberry32(a){return function(){let t=a+=0x6D2B79F5;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
  let seed = Math.floor(Math.random()*999999);
  let rng = mulberry32(seed);

  // State
  const REWARDS = [
    "You are doing great. One step at a time.",
    "Breathe in calm, breathe out stress.",
    "Small progress is still progress.",
    "You are stronger than you think.",
    "You deserve peace and kindness."
  ];
  const state = {
    rewards: 0,
    totalRewards: 5,
    mood: 'Calm',
    zone: 'Sunny Garden',
    over: false,
    won: false,
    msg: '',
    msgT: 0
  };

  // Renderer/scene
  const scene = new THREE_REF.Scene();
  scene.fog = new THREE_REF.FogExp2(0xcfe8ff, 0.012);
  scene.background = new THREE_REF.Color(0xcfe8ff);

  const camera = new THREE_REF.PerspectiveCamera(70, 1, 0.1, 140);
  camera.position.set(0, 1.7, 8);

  const renderer = new THREE_REF.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE_REF.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  // Lights
  scene.add(new THREE_REF.HemisphereLight(0xdff3ff, 0x8fc46f, 0.65));
  scene.add(new THREE_REF.AmbientLight(0xffffff, 0.35));
  const sun = new THREE_REF.DirectionalLight(0xfff2cc, 1.05);
  sun.position.set(12, 20, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(512, 512);
  sun.shadow.camera.left = -25; sun.shadow.camera.right = 25;
  sun.shadow.camera.top = 25; sun.shadow.camera.bottom = -25;
  scene.add(sun);
  const playerLight = new THREE_REF.PointLight(0xfff0c0, 0.45, 9, 2);
  playerLight.position.set(0, 2, 0);
  scene.add(playerLight);

  // Ground
  const groundMat = new THREE_REF.MeshStandardMaterial({ color: 0x8fc46f, roughness: 1, metalness: 0 });
  const ground = new THREE_REF.Mesh(new THREE_REF.PlaneGeometry(140, 140), groundMat);
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Path
  const path = new THREE_REF.Mesh(new THREE_REF.PlaneGeometry(3.2, 70), new THREE_REF.MeshStandardMaterial({ color: 0xe5d2a8, roughness: 1 }));
  path.rotation.x = -Math.PI/2;
  path.position.y = 0.01;
  scene.add(path);

  // Player
  const player = { pos: new THREE_REF.Vector3(0, 1.7, 8), yaw: 0, pitch: 0, vel: new THREE_REF.Vector3(), speed: 4.2, sprint: 7.0 };
  const keys = {};
  let pointerLocked = false;

  // World objects
  const colliders = [];
  const interactables = [];
  const rewardItems = [];
  let butterflies = [];

  function addCollider(x,z,r){ colliders.push({x,z,r}); }

  function makeTree(x,z,s=1){
    const g = new THREE_REF.Group();
    const trunk = new THREE_REF.Mesh(new THREE_REF.CylinderGeometry(0.18*s,0.28*s,2.2*s,8), new THREE_REF.MeshStandardMaterial({color:0x3a2a1f, roughness:1}));
    trunk.position.y = 1.1*s; trunk.castShadow = true; trunk.receiveShadow = true;
    const leaves = new THREE_REF.Mesh(new THREE_REF.ConeGeometry(1.1*s,3.2*s,8), new THREE_REF.MeshStandardMaterial({color:0x1f3a28, roughness:1}));
    leaves.position.y = 3.0*s; leaves.castShadow = true;
    g.add(trunk, leaves); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
    addCollider(x,z,0.45*s);
  }

  function makeRock(x,z,s=1){
    const m = new THREE_REF.Mesh(new THREE_REF.DodecahedronGeometry(0.5*s,0), new THREE_REF.MeshStandardMaterial({color:0x7a8088, roughness:0.95}));
    m.position.set(x,0.35*s,z); m.scale.y=0.7; m.castShadow=true; m.receiveShadow=true; m.userData.dynamic=true; scene.add(m); addCollider(x,z,0.45*s);
  }

  function makeFlower(x,z){
    const g = new THREE_REF.Group();
    const stem = new THREE_REF.Mesh(new THREE_REF.CylinderGeometry(0.03,0.03,0.45,6), new THREE_REF.MeshStandardMaterial({color:0x5a9a52, roughness:1}));
    stem.position.y = 0.22;
    const petal = new THREE_REF.Mesh(new THREE_REF.SphereGeometry(0.1,8,8), new THREE_REF.MeshStandardMaterial({color: rng()>0.5?0xffc0cb:0xfff3a0, roughness:0.8}));
    petal.position.y = 0.48;
    g.add(stem, petal); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
  }

  function makeLantern(x,z){
    const g=new THREE_REF.Group();
    const pole=new THREE_REF.Mesh(new THREE_REF.CylinderGeometry(0.05,0.05,2.2,8), new THREE_REF.MeshStandardMaterial({color:0x333333,roughness:0.8}));
    pole.position.y=1.1;
    const bulb=new THREE_REF.Mesh(new THREE_REF.SphereGeometry(0.16,12,12), new THREE_REF.MeshStandardMaterial({color:0xffe0a0, emissive:0xffcc66, emissiveIntensity:1.5}));
    bulb.position.y=2.2;
    const light=new THREE_REF.PointLight(0xffcc77,1.4,10,2);
    light.position.y=2.2; light.castShadow=false;
    g.add(pole,bulb,light); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
    addCollider(x,z,0.2);
  }

  function makeCottage(x,z){
    const g=new THREE_REF.Group();
    const base=new THREE_REF.Mesh(new THREE_REF.BoxGeometry(4,2.2,3.2), new THREE_REF.MeshStandardMaterial({color:0x4a3528, roughness:1}));
    base.position.y=1.1; base.castShadow=true; base.receiveShadow=true;
    const roof=new THREE_REF.Mesh(new THREE_REF.ConeGeometry(3.2,1.8,4), new THREE_REF.MeshStandardMaterial({color:0x2a1f18, roughness:1}));
    roof.position.y=3.1; roof.rotation.y=Math.PI/4; roof.castShadow=true;
    const win=new THREE_REF.Mesh(new THREE_REF.PlaneGeometry(0.7,0.7), new THREE_REF.MeshStandardMaterial({color:0xffdd99, emissive:0xffcc66, emissiveIntensity:0.8}));
    win.position.set(0.8,1.3,1.61);
    g.add(base,roof,win); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
    addCollider(x,z,1.8);
  }

  function makeReward(x,z,id,msg){
    const g=new THREE_REF.Group();
    const orb=new THREE_REF.Mesh(new THREE_REF.SphereGeometry(0.32,20,20), new THREE_REF.MeshStandardMaterial({color:0xfff1a8, emissive:0xffd45a, emissiveIntensity:1.4, roughness:0.25, metalness:0.1}));
    orb.position.y=1.0; orb.castShadow=true;
    const ring=new THREE_REF.Mesh(new THREE_REF.TorusGeometry(0.48,0.03,12,32), new THREE_REF.MeshStandardMaterial({color:0xffffff, emissive:0xfff2b0, emissiveIntensity:0.8}));
    ring.position.y=1.0; ring.rotation.x=Math.PI/2;
    const light=new THREE_REF.PointLight(0xffe08a,1.3,7,2);
    light.position.y=1.0;
    g.add(orb,ring,light); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
    rewardItems.push({id, g, orb, ring, light, x, z, taken:false, msg});
    interactables.push({type:'reward', ref: rewardItems[rewardItems.length-1], x, z, r:1.6, label:'Collect Light'});
  }

  function buildWorld(){
    // clear old
    for (let i=scene.children.length-1;i>=0;i--){
      const o=scene.children[i];
      if (o.userData && o.userData.dynamic) scene.remove(o);
    }
    colliders.length=0; interactables.length=0; rewardItems.length=0; butterflies.length=0;
    rng = mulberry32(seed);
    state.rewards=0; state.mood='Calm'; state.zone='Sunny Garden'; state.over=false; state.won=false; state.msg=''; state.msgT=0;
    hudSeed.textContent = String(seed);
    hudActs.textContent = `0/${state.totalRewards}`;
    hudThreat.textContent = state.mood;
    hudZone.textContent = state.zone;

    // trees & nature
    for (let i=0;i<70;i++){
      const x=(rng()-0.5)*70, z=(rng()-0.5)*70;
      if (Math.abs(x)<4 && Math.abs(z-8)<4) continue;
      if (Math.abs(x)<5 && z>-15 && z<15) continue;
      makeTree(x,z,0.7+rng()*0.8);
    }
    for (let i=0;i<18;i++) makeRock((rng()-0.5)*45,(rng()-0.5)*45,0.5+rng()*0.9);
    for (let i=0;i<28;i++) { const fx=(rng()-0.5)*50, fz=(rng()-0.5)*50; if (Math.abs(fx)<3 && Math.abs(fz-8)<3) continue; makeFlower(fx,fz); }
    makeCottage(-8,-10);
    makeLantern(2,4); makeLantern(-2,4); makeLantern(0,-6); makeLantern(6,-2);

    // rewards
    const spots=[[10,-12],[-14,8],[16,14],[-6,16],[0,-18]];
    for (let i=0;i<spots.length;i++) makeReward(spots[i][0], spots[i][1], i+1, REWARDS[i % REWARDS.length]);

    // butterflies / floating calm particles
    for (let i=0;i<14;i++){
      const b=new THREE_REF.Mesh(new THREE_REF.SphereGeometry(0.08,8,8), new THREE_REF.MeshStandardMaterial({color: i%2?0xffc6d9:0xaee8ff, emissive: i%2?0xff9fc0:0x8fd8ff, emissiveIntensity:0.8}));
      const bx=(rng()-0.5)*30, by=1.2+rng()*2.2, bz=(rng()-0.5)*30;
      b.position.set(bx,by,bz); b.userData.dynamic=true; scene.add(b);
      butterflies.push({m:b, baseY:by, phase:rng()*Math.PI*2, r:1+rng()*2, x:bx, z:bz, s:0.4+rng()*0.6});
    }

    player.pos.set(0,1.7,10); player.yaw=Math.PI; player.pitch=0;
    flashMsg("Welcome to Hush. Explore gently and collect light rewards.");
  }
  // Input
  window.addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code==='KeyE') tryInteract(); });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  function enterPlay() { container.requestPointerLock?.(); }
  playBtn?.addEventListener('click', enterPlay);
  container.addEventListener('click', () => { if (!pointerLocked) enterPlay(); });
  document.addEventListener('pointerlockchange', () => {
    pointerLocked = document.pointerLockElement === container;
    overlay?.classList.toggle('hidden', pointerLocked);
    crosshair?.classList.toggle('hidden', !pointerLocked);
  });
  document.addEventListener('mousemove', (e) => {
    if (!pointerLocked) return;
    player.yaw -= e.movementX * 0.0022;
    player.pitch -= e.movementY * 0.0020;
    player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch));
  });

  function tryInteract(){
    if (state.over) return;
    for (const it of interactables) {
      if (it.type==='reward' && !it.ref.taken) {
        const dx = player.pos.x - it.x, dz = player.pos.z - it.z;
        if (Math.sqrt(dx*dx+dz*dz) < it.r) {
          it.ref.taken = true;
          it.ref.g.visible = false;
          state.rewards++;
          hudActs.textContent = `${state.rewards}/${state.totalRewards}`;
          flashMsg(it.ref.msg);
          if (state.rewards >= state.totalRewards) {
            state.won = true; state.over = true;
            flashMsg('You collected all the light. Take a deep breath — you did beautifully.');
          }
          return;
        }
      }
    }
  }

  function flashMsg(msg){ state.msg = msg; state.msgT = 3.5; promptEl.textContent = msg; promptEl.classList.remove('hidden'); }

  function collides(x,z){
    for (const c of colliders) {
      const dx=x-c.x, dz=z-c.z;
      if (dx*dx+dz*dz < (c.r+0.35)*(c.r+0.35)) return true;
    }
    return Math.abs(x)>35 || Math.abs(z)>35;
  }

  function update(dt){
    if (state.over) return;
    const forward = (keys['KeyW']||keys['ArrowUp']?1:0) - (keys['KeyS']||keys['ArrowDown']?1:0);
    const strafe = (keys['KeyD']||keys['ArrowRight']?1:0) - (keys['KeyA']||keys['ArrowLeft']?1:0);
    const speed = (keys['ShiftLeft']||keys['ShiftRight']) ? player.sprint : player.speed;
    const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
    let mx = (strafe * cos - forward * sin) * speed * dt;
    let mz = (strafe * sin - forward * cos) * speed * dt;
    const nx = player.pos.x + mx;
    const nz = player.pos.z + mz;
    if (!collides(nx, player.pos.z)) player.pos.x = nx;
    if (!collides(player.pos.x, nz)) player.pos.z = nz;

    camera.position.set(player.pos.x, 1.7, player.pos.z);
    const look = new THREE_REF.Vector3(
      player.pos.x - Math.sin(player.yaw)*Math.cos(player.pitch),
      1.7 + Math.sin(player.pitch),
      player.pos.z - Math.cos(player.yaw)*Math.cos(player.pitch)
    );
    camera.lookAt(look);
    playerLight.position.set(player.pos.x, 2.2, player.pos.z);

    // zone/mood
    const dCottage = Math.hypot(player.pos.x - (-8), player.pos.z - (-10));
    state.zone = dCottage < 8 ? 'Cozy Cottage' : (Math.abs(player.pos.z) < 4 ? 'Sunny Path' : 'Peaceful Meadow');
    hudZone.textContent = state.zone;
    state.mood = state.rewards >= 4 ? 'Radiant' : state.rewards >= 2 ? 'Bright' : 'Calm';
    hudThreat.textContent = state.mood;

    // rewards bob
    const t = performance.now()*0.001;
    for (const r of rewardItems) {
      if (r.taken) continue;
      r.orb.position.y = 1.0 + Math.sin(t*1.8 + r.id)*0.14;
      r.ring.position.y = r.orb.position.y;
      r.ring.rotation.z += dt*0.8;
      r.orb.rotation.y += dt*1.2;
    }

    // butterflies
    for (const b of butterflies) {
      b.phase += dt*b.s;
      b.m.position.x = b.x + Math.cos(b.phase)*b.r;
      b.m.position.z = b.z + Math.sin(b.phase)*b.r;
      b.m.position.y = b.baseY + Math.sin(b.phase*1.7)*0.25;
    }

    // prompt for nearby reward
    let near = null;
    for (const it of interactables) {
      if (it.type==='reward' && !it.ref.taken) {
        const d = Math.hypot(player.pos.x-it.x, player.pos.z-it.z);
        if (d < it.r) near = it;
      }
    }
    if (!state.over) {
      if (near) { promptEl.textContent = '[E] Collect Light Reward'; promptEl.classList.remove('hidden'); }
      else if (state.msgT <= 0) promptEl.classList.add('hidden');
    }

    if (state.msgT > 0) { state.msgT -= dt; if (state.msgT <= 0 && !state.over) promptEl.classList.add('hidden'); }
  }

  function resize(){
    const w = container.clientWidth || 960;
    const h = container.clientHeight || 560;
    renderer.setSize(w, h, true);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  newSeedBtn.addEventListener('click', () => { seed = Math.floor(Math.random()*999999); buildWorld(); });

  let last = 0;
  function loop(ts){
    if (!last) last = ts;
    const dt = Math.min((ts-last)/1000, 0.05);
    last = ts;
    update(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }

  buildWorld();
  resize();
  setTimeout(resize, 100);
  setTimeout(resize, 500);
  requestAnimationFrame(loop);
})();
