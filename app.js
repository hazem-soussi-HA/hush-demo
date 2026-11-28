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

  // Seeded RNG
  function mulberry32(a){return function(){let t=a+=0x6D2B79F5;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296;};}
  let seed = Math.floor(Math.random()*999999);
  let rng = mulberry32(seed);

  // State
  const state = {
    artifacts: 0,
    totalArtifacts: 3,
    threat: 'Low',
    zone: 'Forest Edge',
    over: false,
    won: false,
    msg: '',
    msgT: 0
  };

  // Renderer/scene
  const scene = new THREE_REF.Scene();
  scene.fog = new THREE_REF.FogExp2(0x0a1018, 0.035);
  scene.background = new THREE_REF.Color(0x0a1018);

  const camera = new THREE_REF.PerspectiveCamera(70, 1, 0.1, 120);
  camera.position.set(0, 1.7, 8);

  const renderer = new THREE_REF.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE_REF.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.innerHTML = '';
  container.appendChild(renderer.domElement);

  // Lights
  scene.add(new THREE_REF.AmbientLight(0x405060, 0.55));
  const moon = new THREE_REF.DirectionalLight(0x8fb4ff, 0.8);
  moon.position.set(-10, 18, 10);
  moon.castShadow = true;
  moon.shadow.mapSize.set(1024, 1024);
  moon.shadow.camera.left = -25; moon.shadow.camera.right = 25;
  moon.shadow.camera.top = 25; moon.shadow.camera.bottom = -25;
  scene.add(moon);
  const playerLight = new THREE_REF.PointLight(0xffd8a0, 1.2, 12, 2);
  playerLight.position.set(0, 2, 0);
  scene.add(playerLight);

  // Ground
  const groundMat = new THREE_REF.MeshStandardMaterial({ color: 0x1b241d, roughness: 1, metalness: 0 });
  const ground = new THREE_REF.Mesh(new THREE_REF.PlaneGeometry(120, 120), groundMat);
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Path
  const path = new THREE_REF.Mesh(new THREE_REF.PlaneGeometry(3, 60), new THREE_REF.MeshStandardMaterial({ color: 0x2a2a28, roughness: 1 }));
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
  const artifacts = [];
  let shadowCreature = null;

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
    const m = new THREE_REF.Mesh(new THREE_REF.DodecahedronGeometry(0.5*s,0), new THREE_REF.MeshStandardMaterial({color:0x5a6068, roughness:0.95}));
    m.position.set(x,0.35*s,z); m.scale.y=0.7; m.castShadow=true; m.receiveShadow=true; m.userData.dynamic=true; scene.add(m); addCollider(x,z,0.45*s);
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

  function makeArtifact(x,z,id){
    const g=new THREE_REF.Group();
    const gem=new THREE_REF.Mesh(new THREE_REF.OctahedronGeometry(0.28,0), new THREE_REF.MeshStandardMaterial({color:0x7ef0ff, emissive:0x44ddee, emissiveIntensity:1.2, roughness:0.2, metalness:0.3}));
    gem.position.y=1.0; gem.castShadow=true;
    const light=new THREE_REF.PointLight(0x66e0ff,1.2,6,2);
    light.position.y=1.0;
    g.add(gem,light); g.position.set(x,0,z); g.userData.dynamic=true; scene.add(g);
    artifacts.push({id, g, gem, light, x, z, taken:false});
    interactables.push({type:'artifact', ref: artifacts[artifacts.length-1], x, z, r:1.5, label:'Collect Artifact'});
  }

  function buildWorld(){
    // clear old
    for (let i=scene.children.length-1;i>=0;i--){
      const o=scene.children[i];
      if (o.userData && o.userData.dynamic) scene.remove(o);
    }
    colliders.length=0; interactables.length=0; artifacts.length=0;
    rng = mulberry32(seed);
    state.artifacts=0; state.threat='Low'; state.zone='Forest Edge'; state.over=false; state.won=false;
    hudSeed.textContent = String(seed);
    hudActs.textContent = `0/${state.totalArtifacts}`;
    hudThreat.textContent = state.threat;
    hudZone.textContent = state.zone;

    // trees
    for (let i=0;i<90;i++){
      const x=(rng()-0.5)*70, z=(rng()-0.5)*70;
      if (Math.abs(x)<4 && Math.abs(z-8)<4) continue;
      if (Math.abs(x)<5 && z>-15 && z<15) continue;
      makeTree(x,z,0.7+rng()*0.8);
    }
    for (let i=0;i<20;i++) makeRock((rng()-0.5)*50,(rng()-0.5)*50,0.6+rng()*1.1);
    makeCottage(-8,-10);
    makeLantern(2,4); makeLantern(-2,4); makeLantern(0,-6);

    // artifacts
    const spots=[[10,-12],[-14,8],[16,14]];
    for (let i=0;i<spots.length;i++) makeArtifact(spots[i][0], spots[i][1], i+1);

    // shadow creature
    const sg=new THREE_REF.Group();
    const body=new THREE_REF.Mesh(new THREE_REF.CapsuleGeometry(0.45,1.2,4,8), new THREE_REF.MeshStandardMaterial({color:0x111111, roughness:1, emissive:0x220000, emissiveIntensity:0.3}));
    body.position.y=1.1;
    const eyes=new THREE_REF.Mesh(new THREE_REF.SphereGeometry(0.06,8,8), new THREE_REF.MeshStandardMaterial({color:0xff3333, emissive:0xff0000, emissiveIntensity:2}));
    eyes.position.set(0,1.55,0.35);
    const eyes2=eyes.clone(); eyes2.position.set(0.18,1.55,0.32); eyes.position.set(-0.18,1.55,0.32);
    const sl=new THREE_REF.PointLight(0xff2222,0.8,8,2); sl.position.y=1.5;
    sg.add(body,eyes,eyes2,sl); sg.position.set(12,0,-12); sg.userData.dynamic=true; scene.add(sg);
    shadowCreature = { g: sg, speed: 1.6, angle: rng()*Math.PI*2 };

    player.pos.set(0,1.7,10); player.yaw=Math.PI; player.pitch=0;
  }
  // Input
  window.addEventListener('keydown', (e) => { keys[e.code] = true; if (e.code==='KeyE') tryInteract(); });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  container.addEventListener('click', () => { if (!pointerLocked) container.requestPointerLock?.(); });
  document.addEventListener('pointerlockchange', () => { pointerLocked = document.pointerLockElement === container; });
  document.addEventListener('mousemove', (e) => {
    if (!pointerLocked) return;
    player.yaw -= e.movementX * 0.0022;
    player.pitch -= e.movementY * 0.0020;
    player.pitch = Math.max(-1.2, Math.min(1.2, player.pitch));
  });

  function tryInteract(){
    if (state.over) return;
    for (const it of interactables) {
      if (it.type==='artifact' && !it.ref.taken) {
        const dx = player.pos.x - it.x, dz = player.pos.z - it.z;
        if (Math.sqrt(dx*dx+dz*dz) < it.r) {
          it.ref.taken = true;
          it.ref.g.visible = false;
          state.artifacts++;
          hudActs.textContent = `${state.artifacts}/${state.totalArtifacts}`;
          flashMsg(`Artifact collected (${state.artifacts}/${state.totalArtifacts})`);
          if (state.artifacts >= state.totalArtifacts) {
            state.won = true; state.over = true;
            flashMsg('You escaped the Hush. All artifacts recovered.');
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
    let mx = (strafe*cos - forward*sin) * speed * dt;
    let mz = (strafe*sin + forward*cos) * speed * dt;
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

    // zone/threat
    const dCottage = Math.hypot(player.pos.x - (-8), player.pos.z - (-10));
    state.zone = dCottage < 8 ? 'Cottage' : (Math.abs(player.pos.z) < 4 ? 'Path' : 'Deep Forest');
    hudZone.textContent = state.zone;

    // artifacts bob
    const t = performance.now()*0.001;
    for (const a of artifacts) {
      if (a.taken) continue;
      a.gem.position.y = 1.0 + Math.sin(t*2 + a.id)*0.12;
      a.gem.rotation.y += dt*1.5;
    }

    // shadow creature
    if (shadowCreature) {
      const sc = shadowCreature;
      const toP = new THREE_REF.Vector3().subVectors(player.pos, sc.g.position);
      toP.y = 0;
      const dist = toP.length();
      if (dist < 18) {
        toP.normalize();
        sc.g.position.addScaledVector(toP, sc.speed * dt * (dist < 8 ? 1.4 : 1.0));
        sc.g.lookAt(player.pos.x, 0, player.pos.z);
        state.threat = dist < 6 ? 'High' : 'Medium';
      } else {
        sc.angle += dt*0.3;
        sc.g.position.x += Math.cos(sc.angle)*dt*0.8;
        sc.g.position.z += Math.sin(sc.angle)*dt*0.8;
        state.threat = 'Low';
      }
      hudThreat.textContent = state.threat;
      if (dist < 1.6) {
        state.over = true; state.won = false;
        flashMsg('The shadow found you. Press New Seed to try again.');
      }
    }

    // prompt for nearby artifact
    let near = null;
    for (const it of interactables) {
      if (it.type==='artifact' && !it.ref.taken) {
        const d = Math.hypot(player.pos.x-it.x, player.pos.z-it.z);
        if (d < it.r) near = it;
      }
    }
    if (!state.over) {
      if (near) { promptEl.textContent = '[E] Collect Artifact'; promptEl.classList.remove('hidden'); }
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
