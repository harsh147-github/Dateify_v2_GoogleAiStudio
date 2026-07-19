/* Screen 5.5 — 3D bedroom: Sims-style agent swiping while elite match engine runs */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createSimsAgent, readUserLook } from './sims-agent.js';

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hap = (t) => (window.DateifyHaptic || (() => {}))(t);

const MIN_DURATION = 16000;  // let the bedroom scene breathe & feel real
const GLB_PATH = 'assets/low_poly_isometric_room.glb';

/* ---------- safety net: never let the user get stuck on a black canvas ---------- */
let navigated = false;
function goLive(reason) {
  if (navigated) return;
  navigated = true;
  try { console.log('[match] -> live.html (' + (reason || 'ok') + ')'); } catch (e) {}
  (window.DateifyFlow ? window.DateifyFlow.go.bind(window.DateifyFlow) : (f) => (location.href = f))('live.html');
}
// Hard ceiling: even if 3D + engine totally fail, advance after 14s.
const watchdog = setTimeout(() => goLive('watchdog'), 26000);
window.addEventListener('error', (e) => {
  try {
    const el = $('loaderMsg');
    if (el) { el.textContent = 'rendering lite mode…'; el.classList.add('show'); }
  } catch (_) {}
});

/* ---------- HUD ---------- */
const hud = {
  stage: $('stageLabel'),
  bar: $('progressBar'),
  scanned: $('statScanned'),
  matched: $('statMatched'),
  pool: $('statPool'),
  pass: $('passCount'),
  like: $('likeCount'),
  loader: $('loaderMsg'),
};
let passes = 0;
let likes = 0;

function setStage(text, pct) {
  if (hud.stage) hud.stage.innerHTML = text;
  if (hud.bar) hud.bar.style.width = Math.min(100, pct) + '%';
}
function setStats(scanned, matched, pool) {
  if (hud.scanned) hud.scanned.textContent = scanned;
  if (hud.matched) hud.matched.textContent = matched;
  if (hud.pool) hud.pool.textContent = pool;
}
function bumpSwipe(liked) {
  if (liked) { likes++; if (hud.like) hud.like.textContent = likes + ' like'; hap('select'); }
  else { passes++; if (hud.pass) hud.pass.textContent = passes + ' pass'; hap('light'); }
}

/* ---------- Three.js ---------- */
const canvas = $('canvas3d');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.88;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x15110e);
scene.fog = new THREE.Fog(0x15110e, 28, 50);

const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 100);

const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.enableZoom = true;
controls.enableRotate = true;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.55;
controls.minDistance = 2.2;
controls.maxDistance = 9;
controls.minPolarAngle = 0.45;
controls.maxPolarAngle = 1.25;
controls.enableDamping = true;
controls.dampingFactor = 0.05;

scene.add(new THREE.AmbientLight(0xfff0e0, 1.5));
const hemi = new THREE.HemisphereLight(0xfff8ee, 0x3d3028, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff5e8, 2.4);
sun.position.set(4, 9, 5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xc8e8ff, 0.85);
fill.position.set(-4, 5, 2);
scene.add(fill);
const lamp = new THREE.PointLight(0xffb070, 1.6, 12);
lamp.position.set(1.2, 1.1, 0.2);
scene.add(lamp);

const roomGroup = new THREE.Group();
scene.add(roomGroup);

/* ---------- Phone screen texture (dating app UI) ---------- */
const phoneCanvas = document.createElement('canvas');
phoneCanvas.width = 256;
phoneCanvas.height = 448;
const pctx = phoneCanvas.getContext('2d');
const phoneTex = new THREE.CanvasTexture(phoneCanvas);
phoneTex.colorSpace = THREE.SRGBColorSpace;

const CARD_NAMES = ['M', 'A', 'R', 'K', 'S', 'L', 'P', 'J'];
let cardIdx = 0;
let swipeAnim = 0;
let swipeDir = 1;

function drawPhone(swipeOffset) {
  const w = phoneCanvas.width;
  const h = phoneCanvas.height;
  pctx.fillStyle = '#111';
  pctx.fillRect(0, 0, w, h);
  pctx.fillStyle = '#1a1a1a';
  pctx.fillRect(8, 28, w - 16, h - 56);
  pctx.fillStyle = '#5fd97a';
  pctx.font = 'bold 14px monospace';
  pctx.fillText('DATEIFY', 16, 20);

  const cx = w / 2 + swipeOffset;
  const cy = h / 2 - 10;
  pctx.fillStyle = '#2a2a2a';
  pctx.beginPath();
  const rx = cx - 90, ry = cy - 120, rw = 180, rh = 240, rad = 16;
  pctx.moveTo(rx + rad, ry);
  pctx.lineTo(rx + rw - rad, ry);
  pctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rad);
  pctx.lineTo(rx + rw, ry + rh - rad);
  pctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - rad, ry + rh);
  pctx.lineTo(rx + rad, ry + rh);
  pctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - rad);
  pctx.lineTo(rx, ry + rad);
  pctx.quadraticCurveTo(rx, ry, rx + rad, ry);
  pctx.closePath();
  pctx.fill();
  pctx.fillStyle = '#e8485f';
  pctx.font = 'bold 48px monospace';
  pctx.textAlign = 'center';
  pctx.fillText(CARD_NAMES[cardIdx % CARD_NAMES.length], cx, cy - 20);
  pctx.fillStyle = '#aaa';
  pctx.font = '12px monospace';
  pctx.fillText('24 · 3 km away', cx, cy + 20);
  pctx.fillText('agent online', cx, cy + 42);

  if (Math.abs(swipeOffset) > 30) {
    pctx.strokeStyle = swipeOffset > 0 ? '#5fd97a' : '#e8485f';
    pctx.lineWidth = 4;
    pctx.font = 'bold 22px monospace';
    pctx.strokeText(swipeOffset > 0 ? 'LIKE' : 'PASS', cx, cy - 80);
  }
  pctx.textAlign = 'left';
  phoneTex.needsUpdate = true;
}

/* ---------- Sims agent (lying on bed, swiping) ---------- */
const userLook = readUserLook();
let agentMesh = null;
let camBase = null;
let tgtBase = null;
let agentSpot = null;
let agentGlow = null;

function placeAgentOnBed(box) {
  if (!agentMesh) agentMesh = createSimsAgent('lying', userLook, phoneTex);
  roomGroup.add(agentMesh);
  const size = box.getSize(new THREE.Vector3());
  const human = Math.max(1.5, size.y * 0.68);
  agentMesh.scale.setScalar(human);

  const bedX = box.min.x + size.x * 0.58;
  const bedZ = box.min.z + size.z * 0.46;
  const bedY = box.min.y + size.y * 0.12 + human * 0.1;
  agentMesh.position.set(bedX, bedY, bedZ);
  agentMesh.rotation.y = -Math.PI / 2.8;

  lamp.position.set(bedX + human * 0.5, bedY + human * 1.8, bedZ - human * 0.2);
  lamp.intensity = 2.0;
  if (!agentSpot) {
    agentSpot = new THREE.SpotLight(0xfff4e0, 3.0, 0, Math.PI / 3.5, 0.45, 1.0);
    scene.add(agentSpot.target);
    scene.add(agentSpot);
  }
  agentSpot.position.set(bedX + human * 0.3, bedY + human * 1.4, bedZ + human * 0.8);
  agentSpot.target.position.set(bedX, bedY + human * 0.1, bedZ);
  if (!agentGlow) { agentGlow = new THREE.PointLight(0xffe8cc, 2.2, human * 8, 2); scene.add(agentGlow); }
  agentGlow.position.set(bedX, bedY + human * 1.0, bedZ + human * 0.5);

  frameCameraOnAgent(bedX, bedY, bedZ, human);
}

function frameCameraOnAgent(x, y, z, scale) {
  const dist = scale * 2.6;
  controls.target.set(x, y + scale * 0.12, z);
  camera.position.set(x + dist * 0.55, y + dist * 0.48, z + dist * 0.72);
  controls.update();
  camBase = camera.position.clone();
  tgtBase = controls.target.clone();
}

/* ---------- Load room GLB ---------- */
function loadRoom() {
  return new Promise((resolve, reject) => {
    const loader = new GLTFLoader();
    loader.load(
      GLB_PATH,
      (gltf) => {
        const model = gltf.scene;
        model.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = true;
            o.receiveShadow = true;
            if (o.material) o.material.envMapIntensity = 0.6;
          }
        });
        roomGroup.add(model);

        const box = new THREE.Box3().setFromObject(model);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z);
        model.position.sub(center);

        // wide room framing fallback — agent camera wins in placeAgentOnBed
        const dist = maxDim * 1.05;
        camera.position.set(dist * 0.86, dist * 1.0, dist * 0.86);
        controls.target.set(0, size.y * 0.30, 0);
        controls.update();

        const newBox = new THREE.Box3().setFromObject(model);
        placeAgentOnBed(newBox);
        if (hud.loader) hud.loader.classList.remove('show');
        resolve(model);
      },
      (xhr) => {
        if (hud.loader && xhr.total) {
          hud.loader.textContent = 'Loading room ' + Math.round((xhr.loaded / xhr.total) * 100) + '%…';
          hud.loader.classList.add('show');
        }
      },
      reject
    );
  });
}

/* ---------- Match pipeline (backend + client fallback) ---------- */
function mockPipeline() {
  const pool = 48 + Math.floor(Math.random() * 80);
  const p1 = Math.max(8, Math.floor(pool * 0.22));
  const p2 = Math.max(3, Math.floor(p1 * 0.18));
  const q = Math.max(1, Math.min(3, Math.floor(p2 * 0.35)));
  return {
    poolSize: pool,
    stages: [
      { id: 'physical', label: 'Filter 1/3 · physical type + your photos…', scanned: pool, matched: p1 },
      { id: 'personality', label: 'Filter 2/3 · personality + deal-breakers…', scanned: p1, matched: p2 },
      { id: 'queue', label: 'Filter 3/3 · elite shortlist only (top matches)…', scanned: p2, matched: q },
    ],
    queue: Array.from({ length: q }, (_, i) => ({
      initial: CARD_NAMES[i % CARD_NAMES.length],
      gender: i % 2 ? 'male' : 'female',
      age: 24 + i,
      traits: ['warm', 'witty'],
      compatibility: 82 + i * 4,
      real: false,
    })),
  };
}

const TALK_LINES = [
  'engine: applying age + distance filters…',
  'agent: "pass — not my type"',
  'engine: 94% filtered out · shortlist only',
  'agent: "wait this one\'s actually cute"',
  'engine: locking elite café dates…',
];

const MOCK_OK = (() => { try { return localStorage.getItem('dateify.allowMock') === '1'; } catch (e) { return false; } })();

async function runMatchEngine() {
  const start = Date.now();
  let data;
  try {
    const res = await fetch('/api/agent/match/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (res.ok) data = await res.json();
  } catch (e) { /* offline */ }
  // Real app: never fabricate matches. If the server is unreachable, tell the
  // user honestly instead of showing fake filtering stats + fake candidates.
  if ((!data || !data.stages) && !MOCK_OK) {
    setStage('<span class="g">!</span> can\'t reach the server — check your connection, then reload', 100);
    clearTimeout(watchdog);
    return;
  }
  if (!data || !data.stages) data = mockPipeline();

  const stages = data.stages || [];
  const totalStages = stages.length || 3;
  let talkIdx = 0;
  for (let i = 0; i < totalStages; i++) {
    const s = stages[i];
    const base = (i / totalStages) * 100;
    const talk = TALK_LINES[talkIdx % TALK_LINES.length];
    talkIdx++;
    setStage('<span class="g">$</span> ' + (s.label || 'matching…') + '<br><span style="color:#8a857c;font-size:9px">' + talk + '</span>', base);
    setStats(s.scanned || 0, s.matched || 0, data.poolSize || 0);

    const steps = 14;
    for (let j = 0; j <= steps; j++) {
      const pct = base + ((j / steps) * (100 / totalStages));
      setStage('<span class="g">$</span> ' + (s.label || 'matching…') + '<br><span style="color:#8a857c;font-size:9px">' + talk + '</span>', pct);
      await wait(330);
    }
    hap('medium');
  }

  const elapsed = Date.now() - start;
  if (elapsed < MIN_DURATION) await wait(MIN_DURATION - elapsed);

  try {
    localStorage.setItem('dateify.matchQueue', JSON.stringify(data.queue || []));
  } catch (e) {}

  setStage('<span class="g">✓</span> elite matches locked — only top picks head to café…', 100);
  hap('success');
  await wait(900);
  clearTimeout(watchdog);
  goLive('engine-done');
}

/* ---------- Animation loop ---------- */
let clock = new THREE.Clock();
let swipePhase = 0;

function animate() {
  requestAnimationFrame(animate);
  const t = clock.getElapsedTime();

  if (agentMesh && agentMesh.userData.armR) {
    swipePhase += 0.016;
    if (swipePhase > 2.2) {
      swipePhase = 0;
      swipeDir *= -1;
      cardIdx++;
      bumpSwipe(swipeDir > 0);
    }
    const swing = Math.sin(swipePhase * Math.PI) * 0.55 * swipeDir;
    agentMesh.userData.armR.rotation.z = -0.35 + swing;
    agentMesh.userData.armR.rotation.x = Math.sin(t * 2) * 0.04;
    const offset = Math.sin(swipePhase * Math.PI) * 70 * swipeDir;
    drawPhone(offset);
  } else {
    drawPhone(0);
  }

  controls.update();
  if (camBase && tgtBase) {
    camera.position.x = camBase.x + Math.sin(t * 0.22) * 0.04;
    camera.position.y = camBase.y + Math.sin(t * 0.17) * 0.02;
    controls.target.x = tgtBase.x + Math.sin(t * 0.15) * 0.02;
  }
  renderer.render(scene, camera);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ---------- Boot ---------- */
setStage('<span class="g">$</span> elite match engine · scanning profiles with your filters…', 3);
setStats(0, 0, 0);
if (hud.loader) { hud.loader.textContent = 'Rendering your agent…'; hud.loader.classList.add('show'); }

try {
  drawPhone(0);
  animate();
} catch (e) {
  try { console.error('[match] render boot failed', e); } catch (_) {}
}

loadRoom()
  .catch(() => {
    if (hud.loader) {
      hud.loader.textContent = 'Room model unavailable — using fallback';
      hud.loader.classList.add('show');
    }
    try {
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(4, 0.1, 4),
        new THREE.MeshStandardMaterial({ color: 0x2a2018 })
      );
      floor.position.y = -0.05;
      floor.receiveShadow = true;
      roomGroup.add(floor);
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a }));
      bed.position.set(0.8, 0.12, 0);
      roomGroup.add(bed);
      placeAgentOnBed(new THREE.Box3().setFromObject(bed));
      camBase = camera.position.clone();
      tgtBase = controls.target.clone();
    } catch (_) {}
  })
  .finally(() => runMatchEngine());
