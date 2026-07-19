/* Sims-style stylized humanoid for Dateify 3D scenes (Screen 5.5 + café) */
import * as THREE from 'three';

let toonGrad = null;
function gradientMap() {
  if (toonGrad) return toonGrad;
  const c = document.createElement('canvas');
  c.width = 16; c.height = 1;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 16, 0);
  g.addColorStop(0, '#2a2a2a');
  g.addColorStop(0.35, '#8a8a8a');
  g.addColorStop(0.65, '#d8d8d8');
  g.addColorStop(1, '#ffffff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 16, 1);
  toonGrad = new THREE.CanvasTexture(c);
  toonGrad.minFilter = THREE.LinearFilter;
  toonGrad.magFilter = THREE.LinearFilter;
  return toonGrad;
}

function toon(color) {
  return new THREE.MeshToonMaterial({ color, gradientMap: gradientMap() });
}

function hairColorFromText(t) {
  const s = String(t || '').toLowerCase();
  if (/blond|blonde|golden/.test(s)) return '#c9a227';
  if (/red|ginger|auburn/.test(s)) return '#8b3a2a';
  if (/grey|gray|silver/.test(s)) return '#8a8580';
  if (/light|fair/.test(s)) return '#4a3828';
  return '#1f1814';
}

function skinFromText(t) {
  const s = String(t || '').toLowerCase();
  if (/deep|dark|brown|ebony/.test(s)) return '#6b4423';
  if (/warm|medium|tan|olive/.test(s)) return '#c68b5b';
  if (/fair|light|pale/.test(s)) return '#f5d5b8';
  return '#f0cda6';
}

export function readUserLook() {
  let look = { skin: '#f0cda6', hair: '#2b2320', shirt: '#5bd0bb', fem: true, glasses: false, initial: 'Y' };
  try {
    const g = (localStorage.getItem('dateify.gender') || '').toLowerCase();
    look.fem = ['female', 'woman', 'f'].includes(g);
    const imp = JSON.parse(localStorage.getItem('dateify.import.profile') || 'null');
    const phys = imp && imp.physical ? imp.physical : {};
    const app = JSON.parse(localStorage.getItem('dateify.appearance') || 'null');
    if (phys.hair) look.hair = hairColorFromText(phys.hair);
    if (phys.complexion) look.skin = skinFromText(phys.complexion);
    if (phys.standout && /glass/i.test(phys.standout)) look.glasses = true;
    if (app) {
      if (app.skin) look.skin = app.skin;
      if (app.hair) look.hair = app.hair;
      if (app.shirt) look.shirt = app.shirt;
    }
    const p = JSON.parse(localStorage.getItem('dateify.personality') || 'null');
    if (p && p.traits && p.traits.includes('playful')) look.shirt = look.fem ? '#ff6b8a' : '#4fc3b0';
  } catch (e) { /* defaults */ }
  return look;
}

function buildSimsHead(look, zFace, scale) {
  scale = scale || 1;
  const skinM = toon(look.skin);
  const head = new THREE.Group();

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.19 * scale, 28, 28), skinM);
  skull.scale.set(1.08 * scale, 1.22 * scale, 1.02 * scale);
  skull.castShadow = true;
  head.add(skull);

  const white = toon(0xffffff);
  const pupil = toon(0x15110e);
  const lash = toon(0x1a1410);
  for (const side of [-1, 1]) {
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.048 * scale, 14, 14), white);
    eyeW.position.set(0.062 * side * scale, 0.028 * scale, zFace);
    eyeW.scale.set(1.25, 0.95, 0.55);
    head.add(eyeW);
    const pup = new THREE.Mesh(new THREE.SphereGeometry(0.024 * scale, 12, 12), pupil);
    pup.position.set(0.062 * side * scale, 0.024 * scale, zFace + 0.022 * scale);
    head.add(pup);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.055 * scale, 0.012 * scale, 0.01 * scale), lash);
    brow.position.set(0.062 * side * scale, 0.065 * scale, zFace + 0.008 * scale);
    brow.rotation.z = -0.12 * side;
    head.add(brow);
  }

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022 * scale, 10, 10), skinM);
  nose.position.set(0, 0.005 * scale, zFace + 0.02 * scale);
  nose.scale.set(0.75, 0.65, 0.55);
  head.add(nose);

  const lipC = look.fem ? '#d65f6e' : '#b07a64';
  const lips = new THREE.Mesh(new THREE.SphereGeometry(0.028 * scale, 12, 12), toon(lipC));
  lips.position.set(0, -0.028 * scale, zFace + 0.018 * scale);
  lips.scale.set(1.1, 0.45, 0.4);
  head.add(lips);

  if (look.fem) {
    for (const side of [-1, 1]) {
      const blush = new THREE.Mesh(new THREE.SphereGeometry(0.03 * scale, 10, 10), toon(0xff9aa8));
      blush.position.set(0.09 * side * scale, -0.01 * scale, zFace - 0.01 * scale);
      blush.scale.set(1, 0.6, 0.35);
      head.add(blush);
    }
  }

  const hairM = toon(look.hair || '#2b2320');
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.15 * scale, 24, 24, 0, Math.PI * 2, 0, Math.PI * (look.fem ? 0.74 : 0.6)),
    hairM
  );
  cap.position.set(0, 0.07 * scale, zFace - 0.015 * scale);
  cap.scale.set(1.08, 1.05, 1.05);
  head.add(cap);
  if (look.fem) {
    const bob = new THREE.Mesh(new THREE.SphereGeometry(0.12 * scale, 16, 16), hairM);
    bob.position.set(0, -0.03 * scale, zFace - 0.07 * scale);
    bob.scale.set(1.15, 1.25, 0.95);
    head.add(bob);
    const bang = new THREE.Mesh(new THREE.BoxGeometry(0.16 * scale, 0.05 * scale, 0.06 * scale), hairM);
    bang.position.set(0, 0.04 * scale, zFace + 0.02 * scale);
    head.add(bang);
  } else {
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.16 * scale, 0.05 * scale, 0.14 * scale), hairM);
    top.position.set(0, 0.11 * scale, zFace - 0.02 * scale);
    head.add(top);
  }

  if (look.glasses) {
    const frame = toon(0x222222);
    for (const side of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.048 * scale, 0.007 * scale, 8, 20), frame);
      ring.position.set(0.062 * side * scale, 0.028 * scale, zFace + 0.025 * scale);
      ring.scale.set(1, 1, 0.35);
      head.add(ring);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.035 * scale, 0.01 * scale, 0.01 * scale), frame);
    bridge.position.set(0, 0.028 * scale, zFace + 0.025 * scale);
    head.add(bridge);
  }

  return head;
}

/**
 * @param {'lying'|'seated'} pose
 * @param {object} look — skin, hair, shirt, fem, glasses
 * @param {THREE.Texture} [phoneTex] — optional screen texture for lying pose
 */
export function createSimsAgent(pose, look, phoneTex) {
  look = Object.assign({ skin: '#f0cda6', hair: '#2b2320', shirt: '#5bd0bb', fem: true, glasses: false }, look || {});
  const agent = new THREE.Group();
  const skinM = toon(look.skin);
  const clothM = toon(look.shirt);
  const zFace = pose === 'seated' ? 0.18 : 0.14;

  if (pose === 'seated') {
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.12, 16), clothM);
    hips.position.y = 0.82;
    hips.castShadow = true;
    agent.add(hips);

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.52, 10, 16), clothM);
    torso.position.y = 1.02;
    torso.castShadow = true;
    agent.add(torso);

    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.28), clothM);
    shoulders.position.y = 1.22;
    agent.add(shoulders);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.11, 14), skinM);
    neck.position.y = 1.32;
    agent.add(neck);

    const head = buildSimsHead(look, zFace, 1.05);
    head.position.y = 1.48;
    agent.add(head);

    function arm(side) {
      const g = new THREE.Group();
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.3, 8, 12), clothM);
      upper.position.set(0.12 * side, -0.05, 0.2);
      upper.rotation.x = -1.08;
      upper.rotation.z = -0.22 * side;
      g.add(upper);
      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.18, 6, 10), skinM);
      fore.position.set(0.16 * side, -0.14, 0.32);
      fore.rotation.x = -0.35;
      g.add(fore);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 12), skinM);
      hand.position.set(0.18 * side, -0.2, 0.4);
      g.add(hand);
      g.position.set(0.2 * side, 1.16, 0);
      return g;
    }
    agent.add(arm(1));
    agent.add(arm(-1));

    agent.userData = { head, torso, bubble: null, baseHeadY: 1.48, look };
    return agent;
  }

  /* lying on bed — stomach-down, scrolling phone */
  const body = new THREE.Group();
  body.rotation.z = Math.PI / 2;
  body.rotation.y = 0.15;

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.46, 10, 16), clothM);
  torso.position.set(0, 0, 0);
  torso.castShadow = true;
  body.add(torso);

  const head = buildSimsHead(look, zFace, 0.92);
  head.position.set(0.44, 0.1, 0.03);
  head.rotation.x = 0.35;
  body.add(head);

  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.24), toon(0xe8dfd0));
  pillow.position.set(0.4, 0.11, 0);
  pillow.rotation.z = 0.1;
  body.add(pillow);

  const blanket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.42), toon(0x3a4a5a));
  blanket.position.set(-0.05, 0.04, 0);
  body.add(blanket);

  const armR = new THREE.Group();
  armR.position.set(0.14, 0.12, 0.06);
  const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.18, 8, 12), clothM);
  upper.rotation.z = -0.55;
  upper.rotation.x = 0.3;
  upper.position.set(0.1, -0.02, 0.04);
  armR.add(upper);

  const phoneMat = phoneTex
    ? new THREE.MeshToonMaterial({ map: phoneTex, gradientMap: gradientMap() })
    : toon(0x111111);
  const phone = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.014), phoneMat);
  phone.position.set(0.22, -0.04, 0.08);
  phone.rotation.x = -0.75;
  phone.rotation.z = 0.12;
  armR.add(phone);
  body.add(armR);

  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.32, 8, 12), clothM);
  legL.rotation.z = Math.PI / 2 + 0.1;
  legL.position.set(-0.26, 0.03, 0.16);
  body.add(legL);
  const legR = legL.clone();
  legR.position.set(-0.26, 0.03, -0.12);
  body.add(legR);

  agent.add(body);
  agent.userData = { armR, head, body, look };
  return agent;
}
