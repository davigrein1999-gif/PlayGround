// Procedural 3D humans for Lucia, Jason, goons and pedestrians.
// Models are built from primitives and share one small animation rig.
import * as THREE from '../vendor/three.module.min.js';

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.05, ...opts });
}
function mesh(geo, material, x = 0, y = 0, z = 0, shadow = false) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (shadow) m.castShadow = true;
  return m;
}
function capsule(radius, length, radial = 8, cap = 4) {
  return new THREE.CapsuleGeometry(radius, length, cap, radial);
}

// Local space: character faces +X, Y is up, Z is lateral. Feet at y ~ 0.
export function createPersonModel(def = {}, opts = {}) {
  const outer = new THREE.Group();
  const tilt = new THREE.Group();
  outer.add(tilt);
  const rig = new THREE.Group();
  tilt.add(rig);

  const slim = def.build === 'slim';
  const heavy = def.build === 'heavy';
  const w = slim ? 0.88 : heavy ? 1.16 : 1.0;
  const scale = opts.scale || 1;

  const skinM = mat(def.skin || '#c98e5a', { roughness: 0.82 });
  const topM = mat(def.top || '#d6355a', { roughness: 0.7 });
  const accentM = mat(def.topAccent || '#ffe3f0', { roughness: 0.65 });
  const sleeveM = mat(def.sleeve || def.top || '#d6355a', { roughness: 0.7 });
  const pantsM = mat(def.pants || '#262b45', { roughness: 0.82 });
  const shoeM = mat(def.shoes || '#f1ece6', { roughness: 0.55 });
  const hairM = mat(def.hair || '#241712', { roughness: 0.62 });
  const darkM = mat('#14101c', { roughness: 0.55 });
  const goldM = mat('#ffd23f', { roughness: 0.28, metalness: 0.85, emissive: '#6b4a00', emissiveIntensity: 0.35 });

  // ----- pelvis + torso -----
  const pelvis = mesh(new THREE.BoxGeometry(6.2, 5.2, 11.6 * w), pantsM, 0, 19.4, 0);
  rig.add(pelvis);
  const torso = mesh(capsule(5.5, 8.6, 10, 4), topM, 0, 26.6 + (opts.yTorso || 0), 0);
  torso.scale.set(0.8 * w, 0.66, 1.06 * w);
  rig.add(torso);
  // chest panel / shirt graphic (front is +X)
  const chest = mesh(new THREE.BoxGeometry(1.6, 7.4, 5.6 * w), accentM, 4.15 * w, 27.0, 0);
  rig.add(chest);
  // belt
  rig.add(mesh(new THREE.BoxGeometry(6.8, 1.8, 12.1 * w), darkM, 0, 21.4, 0));
  rig.add(mesh(new THREE.BoxGeometry(1.2, 1.7, 2.2), goldM, 3.5 * w, 21.4, 0.2));

  // shoulders / collar
  const shoulderGeo = new THREE.BoxGeometry(5.8, 4.2, 4.8);
  const shL = mesh(shoulderGeo, sleeveM, 0, 31.2, -7.4 * w);
  const shR = mesh(shoulderGeo, sleeveM, 0, 31.2, 7.4 * w);
  rig.add(shL, shR);

  // ----- arms -----
  function makeArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(0, 31.0, side * (8.9 * w));
    const upper = mesh(capsule(2.45, 4.2, 8, 3), sleeveM, 0, -4.0, 0);
    upper.scale.set(1, 1, 0.92);
    pivot.add(upper);
    const fore = new THREE.Group();
    fore.position.set(0, -8.4, 0);
    const bicep = mesh(capsule(2.15, 4.4, 8, 3), skinM, 0, -2.4, 0);
    fore.add(bicep);
    const hand = mesh(new THREE.SphereGeometry(2.35, 10, 8), skinM, 0, -6.4, 0);
    hand.scale.set(1, 1.08, 0.9);
    fore.add(hand);
    // optional wrist band / bracelet
    if (def.id === 'lucia' || def.id === 'jason') fore.add(mesh(new THREE.TorusGeometry(2.3, 0.42, 6, 12), goldM, 0, -4.5, 0));
    pivot.add(fore);
    rig.add(pivot);
    return { pivot, fore };
  }
  const armL = makeArm(-1), armR = makeArm(1);

  // gun (held in right hand, only visible when armed)
  const gun = new THREE.Group();
  const barrel = mesh(new THREE.BoxGeometry(3.2, 7.4, 1.9), darkM, 0.7, -9.2, 0.6);
  barrel.rotation.z = -0.12;
  const grip = mesh(new THREE.BoxGeometry(2.2, 3.4, 1.8), darkM, 0.1, -6.8, 0.6);
  gun.add(barrel, grip);
  gun.visible = false;
  armR.fore.add(gun);

  // ----- legs -----
  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(0, 19.0, side * (3.55 * w));
    const thigh = mesh(capsule(2.95 * (heavy ? 1.08 : 1), 5.6, 8, 3), pantsM, 0, -4.7, 0);
    thigh.scale.set(1, 1, 0.95);
    hip.add(thigh);
    const knee = new THREE.Group();
    knee.position.set(0, -9.5, 0);
    const shin = mesh(capsule(2.45 * (heavy ? 1.08 : 1), 5.2, 8, 3), pantsM, 0, -4.2, 0);
    knee.add(shin);
    const shoe = mesh(new THREE.BoxGeometry(8.4, 3.1, 4.9), shoeM, 2.0, -8.9, 0);
    knee.add(shoe);
    const sole = mesh(new THREE.BoxGeometry(8.6, 1.0, 5.1), darkM, 1.95, -10.3, 0);
    knee.add(sole);
    hip.add(knee);
    rig.add(hip);
    return { hip, knee };
  }
  const legL = makeLeg(-1), legR = makeLeg(1);

  // ----- neck + head -----
  rig.add(mesh(new THREE.CylinderGeometry(1.9, 2.25, 3.4, 10), skinM, 0, 33.3, 0));
  const head = new THREE.Group();
  head.position.set(0.4, 37.25, 0);
  const skull = mesh(new THREE.SphereGeometry(4.45, 16, 12), skinM);
  skull.scale.set(0.96, 1.06, 0.9);
  head.add(skull);
  // ears
  head.add(mesh(new THREE.SphereGeometry(1.05, 8, 6), skinM, 0, -0.2, -4.15));
  head.add(mesh(new THREE.SphereGeometry(1.05, 8, 6), skinM, 0, -0.2, 4.15));

  const style = def.hairStyle || 'short';
  if (style === 'bob') {
    // full bob cap with a longer back and side locks
    const cap = mesh(new THREE.SphereGeometry(4.95, 16, 12), hairM, -0.75, 0.65, 0);
    cap.scale.set(1.05, 1.0, 1.06);
    head.add(cap);
    const back = mesh(capsule(4.25, 3.0, 12, 5), hairM, -2.2, -2.9, 0);
    back.scale.set(0.92, 1.0, 1.06);
    head.add(back);
    for (const s of [-1, 1]) {
      const lock = mesh(capsule(1.65, 4.6, 8, 3), hairM, -0.2, -3.4, s * 4.55);
      lock.rotation.x = s * 0.08;
      head.add(lock);
      head.add(mesh(new THREE.TorusGeometry(1.15, 0.36, 6, 12), goldM, 0.0, -2.9, s * 4.75));
    }
    // sunglasses
    const shadesM = mat('#120d18', { roughness: 0.25, metalness: 0.5 });
    head.add(mesh(new THREE.BoxGeometry(1.1, 1.9, 7.2), shadesM, 4.05, 0.65, 0));
    head.add(mesh(new THREE.BoxGeometry(1.3, 0.4, 7.4), goldM, 4.25, 1.62, 0));
  } else if (style === 'short') {
    const cap = mesh(new THREE.SphereGeometry(4.6, 16, 12), hairM, -0.45, 1.0, 0);
    cap.scale.set(1.0, 0.76, 0.96);
    head.add(cap);
    // eyes
    const eyeM = mat('#17111b', { roughness: 0.3 });
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.5, -1.65));
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.5, 1.65));
    if (def.beard) {
      const beard = mesh(new THREE.SphereGeometry(4.15, 12, 10), hairM, 0.75, -1.85, 0);
      beard.scale.set(0.88, 0.62, 0.9);
      head.add(beard);
    }
  } else if (style === 'cap') {
    head.add(mesh(new THREE.SphereGeometry(4.55, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(def.capColor || '#24243c'), 0, 0.9, 0));
    head.add(mesh(new THREE.BoxGeometry(4.6, 0.6, 6.2), mat(def.capColor || '#24243c'), 4.2, 1.3, 0));
    const eyeM = mat('#17111b', { roughness: 0.3 });
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.3, -1.65));
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.3, 1.65));
  } else {
    // bald / generic
    const eyeM = mat('#17111b', { roughness: 0.3 });
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.4, -1.65));
    head.add(mesh(new THREE.SphereGeometry(0.55, 8, 6), eyeM, 4.05, 0.4, 1.65));
  }
  rig.add(head);

  // extra signature accessories
  if (def.id === 'lucia') {
    // cross-body bag on the left hip
    const bag = mesh(new THREE.BoxGeometry(5.4, 6.4, 2.8), darkM, -1.6, 23.2, -6.8 * w);
    bag.rotation.x = 0.12;
    rig.add(bag);
    rig.add(mesh(new THREE.BoxGeometry(2.8, 0.7, 0.6), goldM, -1.6, 24.0, -8.2 * w));
    // low ponytail tail behind
    const tail = mesh(capsule(1.7, 5.2, 8, 3), hairM, -4.8, 0.2, 0.4);
    tail.rotation.z = 0.75;
    head.add(tail);
  } else if (def.id === 'jason') {
    // gold chain + open overshirt panels
    const chain = mesh(new THREE.TorusGeometry(3.4, 0.42, 6, 16), goldM, 2.4, 31.4, 0);
    chain.rotation.y = Math.PI / 2;
    rig.add(chain);
    const panelM = mat(def.sleeve || '#ff8a3d', { roughness: 0.7 });
    rig.add(mesh(new THREE.BoxGeometry(1.2, 10.2, 2.9), panelM, 3.55 * w, 26.7, -5.0 * w));
    rig.add(mesh(new THREE.BoxGeometry(1.2, 10.2, 2.9), panelM, 3.55 * w, 26.7, 5.0 * w));
    // short sleeve rolled up on the right
    armR.pivot.add(mesh(new THREE.TorusGeometry(2.55, 0.5, 6, 12), panelM, 0, -6.4, 0));
  }

  // blob shadow under the character
  const shadowMat = new THREE.MeshBasicMaterial({ color: '#05030c', transparent: true, opacity: 0.36, depthWrite: false });
  const shadow = mesh(new THREE.CircleGeometry(10.5, 16), shadowMat, 0, 0.5, 0);
  shadow.rotation.x = -Math.PI / 2;
  outer.add(shadow);

  outer.scale.setScalar(scale);
  outer.userData = {
    kind: 'person', def, armed: !!opts.armed, gun, head, rig, tilt, shadow,
    armL, armR, legL, legR, phase: Math.random() * 6, debris: null,
  };
  // Idle rest pose
  armL.pivot.rotation.x = 0.14;
  armR.pivot.rotation.x = -0.14;
  return outer;
}

// Drive the rig. st = { phase, move (0..1), aim (0..1), dead (0..1), time, inAir }
export function animatePerson(model, st = {}) {
  const u = model.userData;
  if (!u || !u.rig) return;
  const t = st.time || 0;
  const move = st.move ?? 0;
  const aim = st.aim ?? 0;
  const dead = st.dead ?? 0;
  const phase = st.phase ?? u.phase;
  const speed = st.speed ?? 0;
  const swing = Math.min(1, 0.35 + speed / 260) * move;

  u.tilt.rotation.z = -0.10 * move * (1 - dead) - dead * 1.42;
  u.tilt.position.y = dead > 0 ? dead * 4.5 + Math.abs(Math.sin(phase)) * 1.8 * move : Math.abs(Math.sin(phase)) * 1.9 * move;
  u.tilt.position.x = 0;

  // legs
  const legSwing = Math.sin(phase) * 0.72 * swing;
  u.legL.hip.rotation.z = legSwing;
  u.legR.hip.rotation.z = -legSwing;
  u.legL.knee.rotation.z = -Math.max(0, -Math.sin(phase + 0.35)) * 0.85 * swing;
  u.legR.knee.rotation.z = -Math.max(0, -Math.sin(phase + Math.PI + 0.35)) * 0.85 * swing;
  u.legL.hip.rotation.x = -0.04 * dead;
  u.legR.hip.rotation.x = 0.04 * dead;

  // arms
  const armSwing = Math.sin(phase) * 0.58 * swing;
  u.armL.pivot.rotation.z = -armSwing + 0.06;
  u.armL.pivot.rotation.x = 0.14 + Math.sin(t * 1.7) * 0.02;
  u.armL.fore.rotation.z = 0.16 + Math.max(0, armSwing) * 0.35;

  const aimZ = (Math.PI / 2) * 0.92;
  u.armR.pivot.rotation.z = (-armSwing) * (1 - aim) + aim * (aimZ + Math.sin(t * 18) * 0.025 * (st.firing ? 1 : 0)) + (1 - aim) * 0.06;
  u.armR.pivot.rotation.x = -0.14 * (1 - aim) - 0.16 * aim;
  u.armR.fore.rotation.z = 0.16 * (1 - aim) + aim * 0.06;

  // head bob / look
  u.head.rotation.z = Math.sin(t * 2.2) * 0.025 + 0.05 * aim - 0.2 * dead;
  u.head.rotation.y = Math.sin(t * 0.7 + (u.phase || 0)) * 0.06;
  if (u.gun) u.gun.visible = !!st.armed && dead < 0.1;
}

// Instanced crowd for pedestrians (body + head) – one draw call each.
export function createPedCrowd(peds) {
  const n = peds.length;
  const bodyGeo = new THREE.CapsuleGeometry(6.2, 15, 3, 6);
  const headGeo = new THREE.SphereGeometry(4.6, 8, 6);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const headMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, n);
  const heads = new THREE.InstancedMesh(headGeo, headMat, n);
  bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodies.frustumCulled = false; heads.frustumCulled = false;
  const col = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const p = peds[i];
    bodies.setColorAt(i, col.set(p.color || '#d6355a'));
    heads.setColorAt(i, col.set(p.skin || '#c98e5a'));
  }
  bodies.instanceColor.needsUpdate = true; heads.instanceColor.needsUpdate = true;
  return { bodies, heads, count: n, dummy: new THREE.Object3D() };
}
