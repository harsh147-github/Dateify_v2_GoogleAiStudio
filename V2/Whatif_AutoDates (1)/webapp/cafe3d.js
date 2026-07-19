/* ============================================================
   Dateify — Screen 6 live café, rendered in 3D
   ------------------------------------------------------------
   Loads the café .glb as an isometric backdrop and seats two
   low-poly ragdoll agents (the user's "mini-you" + the current
   date) at a candle-lit bistro table. date.js drives it through
   window.DateifyCafe3D: talk(), say(), hush(), emote(),
   seatCandidate(), setYou().

   Bundled to a classic script (see scripts/bundle-three.mjs) so it
   runs in the Android WebView without import-maps/ESM.
   ============================================================ */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createSimsAgent, readUserLook } from './sims-agent.js';

const CFG = {
  glb: 'assets/cafe.glb',
  cafeFitMax: 18,
  camDist: 3.8,
  camHeight: 2.85,
  tableTop: 0.95,
  seatDX: 0.92,
  seatDZ: 0.28
};

const Cafe = (function () {
  let renderer, scene, camera, clock;
  let canvas;
  let cafeModel = null;
  let started = false;
  let camBase, tgtBase;

  const agents = { you: null, them: null };
  const state = {
    you: readUserLook(),
    them: { skin: '#e7bd92', hair: '#1c1714', shirt: '#ff5876', initial: '·', fem: true, glasses: false },
    talking: { you: false, them: false }
  };

  let readyResolve;
  const readyPromise = new Promise((r) => (readyResolve = r));

  /* ---------- Sims-style seated agent + speech bubble ---------- */
  function makeSeated(look) {
    const g = createSimsAgent('seated', look);
    const bubble = makeBubble();
    bubble.position.set(0, 1.82, 0);
    bubble.scale.set(1.55, 0.68, 1);
    bubble.visible = false;
    g.add(bubble);
    g.userData.bubble = bubble;
    g.userData.bubbleTimer = null;
    return g;
  }

  /* ---------- speech bubble (canvas sprite) ---------- */
  function makeBubble() {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 220;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(1.7, 0.73, 1);
    sp.userData = { cv, ctx: cv.getContext('2d'), tex };
    return sp;
  }
  function drawBubble(sprite, text) {
    const { cv, ctx, tex } = sprite.userData;
    const w = cv.width, h = cv.height;
    ctx.clearRect(0, 0, w, h);
    const pad = 26, r = 34, bw = w - pad * 2, bh = h - pad * 2 - 22;
    ctx.fillStyle = 'rgba(20,18,16,0.92)';
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 3;
    roundRect(ctx, pad, pad, bw, bh, r); ctx.fill(); ctx.stroke();
    // tail
    ctx.beginPath();
    ctx.moveTo(w / 2 - 22, pad + bh); ctx.lineTo(w / 2 + 22, pad + bh); ctx.lineTo(w / 2, pad + bh + 26);
    ctx.closePath(); ctx.fill();
    // text (wrap)
    ctx.fillStyle = '#f4f1ea';
    ctx.font = '600 34px "Space Grotesk", system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    wrapText(ctx, text, w / 2, pad + bh / 2, bw - 56, 42);
    tex.needsUpdate = true;
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function wrapText(ctx, text, cx, cy, maxW, lh) {
    const words = String(text).split(/\s+/);
    const lines = []; let line = '';
    for (const wd of words) {
      const test = line ? line + ' ' + wd : wd;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = wd; }
      else line = test;
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3);
    const startY = cy - ((shown.length - 1) * lh) / 2;
    shown.forEach((ln, i) => ctx.fillText(ln, cx, startY + i * lh));
  }

  /* ---------- emotes ---------- */
  const emotes = [];
  function emoteTex(type) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 96;
    const c = cv.getContext('2d');
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '72px serif';
    c.fillText(type === 'heart' ? '❤️' : type === 'star' ? '✨' : '💥', 48, 52);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }
  const emoteCache = {};
  function spawnEmote(role, type) {
    const ag = agents[role]; if (!ag) return;
    if (!emoteCache[type]) emoteCache[type] = emoteTex(type);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: emoteCache[type], transparent: true, depthTest: false }));
    sp.scale.set(0.35, 0.35, 1);
    const p = ag.position;
    sp.position.set(p.x + (Math.random() - 0.5) * 0.3, 1.7, p.z + (Math.random() - 0.5) * 0.2);
    sp.userData = { life: 0 };
    fgGroup.add(sp); emotes.push(sp);
  }

  /* ---------- table + props ---------- */
  function buildTable() {
    const grp = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3b27, roughness: 0.6, metalness: 0.05 });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.07, 28), wood);
    top.position.y = CFG.tableTop; top.castShadow = true; top.receiveShadow = true; grp.add(top);
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, CFG.tableTop, 12), wood);
    leg.position.y = CFG.tableTop / 2; grp.add(leg);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.05, 18), wood);
    base.position.y = 0.025; grp.add(base);

    // two cups
    const cupM = new THREE.MeshStandardMaterial({ color: 0xeae0d2, roughness: 0.4 });
    for (const dx of [-0.26, 0.26]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.09, 14), cupM);
      cup.position.set(dx, CFG.tableTop + 0.075, 0.12); grp.add(cup);
    }
    // candle + flame light
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.12, 12), new THREE.MeshStandardMaterial({ color: 0xf3e7c8 }));
    candle.position.set(0, CFG.tableTop + 0.09, -0.05); grp.add(candle);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), new THREE.MeshStandardMaterial({ color: 0xffb347, emissive: 0xff8c1a, emissiveIntensity: 2 }));
    flame.position.set(0, CFG.tableTop + 0.17, -0.05); grp.add(flame);
    const candleLight = new THREE.PointLight(0xffa54d, 1.1, 4, 2);
    candleLight.position.set(0, CFG.tableTop + 0.25, -0.05); grp.add(candleLight);
    grp.userData = { flame, candleLight };
    return grp;
  }

  let tableGrp = null;
  let fgGroup = null;

  /* ---------- init ---------- */
  function init(cv) {
    if (started) return;
    started = true;
    canvas = cv || document.getElementById('cafe3d');
    if (!canvas) return;

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
    resize();
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.38;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x1a1410, 0.028);
    clock = new THREE.Clock();

    camera = new THREE.PerspectiveCamera(36, aspect(), 0.1, 100);
    camera.position.set(CFG.camDist, CFG.camHeight, CFG.camDist);
    camera.lookAt(0, CFG.tableTop + 0.35, 0);
    camBase = camera.position.clone();
    tgtBase = new THREE.Vector3(0, CFG.tableTop + 0.35, 0);

    scene.add(new THREE.AmbientLight(0xfff0e0, 1.15));
    scene.add(new THREE.HemisphereLight(0xfff8ee, 0x3d2e24, 1.05));
    const key = new THREE.DirectionalLight(0xfff4e6, 2.0);
    key.position.set(5, 11, 7); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 30;
    scene.add(key);
    const fillL = new THREE.DirectionalLight(0xffd4a8, 0.95);
    fillL.position.set(-6, 5, -4); scene.add(fillL);
    const rim = new THREE.DirectionalLight(0xa8c8ff, 0.45);
    rim.position.set(0, 4, -8); scene.add(rim);

    // foreground group: table + the two seated agents (scaled to the café)
    fgGroup = new THREE.Group();
    scene.add(fgGroup);

    tableGrp = buildTable();
    fgGroup.add(tableGrp);

    agents.you = makeSeated(state.you);
    agents.you.position.set(-CFG.seatDX, 0, CFG.seatDZ);
    faceCenter(agents.you);
    fgGroup.add(agents.you);

    agents.them = makeSeated(state.them);
    agents.them.position.set(CFG.seatDX, 0, -CFG.seatDZ);
    faceCenter(agents.them);
    fgGroup.add(agents.them);

    // frame with defaults until café loads
    frameScene(8);

    // café backdrop (async)
    loadCafe();

    window.addEventListener('resize', () => { resize(); camera.aspect = aspect(); camera.updateProjectionMatrix(); });

    animate();
    readyResolve(true);
  }

  function faceCenter(ag) {
    const toC = new THREE.Vector3(0, 0, 0).sub(ag.position);
    ag.rotation.y = Math.atan2(toC.x, toC.z);
  }

  // Tunables for composition (iterated against the real model).
  const FRAME = {
    fgScale: 0.245,
    fgX: 0.0,
    fgZ: 0.22,
    fgY: 0.03,
    camDistK: 0.66,
    camX: 0.62, camY: 0.54, camZ: 0.86,
    tgtY: 0.26, tgtZ: 0.1
  };

  function frameScene(S) {
    if (!fgGroup) return;
    fgGroup.scale.setScalar(S * FRAME.fgScale);
    fgGroup.position.set(S * FRAME.fgX, S * FRAME.fgY, S * FRAME.fgZ);
    const d = S * FRAME.camDistK;
    camera.position.set(d * FRAME.camX, d * FRAME.camY, d * FRAME.camZ);
    const target = new THREE.Vector3(fgGroup.position.x, S * FRAME.tgtY, fgGroup.position.z * 0.6 + S * FRAME.tgtZ);
    camera.lookAt(target);
    camBase = camera.position.clone();
    tgtBase = target.clone();
  }

  function loadCafe() {
    const loader = new GLTFLoader();
    loader.load(CFG.glb, (gltf) => {
      cafeModel = gltf.scene;
      cafeModel.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      const box = new THREE.Box3().setFromObject(cafeModel);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      const scale = CFG.cafeFitMax / maxDim;
      cafeModel.scale.setScalar(scale);
      // recompute after scale, then sit its floor at y=0 and center on x/z
      const box2 = new THREE.Box3().setFromObject(cafeModel);
      const c2 = box2.getCenter(new THREE.Vector3());
      cafeModel.position.x -= c2.x;
      cafeModel.position.z -= c2.z;
      cafeModel.position.y -= box2.min.y;
      scene.add(cafeModel);
      frameScene(CFG.cafeFitMax);
      const loaderMsg = document.getElementById('cafeLoader');
      if (loaderMsg) loaderMsg.style.display = 'none';
    }, undefined, () => {
      // no model → keep the table + agents on a simple warm floor
      const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 32), new THREE.MeshStandardMaterial({ color: 0x2a2018 }));
      floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
      frameScene(6);
      const loaderMsg = document.getElementById('cafeLoader');
      if (loaderMsg) loaderMsg.style.display = 'none';
    });
  }

  /* ---------- animation ---------- */
  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    for (const role of ['you', 'them']) {
      const ag = agents[role]; if (!ag) continue;
      const talking = state.talking[role];
      const head = ag.userData.head;
      if (head) {
        head.position.y = ag.userData.baseHeadY + (talking ? Math.sin(t * 9) * 0.018 : Math.sin(t * 1.6 + (role === 'you' ? 0 : 1.5)) * 0.006);
      }
      if (ag.userData.torso) ag.userData.torso.rotation.x = talking ? Math.sin(t * 4) * 0.02 : 0;
    }

    // candle flicker
    if (tableGrp) {
      const fl = tableGrp.userData.candleLight, fm = tableGrp.userData.flame;
      const flick = 0.9 + Math.sin(t * 13) * 0.12 + Math.random() * 0.06;
      if (fl) fl.intensity = flick;
      if (fm) fm.scale.setScalar(0.9 + Math.sin(t * 17) * 0.12);
    }

    // emotes float + fade
    for (let i = emotes.length - 1; i >= 0; i--) {
      const e = emotes[i]; e.userData.life += 0.016;
      e.position.y += 0.012;
      e.material.opacity = Math.max(0, 1 - e.userData.life / 1.4);
      e.scale.setScalar(0.35 + e.userData.life * 0.15);
      if (e.userData.life > 1.4) { fgGroup.remove(e); emotes.splice(i, 1); }
    }

    // gentle camera drift — closer, more intimate framing
    camera.position.x = camBase.x + Math.sin(t * 0.14) * 0.08;
    camera.position.y = camBase.y + Math.sin(t * 0.11) * 0.05;
    camera.position.z = camBase.z + Math.cos(t * 0.1) * 0.06;
    camera.lookAt(tgtBase);

    renderer.render(scene, camera);
  }

  function aspect() { return (canvas.clientWidth || canvas.width) / (canvas.clientHeight || canvas.height); }
  function resize() {
    const w = canvas.clientWidth || canvas.parentElement.clientWidth;
    const h = canvas.clientHeight || canvas.parentElement.clientHeight;
    renderer.setSize(w, h, false);
  }

  /* ---------- reskin ---------- */
  function applyLook(ag, look) {
    if (!ag) return;
    ag.traverse((o) => { if (!o.isMesh || !o.material || !o.material.color) return; });
    // rebuild is simplest for a clean reskin
  }

  function reseat(role, look) {
    if (!agents[role]) return;
    const pos = agents[role].position.clone();
    const rot = agents[role].rotation.y;
    fgGroup.remove(agents[role]);
    state[role] = Object.assign({}, state[role], look);
    agents[role] = makeSeated(state[role]);
    agents[role].position.copy(pos);
    agents[role].rotation.y = rot;
    fgGroup.add(agents[role]);
  }

  /* ---------- public API ---------- */
  return {
    ready: readyPromise,
    init,
    setYou(look) { if (started) reseat('you', look); else state.you = Object.assign({}, state.you, look); },
    seatCandidate(look) {
      // brief fade-in for the new date
      const apply = () => {
        reseat('them', look);
        const ag = agents.them;
        if (ag) { ag.scale.set(0.9, 0.9, 0.9); setTimeout(() => ag && ag.scale.set(1, 1, 1), 200); }
      };
      if (started) apply(); else readyPromise.then(apply);
    },
    talk(role, on) { if (role) state.talking[role] = !!on; },
    say(role, text, dur) {
      const ag = agents[role]; if (!ag) return;
      const b = ag.userData.bubble;
      drawBubble(b, text); b.visible = true;
      clearTimeout(ag.userData.bubbleTimer);
      ag.userData.bubbleTimer = setTimeout(() => { b.visible = false; }, dur || 3000);
    },
    hush(role) { const ag = agents[role]; if (ag && ag.userData.bubble) ag.userData.bubble.visible = false; },
    emote(role, type) { spawnEmote(role, type); }
  };
})();

window.DateifyCafe3D = Cafe;

// auto-init when the canvas is present
(function boot() {
  const start = () => { const cv = document.getElementById('cafe3d'); if (cv) Cafe.init(cv); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
