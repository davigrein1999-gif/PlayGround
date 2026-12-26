// 3D renderer (Three.js) for Vice Run: Lucia & Jason.
// The 2D simulation in systems.js stays authoritative for physics, AI, missions and collisions;
// this module turns that world into a neon-drenched third-person 3D city.
import * as THREE from '../vendor/three.module.min.js';
import { Renderer as LegacyRenderer } from './render.js';
import { WORLD, ROAD_XS, ROAD_YS, ROAD_HALF, LANDMARKS, coastX, pedPosition, mulberry32, collidesSolids } from './world.js';
import { createPersonModel, animatePerson, createPedCrowd } from './characters3d.js';
import { CHARACTERS, characterDef } from './characters.js';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (target, cur) => {
  let d = (target - cur) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
const rnd = (seed) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d') };
}
function tex(canvas, opts = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (opts.repeat) { t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
function color3(c, fallback = '#ffffff') {
  try { return new THREE.Color(c || fallback); } catch (e) { return new THREE.Color(fallback); }
}
function roundedRect(g, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

// Ground height used for cars / props (roads sit at ~0.1, sidewalks at 0.55).
const ROAD_Y = 0.14;
const SIDEWALK_Y = 0.56;

// =====================================================================
//  CANVAS TEXTURES
// =====================================================================
function makeRoadTexture() {
  const { c, g } = makeCanvas(128, 128);
  g.fillStyle = '#3a3357'; g.fillRect(0, 0, 128, 128);
  const rng = mulberry32(4411);
  for (let i = 0; i < 900; i++) {
    const x = rng() * 128, y = rng() * 128, s = 0.6 + rng() * 1.6;
    const l = rng();
    g.fillStyle = l < 0.5 ? `rgba(20,14,40,${0.10 + rng() * 0.16})` : `rgba(150,130,200,${0.04 + rng() * 0.08})`;
    g.fillRect(x, y, s, s);
  }
  for (let i = 0; i < 10; i++) {
    g.fillStyle = `rgba(12,8,26,${0.05 + rng() * 0.06})`;
    g.fillRect(0, rng() * 128, 128, 2 + rng() * 5);
  }
  return tex(c, { repeat: true });
}

function makePlankTexture() {
  const { c, g } = makeCanvas(128, 128);
  g.fillStyle = '#7a5238'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 16) {
    g.fillStyle = y % 32 === 0 ? 'rgba(255,205,150,0.10)' : 'rgba(20,8,6,0.18)';
    g.fillRect(0, y, 128, 1.5);
    g.fillStyle = 'rgba(20,8,6,0.20)';
    g.fillRect((y * 7) % 96, y, 2, 16);
  }
  return tex(c, { repeat: true });
}

function makePalmLeafTexture() {
  const { c, g } = makeCanvas(64, 128);
  g.clearRect(0, 0, 64, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(70,110,86,0.95)');
  grad.addColorStop(0.55, 'rgba(44,120,84,0.95)');
  grad.addColorStop(1, 'rgba(24,72,58,0.85)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(32, 2);
  for (let i = 1; i <= 22; i++) {
    const t = i / 22, y = t * 122;
    const w = 4 + Math.sin(t * Math.PI) * 27 + Math.sin(i * 2.4) * 3;
    g.lineTo(32 + w, y); g.lineTo(32 + w * 0.55, y + 3.2);
  }
  for (let i = 22; i >= 1; i--) {
    const t = i / 22, y = t * 122;
    const w = 4 + Math.sin(t * Math.PI) * 27 + Math.cos(i * 2.1) * 3;
    g.lineTo(32 - w, y); g.lineTo(32 - w * 0.55, y + 3.2);
  }
  g.closePath(); g.fill();
  g.strokeStyle = 'rgba(180,220,150,0.45)'; g.lineWidth = 1.2;
  g.beginPath(); g.moveTo(32, 2); g.lineTo(32, 124); g.stroke();
  return tex(c);
}

function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const { c, g } = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.6)'));
  grad.addColorStop(1, outer);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return tex(c);
}

function makeRingTexture(color = '#ff4fb0') {
  const { c, g } = makeCanvas(256, 256);
  const grad = g.createRadialGradient(128, 128, 86, 128, 128, 128);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(0.72, 'rgba(0,0,0,0)');
  grad.addColorStop(0.86, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = color; g.lineWidth = 7; g.beginPath(); g.arc(128, 128, 110, 0, TAU); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.85)'; g.lineWidth = 2.5; g.beginPath(); g.arc(128, 128, 99, 0, TAU); g.stroke();
  return tex(c);
}

function makeSkyTexture() {
  const { c, g } = makeCanvas(512, 512);
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#070416');
  grad.addColorStop(0.34, '#1a0d46');
  grad.addColorStop(0.55, '#5a1e78');
  grad.addColorStop(0.68, '#c0347e');
  grad.addColorStop(0.78, '#ff6a5a');
  grad.addColorStop(0.86, '#ffb36b');
  grad.addColorStop(0.92, '#ff8a6a');
  grad.addColorStop(1, '#200c3c');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 512);
  // stars
  const rng = mulberry32(8123);
  for (let i = 0; i < 190; i++) {
    const x = rng() * 512, y = rng() * 270, r = rng() < 0.85 ? 0.7 + rng() * 1.2 : 1.8 + rng() * 1.2;
    g.fillStyle = `rgba(255,${220 + Math.floor(rng() * 35)},255,${0.35 + rng() * 0.6})`;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  }
  // low synthwave sun
  const sx = 256, sy = 356, sr = 84;
  const sg = g.createLinearGradient(0, sy - sr, 0, sy + sr);
  sg.addColorStop(0, '#fff27a'); sg.addColorStop(0.45, '#ff9a4d'); sg.addColorStop(1, '#ff2e88');
  g.save();
  g.beginPath(); g.arc(sx, sy, sr, 0, TAU); g.clip();
  g.fillStyle = sg; g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 7; i++) { g.fillRect(sx - sr, sy + 6 + i * 15 + i * i * 0.7, sr * 2, 3 + i * 1.4); }
  g.restore();
  // soft haze bands
  g.fillStyle = 'rgba(255,110,160,0.12)';
  for (let i = 0; i < 5; i++) g.fillRect(0, 300 + i * 18, 512, 4);
  return tex(c);
}

function makeWindowTextures(key, wall, trim, cols, rows, litRatio, style) {
  const W = 128, H = 128;
  const m = makeCanvas(W, H), e = makeCanvas(W, H);
  const g = m.g, eg = e.g;
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  // subtle vertical shading
  const shade = g.createLinearGradient(0, 0, W, H);
  shade.addColorStop(0, 'rgba(255,255,255,0.10)'); shade.addColorStop(0.5, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.22)');
  g.fillStyle = shade; g.fillRect(0, 0, W, H);
  eg.fillStyle = '#000'; eg.fillRect(0, 0, W, H);
  const cw = W / cols, ch = H / rows;
  const rng = mulberry32(key * 7919 + 13);
  const lit = ['#ffe3a0', '#ffd27a', '#9cecff', '#ff9fd4', '#fff1c6'];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isLit = rng() < litRatio;
      const padX = cw * (style === 'club' ? 0.28 : 0.2), padY = ch * 0.22;
      const x = c * cw + padX, y = r * ch + padY, w = cw - padX * 2, h = ch - padY * 1.8;
      if (style === 'club') {
        g.fillStyle = rng() < 0.5 ? 'rgba(255,63,180,0.5)' : 'rgba(63,245,255,0.38)';
        g.fillRect(x, y, w, h);
        if (isLit) { eg.fillStyle = rng() < 0.5 ? '#ff3fb4' : '#3ff5ff'; eg.fillRect(x, y, w, h); }
      } else {
        g.fillStyle = isLit ? lit[Math.floor(rng() * lit.length)] : (rng() < 0.5 ? '#141b33' : '#1c2746');
        g.fillRect(x, y, w, h);
        // blinds
        g.fillStyle = 'rgba(0,0,0,0.18)';
        g.fillRect(x, y + h * 0.48, w, 1.2);
        if (isLit) {
          g.fillStyle = 'rgba(20,10,40,0.30)';
          g.fillRect(x + w * 0.46, y, 1.4, h);
          eg.fillStyle = g.fillStyle; eg.fillRect(x, y, w, h);
          eg.fillStyle = '#000'; eg.fillRect(x + w * 0.46, y, 1.4, h);
        }
      }
    }
  }
  // floor trim lines
  g.fillStyle = trim; g.globalAlpha = 0.55;
  g.fillRect(0, 0, W, 2.5);
  if (style === 'tower' || style === 'deco' || style === 'bank') { g.fillRect(0, H * 0.5 - 1, W, 2); }
  g.globalAlpha = 1;
  eg.fillStyle = trim; eg.globalAlpha = 0.35; eg.fillRect(0, 0, W, 2); eg.globalAlpha = 1;
  const map = tex(m.c), emissive = tex(e.c);
  return { map, emissive };
}

function makeSignTexture(text, color, opts = {}) {
  const fs = opts.font || 84;
  const pad = 36;
  const probe = makeCanvas(8, 8).g;
  probe.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
  const wText = Math.ceil(probe.measureText(text).width);
  const W = Math.min(2048, Math.max(256, wText + pad * 2));
  const H = Math.round(fs * 1.65);
  const { c, g } = makeCanvas(W, H);
  g.clearRect(0, 0, W, H);
  // backing plate
  g.fillStyle = 'rgba(8,4,22,0.72)';
  roundedRect(g, 10, 10, W - 20, H - 20, 22); g.fill();
  g.strokeStyle = color; g.lineWidth = 5; g.shadowColor = color; g.shadowBlur = 18;
  roundedRect(g, 12, 12, W - 24, H - 24, 20); g.stroke();
  g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = color; g.shadowBlur = 26;
  g.lineWidth = 9; g.strokeStyle = color; g.strokeText(text, W / 2, H / 2 + 4);
  g.shadowBlur = 8; g.fillStyle = '#fff6fb'; g.fillText(text, W / 2, H / 2 + 4);
  g.shadowBlur = 0; g.fillStyle = color; g.globalAlpha = 0.55; g.fillText(text, W / 2, H / 2 + 4);
  const t = tex(c);
  t.userData = { aspect: W / H };
  return t;
}

// =====================================================================
//  RENDERER
// =====================================================================
export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    this.w = 0; this.h = 0; this.dpr = 1;
    this.time = 0;
    this.is3D = true;

    // Keep the legacy renderer around for the 2D radar texture (and as a graceful fallback).
    this.legacy = new LegacyRenderer(document.createElement('canvas'), world);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy() || 1);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0b0620');
    this.scene.fog = new THREE.FogExp2('#241044', 0.00040);
    this.camera = new THREE.PerspectiveCamera(56, 1, 1.2, 5600);

    this.cam = { yaw: Math.PI * 0.5, dist: 250, height: 128, fov: 56, lookY: 30, init: false };
    this.tmpObj = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.carMeshes = new Map();
    this.pickupMeshes = new Map();
    this.goonMeshes = new Map();
    this.bulletPool = [];
    this.ringPool = [];
    this.spritePool = [];
    this.shadowPool = [];
    this.skidPool = [];
    this.floaterPool = new Map();
    this.charModels = {};
    this.menuShot = 0;
    this.camLook = new THREE.Vector3();
    this.camPos = new THREE.Vector3();
    this.designedW = 1440;

    this.roadTex = makeRoadTexture(); this.roadTex.anisotropy = this.maxAniso;
    this.plankTex = makePlankTexture(); this.plankTex.anisotropy = this.maxAniso;
    this.glowTex = makeGlowTexture();
    this.glowWarm = makeGlowTexture('rgba(255,220,160,1)');
    this.ringTexPink = makeRingTexture('#ff4fb0');
    this.ringTexCyan = makeRingTexture('#3ff5ff');
    this.ringTexGold = makeRingTexture('#ffcf5a');
    this.ringTexGreen = makeRingTexture('#5dff9f');
    this.palmLeafMat = new THREE.MeshStandardMaterial({
      map: makePalmLeafTexture(), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide,
      roughness: 0.82, metalness: 0, color: '#d8f0b8', emissive: '#0c2a22', emissiveIntensity: 0.45,
    });
    this.windowCache = new Map();
    this.signCache = new Map();
    this.matCache = new Map();

    this.buildLights();
    this.buildSky();
    this.buildGround();
    this.buildRoads();
    this.buildBlocks();
    this.buildBuildings();
    this.buildPalms();
    this.buildProps();
    this.buildBoats();
    this.mergeStaticOpaque();
    this.buildMarkers();
    this.buildPlayerCharacters();
    this.buildFx();

    this.resize();
  }

  // ---------- shared material cache ----------
  mat(hex, opts = {}) {
    const key = hex + JSON.stringify(opts);
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78, metalness: 0.05, ...opts });
      this.matCache.set(key, m);
    }
    return m;
  }
  glowMat(hex, opacity = 1, additive = false) {
    const key = `glow|${hex}|${opacity}|${additive}`;
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: hex, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false });
      this.matCache.set(key, m);
    }
    return m;
  }

  // ---------- lights ----------
  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#b493ff', '#2a153c', 1.25));
    const sun = new THREE.DirectionalLight('#ffc28f', 2.5);
    sun.position.set(-900, 760, -420);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight('#6c7dff', 0.95);
    fill.position.set(700, 480, 900);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight('#ff4fa3', 0.55);
    rim.position.set(450, 300, -800);
    this.scene.add(rim);
  }

  // ---------- sky dome ----------
  buildSky() {
    const skyTex = makeSkyTexture();
    skyTex.anisotropy = this.maxAniso;
    const geo = new THREE.SphereGeometry(4300, 32, 20);
    const mat = new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false });
    this.sky = new THREE.Mesh(geo, mat);
    this.sky.renderOrder = -20;
    this.scene.add(this.sky);
    // sea haze band at the horizon
    const hazeGeo = new THREE.CylinderGeometry(4200, 4200, 520, 32, 1, true);
    const hazeMat = new THREE.MeshBasicMaterial({ color: '#ff7c8e', transparent: true, opacity: 0.16, side: THREE.BackSide, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.haze = new THREE.Mesh(hazeGeo, hazeMat);
    this.haze.renderOrder = -19;
    this.scene.add(this.haze);
  }

  // ---------- land, sand, water, pier ----------
  buildGround() {
    // Ocean
    const waterGeo = new THREE.PlaneGeometry(16000, 16000, 1, 1);
    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color('#241044') },
        uFogDensity: { value: 0.00040 },
      },
      vertexShader: `
        varying vec3 vW;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vW = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: `
        precision highp float;
        varying vec3 vW;
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        void main() {
          vec2 p = vW.xz;
          float w1 = sin(p.x * 0.011 + uTime * 1.15 + sin(p.y * 0.021 + uTime * 0.6) * 1.3);
          float w2 = sin(p.y * 0.031 - uTime * 1.5 + p.x * 0.009);
          float w3 = sin((p.x + p.y) * 0.055 + uTime * 2.1);
          float h = 0.5 + 0.5 * (w1 * 0.55 + w2 * 0.3 + w3 * 0.15);
          vec3 deep = vec3(0.025, 0.075, 0.24);
          vec3 shallow = vec3(0.06, 0.27, 0.48);
          vec3 col = mix(deep, shallow, smoothstep(0.25, 0.95, h) * 0.85);
          float g1 = pow(max(0.0, sin(p.x * 0.09 + uTime * 2.0 + sin(p.y * 0.07 + uTime * 1.5) * 2.0) * sin(p.y * 0.05 - uTime * 1.7)), 10.0);
          float g2 = pow(max(0.0, sin(p.x * 0.035 - uTime * 0.9 + p.y * 0.02)), 18.0);
          col += vec3(1.0, 0.62, 0.80) * g1 * 0.75;
          col += vec3(0.45, 0.95, 1.0) * g2 * 0.38;
          // warm sunset reflection in the west / bay
          float warm = smoothstep(3200.0, 200.0, vW.x) * (0.28 + 0.34 * h);
          col = mix(col, vec3(0.95, 0.36, 0.48), warm * 0.32);
          // horizon blend
          float dist = length(vW - cameraPosition);
          float f = 1.0 - exp(-pow(dist * uFogDensity * 0.62, 2.0));
          col = mix(col, uFogColor, f * 0.9);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.waterMat = waterMat;
    this.water = new THREE.Mesh(waterGeo, waterMat);
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.set(3200, -1.4, 2500);
    this.water.renderOrder = -5;
    this.scene.add(this.water);

    // Land polygon (everything except the ocean / marina basin / southern bay)
    const landPts = [[-400, -400], [4872, -400], [4872, 1180], [coastX(1180), 1180]];
    for (let y = 1240; y <= 4620; y += 60) landPts.push([coastX(y), y]);
    landPts.push([coastX(4620), 4640], [3260, 4640], [3260, 5400], [-400, 5400]);
    const landShape = new THREE.Shape();
    landPts.forEach(([x, y], i) => { if (i === 0) landShape.moveTo(x, -y); else landShape.lineTo(x, -y); });
    const landGeo = new THREE.ShapeGeometry(landShape);
    landGeo.rotateX(-Math.PI / 2);
    const land = new THREE.Mesh(landGeo, new THREE.MeshStandardMaterial({ color: '#2b2347', roughness: 0.95, metalness: 0.0 }));
    land.position.y = 0.02;
    this.scene.add(land);

    // Beach sand + wet shoreline
    const sandPts = [];
    const y0 = 1150, y1 = 4620;
    sandPts.push([5290, y0], [coastX(y0) + 30, y0]);
    for (let y = y0; y <= y1; y += 70) sandPts.push([coastX(y) + 30, y]);
    sandPts.push([coastX(y1) + 30, y1], [5290, y1]);
    const sandShape = new THREE.Shape();
    sandPts.forEach(([x, y], i) => { if (i === 0) sandShape.moveTo(x, -y); else sandShape.lineTo(x, -y); });
    const sandGeo = new THREE.ShapeGeometry(sandShape);
    sandGeo.rotateX(-Math.PI / 2);
    const sand = new THREE.Mesh(sandGeo, new THREE.MeshStandardMaterial({ color: '#c98f6b', roughness: 1, metalness: 0, emissive: '#3b1a2c', emissiveIntensity: 0.25 }));
    sand.position.y = 0.24;
    this.scene.add(sand);

    // Foam line along the shore
    const foamPts = [];
    for (let y = 1160; y <= 4620; y += 40) foamPts.push(new THREE.Vector3(coastX(y) - 4, 0.42, y));
    const foamGeo = new THREE.BufferGeometry().setFromPoints(foamPts);
    const foamLine = new THREE.Line(foamGeo, new THREE.LineBasicMaterial({ color: '#ffd9ec', transparent: true, opacity: 0.55, toneMapped: false }));
    this.scene.add(foamLine);

    // Marina pier (wood deck reaching out over the basin)
    this.plankTex.repeat.set(14, 3);
    const pierMat = new THREE.MeshStandardMaterial({ map: this.plankTex, roughness: 0.85, metalness: 0.02, color: '#e8c6a8' });
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1040, 5, 176), pierMat);
    pier.position.set(5160, 0.55, 360);
    this.scene.add(pier);
    const postGeo = new THREE.CylinderGeometry(5.5, 6.5, 34, 8);
    const postMat = this.mat('#3a2a3c', { roughness: 0.9 });
    for (let x = 4660; x <= 5660; x += 100) {
      for (const z of [360 - 92, 360 + 92]) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.set(x, -12, z);
        this.scene.add(post);
      }
    }
    // pier neon rail dots
    const railGeo = new THREE.BoxGeometry(18, 3, 3);
    for (let x = 4680; x <= 5640; x += 120) {
      for (const z of [360 - 86, 360 + 86]) {
        const lamp = new THREE.Mesh(railGeo, this.glowMat('#3ff5ff', 1));
        lamp.position.set(x, 6, z);
        this.scene.add(lamp);
      }
    }
    // seaplane moored in the basin beside the end of the pier (landmark / finale target)
    this.buildSeaplane(LANDMARKS.seaplane.x + 46, LANDMARKS.seaplane.y + 186);
  }

  buildSeaplane(x, y) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(17, 78, 6, 12), this.mat('#f4f1ea', { roughness: 0.4, metalness: 0.2 }));
    body.rotation.z = Math.PI / 2;
    body.position.y = 26;
    g.add(body);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(17.4, 17.4, 16, 14), this.mat('#ff3d8e', { roughness: 0.35, metalness: 0.2, emissive: '#ff3d8e', emissiveIntensity: 0.25 }));
    stripe.rotation.z = Math.PI / 2; stripe.position.set(8, 26, 0);
    g.add(stripe);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(36, 4, 200), this.mat('#f4f1ea', { roughness: 0.45, metalness: 0.15 }));
    wing.position.set(14, 44, 0);
    g.add(wing);
    const wingTipL = new THREE.Mesh(new THREE.BoxGeometry(30, 6, 12), this.glowMat('#ff3d8e', 1));
    wingTipL.position.set(14, 44, 100); g.add(wingTipL);
    const wingTipR = wingTipL.clone(); wingTipR.position.z = -100; g.add(wingTipR);
    const tailFin = new THREE.Mesh(new THREE.BoxGeometry(34, 48, 5), this.mat('#f4f1ea', { roughness: 0.45, metalness: 0.15 }));
    tailFin.position.set(-56, 60, 0); tailFin.rotation.z = -0.25; g.add(tailFin);
    const tailWing = new THREE.Mesh(new THREE.BoxGeometry(22, 4, 84), this.mat('#f4f1ea', { roughness: 0.45 }));
    tailWing.position.set(-58, 42, 0); g.add(tailWing);
    const prop = new THREE.Mesh(new THREE.BoxGeometry(3, 66, 8), this.mat('#2a2438', { roughness: 0.4, metalness: 0.6 }));
    prop.position.set(64, 26, 0); g.add(prop);
    const hub = new THREE.Mesh(new THREE.SphereGeometry(8, 10, 8), this.mat('#ffd23f', { roughness: 0.3, metalness: 0.6 }));
    hub.position.set(66, 26, 0); g.add(hub);
    for (const z of [-44, 44]) {
      const float = new THREE.Mesh(new THREE.CapsuleGeometry(7, 74, 4, 8), this.mat('#d9d6e6', { roughness: 0.4, metalness: 0.3 }));
      float.rotation.z = Math.PI / 2; float.position.set(0, 2, z); g.add(float);
      const strut = new THREE.Mesh(new THREE.BoxGeometry(5, 20, 5), this.mat('#5a5670', { metalness: 0.5, roughness: 0.4 }));
      strut.position.set(8, 14, z * 0.55); g.add(strut);
      const strut2 = strut.clone(); strut2.position.x = -18; g.add(strut2);
    }
    // cockpit glass
    const glass = new THREE.Mesh(new THREE.BoxGeometry(34, 16, 28), this.mat('#18305a', { roughness: 0.12, metalness: 0.7, emissive: '#1d5f9a', emissiveIntensity: 0.35 }));
    glass.position.set(20, 40, 0); g.add(glass);
    g.position.set(x, 1.5, y);
    g.rotation.y = -0.08;
    this.scene.add(g);
    this.seaplane = g;
  }

  // ---------- static batching ----------
  // Collapse every opaque, single-material static mesh into one draw call per material.
  // The city is built from many small boxes; without this the street-level view issues
  // well over a thousand draw calls per frame.
  mergeStaticOpaque() {
    this.scene.updateMatrixWorld(true);
    const buckets = new Map();
    const sources = [];
    const visit = (obj) => {
      for (const ch of obj.children) {
        visit(ch);
        if (!ch.isMesh || ch.isInstancedMesh || ch.isSkinnedMesh) continue;
        if (ch.userData && ch.userData.noMerge) continue;
        const m = ch.material;
        if (!m || Array.isArray(m)) continue;
        if (!m.isMeshStandardMaterial && !m.isMeshBasicMaterial) continue;
        if (m.transparent) continue;
        const geo = ch.geometry;
        if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.normal || !geo.attributes.uv) continue;
        const key = m.uuid + '|' + (geo.index ? 'i' : 'n');
        let b = buckets.get(key);
        if (!b) { b = { material: m, items: [] }; buckets.set(key, b); }
        b.items.push(ch);
      }
    };
    visit(this.scene);

    for (const b of buckets.values()) {
      if (b.items.length < 2) continue;
      let vCount = 0, iCount = 0;
      const prepared = [];
      for (const mesh of b.items) {
        const g = mesh.geometry.clone();
        g.applyMatrix4(mesh.matrixWorld);
        const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
        if (u.itemSize !== 2 || p.itemSize !== 3 || n.itemSize !== 3) continue;
        prepared.push(g);
        vCount += p.count;
        iCount += g.index ? g.index.count : p.count;
      }
      if (prepared.length < 2 || vCount === 0) continue;
      const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
      const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
      let vo = 0, io = 0;
      for (const g of prepared) {
        const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
        pos.set(p.array, vo * 3); nor.set(n.array, vo * 3); uv.set(u.array, vo * 2);
        if (g.index) { const ia = g.index.array; for (let k = 0; k < ia.length; k++) idx[io++] = ia[k] + vo; }
        else { for (let k = 0; k < p.count; k++) idx[io++] = k + vo; }
        vo += p.count;
        g.dispose();
      }
      const mergedGeo = new THREE.BufferGeometry();
      mergedGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      mergedGeo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      mergedGeo.setIndex(new THREE.BufferAttribute(idx, 1));
      mergedGeo.computeBoundingSphere();
      const merged = new THREE.Mesh(mergedGeo, b.material);
      merged.matrixAutoUpdate = false;
      this.scene.add(merged);
      for (const mesh of b.items) {
        if (mesh.parent) mesh.parent.remove(mesh);
      }
      sources.push(merged);
    }
    this.staticBatches = sources;
  }

  // ---------- roads, lanes, neon curbs ----------
  buildRoads() {
    const roadMat = new THREE.MeshStandardMaterial({ map: this.roadTex, color: '#9c94bd', roughness: 0.84, metalness: 0.06 });
    const V_LEN = 4620, H_X1 = 0, H_X2 = 5310, PIER_Y = 360;
    const texH = this.roadTex.clone(); texH.repeat.set(H_X2 / 110, 1.5); texH.needsUpdate = true;
    const texV = this.roadTex.clone(); texV.repeat.set(1.5, V_LEN / 110); texV.needsUpdate = true;
    const matH = roadMat.clone(); matH.map = texH;
    const matV = roadMat.clone(); matV.map = texV;
    const curbPink = new THREE.MeshBasicMaterial({ color: '#ff3fb4', transparent: true, opacity: 0.5, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });
    const curbCyan = new THREE.MeshBasicMaterial({ color: '#3ff5ff', transparent: true, opacity: 0.5, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false });

    for (let i = 0; i < ROAD_XS.length; i++) {
      const x = ROAD_XS[i];
      const road = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_HALF * 2, V_LEN), matV);
      road.rotation.x = -Math.PI / 2; road.position.set(x, 0.16, V_LEN / 2);
      this.scene.add(road);
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(3, V_LEN), i % 2 === 0 ? curbPink : curbCyan);
        strip.rotation.x = -Math.PI / 2; strip.position.set(x + s * (ROAD_HALF - 2), 0.24, V_LEN / 2);
        this.scene.add(strip);
      }
    }
    for (let j = 0; j < ROAD_YS.length; j++) {
      const y = ROAD_YS[j];
      const x2 = y === PIER_Y ? 4872 : H_X2;
      const len = x2 - H_X1;
      const road = new THREE.Mesh(new THREE.PlaneGeometry(len, ROAD_HALF * 2), matH);
      road.rotation.x = -Math.PI / 2; road.position.set(H_X1 + len / 2, 0.08, y);
      this.scene.add(road);
      for (const s of [-1, 1]) {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(len, 3), j % 2 === 0 ? curbCyan : curbPink);
        strip.rotation.x = -Math.PI / 2; strip.position.set(H_X1 + len / 2, 0.25, y + s * (ROAD_HALF - 2));
        this.scene.add(strip);
      }
    }

    // dashed centre lines (one instanced mesh)
    const dashes = [];
    for (const x of ROAD_XS) {
      for (let y = 30; y < V_LEN - 20; y += 54) {
        let nearCross = false;
        for (const ry of ROAD_YS) if (Math.abs(y - ry) < ROAD_HALF + 16) { nearCross = true; break; }
        if (!nearCross) dashes.push({ x, y, axis: 'v' });
      }
    }
    for (const y of ROAD_YS) {
      const xEnd = y === PIER_Y ? 4850 : 5280;
      for (let x = 30; x < xEnd; x += 54) {
        let skip = false;
        for (const rx of ROAD_XS) if (Math.abs(x - rx) < ROAD_HALF + 16) { skip = true; break; }
        if (!skip) dashes.push({ x, y, axis: 'h' });
      }
    }
    const dashGeoV = new THREE.PlaneGeometry(3.2, 22); dashGeoV.rotateX(-Math.PI / 2);
    const dashGeoH = new THREE.PlaneGeometry(22, 3.2); dashGeoH.rotateX(-Math.PI / 2);
    const dashMat = new THREE.MeshBasicMaterial({ color: '#ffe9bd', transparent: true, opacity: 0.72, toneMapped: false, depthWrite: false });
    const vCount = dashes.filter(d => d.axis === 'v').length, hCount = dashes.length - vCount;
    const dashV = new THREE.InstancedMesh(dashGeoV, dashMat, Math.max(1, vCount));
    const dashH = new THREE.InstancedMesh(dashGeoH, dashMat, Math.max(1, hCount));
    let vi = 0, hi = 0;
    for (const d of dashes) {
      this.tmpObj.position.set(d.x, 0.255, d.y); this.tmpObj.rotation.set(0, 0, 0); this.tmpObj.scale.set(1, 1, 1); this.tmpObj.updateMatrix();
      if (d.axis === 'v') dashV.setMatrixAt(vi++, this.tmpObj.matrix); else dashH.setMatrixAt(hi++, this.tmpObj.matrix);
    }
    dashV.count = vi; dashH.count = hi;
    this.scene.add(dashV, dashH);

    // glowing crosswalk bars at every intersection
    const bars = [];
    for (const x of ROAD_XS) for (const y of ROAD_YS) {
      if (y > 4620) continue;
      for (const s of [-1, 1]) {
        for (let k = -3; k <= 3; k++) {
          bars.push({ x: x + k * 19, y: y + s * (ROAD_HALF - 12), vertical: true });
          bars.push({ x: x + s * (ROAD_HALF - 12), y: y + k * 19, vertical: false });
        }
      }
    }
    const barGeoV = new THREE.PlaneGeometry(9, 24); barGeoV.rotateX(-Math.PI / 2);
    const barGeoH = new THREE.PlaneGeometry(24, 9); barGeoH.rotateX(-Math.PI / 2);
    const barMat = new THREE.MeshBasicMaterial({ color: '#f7ecff', transparent: true, opacity: 0.34, toneMapped: false, depthWrite: false });
    const nv = bars.filter(b => b.vertical).length;
    const instV = new THREE.InstancedMesh(barGeoV, barMat, Math.max(1, nv));
    const instH = new THREE.InstancedMesh(barGeoH, barMat, Math.max(1, bars.length - nv));
    let a = 0, b = 0;
    for (const bar of bars) {
      this.tmpObj.position.set(bar.x, 0.27, bar.y); this.tmpObj.rotation.set(0, 0, 0); this.tmpObj.scale.set(1, 1, 1); this.tmpObj.updateMatrix();
      if (bar.vertical) instV.setMatrixAt(a++, this.tmpObj.matrix); else instH.setMatrixAt(b++, this.tmpObj.matrix);
    }
    instV.count = a; instH.count = b;
    this.scene.add(instV, instH);
  }

  // ---------- city blocks, sidewalks, lots ----------
  buildBlocks() {
    const slabCols = ['#5d4f86', '#564a7c', '#655490', '#4e4672'];
    for (let i = 0; i < this.world.blocks.length; i++) {
      const b = this.world.blocks[i];
      const w = b.x2 - b.x1, h = b.y2 - b.y1;
      if (w <= 0 || h <= 0) continue;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.56, h), this.mat(slabCols[i % slabCols.length], { roughness: 0.92 }));
      slab.position.set((b.x1 + b.x2) / 2, 0.28, (b.y1 + b.y2) / 2);
      this.scene.add(slab);
      // thin pink / cyan kerb light line along the north and west edges
      const kerb = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, 2.2), this.glowMat(i % 2 ? '#3ff5ff' : '#ff4fb0', 0.55));
      kerb.position.set((b.x1 + b.x2) / 2, 0.58, b.y1 + 1);
      this.scene.add(kerb);
    }
    // parking lots & plazas
    for (const l of this.world.lots) {
      if (!l.w || !l.h) continue;
      const isPlaza = l.type === 'plaza';
      const isPatio = l.type === 'patio';
      const col = isPlaza ? '#3c2b5c' : isPatio ? '#4b355e' : '#211f35';
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), new THREE.MeshStandardMaterial({
        color: col, roughness: 0.86, metalness: 0.05,
        emissive: isPlaza ? '#3a1454' : '#000000', emissiveIntensity: isPlaza ? 0.35 : 0,
      }));
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(l.x + l.w / 2, 0.585, l.y + l.h / 2);
      this.scene.add(plane);
      if (!isPlaza && !isPatio && l.w > 120 && l.h > 120) {
        // parking bay stripes
        const n = Math.floor(l.h / 46);
        const lineMat = this.glowMat('#e9d9ff', 0.38, false);
        for (let k = 1; k < n; k++) {
          const z = l.y + (l.h / n) * k;
          const stripe = new THREE.Mesh(new THREE.PlaneGeometry(l.w * 0.38, 2.6), lineMat);
          stripe.rotation.x = -Math.PI / 2;
          stripe.position.set(l.x + l.w * 0.26, 0.60, z);
          this.scene.add(stripe);
          const stripe2 = stripe.clone(); stripe2.position.x = l.x + l.w * 0.74; this.scene.add(stripe2);
        }
      }
      if (isPlaza) {
        // neon plaza medallion
        const ring = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(l.w, l.h) * 0.72, Math.min(l.w, l.h) * 0.72),
          new THREE.MeshBasicMaterial({ map: this.ringTexCyan, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(l.x + l.w / 2, 0.63, l.y + l.h / 2);
        this.scene.add(ring);
      }
    }
    // Ground-level pools & the beach boardwalk (rooftop pools are added in buildBuildings)
    for (const p of this.world.pools) {
      if (p.onRoof) continue;
      if (p.type === 'boardwalk') {
        const t = this.plankTex.clone(); t.repeat.set(Math.max(1, p.w / 60), Math.max(1, p.h / 60)); t.needsUpdate = true;
        const bw = new THREE.Mesh(new THREE.PlaneGeometry(p.w, p.h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.86, color: '#d9b494' }));
        bw.rotation.x = -Math.PI / 2; bw.position.set(p.x + p.w / 2, 0.66, p.y + p.h / 2);
        this.scene.add(bw);
        continue;
      }
      const rim = new THREE.Mesh(new THREE.BoxGeometry(p.w + 9, 2.0, p.h + 9), this.mat('#e7dff4', { roughness: 0.6 }));
      rim.position.set(p.x + p.w / 2, 0.72, p.y + p.h / 2);
      this.scene.add(rim);
      const water = new THREE.Mesh(new THREE.BoxGeometry(p.w, 2.4, p.h), new THREE.MeshStandardMaterial({
        color: p.color || '#37d6e8', emissive: p.color || '#37d6e8', emissiveIntensity: 0.5, roughness: 0.15, metalness: 0.3,
      }));
      water.position.set(p.x + p.w / 2, 0.86, p.y + p.h / 2);
      this.scene.add(water);
    }
  }

  // ---------- text / window helpers for buildings ----------
  windowMaterial(b, hgt) {
    const cols = clamp(Math.round(Math.max(b.w, b.h) / 68), 2, 9);
    const rows = clamp(Math.round(hgt / 44), 2, 15);
    const litBase = b.style === 'club' ? 0.85 : b.style === 'hotel' ? 0.58 : b.style === 'tower' ? 0.5 : b.style === 'cuban' ? 0.44 : 0.42;
    const litRatio = clamp(litBase + (b.seedHash ?? 0.5) * 0.16, 0.2, 0.92);
    const key = `${b.wall}|${b.trim}|${cols}|${rows}|${Math.round(litRatio * 20)}|${b.style}`;
    let m = this.windowCache.get(key);
    if (!m) {
      const { map, emissive } = makeWindowTextures(this.windowCache.size + 1, b.wall, b.trim, cols, rows, litRatio, b.style);
      map.anisotropy = this.maxAniso; emissive.anisotropy = this.maxAniso;
      m = new THREE.MeshStandardMaterial({
        map, emissiveMap: emissive, emissive: '#ffffff', emissiveIntensity: 0.9,
        roughness: 0.62, metalness: 0.1,
      });
      this.windowCache.set(key, m);
    }
    return m;
  }

  signMaterial(text, color) {
    const key = text + '|' + color;
    let s = this.signCache.get(key);
    if (!s) {
      const t = makeSignTexture(text, color);
      t.anisotropy = this.maxAniso;
      s = { tex: t, aspect: t.userData.aspect || 4, mat: new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }) };
      this.signCache.set(key, s);
    }
    return s;
  }

  // ---------- all buildings ----------
  buildBuildings() {
    const baseY = 0.56;
    this.buildingBaseY = baseY;
    const rng = mulberry32(55119);
    let bi = 0;
    for (const b of this.world.buildings) {
      if (!b.w || !b.h) continue;
      bi++;
      b.seedHash = rng();
      const hgt = Math.max(110, (b.depth || 18) * 10.5);
      b._h3d = hgt;
      const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
      const topY = baseY + hgt;
      const sideMat = this.windowMaterial(b, hgt);
      const roofMat = new THREE.MeshStandardMaterial({ color: b.roof || '#28243a', roughness: 0.82, metalness: 0.12 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(b.w, hgt, b.h), [sideMat, sideMat, roofMat, roofMat, sideMat, sideMat]);
      body.position.set(cx, baseY + hgt / 2, cz);
      this.scene.add(body);

      // roof cap
      const cap = new THREE.Mesh(new THREE.BoxGeometry(b.w + 10, 6, b.h + 10), roofMat);
      cap.position.set(cx, topY + 1, cz);
      this.scene.add(cap);

      // neon parapet outline
      const neonM = this.glowMat(b.trim || '#ff3fb4', 1);
      const nT = 2.8;
      for (const [w, d, x, z] of [
        [b.w + 10, nT, cx, cz - b.h / 2 - 3.5], [b.w + 10, nT, cx, cz + b.h / 2 + 3.5],
        [nT, b.h + 10, cx - b.w / 2 - 3.5, cz], [nT, b.h + 10, cx + b.w / 2 + 3.5, cz],
      ]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), neonM);
        bar.position.set(x, topY + 4.6, z);
        this.scene.add(bar);
      }
      // vertical neon accent at the two south corners + a strip on west/east
      const accentM = this.glowMat(b.accent || b.trim || '#ff3fb4', 0.9);
      if (b.neon !== false) {
        for (const s of [-1, 1]) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(3, hgt * 0.84, 3), accentM);
          strip.position.set(cx + s * (b.w / 2 + 1.5), baseY + hgt * 0.52, cz + b.h / 2 + 1.5);
          this.scene.add(strip);
        }
        const band = new THREE.Mesh(new THREE.BoxGeometry(b.w + 6, 3.2, 3.2), accentM);
        band.position.set(cx, baseY + hgt * 0.32, cz + b.h / 2 + 1.5);
        this.scene.add(band);
      }

      // ground floor awning / shop front on the south side
      const awn = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.86, 5, 14), this.mat(b.style === 'club' ? '#2a1848' : '#1a1730', { roughness: 0.6 }));
      awn.position.set(cx, baseY + 16, cz + b.h / 2 + 7);
      this.scene.add(awn);
      const awnGlow = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.86, 2.2, 2.2), this.glowMat(b.signColor || b.trim || '#ff3fb4', 1));
      awnGlow.position.set(cx, baseY + 13.8, cz + b.h / 2 + 14.2);
      this.scene.add(awnGlow);

      // ---- rooftop details ----
      const top = topY + 4;
      if (b.roofType === 'pool') {
        const pw = b.w * 0.34, ph = b.h * 0.3;
        const rim = new THREE.Mesh(new THREE.BoxGeometry(pw + 10, 2.6, ph + 10), this.mat('#e2d8f0', { roughness: 0.6 }));
        rim.position.set(cx - b.w * 0.12, top + 1.3, cz - b.h * 0.06); this.scene.add(rim);
        const pool = new THREE.Mesh(new THREE.BoxGeometry(pw, 2.8, ph), new THREE.MeshStandardMaterial({ color: '#39d8ec', emissive: '#1fb6d8', emissiveIntensity: 0.7, roughness: 0.15, metalness: 0.3 }));
        pool.position.set(cx - b.w * 0.12, top + 2.1, cz - b.h * 0.06); this.scene.add(pool);
        const deck = new THREE.Mesh(new THREE.BoxGeometry(pw + 34, 1.2, ph + 34), this.mat('#40315e', { roughness: 0.85 }));
        deck.position.set(cx - b.w * 0.08, top + 0.8, cz); this.scene.add(deck);
      } else if (b.roofType === 'helipad') {
        const pad = new THREE.Mesh(new THREE.CylinderGeometry(Math.min(b.w, b.h) * 0.22, Math.min(b.w, b.h) * 0.22, 2.4, 28), this.mat('#1c1a30', { roughness: 0.7, metalness: 0.3 }));
        pad.position.set(cx, top + 1.4, cz); this.scene.add(pad);
        const ring = new THREE.Mesh(new THREE.RingGeometry(Math.min(b.w, b.h) * 0.15, Math.min(b.w, b.h) * 0.175, 28), this.glowMat(b.trim || '#3ff5ff', 1));
        ring.rotation.x = -Math.PI / 2; ring.position.set(cx, top + 2.66, cz); this.scene.add(ring);
        const hMat = this.glowMat('#f4f0ff', 1);
        for (const [w, d, ox, oz] of [[4, 34, -12, 0], [4, 34, 12, 0], [28, 4, 0, 0]]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.8, d), hMat);
          bar.position.set(cx + ox, top + 2.7, cz + oz); this.scene.add(bar);
        }
      } else if (b.roofType === 'tower' || b.style === 'tower' || b.style === 'bank') {
        const cw = b.w * 0.52, ch = b.h * 0.52, chH = Math.max(30, hgt * 0.16);
        const crown = new THREE.Mesh(new THREE.BoxGeometry(cw, chH, ch), sideMat);
        crown.position.set(cx, topY + chH / 2 + 2, cz); this.scene.add(crown);
        const crownCap = new THREE.Mesh(new THREE.BoxGeometry(cw + 8, 5, ch + 8), roofMat);
        crownCap.position.set(cx, topY + chH + 4, cz); this.scene.add(crownCap);
        const crownNeon = new THREE.Mesh(new THREE.BoxGeometry(cw + 9, 2.6, 3), this.glowMat(b.trim || '#3ff5ff', 1));
        crownNeon.position.set(cx, topY + chH + 2, cz + ch / 2 + 1); this.scene.add(crownNeon);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.8, 46, 6), this.mat('#8a86a8', { metalness: 0.5, roughness: 0.4 }));
        mast.position.set(cx, topY + chH + 28, cz); this.scene.add(mast);
        const beacon = new THREE.Mesh(new THREE.SphereGeometry(4.2, 10, 8), this.glowMat('#ff5577', 1));
        beacon.position.set(cx, topY + chH + 52, cz); this.scene.add(beacon);
        beacon.userData.noMerge = true;
        if (!b._beacon) b._beacon = beacon;
      } else if (b.roofType === 'garden') {
        const g1 = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.62, 3, b.h * 0.58), this.mat('#33553f', { roughness: 0.95 }));
        g1.position.set(cx, top + 1.4, cz); this.scene.add(g1);
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(11, 1), this.mat('#3f7a52', { roughness: 0.9 }));
        for (let k = 0; k < 4; k++) {
          const bs = bush.clone(); bs.position.set(cx + (rng() - 0.5) * b.w * 0.5, top + 9, cz + (rng() - 0.5) * b.h * 0.45); bs.scale.setScalar(0.7 + rng() * 0.7); this.scene.add(bs);
        }
      } else if (b.roofType === 'industrial' || b.roofType === 'club') {
        for (let k = 0; k < 3; k++) {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(20 + rng() * 26, 12 + rng() * 8, 16 + rng() * 18), this.mat(k % 2 ? '#3d3a56' : '#4a4664', { roughness: 0.7, metalness: 0.25 }));
          vent.position.set(cx + (rng() - 0.5) * b.w * 0.55, top + 7, cz + (rng() - 0.5) * b.h * 0.5); this.scene.add(vent);
        }
        if (b.roofType === 'club') {
          const ring = new THREE.Mesh(new THREE.TorusGeometry(Math.min(b.w, b.h) * 0.24, 2.4, 8, 28), this.glowMat('#ff3fb4', 1));
          ring.rotation.x = -Math.PI / 2; ring.position.set(cx, top + 4, cz); this.scene.add(ring);
          const ring2 = new THREE.Mesh(new THREE.TorusGeometry(Math.min(b.w, b.h) * 0.15, 1.6, 8, 24), this.glowMat('#3ff5ff', 1));
          ring2.rotation.x = -Math.PI / 2; ring2.position.set(cx, top + 5, cz); this.scene.add(ring2);
        }
      } else {
        // generic AC boxes on flat roofs
        for (let k = 0; k < 2; k++) {
          const ac = new THREE.Mesh(new THREE.BoxGeometry(18 + rng() * 18, 8 + rng() * 6, 14 + rng() * 14), this.mat('#3c3854', { roughness: 0.8, metalness: 0.2 }));
          ac.position.set(cx + (rng() - 0.5) * b.w * 0.55, top + 5, cz + (rng() - 0.5) * b.h * 0.5); this.scene.add(ac);
        }
      }

      // ---- signs ----
      if (b.sign) {
        const sign = this.signMaterial(b.sign, b.signColor || b.trim || '#ff3fb4');
        let sh = clamp(22 + (b.labelSize || 0) * 1.05, 22, 72);
        let sw = sh * sign.aspect;
        if (sw > b.w * 0.9) { sw = b.w * 0.9; sh = sw / sign.aspect; }
        const sy = baseY + Math.max(hgt * 0.8, hgt - sh * 0.5 - 28);
        const mk = (w, h, x, y, z, ry) => {
          const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sign.mat);
          m.position.set(x, y, z); m.rotation.y = ry; this.scene.add(m); return m;
        };
        mk(sw, sh, cx, sy, cz + b.h / 2 + 2.6, 0);
        mk(sw, sh, cx, sy, cz - b.h / 2 - 2.6, Math.PI);
        if (b.style === 'hotel' || b.style === 'bank' || b.style === 'club' || b.style === 'motel' || b.id === 'lockup' || b.id === 'stash') {
          let sw2 = sw, sh2 = sh;
          if (sw2 > b.h * 0.86) { sw2 = b.h * 0.86; sh2 = sw2 / sign.aspect; }
          mk(sw2, sh2, cx - b.w / 2 - 2.6, Math.max(baseY + 34, sy - 26), cz, -Math.PI / 2);
          mk(sw2, sh2, cx + b.w / 2 + 2.6, Math.max(baseY + 34, sy - 26), cz, Math.PI / 2);
        }
      }

      // ---- landmark flourishes ----
      if (b.id === 'bank') {
        const colMat = this.mat('#d7dcec', { roughness: 0.45, metalness: 0.1 });
        const colH = hgt * 0.46;
        const n = 7;
        for (let k = 0; k < n; k++) {
          const x = b.x + b.w * (0.1 + 0.8 * (k / (n - 1)));
          for (const z of [b.y - 15, b.y + b.h + 15]) {
            const col = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, colH, 12), colMat);
            col.position.set(x, baseY + colH / 2, z); this.scene.add(col);
            const cap = new THREE.Mesh(new THREE.BoxGeometry(26, 8, 26), colMat);
            cap.position.set(x, baseY + colH + 4, z); this.scene.add(cap);
          }
        }
        for (const z of [b.y - 15, b.y + b.h + 15]) {
          const ped = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.9, 26, 32), colMat);
          ped.position.set(cx, baseY + colH + 22, z); this.scene.add(ped);
          const pedNeon = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.86, 3, 3.2), this.glowMat('#ffd23f', 1));
          pedNeon.position.set(cx, baseY + colH + 36, z + Math.sign(z - cz) * 17); this.scene.add(pedNeon);
        }
        // warm entrance glow
        const door = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.3, 44, 2), this.glowMat('#ffd27a', 0.92));
        door.position.set(cx, baseY + 24, b.y - 2.8); this.scene.add(door);
      } else if (b.id === 'neon') {
        // big pink neon facade strips
        for (const x of [cx - b.w * 0.36, cx + b.w * 0.36]) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(5, hgt * 0.78, 4), this.glowMat('#ff3fb4', 1));
          strip.position.set(x, baseY + hgt * 0.5, cz + b.h / 2 + 3); this.scene.add(strip);
        }
        const door = new THREE.Mesh(new THREE.BoxGeometry(110, 46, 2.5), this.glowMat('#3ff5ff', 0.95));
        door.position.set(cx, baseY + 25, b.y - 2.8); this.scene.add(door);
      } else if (b.id === 'lockup' || b.id === 'stash') {
        // roll-up doors + hazard stripe
        const doorM = this.mat('#2b2f46', { roughness: 0.55, metalness: 0.4 });
        for (let k = -1; k <= 1; k++) {
          const d = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.22, 58, 2.5), doorM);
          d.position.set(cx + k * b.w * 0.27, baseY + 30, b.y - 2.8); this.scene.add(d);
          const bar = new THREE.Mesh(new THREE.BoxGeometry(b.w * 0.22, 5, 3.2), this.glowMat(b.trim || '#ffb23f', 1));
          bar.position.set(cx + k * b.w * 0.27, baseY + 62, b.y - 3.4); this.scene.add(bar);
        }
      } else if (b.id === 'motel') {
        // roadside motel sign on a pole near the road
        const sign = this.signMaterial('STARFISH MOTEL', '#ff4fb0');
        const sh = 54, sw = Math.min(260, sh * sign.aspect);
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh), sign.mat);
        plate.position.set(b.x + 60, baseY + 150, b.y + b.h + 12); this.scene.add(plate);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(3, 4, 130, 8), this.mat('#3b334e', { metalness: 0.4, roughness: 0.5 }));
        pole.position.set(b.x + 60 - sw * 0.38, baseY + 65, b.y + b.h + 8); this.scene.add(pole);
      }
    }

    // rooftop pools listed in world data (motel + Neon Room)
    for (const p of this.world.pools) {
      if (!p.onRoof) continue;
      const pcx = p.x + p.w / 2, pcz = p.y + p.h / 2;
      let host = null;
      for (const b of this.world.buildings) {
        if (pcx >= b.x && pcx <= b.x + b.w && pcz >= b.y && pcz <= b.y + b.h && b._h3d) { host = b; break; }
      }
      const y = baseY + (host ? host._h3d : 300) + 8;
      const rim = new THREE.Mesh(new THREE.BoxGeometry(p.w + 10, 3, p.h + 10), this.mat('#e2d8f0', { roughness: 0.6 }));
      rim.position.set(pcx, y, pcz); this.scene.add(rim);
      const water = new THREE.Mesh(new THREE.BoxGeometry(p.w, 3.2, p.h), new THREE.MeshStandardMaterial({
        color: p.color, emissive: p.color, emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.25,
      }));
      water.position.set(pcx, y + 1.2, pcz); this.scene.add(water);
    }
  }

  // ---------- palm trees (instanced trunks + fronds) ----------
  buildPalms() {
    const palms = this.world.palms;
    if (!palms.length) return;
    const trunkGeo = new THREE.CylinderGeometry(2.6, 4.8, 54, 6, 1);
    trunkGeo.translate(0, 27, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#8a6250', roughness: 0.92 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, palms.length);
    const FR = 9;
    const leafGeo = new THREE.PlaneGeometry(24, 60, 1, 3);
    leafGeo.translate(0, 30, 0);
    // gentle curve on the frond
    {
      const pos = leafGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        const t = y / 60;
        pos.setZ(i, pos.getZ(i) - t * t * 20);
      }
      leafGeo.computeVertexNormals();
    }
    const leaves = new THREE.InstancedMesh(leafGeo, this.palmLeafMat, palms.length * FR);
    trunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    const rng = mulberry32(7781);
    this.palmCrowns = [];
    for (let i = 0; i < palms.length; i++) {
      const p = palms[i];
      const s = p.size || 1;
      const leanX = (rng() - 0.5) * 0.16, leanZ = (rng() - 0.5) * 0.16;
      dummy.position.set(p.x, 0.55, p.y);
      dummy.rotation.set(leanZ, rng() * TAU, -leanX);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      trunks.setColorAt(i, col.setHSL(0.06 + rng() * 0.04, 0.34 + rng() * 0.14, 0.44 + rng() * 0.12));
      const crownH = 54 * s;
      const cx = p.x + Math.sin(leanX) * crownH, cz = p.y - Math.sin(leanZ) * crownH;
      this.palmCrowns.push({ x: cx, y: 0.55 + Math.cos(leanX) * Math.cos(leanZ) * crownH, z: cz, s });
      for (let k = 0; k < FR; k++) {
        const ang = (k / FR) * TAU + p.hue * 5;
        const tilt = 0.72 + rng() * 0.5;
        dummy.position.set(cx, 0.55 + Math.cos(leanX) * Math.cos(leanZ) * crownH - 2, cz);
        dummy.rotation.set(0, ang, 0);
        dummy.rotation.x = Math.PI * 0.5 - (tilt - 0.7);
        dummy.scale.set(s * (0.8 + rng() * 0.35), s * (0.9 + rng() * 0.35), s);
        dummy.updateMatrix();
        leaves.setMatrixAt(i * FR + k, dummy.matrix);
        leaves.setColorAt(i * FR + k, col.setHSL(0.3 + rng() * 0.08, 0.35 + rng() * 0.2, 0.5 + rng() * 0.18));
      }
    }
    trunks.instanceColor.needsUpdate = true; leaves.instanceColor.needsUpdate = true;
    this.scene.add(trunks, leaves);
    this.palmTrunks = trunks; this.palmLeaves = leaves;
  }

  // ---------- lamps, beach props ----------
  buildProps() {
    const lamps = this.world.lamps;
    if (lamps.length) {
      const poleGeo = new THREE.CylinderGeometry(1.3, 2.2, 66, 6); poleGeo.translate(0, 33, 0);
      const poles = new THREE.InstancedMesh(poleGeo, this.mat('#3b3454', { metalness: 0.45, roughness: 0.45 }), lamps.length);
      const bulbGeo = new THREE.SphereGeometry(5.6, 10, 8);
      const bulbs = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: '#ffd9a0', toneMapped: false }), lamps.length);
      const dummy = this.tmpObj;
      lamps.forEach((l, i) => {
        dummy.position.set(l.x, 0.55, l.y); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        poles.setMatrixAt(i, dummy.matrix);
        dummy.position.set(l.x, 68, l.y); dummy.updateMatrix();
        bulbs.setMatrixAt(i, dummy.matrix);
      });
      this.scene.add(poles, bulbs);
      // soft ground glows under lamps (one instanced additive disc)
      const glowGeo = new THREE.PlaneGeometry(120, 120); glowGeo.rotateX(-Math.PI / 2);
      const glowMat = new THREE.MeshBasicMaterial({ map: this.glowWarm, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const glows = new THREE.InstancedMesh(glowGeo, glowMat, lamps.length);
      lamps.forEach((l, i) => { dummy.position.set(l.x, 0.32, l.y); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); glows.setMatrixAt(i, dummy.matrix); });
      this.scene.add(glows);
    }

    for (const p of this.world.beachProps) {
      const s = 0.9 + (p.seed % 1) * 0.3;
      if (p.type === 'lifeguard') {
        const g = new THREE.Group();
        const baseCol = p.color;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(64, 34, 46), this.mat(baseCol, { roughness: 0.7 }));
        cabin.position.set(0, 34, 0); g.add(cabin);
        for (const sx of [-24, 24]) for (const sz of [-15, 15]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.8, 34, 6), this.mat('#e9e2ef', { roughness: 0.7 }));
          leg.position.set(sx, 17, sz); g.add(leg);
        }
        const roof = new THREE.Mesh(new THREE.BoxGeometry(82, 8, 62), this.mat('#ff4f8b', { roughness: 0.6 }));
        roof.position.y = 76; g.add(roof);
        const roof2 = new THREE.Mesh(new THREE.BoxGeometry(92, 4, 70), this.glowMat('#ffd23f', 0.9));
        roof2.position.y = 72; g.add(roof2);
        const win = new THREE.Mesh(new THREE.BoxGeometry(46, 16, 2), this.glowMat('#9cecff', 0.85));
        win.position.set(0, 42, 24); g.add(win);
        g.position.set(p.x, 0.4, p.y); g.rotation.y = -0.25; this.scene.add(g);
      } else {
        const g = new THREE.Group();
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.5, 44, 6), this.mat('#e8dff0', { roughness: 0.6 }));
        pole.position.y = 22; g.add(pole);
        const top = new THREE.Mesh(new THREE.ConeGeometry(30, 16, 10), new THREE.MeshStandardMaterial({ color: p.color, roughness: 0.7, emissive: p.color, emissiveIntensity: 0.28, side: THREE.DoubleSide }));
        top.position.y = 46; g.add(top);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(28, 1.6, 5, 14), this.glowMat(p.color, 0.9));
        rim.rotation.x = Math.PI / 2; rim.position.y = 38.6; g.add(rim);
        g.position.set(p.x, 0.4, p.y); g.rotation.z = (p.seed - 5) * 0.03; this.scene.add(g);
      }
    }
  }

  // ---------- boats in the marina / bay ----------
  buildBoats() {
    for (const b of this.world.boats || []) {
      const g = new THREE.Group();
      const len = b.len, wid = b.wid;
      const hullMat = this.mat(b.color || '#f4f1ea', { roughness: 0.4, metalness: 0.15 });
      const hull = new THREE.Mesh(new THREE.BoxGeometry(len * 0.78, 16, wid), hullMat);
      hull.position.set(-len * 0.08, 8, 0); g.add(hull);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(wid * 0.5, len * 0.34, 4), hullMat);
      bow.rotation.y = Math.PI / 4; bow.rotation.z = -Math.PI / 2; bow.scale.set(1, 1, 0.45);
      bow.position.set(len * 0.45, 8, 0); g.add(bow);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len * 0.46, 12, wid * 0.72), this.mat('#f7f3ef', { roughness: 0.45 }));
      deck.position.set(-len * 0.14, 22, 0); g.add(deck);
      const glass = new THREE.Mesh(new THREE.BoxGeometry(len * 0.3, 9, wid * 0.76), this.mat('#163056', { roughness: 0.15, metalness: 0.65, emissive: '#1b5c94', emissiveIntensity: 0.4 }));
      glass.position.set(-len * 0.1, 30, 0); g.add(glass);
      const top = new THREE.Mesh(new THREE.BoxGeometry(len * 0.4, 4, wid * 0.8), hullMat);
      top.position.set(-len * 0.12, 36, 0); g.add(top);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(len * 0.78, 3, wid + 1.5), this.glowMat(b.trim || '#ff4f8b', 0.95));
      stripe.position.set(-len * 0.08, 11, 0); g.add(stripe);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(len * 0.7, 2, wid + 2), this.glowMat(b.trim || '#ff4f8b', 0.9));
      rail.position.set(-len * 0.08, 19, 0); g.add(rail);
      g.position.set(b.x, 0.8, b.y);
      g.rotation.y = -b.angle + 0.08 * Math.sin(b.x);
      this.scene.add(g);
    }
  }

  // ---------- objective marker, start pad ----------
  buildMarkers() {
    const gm = new THREE.Group();
    gm.visible = false;
    this.markerRing = new THREE.Mesh(new THREE.PlaneGeometry(190, 190), new THREE.MeshBasicMaterial({
      map: makeRingTexture('#ffffff'), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide,
    }));
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.9;
    gm.add(this.markerRing);

    this.markerDisc = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshBasicMaterial({
      map: this.glowTex, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, color: '#ffcf5a',
    }));
    this.markerDisc.rotation.x = -Math.PI / 2; this.markerDisc.position.y = 0.8;
    gm.add(this.markerDisc);

    const beamGeo = new THREE.CylinderGeometry(26, 44, 620, 24, 1, true);
    const beamMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffcf5a') }, uTime: { value: 0 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform vec3 uColor; uniform float uTime;
        void main(){
          float a = pow(1.0 - vUv.y, 2.4) * 0.42;
          a *= 0.75 + 0.25 * sin(vUv.y * 36.0 - uTime * 4.0);
          float edge = pow(abs(sin(vUv.x * 3.14159)), 1.2);
          gl_FragColor = vec4(uColor * (0.7 + 0.5 * edge), a);
        }`,
    });
    this.markerBeam = new THREE.Mesh(beamGeo, beamMat);
    this.markerBeam.position.y = 310;
    gm.add(this.markerBeam);

    this.markerArrow = new THREE.Mesh(new THREE.ConeGeometry(22, 52, 4), new THREE.MeshBasicMaterial({ color: '#ffcf5a', toneMapped: false }));
    this.markerArrow.rotation.x = Math.PI; // point down
    this.markerArrow.position.y = 130;
    gm.add(this.markerArrow);
    this.marker = gm; this.scene.add(gm);

    // Spawn pad under the Stinger at the start line
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(330, 330), new THREE.MeshBasicMaterial({
      map: makeRingTexture('#ff4fb0'), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    }));
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(LANDMARKS.start.x, 0.38, LANDMARKS.start.y);
    this.scene.add(pad);
    this.startPad = pad;
  }

  // ---------- the two playable leads ----------
  buildPlayerCharacters() {
    for (const id of ['lucia', 'jason']) {
      const def = characterDef(id);
      const model = createPersonModel({ ...def, id }, { armed: true });
      model.visible = false;
      this.scene.add(model);
      this.charModels[id] = model;
    }
  }

  // =====================================================================
  //  VEHICLES
  // =====================================================================
  shadowTexture() {
    if (this._shadowTex) return this._shadowTex;
    const { c, g } = makeCanvas(128, 128);
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.72)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.5)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    this._shadowTex = tex(c);
    return this._shadowTex;
  }

  // Merge a car's static body panels per material so each vehicle costs ~7 draw calls
  // instead of 25-35 (traffic fills the street, so this matters a lot).
  mergeCarBody(body) {
    const buckets = new Map();
    for (const ch of body.children) {
      if (!ch.isMesh || ch.isInstancedMesh) continue;
      const m = ch.material;
      if (!m || Array.isArray(m) || m.transparent) continue;
      if (!m.isMeshStandardMaterial && !m.isMeshBasicMaterial) continue;
      const geo = ch.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.normal || !geo.attributes.uv) continue;
      const key = m.uuid + '|' + (geo.index ? 'i' : 'n');
      let b = buckets.get(key);
      if (!b) { b = { material: m, meshes: [] }; buckets.set(key, b); }
      b.meshes.push(ch);
    }
    for (const b of buckets.values()) {
      if (b.meshes.length < 2) continue;
      const prepared = []; let vCount = 0, iCount = 0;
      for (const mesh of b.meshes) {
        mesh.updateMatrix();
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrix);
        prepared.push(g);
        vCount += g.attributes.position.count;
        iCount += g.index ? g.index.count : g.attributes.position.count;
      }
      const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
      const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
      let vo = 0, io = 0;
      for (const g of prepared) {
        const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
        pos.set(p.array, vo * 3); nor.set(n.array, vo * 3); uv.set(u.array, vo * 2);
        if (g.index) { const ia = g.index.array; for (let k = 0; k < ia.length; k++) idx[io++] = ia[k] + vo; }
        else { for (let k = 0; k < p.count; k++) idx[io++] = k + vo; }
        vo += p.count; g.dispose();
      }
      const mg = new THREE.BufferGeometry();
      mg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      mg.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      mg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      mg.setIndex(new THREE.BufferAttribute(idx, 1));
      mg.computeBoundingSphere();
      body.add(new THREE.Mesh(mg, b.material));
      for (const mesh of b.meshes) body.remove(mesh);
    }
  }

  createCarMesh(car) {
    const kind = car.kind || 'traffic';
    const L = car.len || 96, W = car.wid || 48;
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const paint = new THREE.MeshStandardMaterial({
      color: car.color || '#f2c14e', roughness: 0.32, metalness: 0.55,
      emissive: car.color || '#f2c14e', emissiveIntensity: 0.07,
    });
    const accentM = new THREE.MeshStandardMaterial({ color: car.accent || '#fff3ea', roughness: 0.35, metalness: 0.45 });
    const glass = new THREE.MeshStandardMaterial({ color: '#0f213d', roughness: 0.1, metalness: 0.85, emissive: '#1b4f86', emissiveIntensity: 0.38 });
    const dark = new THREE.MeshStandardMaterial({ color: '#12101c', roughness: 0.6, metalness: 0.35 });
    const chrome = new THREE.MeshStandardMaterial({ color: '#cfcfe4', roughness: 0.22, metalness: 0.9 });
    const tireM = new THREE.MeshStandardMaterial({ color: '#0b0a12', roughness: 0.88, metalness: 0.1 });
    const headM = new THREE.MeshBasicMaterial({ color: '#fff1c2', toneMapped: false });
    const tailM = new THREE.MeshBasicMaterial({ color: '#ff3355', toneMapped: false });
    const add = (m, x, y, z) => { m.position.set(x, y, z); body.add(m); return m; };
    const isCop = car.role === 'cop' || kind === 'cop';
    const isTaxi = !!car.taxi;
    const isVan = kind === 'van';
    const isGauntlet = kind === 'gauntlet';
    const isRival = kind === 'rival' || car.isBoss;
    const isCartel = kind === 'cartel';
    const isStinger = kind === 'player';
    const isWreck = car.role === 'wreck';
    if (isWreck) { paint.color.set('#211c28'); paint.roughness = 0.95; paint.metalness = 0.2; paint.emissiveIntensity = 0; }
    let wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(9.2, 9.2, 6.4, 12); wheelGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(5.0, 5.0, 6.8, 10); hubGeo.rotateX(Math.PI / 2);
    const hubMat = isCop || isTaxi ? chrome : new THREE.MeshStandardMaterial({ color: '#b9b7d2', roughness: 0.28, metalness: 0.85 });
    const wx = L * 0.29, wz = W * 0.5 - 1.5;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const wg = new THREE.Group();
      const t = new THREE.Mesh(wheelGeo, tireM); const h = new THREE.Mesh(hubGeo, hubMat);
      wg.add(t, h); wg.position.set(sx * wx, 9.2, sz * wz);
      body.add(wg); wheels.push(wg);
    }

    // ---- silhouette per kind ----
    if (isVan) {
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.96, 28, W), paint), -L * 0.02, 22, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.68, 38, W * 0.97), paint), -L * 0.14, 47, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.26, 6, W * 0.9), paint), L * 0.33, 33, 0);
      const ws = add(new THREE.Mesh(new THREE.BoxGeometry(4, 26, W * 0.84), glass), L * 0.205, 46, 0); ws.rotation.z = -0.34;
      const sw1 = add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 13, 1.6), glass), L * 0.02, 50, W * 0.48);
      const sw2 = sw1.clone(); sw2.position.z = -W * 0.48; body.add(sw2);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.68, 3, W * 1.01), accentM), -L * 0.14, 34, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.05, 5, W * 0.9), dark), L * 0.48, 12, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(3, 6, 10), headM), L * 0.475, 24, W * 0.32);
      add(new THREE.Mesh(new THREE.BoxGeometry(3, 6, 10), headM), L * 0.475, 24, -W * 0.32);
      add(new THREE.Mesh(new THREE.BoxGeometry(3, 6, 11), tailM), -L * 0.495, 24, W * 0.33);
      add(new THREE.Mesh(new THREE.BoxGeometry(3, 6, 11), tailM), -L * 0.495, 24, -W * 0.33);
    } else {
      // low body + hood + trunk
      const lowH = isRival ? 12 : isGauntlet || isCartel ? 17 : 15;
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.95, lowH, W), paint), 0, 9 + lowH / 2, 0);
      const hoodLen = isGauntlet || isRival ? L * 0.34 : L * 0.24;
      add(new THREE.Mesh(new THREE.BoxGeometry(hoodLen, 3.2, W * 0.9), paint), L * 0.5 - hoodLen / 2, 9 + lowH + 1.2, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 3.2, W * 0.9), paint), -L * 0.39, 9 + lowH + 1.2, 0);
      // nose + rear bumper
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.055, 6, W * 0.94), dark), L * 0.475, 11, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.045, 6, W * 0.94), dark), -L * 0.475, 11, 0);
      // cabin
      const cabY = 9 + lowH;
      if (isVan) { /* handled above */ }
      const cabinLen = isRival ? L * 0.3 : isCartel ? L * 0.56 : isGauntlet ? L * 0.32 : L * 0.36;
      const cabinH = isRival ? 11 : isCartel ? 20 : isGauntlet ? 13 : 12.5;
      const cabinX = isRival ? -L * 0.05 : isGauntlet ? -L * 0.13 : isCartel ? -L * 0.06 : -L * 0.07;
      add(new THREE.Mesh(new THREE.BoxGeometry(cabinLen, cabinH, W * 0.8), paint), cabinX, cabY + cabinH / 2 + 1, 0);
      add(new THREE.Mesh(new THREE.BoxGeometry(cabinLen * 0.72, 2.6, W * 0.74), paint), cabinX - cabinLen * 0.04, cabY + cabinH + 2.1, 0);
      // windows: front + rear slanted, sides
      const wsH = cabinH * 0.84;
      const ws = add(new THREE.Mesh(new THREE.BoxGeometry(3.4, wsH + 2, W * 0.74), glass), cabinX + cabinLen / 2 + 0.8, cabY + cabinH * 0.58 + 1, 0);
      ws.rotation.z = -0.58;
      const rw = add(new THREE.Mesh(new THREE.BoxGeometry(3.4, wsH + 1, W * 0.72), glass), cabinX - cabinLen / 2 - 0.6, cabY + cabinH * 0.58 + 1, 0);
      rw.rotation.z = 0.6;
      const sideWinH = Math.max(5, cabinH * 0.55);
      for (const sz of [-1, 1]) {
        const sw = add(new THREE.Mesh(new THREE.BoxGeometry(cabinLen * 0.78, sideWinH, 1.7), glass), cabinX, cabY + cabinH * 0.62 + 1.2, sz * (W * 0.405));
        sw.rotation.x = sz * 0.08;
      }
      // head + tail lights
      for (const sz of [-1, 1]) {
        add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 5.6, 11.5), headM), L * 0.478, 17, sz * W * 0.31);
        add(new THREE.Mesh(new THREE.BoxGeometry(3.2, 5.4, 12), tailM), -L * 0.478, 17, sz * W * 0.31);
      }
      // side mirrors
      for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(6, 3.6, 4), paint), cabinX + cabinLen * 0.36, cabY + 10, sz * (W * 0.52));
      // license plate glow
      add(new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 13), this.glowMat('#f7f0da', 1)), -L * 0.485, 11, 0);

      if (isGauntlet) {
        // dual orange racing stripes + hood scoop + spoiler
        for (const sz of [-1, 1]) {
          add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.9, 1.0, 6.2), accentM), -L * 0.01, 9 + lowH + 3.0, sz * 8.5);
          add(new THREE.Mesh(new THREE.BoxGeometry(L, 3.2, 4.4), accentM), 0, 9 + lowH * 0.55, sz * (W / 2 + 0.6));
        }
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.12, 5, W * 0.34), dark), L * 0.28, 9 + lowH + 4.4, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(10, 3.2, W * 0.94), accentM), -L * 0.43, cabY + cabinH + 11, 0);
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(4, 10, 3), dark), -L * 0.43, cabY + cabinH + 6, sz * W * 0.32);
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.05, 9, W * 0.82), dark), L * 0.49, 18, 0);
      } else if (isRival) {
        // wedge supercar: purple slash + tall rear wing + side intakes
        for (const sz of [-1, 1]) {
          add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.86, 1.2, 4.2), accentM), -L * 0.02, 9 + lowH + 2.6, sz * 7.5);
          const intake = add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 7, 2.4), dark), -L * 0.1, 9 + lowH * 0.72, sz * (W / 2 + 0.2));
          intake.rotation.y = 0;
        }
        add(new THREE.Mesh(new THREE.BoxGeometry(11, 2.8, W * 1.04), accentM), -L * 0.43, cabY + cabinH + 12, 0);
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(4, 11, 3.2), dark), -L * 0.42, cabY + cabinH + 6, sz * W * 0.34);
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.06, 5, W * 0.86), dark), L * 0.48, 10, 0);
        // glowing under-body accent
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.8, 1.2, 3), this.glowMat('#b44dff', 0.9, true)), 0, 6, 0);
      } else if (isCartel) {
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.9, 1.4, 5), accentM), 0, 9 + lowH + 3.0, sz * 10);
        add(new THREE.Mesh(new THREE.BoxGeometry(8, 12, W * 0.9), dark), L * 0.5, 18, 0); // bull bar
        for (const sz of [-1, 1]) {
          const bar = add(new THREE.Mesh(new THREE.BoxGeometry(4, 19, 4), dark), L * 0.52, 20, sz * W * 0.28); bar.rotation.z = 0.1;
        }
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.4, 3, W * 0.7), dark), -L * 0.12, cabY + cabinH + 3.6, 0); // roof rack
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.62, 2.4, 2.4), dark), -L * 0.06, cabY + cabinH + 6.2, sz * W * 0.3);
      } else if (isStinger) {
        // hot pink hero roadster with white stripe, spoiler and underglow
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.74, 1.2, 7.5), accentM), 0, 9 + lowH + 3.0, 0);
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 2.0, 3.6), accentM), 0, 11.5, sz * (W / 2 + 0.5));
        add(new THREE.Mesh(new THREE.BoxGeometry(11, 2.8, W * 0.9), accentM), -L * 0.43, cabY + cabinH + 9.5, 0);
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(4, 8, 3), dark), -L * 0.42, cabY + cabinH + 5, sz * W * 0.3);
        const ugMat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: '#ff3d8e', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
        const ug = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.9, W * 2.9), ugMat);
        ug.rotation.x = -Math.PI / 2; ug.position.y = 0.22; g.add(ug);
        const ugLight = new THREE.PointLight('#ff4fa8', 60, 240, 2);
        ugLight.position.set(0, 8, 0); g.add(ugLight);
        g.userData.ugLight = ugLight;
      } else if (isCop) {
        // black & white VCPD cruiser
        add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.92, 2.6, W * 1.01), this.mat('#16203a', { roughness: 0.4, metalness: 0.4 })), 0, 12, 0);
        for (const sz of [-1, 1]) {
          const stripe = add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.34, 9, 1.6), this.mat('#16203a', { roughness: 0.4, metalness: 0.4 })), -L * 0.02, 20, sz * (W / 2 + 0.4));
          stripe.rotation.x = 0;
        }
        add(new THREE.Mesh(new THREE.BoxGeometry(8, 7, W * 0.86), dark), L * 0.5, 13, 0); // push bar
        const barBase = add(new THREE.Mesh(new THREE.BoxGeometry(11, 2.6, W * 0.66), dark), cabinX - 1, cabY + cabinH + 4.2, 0);
        const rMat = new THREE.MeshBasicMaterial({ color: '#ff2a44', toneMapped: false });
        const bMat = new THREE.MeshBasicMaterial({ color: '#2f7dff', toneMapped: false });
        add(new THREE.Mesh(new THREE.BoxGeometry(9, 4, W * 0.28), rMat), cabinX - 1, cabY + cabinH + 6.6, -W * 0.17);
        add(new THREE.Mesh(new THREE.BoxGeometry(9, 4, W * 0.28), bMat), cabinX - 1, cabY + cabinH + 6.6, W * 0.17);
        g.userData.lightR = rMat; g.userData.lightB = bMat;
        void barBase;
      } else if (isTaxi) {
        // roof sign + checker stripe
        add(new THREE.Mesh(new THREE.BoxGeometry(15, 6, 15), this.glowMat('#ffe08a', 1)), cabinX, cabY + cabinH + 6.4, 0);
        const c1 = this.mat('#15131f', { roughness: 0.5 });
        for (let k = 0; k < 8; k++) {
          const sz = k % 2 ? 1 : -1;
          add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.085, 4.2, 1.4), c1), -L * 0.3 + k * L * 0.085, 21, sz * (W / 2 + 0.55));
          if (sz > 0) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.085, 4.2, 1.4), this.mat('#fff3e0', { roughness: 0.5 })), -L * 0.3 + k * L * 0.085, 21, -(W / 2 + 0.55));
        }
      } else {
        // regular traffic: accent pinstripe + optional roof rack
        for (const sz of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.86, 2, 1.4), accentM), 0, 15.2, sz * (W / 2 + 0.5));
        if ((car.seed || 0) > 6.4) add(new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, 4, W * 0.5), dark), -L * 0.08, cabY + cabinH + 5.2, 0);
      }
    }

    this.mergeCarBody(body);

    // contact shadow
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.35, W * 1.75), new THREE.MeshBasicMaterial({ map: this.shadowTexture(), transparent: true, opacity: 0.7, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.12; g.add(sh);

    if (isWreck) { g.rotation.z = 0.08; }
    g.userData = { ...g.userData, kind, wheels, paint, tailM, headM, isCop, isStinger, wheelRot: 0 };
    return g;
  }

  syncCars(game, dt) {
    const seen = new Set();
    const list = game.cars.slice();
    if (game.player && game.player.car) list.push(game.player.car);
    const t = this.time;
    for (const car of list) {
      if (!car) continue;
      seen.add(car);
      let mesh = this.carMeshes.get(car);
      if (!mesh) {
        mesh = this.createCarMesh(car);
        this.carMeshes.set(car, mesh);
        this.scene.add(mesh);
      }
      const hidden = !!car.dead && car.role !== 'wreck' && !(game.state === 'menu' && car === game.player.car);
      mesh.visible = !hidden;
      if (hidden) continue;
      const gy = car.role === 'traffic' || car.role === 'cop' || car.role === 'player' || car.role === 'parked' ? 0.2 : 0.22;
      mesh.position.set(car.x, gy, car.y);
      mesh.rotation.y = -(car.angle || 0);
      const u = mesh.userData;
      // wheel spin
      const speed = Math.hypot(car.vx || 0, car.vy || 0);
      if (u.wheels) {
        u.wheelRot += (car.vx || 0) * Math.cos(car.angle || 0) + (car.vy || 0) * Math.sin(car.angle || 0);
        const rot = -u.wheelRot / 9.2;
        for (const w of u.wheels) w.rotation.z = rot;
      }
      // police light bar
      if (u.isCop && u.lightR && u.lightB) {
        const ph = Math.floor(t * 7 + (car.seed || 0) * 3) % 2;
        const active = !car.dead && car.role === 'cop';
        u.lightR.color.set(active && ph === 0 ? '#ff3550' : '#4a0c16');
        u.lightB.color.set(active && ph === 1 ? '#3b8bff' : '#0c1c4a');
        mesh.position.y += active ? 0.02 * Math.abs(Math.sin(t * 22)) : 0;
      }
      // hit flash
      if (u.paint) {
        const flash = car.hitFlash || 0;
        u.paint.emissiveIntensity = car.dead ? 0 : 0.07 + flash * 2.4 + (car === game.player?.car ? 0.05 : 0);
      }
      if (u.ugLight) u.ugLight.intensity = car.dead ? 0 : 42 + Math.sin(t * 5) * 8;
      if (car.role === 'wreck') { mesh.rotation.z = 0.08; mesh.rotation.x = 0.04; } else { mesh.rotation.z = 0; mesh.rotation.x = 0; }
      if (u.isStinger && game.player && car === game.player.car && game.player.mode === 'car' && car.role !== 'wreck') {
        // tyre smoke boost when drifting hard
        u.ugLight.color.set('#ff4fa8');
      }
    }
    for (const [car, mesh] of this.carMeshes) {
      if (!seen.has(car)) { this.scene.remove(mesh); this.carMeshes.delete(car); }
    }
  }

  // =====================================================================
  //  FX POOLS (bullets, particles, floaters, skid marks) + pickups/marker
  // =====================================================================
  buildFx() {
    this.ringTexWhite = makeRingTexture('#ffffff');
    // bullets
    const bulletGeo = new THREE.BoxGeometry(22, 2.4, 2.4);
    for (let i = 0; i < 56; i++) {
      const m = new THREE.Mesh(bulletGeo, new THREE.MeshBasicMaterial({ color: '#ffe38a', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false; this.scene.add(m); this.bulletPool.push(m);
    }
    // particle rings
    const ringGeo = new THREE.PlaneGeometry(1, 1); ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 28; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ map: this.ringTexWhite, color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      m.visible = false; this.scene.add(m); this.ringPool.push(m);
    }
    // billboard particles (sparks, smoke, glows)
    for (let i = 0; i < 220; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.glowTex, color: '#ffffff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const s = new THREE.Sprite(mat);
      s.visible = false; this.scene.add(s); this.spritePool.push(s);
    }
    // skid marks
    const skidGeo = new THREE.PlaneGeometry(1, 1); skidGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < 130; i++) {
      const m = new THREE.Mesh(skidGeo, new THREE.MeshBasicMaterial({ color: '#090711', transparent: true, opacity: 0.5, depthWrite: false }));
      m.visible = false; this.scene.add(m); this.skidPool.push(m);
    }
    // pedestrian crowd
    this.crowd = createPedCrowd(this.world.pedestrians);
    this.scene.add(this.crowd.bodies, this.crowd.heads);
    this.floaterSprites = new Map();
    this.floaterTexCache = new Map();
    this._lastAimT = -99;
    this._lastFireT = -99;
    this._pedTime = 0;
  }

  floaterTexture(text, color) {
    const key = text + '|' + color;
    let t = this.floaterTexCache.get(key);
    if (t) return t;
    let fs = 68;
    const probe = makeCanvas(8, 8).g;
    probe.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
    let tw = Math.ceil(probe.measureText(text).width);
    if (tw > 560) { fs = Math.round(fs * 560 / tw); probe.font = `900 ${fs}px "Arial Black", Impact, sans-serif`; tw = Math.ceil(probe.measureText(text).width); }
    const W = tw + 70, H = fs + 44;
    const { c, g } = makeCanvas(W, H);
    g.font = `900 ${fs}px "Arial Black", Impact, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 10; g.shadowOffsetY = 5;
    g.lineWidth = 12; g.strokeStyle = 'rgba(8,4,18,0.92)'; g.strokeText(text, W / 2, H / 2);
    g.shadowBlur = 0; g.shadowOffsetY = 0;
    g.fillStyle = color || '#ffe27a'; g.fillText(text, W / 2, H / 2);
    t = { tex: tex(c), aspect: W / H };
    this.floaterTexCache.set(key, t);
    return t;
  }

  syncFx(game, dt, time) {
    // ---- bullets ----
    const bullets = game.bullets || [];
    for (let i = 0; i < this.bulletPool.length; i++) {
      const m = this.bulletPool[i], b = bullets[i];
      if (!b || b.dead) { m.visible = false; continue; }
      m.visible = true;
      m.position.set(b.x, 19, b.y);
      m.rotation.y = -Math.atan2(b.vy, b.vx);
      m.material.color.set(b.from === 'player' ? '#fff3a0' : '#ff6a5a');
      const sc = b.from === 'player' ? 1.5 : 1.15;
      m.scale.set(sc, 1, 1);
    }
    // ---- particles ----
    let si = 0, ri = 0;
    const parts = game.particles || [];
    for (const p of parts) {
      const a = clamp(p.life / (p.maxLife || p.life || 1), 0, 1);
      if (p.type === 'ring') {
        if (ri >= this.ringPool.length) continue;
        const m = this.ringPool[ri++];
        m.visible = true;
        const prog = 1 - a;
        const sz = (p.size || 70) * (0.5 + prog * 1.25);
        m.position.set(p.x, 1.0, p.y);
        m.scale.set(sz, 1, sz);
        m.rotation.y = (p.rot || 0) + prog * 0.6;
        m.material.color.set(p.color || '#ffd27a');
        m.material.opacity = Math.min(1, a * 1.5) * 0.9;
      } else {
        if (si >= this.spritePool.length) continue;
        const s = this.spritePool[si++];
        s.visible = true;
        let h = 24;
        if (p.type === 'glow') { h = 30; s.scale.setScalar((p.size || 30) * 1.9); s.material.blending = THREE.AdditiveBlending; s.material.opacity = Math.min(1, a * 1.6); }
        else if (p.type === 'smoke') { h = 30 + (1 - a) * 20; s.scale.setScalar((p.size || 12) * 3.8); s.material.blending = THREE.NormalBlending; s.material.opacity = a * 0.4; }
        else if (p.type === 'debris') { h = 20 + (1 - a) * 16; s.scale.setScalar((p.size || 4) * 2.6); s.material.blending = THREE.NormalBlending; s.material.opacity = Math.min(1, a * 2); }
        else { h = 22 + (((p.x * 13 + p.y * 7) % 17) + 17) % 17; s.scale.setScalar((p.size || 3) * 3.4); s.material.blending = THREE.AdditiveBlending; s.material.opacity = Math.min(1, a * 1.8); }
        s.position.set(p.x, h, p.y);
        s.material.color.set(p.color || '#ffd27a');
      }
    }
    for (let i = ri; i < this.ringPool.length; i++) this.ringPool[i].visible = false;
    for (let i = si; i < this.spritePool.length; i++) this.spritePool[i].visible = false;

    // ---- skid marks ----
    const skids = game.skids || [];
    for (let i = 0; i < this.skidPool.length; i++) {
      const m = this.skidPool[i], s = skids[i];
      if (!s || s.life <= 0) { m.visible = false; continue; }
      m.visible = true;
      const dx = s.x2 - s.x1, dy = s.y2 - s.y1, len = Math.hypot(dx, dy);
      m.position.set((s.x1 + s.x2) / 2, 0.34, (s.y1 + s.y2) / 2);
      m.rotation.y = -Math.atan2(dy, dx);
      m.scale.set(len + 2.5, 1, 7.5);
      m.material.opacity = clamp(s.life / 3.6, 0, 1) * 0.55;
    }

    // ---- floating combat text ----
    const live = new Set();
    for (const f of game.floaters || []) {
      live.add(f);
      let spr = this.floaterSprites.get(f);
      if (!spr) {
        const ft = this.floaterTexture(f.text, f.color);
        const mat = new THREE.SpriteMaterial({ map: ft.tex, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
        spr = new THREE.Sprite(mat);
        spr.scale.set(26 * ft.aspect, 26, 1);
        spr.center.set(0.5, 0.5);
        spr.renderOrder = 20;
        this.scene.add(spr);
        this.floaterSprites.set(f, spr);
      }
      const a = clamp(f.life / f.maxLife, 0, 1);
      spr.position.set(f.x, 62 + (1 - a) * 34, f.y);
      spr.material.opacity = Math.min(1, a * 2.4);
    }
    for (const [f, spr] of this.floaterSprites) {
      if (!live.has(f)) { this.scene.remove(spr); spr.material.dispose(); this.floaterSprites.delete(f); }
    }
  }

  // ---------- pickups ----------
  createPickupMesh(p) {
    const g = new THREE.Group();
    const col = p.color || '#ffd45a';
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1, roughness: 0.25, metalness: 0.55 });
    let core;
    if (p.type === 'briefcase') {
      core = new THREE.Group();
      core.add(new THREE.Mesh(new THREE.BoxGeometry(42, 30, 13), mat));
      const trim = new THREE.Mesh(new THREE.BoxGeometry(43, 4, 14.5), new THREE.MeshStandardMaterial({ color: '#2a1e14', roughness: 0.5, metalness: 0.4 }));
      core.add(trim);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(8, 2.2, 6, 12, Math.PI), trim.material);
      handle.position.y = 16; core.add(handle);
    } else if (p.type === 'key') {
      core = new THREE.Group();
      core.add(new THREE.Mesh(new THREE.TorusGeometry(11, 3.6, 8, 18), mat));
      const blade = new THREE.Mesh(new THREE.BoxGeometry(26, 5, 4), mat); blade.position.x = 20; core.add(blade);
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(6, 10, 4), mat); tooth.position.set(30, -5, 0); core.add(tooth);
    } else if (p.type === 'cash') {
      core = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(15, 30, 5, 10), mat); body.rotation.z = Math.PI / 2; core.add(body);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(15.6, 2.2, 6, 16), new THREE.MeshStandardMaterial({ color: '#2a1e14', roughness: 0.5 }));
      strap.rotation.y = Math.PI / 2; core.add(strap);
    } else {
      core = new THREE.Mesh(new THREE.OctahedronGeometry(18, 0), mat);
    }
    core.position.y = 36;
    g.add(core);
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), new THREE.MeshBasicMaterial({ map: this.ringTexWhite, color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 1.4; g.add(ring);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), new THREE.MeshBasicMaterial({ map: this.glowTex, color: col, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    glow.rotation.x = -Math.PI / 2; glow.position.y = 1.2; g.add(glow);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(20, 34, 240, 16, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    beam.position.y = 120; g.add(beam);
    g.userData = { core, ring, glow, coreMat: mat, color: col };
    return g;
  }

  syncPickups(game, time) {
    const live = new Set();
    for (const p of game.pickups || []) {
      live.add(p);
      let g = this.pickupMeshes.get(p);
      if (!g) {
        g = this.createPickupMesh(p);
        this.pickupMeshes.set(p, g);
        this.scene.add(g);
      }
      g.position.set(p.x, 0.66, p.y);
      const u = g.userData;
      const bob = Math.sin(time * 3 + p.seed) * 7;
      u.core.position.y = 38 + bob;
      u.core.rotation.y = time * 1.9 + p.seed;
      u.ring.scale.setScalar(0.9 + Math.sin(time * 4 + p.seed) * 0.1);
      u.ring.material.opacity = 0.65 + Math.sin(time * 5 + p.seed) * 0.2;
      u.ring.rotation.z = time * 0.5;
      u.coreMat.emissiveIntensity = 1.0 + Math.sin(time * 6 + p.seed) * 0.35;
    }
    for (const [p, g] of this.pickupMeshes) {
      if (!live.has(p)) { this.scene.remove(g); this.pickupMeshes.delete(p); }
    }
  }

  // ---------- objective marker ----------
  syncMarker(game, time) {
    const t = game.objectiveTarget;
    const show = !!t && game.state === 'playing' && game.phase === 'play' && !game.freeRoam;
    const gm = this.marker;
    gm.visible = show;
    if (!show) return;
    const col = color3(t.color || '#ffcf5a');
    const radius = t.radius || 78;
    gm.position.set(t.x, 0.55, t.y);
    const base = clamp(radius / 76, 0.78, 2.4);
    const pulse = 1 + Math.sin(time * 5.2) * 0.065;
    this.markerRing.scale.setScalar(base * pulse);
    this.markerRing.material.color.copy(col);
    this.markerRing.rotation.z = time * 0.35;
    this.markerDisc.scale.setScalar(base * 1.05 * pulse);
    this.markerDisc.material.color.copy(col);
    this.markerDisc.material.opacity = 0.2 + 0.08 * Math.sin(time * 4.4);
    this.markerBeam.material.uniforms.uColor.value.copy(col);
    this.markerBeam.material.uniforms.uTime.value = time;
    this.markerBeam.scale.set(base, 1, base);
    this.markerArrow.position.y = 126 + Math.sin(time * 3.2) * 11;
    this.markerArrow.rotation.y = time * 1.7;
    this.markerArrow.material.color.copy(col);
  }

  // =====================================================================
  //  PEOPLE (Lucia, Jason, goons, instanced pedestrians)
  // =====================================================================
  syncPeople(game, dt, time) {
    const inMenu = game.state === 'menu';
    const activeId = game.character || 'lucia';
    const car = game.player && game.player.car;
    for (const id of ['lucia', 'jason']) {
      const model = this.charModels[id];
      if (!model) continue;
      const u = model.userData;
      if (inMenu) {
        model.visible = true;
        // Duo posing beside the Stinger at the start line
        const sx = LANDMARKS.start.x, sy = LANDMARKS.start.y;
        const isL = id === 'lucia';
        const x = isL ? sx + 76 : sx - 58;
        const y = isL ? sy + 46 : sy + 52;
        model.position.set(x, 0.62, y);
        model.rotation.y = -(isL ? 2.25 : 0.9);
        u.phase += dt * 2.2;
        animatePerson(model, { time, phase: u.phase, move: 0, speed: 0, aim: 0, dead: 0, armed: false });
        u.shadow.visible = true;
        continue;
      }
      const isActive = id === activeId;
      const onFoot = game.player && game.player.mode === 'foot';
      const visible = isActive && onFoot && !!onFoot && (game.state === 'playing' || game.state === 'paused' || game.state === 'failed');
      model.visible = !!visible;
      if (!visible) continue;
      model.position.set(game.player.x, 0.7, game.player.y);
      model.rotation.y = -(game.player.angle || 0);
      const speed = game.player.moving ? 190 : 0;
      u.phase += dt * (game.player.moving ? 11.5 : 2.0);
      const firing = game.input && game.input.down('fire');
      if (firing) this._lastAimT = time;
      const aim = (time - this._lastAimT < 0.85) ? smooth((time - this._lastAimT) < 0.15 ? 1 : 1 - (time - this._lastAimT - 0.15) / 0.7) : 0;
      animatePerson(model, { time, phase: u.phase, move: game.player.moving ? 1 : 0, speed, aim: aim > 0.2 ? 1 : 0, dead: 0, armed: true, firing });
      u.shadow.visible = true;
    }

    // goons
    const live = new Set();
    for (const g of game.goons || []) {
      live.add(g);
      let model = this.goonMeshes.get(g);
      if (!model) {
        const def = {
          skin: g.skin || '#c98e5a', hair: '#1c1318', hairStyle: g.seed > 6.5 ? 'cap' : g.seed > 3 ? 'short' : 'bald',
          capColor: '#221d32', top: g.shirt || '#d6355a', topAccent: '#1c1728', sleeve: '#231b2c',
          pants: '#24263c', shoes: '#141018', build: g.role === 'bank' ? 'medium' : (g.seed > 7 ? 'heavy' : 'medium'),
        };
        model = createPersonModel(def, { armed: true, scale: g.role === 'ambush' ? 1.04 : 1.0 });
        this.scene.add(model);
        this.goonMeshes.set(g, model);
      }
      const deadProg = g.alive ? 0 : clamp((g.deadT || 0) * 3.6, 0, 1);
      model.visible = g.alive || (g.deadT || 0) < 1.9;
      if (!model.visible) continue;
      model.position.set(g.x, 0.62, g.y);
      model.rotation.y = -(g.angle || 0);
      const u = model.userData;
      if (g.moving) u.phase += dt * 9.5;
      animatePerson(model, { time, phase: u.phase, move: g.moving ? 1 : 0, speed: 70, aim: g.alive ? 1 : 0, dead: deadProg, armed: true, firing: g.fireCd > 0.95 });
      const hitScale = g.hitT > 0 ? 1.07 : 1.0;
      model.scale.setScalar(hitScale);
    }
    for (const [g, model] of this.goonMeshes) {
      if (!live.has(g)) { this.scene.remove(model); this.goonMeshes.delete(g); }
    }

    // pedestrians (instanced)
    const pedTime = this._pedTime || time;
    const pedList = this.world.pedestrians;
    const dummy = this.crowd.dummy;
    for (let i = 0; i < pedList.length; i++) {
      const ped = pedList[i];
      const pos = pedPosition(ped, pedTime);
      const bob = pos.moving ? Math.abs(Math.sin(pedTime * 6 + ped.seed)) * 1.8 : Math.sin(pedTime * 1.6 + ped.seed) * 0.4;
      const sc = ped.scale || 1;
      dummy.position.set(pos.x, 16.6 + bob, pos.y);
      dummy.rotation.set(0, -(pos.angle || 0), 0);
      dummy.scale.set(0.86 * sc, 1.0 * sc, 0.72 * sc);
      dummy.updateMatrix();
      this.crowd.bodies.setMatrixAt(i, dummy.matrix);
      dummy.position.set(pos.x, 34.2 + bob, pos.y);
      dummy.rotation.set(0, -(pos.angle || 0), 0);
      dummy.scale.setScalar(0.95 * sc);
      dummy.updateMatrix();
      this.crowd.heads.setMatrixAt(i, dummy.matrix);
    }
    this.crowd.bodies.instanceMatrix.needsUpdate = true;
    this.crowd.heads.instanceMatrix.needsUpdate = true;
  }

  // =====================================================================
  //  CAMERAS
  // =====================================================================
  updateMenuCamera(game, time) {
    const shots = [
      { cx: 1430, cz: 1262, r: 188, h: 98, speed: 0.14, phase: 0.66, ty: 28, tx: 1432, tz: 1282 },
      { cx: 5140, cz: 420, r: 315, h: 150, speed: 0.055, phase: 2.2, ty: 24, tx: 5180, tz: 380 },
      { cx: 2960, cz: 1830, r: 500, h: 330, speed: 0.042, phase: 3.55, ty: 96, tx: 2950, tz: 1780 },
      { cx: 3420, cz: 2660, r: 270, h: 120, speed: 0.085, phase: 0.95, ty: 62, tx: 3420, tz: 2760 },
      { cx: 4980, cz: 3700, r: 375, h: 175, speed: 0.05, phase: 2.7, ty: 32, tx: 5250, tz: 3640 },
    ];
    const period = 7.5, n = shots.length;
    const tt = time / period;
    const base = Math.floor(tt) % n;
    const i0 = base, i1 = (base + 1) % n;
    const f = tt - Math.floor(tt);
    const blend = smooth((f - 0.82) / 0.18);
    this.menuShot = i0;
    const pose = (i, out) => {
      const s = shots[i];
      const a = s.phase + time * s.speed;
      out.px = s.cx + Math.cos(a) * s.r;
      out.py = s.h + Math.sin(time * 0.12 + i * 1.7) * s.h * 0.07;
      out.pz = s.cz + Math.sin(a) * s.r;
      out.lx = s.tx; out.ly = s.ty; out.lz = s.tz;
      return out;
    };
    const A = pose(i0, this._menuA || (this._menuA = {})), B = pose(i1, this._menuB || (this._menuB = {}));
    let px = lerp(A.px, B.px, blend), py = lerp(A.py, B.py, blend), pz = lerp(A.pz, B.pz, blend);
    let lx = lerp(A.lx, B.lx, blend), ly = lerp(A.ly, B.ly, blend), lz = lerp(A.lz, B.lz, blend);
    // keep the duo to the right of the title panel on wide desktop screens
    const heroWeight = (i0 === 0 ? 1 - blend : 0) + (i1 === 0 ? blend : 0);
    if (heroWeight > 0.001) {
      const wide = this.w > 980 && this.w / this.h > 1.1;
      if (wide) {
        let dx = lx - px, dz = lz - pz;
        const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        const rightX = -dz, rightZ = dx;
        const shift = clamp(this.w * 0.034, 34, 62) * heroWeight;
        lx -= rightX * shift; lz -= rightZ * shift;
      }
      // slow push-in on the hero shot
      px = px + (lx - px) * 0.04 * heroWeight;
      pz = pz + (lz - pz) * 0.04 * heroWeight;
    }
    this.camera.position.set(px, py, pz);
    this.camera.lookAt(lx, ly, lz);
    if (Math.abs(this.camera.fov - 52) > 0.01) { this.camera.fov = 52; this.camera.updateProjectionMatrix(); }
    this.camLook.set(lx, ly, lz);
    this.camPos.set(px, py, pz);
  }

  buildingTopAt(x, z) {
    let top = -1;
    for (const b of this.world.buildings) {
      if (!b._h3d) continue;
      if (x > b.x - 8 && x < b.x + b.w + 8 && z > b.y - 8 && z < b.y + b.h + 8) {
        top = Math.max(top, this.buildingBaseY + b._h3d + 10);
      }
    }
    return top;
  }

  updatePlayCamera(game, dt, time) {
    const cam = this.cam;
    const p = game.player;
    if (!p) return;
    const focus = game.playerPos();
    const inCar = p.mode === 'car' && !!p.car;
    const targetYaw = focus.angle || 0;
    if (!cam.init) { cam.yaw = targetYaw; cam.lift = 0; cam.fov = inCar ? 58 : 54; cam.init = true; }
    const followRate = inCar ? 4.2 : 2.8;
    const kYaw = dt > 0 ? 1 - Math.exp(-followRate * dt) : 1;
    cam.yaw += angDiff(targetYaw, cam.yaw) * kYaw;
    game.camYaw = cam.yaw;

    const fvx = focus.vx || 0, fvy = focus.vy || 0;
    const speed = Math.hypot(fvx, fvy);
    const sp = inCar ? clamp(speed / 388, 0, 1) : 0;
    const fx = Math.cos(cam.yaw), fz = Math.sin(cam.yaw);
    const rx = -fz, rz = fx;
    const dist = inCar ? lerp(238, 300, sp) : 148;
    const height = inCar ? lerp(112, 132, sp) : 84;
    const ahead = inCar ? lerp(52, 104, sp) : 32;

    // spring-loaded boost when the car is actually moving forward
    const vf = fvx * fx + fvy * fz;
    const stretch = clamp(vf / 388, 0, 1) * 26;
    // Pull the camera in before it reaches a building instead of letting it clip inside
    // (lifting it over roofs could park it inside a rooftop crown and blank the view).
    const wantDist = dist + stretch;
    let allowed = wantDist;
    const minDist = inCar ? 104 : 62;
    for (let t = 0.24; t <= 1.0001; t += 0.05) {
      const cx = focus.x - fx * wantDist * t;
      const cz = focus.y - fz * wantDist * t;
      if (collidesSolids(cx, cz, 20, this.world.solids)) { allowed = Math.max(minDist, wantDist * (t - 0.05)); break; }
    }
    if (cam.obstruct === undefined || allowed < cam.obstruct) cam.obstruct = allowed; // snap in so we never clip through a wall
    else cam.obstruct += (allowed - cam.obstruct) * (dt > 0 ? 1 - Math.exp(-5 * dt) : 1);
    const useDist = Math.min(wantDist, cam.obstruct);
    const px = focus.x - fx * useDist;
    const pz = focus.y - fz * useDist;
    const py = height;

    const lookTarget = { x: focus.x + fx * ahead, y: inCar ? 30 : 39, z: focus.y + fz * ahead + (inCar ? 0 : 0) };
    // subtle look toward the objective side when on foot
    if (!inCar) { lookTarget.x += rx * 0; }
    const lookK = dt > 0 ? 1 - Math.exp(-11 * dt) : 1;
    cam.look = cam.look || { x: lookTarget.x, y: lookTarget.y, z: lookTarget.z };
    cam.look.x += (lookTarget.x - cam.look.x) * lookK;
    cam.look.y += (lookTarget.y - cam.look.y) * lookK;
    cam.look.z += (lookTarget.z - cam.look.z) * lookK;

    // camera shake driven by gameplay events (car.camera.shake)
    const sh = game.camera ? game.camera.shake || 0 : 0;
    const sx = (Math.sin(time * 97) * 0.6 + Math.sin(time * 53) * 0.4) * sh * 0.85;
    const sy = (Math.cos(time * 83) * 0.6 + Math.sin(time * 61) * 0.4) * sh * 0.7;
    this.camera.position.set(px + sx, Math.max(3, py + sy), pz);
    this.camera.lookAt(cam.look.x + sx * 0.5, cam.look.y, cam.look.z);

    const targetFov = inCar ? lerp(57, 67, sp) : 54;
    cam.fov += (targetFov - cam.fov) * (dt > 0 ? 1 - Math.exp(-3.2 * dt) : 1);
    if (Math.abs(this.camera.fov - cam.fov) > 0.02) { this.camera.fov = cam.fov; this.camera.updateProjectionMatrix(); }
    this.camPos.copy(this.camera.position);
    this.camLook.set(cam.look.x, cam.look.y, cam.look.z);
  }

  // =====================================================================
  //  FRAME
  // =====================================================================
  render(game, time) {
    this.resize();
    const last = this._lastT;
    const dt = last === undefined ? 0.016 : clamp(time - last, 0.0001, 0.05);
    this._lastT = time;
    this.time = time;

    if (this._state !== game.state) {
      if (this._state === 'menu' && game.state !== 'menu') this.cam.init = false;
      this._state = game.state;
    }

    this.waterMat.uniforms.uTime.value = time;
    if (this.startPad) this.startPad.material.opacity = 0.4 + Math.sin(time * 2.1) * 0.16;

    if (game.state === 'menu') this.updateMenuCamera(game, time);
    else this.updatePlayCamera(game, dt, time);

    this.sky.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.haze.position.set(this.camera.position.x, 40, this.camera.position.z);

    this.syncCars(game, dt);
    this.syncPeople(game, dt, time);
    this.syncPickups(game, time);
    this.syncMarker(game, time);
    this.syncFx(game, dt, time);

    // rooftop antenna beacons pulse
    for (const b of this.world.buildings) {
      if (b._beacon) { const s = 1 + 0.45 * Math.sin(time * 4.5 + (b.x % 17)); b._beacon.scale.setScalar(s); }
    }

    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth, h = window.innerHeight;
    if (this.w === w && this.h === h && this.dpr === dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // Project a world position to CSS pixels (used by the HUD objective pointer / labels)
  projectPoint(x, worldY, height = 20) {
    const v = this._proj || (this._proj = new THREE.Vector3());
    v.set(x, height, worldY).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.w,
      y: (-v.y * 0.5 + 0.5) * this.h,
      inFront: v.z < 1 && v.z > -1,
    };
  }

  drawMinimap(canvas, game) {
    this.legacy.drawMinimap(canvas, game);
  }
}
