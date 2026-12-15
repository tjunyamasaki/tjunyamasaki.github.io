// The 3D stage: a wafer table in a pastel sky, eight jelly mochi, a mallet,
// crumbs and flour. It draws whatever "view" it is handed (see view.mjs) and
// knows nothing about rooms or rules.
//
// Budget: about 30 draw calls and 25k triangles with a full table. One toon
// shader for every lit thing, blob shadows instead of shadow maps, no
// post-processing, pixel ratio capped at 2.

import * as THREE from './three.mjs';
import {
  mochiGeometry, slabGeometry, steamerGeometry, cloudGeometry, malletGeometry, starGeometry, toppingGeometry, pickupGeometry, seedGeometry, podiumGeometry,
} from './geo.mjs';
import { FLAVOURS, FACE, FACE_COLS, FACE_ROWS, buildFaceAtlas } from './faces.mjs';
import {
  BLOB_R, CORE_R, RING_W, RING_SECTORS, RING_OFFSET, TILE_COUNT, TILE_WARN, MAX_BLOBS, EV, BIG_SCALE, HOT_BOOST, MALLET_FLAT,
  arenaRadius, tileIndexAt, stopDistance, launchSpeed,
} from './sim.mjs';

const TAU = Math.PI * 2;
const VFOV = 32;
// The three-quarter camera looks down more steeply on a tall screen so the
// round table fills more of a portrait phone.
let PITCH = (58 * Math.PI) / 180;
let SIN_P = Math.sin(PITCH);
let COS_P = Math.cos(PITCH);
const DROP_HEIGHT = 11;
const DROP_G = 46;
const VISUAL_R = BLOB_R * 1.07;

const VERT = /* glsl */ `
#ifdef USE_FACE
attribute vec3 dir;
varying vec3 vDir;
#endif
varying vec3 vN;
varying vec3 vV;
varying vec3 vC;
varying float vUp;
varying float vDepth;
void main() {
  vec3 c = vec3(1.0);
  #ifdef USE_COLOR
    c *= color;
  #endif
  #ifdef USE_INSTANCING_COLOR
    c *= instanceColor;
  #endif
  vC = c;
  #ifdef USE_INSTANCING
    mat4 mm = modelMatrix * instanceMatrix;
    vec3 nw = normalize(mat3(mm) * normal);
    vN = normalize(mat3(viewMatrix) * nw);
  #else
    mat4 mm = modelMatrix;
    vec3 nw = normalize(mat3(mm) * normal);
    vN = normalize(normalMatrix * normal);
  #endif
  #ifdef USE_FACE
    vDir = dir;
  #endif
  vUp = nw.y;
  vec4 mv = viewMatrix * (mm * vec4(position, 1.0));
  vV = -mv.xyz;
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uRim;
uniform vec3 uFog;
uniform vec3 uTint;
uniform float uTintAmt;
uniform float uFlash;
uniform float uAlpha;
uniform float uDust;
uniform float uFogNear;
uniform float uFogFar;
uniform float uRimAmt;
uniform float uSpec;
#ifdef USE_FACE
uniform sampler2D uFace;
uniform vec2 uFaceOff;
uniform vec3 uFaceR;
uniform vec3 uFaceU;
uniform vec3 uFaceF;
varying vec3 vDir;
#endif
varying vec3 vN;
varying vec3 vV;
varying vec3 vC;
varying float vUp;
varying float vDepth;
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  float ndl = dot(n, uLight);
  float band = smoothstep(-0.06, 0.14, ndl);
  vec3 base = mix(uColor * vC, uTint, uTintAmt);
  base = mix(base, vec3(1.0), uDust * smoothstep(0.45, 1.0, vUp));
  #ifdef USE_FACE
    base *= 0.86 + 0.14 * smoothstep(-0.95, -0.2, vDir.y); // a soft contact shadow where it meets the floor
  #endif
  vec3 col = base * mix(uShade, vec3(1.0), band);
  col *= 0.93 + 0.07 * clamp(ndl, 0.0, 1.0);
  float fres = 1.0 - max(dot(n, v), 0.0);
  col += uRim * (pow(fres, 3.0) * uRimAmt * (0.25 + 0.75 * band) * smoothstep(-0.3, 0.5, vUp));
  col += vec3(smoothstep(0.9, 0.95, dot(n, normalize(uLight + v))) * uSpec);
  #ifdef USE_FACE
    vec3 d = normalize(vDir);
    vec2 fuv = vec2(dot(d, uFaceR), -dot(d, uFaceU)) * 0.64 + 0.5;
    vec2 inside = step(vec2(0.0), fuv) * step(fuv, vec2(1.0));
    vec4 f = texture2D(uFace, (uFaceOff + clamp(fuv, 0.0, 1.0)) * vec2(${(1 / FACE_COLS).toFixed(4)}, ${(1 / FACE_ROWS).toFixed(4)}));
    f *= inside.x * inside.y * step(0.0, dot(d, uFaceF));
    col = col * (1.0 - f.a) + f.rgb;
  #endif
  col = mix(col, vec3(1.0), uFlash);
  col = mix(col, uFog, smoothstep(uFogNear, uFogFar, vDepth));
  gl_FragColor = vec4(col, uAlpha);
}`;

const RING_VERT = /* glsl */ `
varying float vAng;
void main() {
  vAng = position.z; // baked 0..1 around the ring
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x, 0.0, position.y, 1.0);
}`;
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uFill;
uniform float uAlpha;
varying float vAng;
void main() {
  if (vAng > uFill) discard;
  gl_FragColor = vec4(uColor, uAlpha);
}`;

function canvasTexture(w, h, draw, { mip = true, premultiply = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.premultiplyAlpha = premultiply;
  tex.generateMipmaps = mip;
  tex.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

export function createStage(canvas, hooks = {}) {
  const sound = hooks.sound || (() => {});
  THREE.ColorManagement.enabled = false; // colours are authored for the screen; no conversions anywhere
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: (globalThis.devicePixelRatio || 1) < 2, alpha: false, powerPreference: 'high-performance', stencil: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.sortObjects = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(VFOV, 1, 4, 400);
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;

  // ───────────── sky ─────────────
  scene.background = canvasTexture(8, 512, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#a8dcff');
    g.addColorStop(0.42, '#cfe6ff');
    g.addColorStop(0.72, '#f3dff6');
    g.addColorStop(1, '#ffdfd6');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }, { mip: false });
  scene.background.flipY = true;

  const shared = {
    uLight: { value: new THREE.Vector3(0, 1, 0) },
    uRim: { value: new THREE.Color('#fff6e8') },
    uFog: { value: new THREE.Color('#e3e2fb') },
  };
  const faceTex = canvasTexture(1, 1, () => {}, { premultiply: true });
  faceTex.image = buildFaceAtlas(256);
  faceTex.needsUpdate = true;

  function toon({ color = 0xffffff, face = false, vertexColors = false, dust = 0, rim = 0.5, spec = 0, fog = false, shade = '#c7a4d6', transparent = false, side = THREE.FrontSide } = {}) {
    const uniforms = {
      uColor: { value: new THREE.Color(color) },
      uLight: shared.uLight,
      uShade: { value: new THREE.Color(shade) },
      uRim: shared.uRim,
      uFog: shared.uFog,
      uTint: { value: new THREE.Color('#ffffff') },
      uTintAmt: { value: 0 },
      uFlash: { value: 0 },
      uAlpha: { value: 1 },
      uDust: { value: dust },
      uFogNear: { value: fog ? 50 : 1e6 },
      uFogFar: { value: fog ? 130 : 2e6 },
      uRimAmt: { value: rim },
      uSpec: { value: spec },
    };
    if (face) {
      uniforms.uFace = { value: faceTex };
      uniforms.uFaceOff = { value: new THREE.Vector2() };
      uniforms.uFaceR = { value: new THREE.Vector3(1, 0, 0) };
      uniforms.uFaceU = { value: new THREE.Vector3(0, 1, 0) };
      uniforms.uFaceF = { value: new THREE.Vector3(0, 0, 1) };
    }
    return new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, defines: face ? { USE_FACE: '' } : {}, vertexColors, transparent, side });
  }

  // ───────────── clouds and petals ─────────────
  const CLOUDS = 18;
  const cloudMat = toon({ fog: true, rim: 0.12, shade: '#e4daf6' });
  const clouds = new THREE.InstancedMesh(cloudGeometry(), cloudMat, CLOUDS);
  clouds.frustumCulled = false;
  const cloudData = [];
  {
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < CLOUDS; i++) {
      // Spread down the screen: each cloud sits at the depth that puts it at a chosen height in the frame.
      const y = -13 - (i % 6) * 6 - rnd() * 4;
      const screen = -1.25 + 2.5 * ((i * 7) % CLOUDS) / (CLOUDS - 1);
      const reach = (52 - y * 0.6) * 0.29;
      cloudData.push({
        x: (rnd() - 0.5) * 2, y, z: (-y * 0.53 - screen * reach) / 0.85,
        s: 1.5 + rnd() * 1.7 + (i % 6) * 0.25, v: 0.2 + rnd() * 0.3, r: (rnd() - 0.5) * 0.8,
      });
    }
  }
  scene.add(clouds);

  const PETALS = 22;
  const petalGeo = new THREE.CircleGeometry(1, 6);
  petalGeo.scale(0.11, 0.17, 1);
  const petals = new THREE.InstancedMesh(petalGeo, new THREE.MeshBasicMaterial({ color: '#ffc4d6', side: THREE.DoubleSide }), PETALS);
  petals.frustumCulled = false;
  const petalData = [];
  for (let i = 0; i < PETALS; i++) petalData.push({ x: (Math.random() - 0.5) * 26, y: Math.random() * 16 - 4, z: (Math.random() - 0.5) * 22, p: Math.random() * TAU, v: 0.5 + Math.random() * 0.6 });
  scene.add(petals);

  // ───────────── the table ─────────────
  const SIDE = 0xe2ad72;
  const table = new THREE.Group();
  scene.add(table);
  const tileMat = toon({ vertexColors: true, rim: 0.2, shade: '#d7b0c4' });
  const core = new THREE.Mesh(slabGeometry({ ro: CORE_R, full: true, seg: 48, side: SIDE, gap: 0.03 }), tileMat);
  table.add(core);
  const steamer = new THREE.Mesh(steamerGeometry(CORE_R), toon({ vertexColors: true, rim: 0.3, shade: '#cfa3b8' }));
  table.add(steamer);
  const emblem = new THREE.Mesh(
    new THREE.CircleGeometry(CORE_R - 0.16, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false,
      map: canvasTexture(512, 512, (ctx, w) => {
        const c = w / 2;
        ctx.translate(c, c);
        ctx.strokeStyle = 'rgba(232,170,110,0.55)';
        ctx.lineWidth = 5;
        for (let i = 0; i < 24; i++) { // woven lid spokes
          ctx.rotate(TAU / 24);
          ctx.beginPath(); ctx.moveTo(84, 0); ctx.lineTo(238, 0); ctx.stroke();
        }
        ctx.lineWidth = 9;
        ctx.strokeStyle = 'rgba(255,150,175,0.75)';
        ctx.beginPath(); ctx.arc(0, 0, 240, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(232,170,110,0.6)';
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(0, 0, 164, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(255,170,190,0.85)';
        ctx.beginPath(); ctx.arc(0, 0, 78, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fff6e6';
        ctx.beginPath(); // a little mochi mark
        ctx.moveTo(0, -40); ctx.bezierCurveTo(38, -40, 52, -4, 50, 16); ctx.bezierCurveTo(48, 34, 30, 38, 0, 38);
        ctx.bezierCurveTo(-30, 38, -48, 34, -50, 16); ctx.bezierCurveTo(-52, -4, -38, -40, 0, -40);
        ctx.fill();
        ctx.fillStyle = '#e9809c';
        ctx.beginPath(); ctx.arc(-17, 6, 6, 0, TAU); ctx.arc(17, 6, 6, 0, TAU); ctx.fill();
      }),
    }),
  );
  emblem.position.y = 0.012;
  emblem.renderOrder = 1;
  table.add(emblem);

  const TILE_A = new THREE.Color('#fff3d6');
  const TILE_B = new THREE.Color('#ffe3b3');
  const TILE_HOT = new THREE.Color('#ff7f9d');
  const rings = [];
  const tiles = []; // per tile: { ring, sector, mesh, angle, fellAt, state }
  for (let r = 0; r < RING_SECTORS.length; r++) {
    const n = RING_SECTORS[r];
    const span = TAU / n;
    const ri = CORE_R + r * RING_W;
    const mesh = new THREE.InstancedMesh(slabGeometry({ ri, ro: ri + RING_W, span, seg: Math.max(3, Math.round(28 / n) + 2), side: SIDE }), tileMat, n);
    mesh.frustumCulled = false;
    for (let s = 0; s < n; s++) {
      mesh.setColorAt(s, (s + r) % 2 ? TILE_A : TILE_B);
      tiles.push({ ring: r, sector: s, mesh, angle: s * span, mid: (s + 0.5) * span, rMid: ri + RING_W / 2, fellAt: -1, state: 0, seed: Math.random() * 10 });
    }
    rings.push(mesh);
    table.add(mesh);
  }

  // ───────────── shadows and ground decals ─────────────
  const blobShadowTex = canvasTexture(64, 64, (ctx, w) => {
    const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, w);
  }, { mip: false });
  const flatQuad = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  const SHADOWS = MAX_BLOBS + 4;
  const shadows = new THREE.InstancedMesh(flatQuad, new THREE.MeshBasicMaterial({ map: blobShadowTex, color: '#7a4a78', transparent: true, opacity: 0.3, depthWrite: false }), SHADOWS);
  shadows.frustumCulled = false;
  shadows.renderOrder = 2;
  scene.add(shadows);

  const targetMat = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, opacity: 0,
    map: canvasTexture(256, 256, (ctx, w) => {
      const c = w / 2;
      ctx.fillStyle = 'rgba(255,90,130,0.35)';
      ctx.beginPath(); ctx.arc(c, c, 100, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ff4f7f';
      ctx.lineWidth = 12;
      ctx.setLineDash([26, 16]);
      ctx.beginPath(); ctx.arc(c, c, 112, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff4f7f';
      ctx.beginPath(); ctx.roundRect(c - 9, c - 52, 18, 62, 9); ctx.fill();
      ctx.beginPath(); ctx.arc(c, c + 36, 11, 0, TAU); ctx.fill();
    }),
  });
  const target = new THREE.Mesh(flatQuad, targetMat);
  target.renderOrder = 3;
  target.visible = false;
  scene.add(target);

  // ───────────── the cast ─────────────
  const mochiGeo = mochiGeometry();
  const hatGeos = FLAVOURS.map((f) => toppingGeometry(f.topping));
  const hatMat = toon({ vertexColors: true, rim: 0.35 });
  const haloGeo = new THREE.TorusGeometry(0.42, 0.07, 8, 24).rotateX(Math.PI / 2);
  const haloMat = new THREE.MeshBasicMaterial({ color: '#ffe680' });
  const ringGeo = (() => {
    // A flat ring with the angle baked into z so the shader can fill it like a gauge.
    const seg = 56;
    const pos = [];
    const idx = [];
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const a = -u * TAU - Math.PI / 2;
      pos.push(Math.cos(a) * 0.84, Math.sin(a) * 0.84, u, Math.cos(a), Math.sin(a), u);
      if (i < seg) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  })();

  const blobs = [];
  for (let i = 0; i < MAX_BLOBS; i++) {
    const root = new THREE.Group();
    const squash = new THREE.Group();
    const unrot = new THREE.Group();
    const body = new THREE.Mesh(mochiGeo, toon({ face: true, dust: 0.3, rim: 0.34, spec: 0.07 }));
    const hat = new THREE.Mesh(hatGeos[0], hatMat);
    hat.position.y = 1.4;
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.y = 1.95;
    halo.visible = false;
    unrot.add(body, hat, halo);
    squash.add(unrot);
    root.add(squash);
    root.visible = false;
    scene.add(root);
    const ring = new THREE.Mesh(ringGeo, new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color('#ffffff') }, uFill: { value: 1 }, uAlpha: { value: 0.6 } },
      vertexShader: RING_VERT, fragmentShader: RING_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    ring.renderOrder = 4;
    ring.visible = false;
    ring.frustumCulled = false;
    scene.add(ring);
    blobs.push({
      root, squash, unrot, body, hat, halo, ring, u: body.material.uniforms,
      present: false, f: -1, colour: new THREE.Color(), landed: true, dropAt: 0,
      a: 0, av: 0, hop: 0, hopV: 0, axis: 0, stretch: 1, size: VISUAL_R, sizeV: 0, yaw: 0,
      hitUntil: 0, dizzyUntil: 0, smugUntil: 0, blinkAt: 2 + Math.random() * 3, flash: 0, idleAt: 1 + Math.random() * 3,
      predicted: -9, ghost: 0, wasFalling: false, tumble: 0, face: FACE.IDLE, flat: 0, seedPop: 0,
    });
  }

  const youMark = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.4, 14).rotateX(Math.PI), toon({ color: '#ffffff', rim: 0.2, shade: '#ffb3c8' }));
  youMark.visible = false;
  scene.add(youMark);

  // Aim preview: a dotted slide path and an arrowhead, on the floor.
  const DOTS = 7;
  const dotMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.92, depthWrite: false });
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), dotMat, DOTS);
  dots.frustumCulled = false;
  dots.renderOrder = 5;
  dots.visible = false;
  dots.setColorAt(0, new THREE.Color('#fff'));
  scene.add(dots);
  const headShape = new THREE.BufferGeometry();
  headShape.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.62, -0.46, 0, -0.3, 0, 0, -0.12, 0, 0, 0.62, 0, 0, -0.12, 0.46, 0, -0.3], 3));
  const arrowHead = new THREE.Mesh(headShape, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
  arrowHead.renderOrder = 5;
  arrowHead.visible = false;
  scene.add(arrowHead);

  // ───────────── props ─────────────
  const propMat = toon({ vertexColors: true, rim: 0.35, shade: '#d2a6bd' });
  const mallet = new THREE.Mesh(malletGeometry(MALLET_FLAT * 0.92), propMat);
  mallet.visible = false;
  scene.add(mallet);
  const pickupMeshes = [0, 1].map((type) => [0, 1].map(() => {
    const m = new THREE.Mesh(pickupGeometry(type), propMat);
    m.visible = false;
    scene.add(m);
    return m;
  }));
  const pickupSeen = new Map(); // id -> first seen time, for the pop-in
  const SEEDS = 10;
  const seedMesh = new THREE.InstancedMesh(seedGeometry(), toon({ color: '#4a4356', rim: 0.3 }), SEEDS);
  seedMesh.frustumCulled = false;
  seedMesh.count = 0;
  scene.add(seedMesh);
  const seeds = [];

  const podiumMat = propMat;
  const podiumGeo = podiumGeometry();
  const podium = new THREE.Group();
  for (const [x, z, r, h] of [[0, -0.25, 1.12, 1.75], [-2.3, 0.15, 1.0, 1.15], [2.3, 0.15, 1.0, 0.75]]) {
    const m = new THREE.Mesh(podiumGeo, podiumMat);
    m.position.set(x, 0, z);
    m.scale.set(r, h, r);
    podium.add(m);
  }
  podium.visible = false;
  scene.add(podium);

  // ───────────── particles ─────────────
  const PUFFS = 140;
  const puffMesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), toon({ rim: 0.15, shade: '#dcc6e6' }), PUFFS);
  puffMesh.frustumCulled = false;
  puffMesh.count = 0;
  puffMesh.setColorAt(0, new THREE.Color('#fff'));
  scene.add(puffMesh);
  const puffs = [];
  const STARS = 90;
  const starMesh = new THREE.InstancedMesh(starGeometry(), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), STARS);
  starMesh.frustumCulled = false;
  starMesh.count = 0;
  starMesh.setColorAt(0, new THREE.Color('#fff'));
  scene.add(starMesh);
  const stars = [];
  const WHITE = new THREE.Color('#ffffff');
  const FLOUR = new THREE.Color('#fffaf0');
  const CRUMB = new THREE.Color('#f6cf96');
  const STAR_COLOURS = ['#ffe066', '#ff9ab8', '#8fe0ff', '#b8f08a', '#d7b8ff', '#ffffff'].map((c) => new THREE.Color(c));

  function puff(x, y, z, count, speed, colour = FLOUR, size = 0.22, up = 1.5, streak = 0, angle = 0) {
    for (let k = 0; k < count && puffs.length < PUFFS; k++) {
      const a = streak ? angle : Math.random() * TAU;
      const s = speed * (0.4 + Math.random() * 0.8);
      const life = streak ? 0.5 + Math.random() * 0.3 : 0.35 + Math.random() * 0.35;
      puffs.push({
        x: x + (Math.random() - 0.5) * 0.3, y: y + Math.random() * 0.2, z: z + (Math.random() - 0.5) * 0.3,
        vx: Math.cos(a) * s, vy: streak ? 0 : up * (0.3 + Math.random()), vz: Math.sin(a) * s,
        life, max: life, size: size * (0.6 + Math.random() * 0.8), colour, streak, angle: a,
      });
    }
  }
  function burst(x, y, z, count, speed, up = 5) {
    for (let k = 0; k < count && stars.length < STARS; k++) {
      const a = Math.random() * TAU;
      const s = speed * (0.4 + Math.random() * 0.8);
      const life = 0.7 + Math.random() * 0.6;
      stars.push({
        x, y, z, vx: Math.cos(a) * s, vy: up * (0.5 + Math.random() * 0.8), vz: Math.sin(a) * s,
        life, max: life, size: 0.14 + Math.random() * 0.16, spin: Math.random() * TAU, sv: (Math.random() - 0.5) * 12,
        colour: STAR_COLOURS[Math.floor(Math.random() * STAR_COLOURS.length)], g: 12,
      });
    }
  }
  function confetti(x, y, z, spread) {
    if (stars.length >= STARS) return;
    const life = 2.4 + Math.random();
    stars.push({
      x: x + (Math.random() - 0.5) * spread, y, z: z + (Math.random() - 0.5) * spread * 0.6,
      vx: (Math.random() - 0.5) * 0.8, vy: -1.6 - Math.random(), vz: (Math.random() - 0.5) * 0.8,
      life, max: life, size: 0.12 + Math.random() * 0.12, spin: Math.random() * TAU, sv: (Math.random() - 0.5) * 9,
      colour: STAR_COLOURS[Math.floor(Math.random() * STAR_COLOURS.length)], g: 0,
    });
  }

  // ───────────── camera ─────────────
  let width = 1;
  let height = 1;
  const frame = { x: 0, y: 0, w: 1, h: 1, radius: 5, top: 1.2, bottom: 0.9 };
  const cam = { dist: 40, cx: 0.5, cy: 0.5, ready: false };
  let shake = 0;
  let cloudSpan = 16;
  const raycaster = new THREE.Raycaster();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector2();

  function resize(w, h) {
    width = Math.max(1, Math.round(w));
    height = Math.max(1, Math.round(h));
    renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const tall = Math.min(1, Math.max(0, (1.25 - width / height) / 0.65));
    PITCH = ((50 + 13 * tall) * Math.PI) / 180;
    SIN_P = Math.sin(PITCH);
    COS_P = Math.cos(PITCH);
    cloudSpan = 9 + 15 * camera.aspect;
    cam.ready = false;
  }

  /** Where on the canvas (CSS px) the table should sit, and how much of it must fit. */
  function setFrame(rect, radius, { top = 1.2, bottom = 0.9, snap = false } = {}) {
    frame.x = rect.x; frame.y = rect.y; frame.w = Math.max(40, rect.w); frame.h = Math.max(40, rect.h);
    frame.radius = radius; frame.top = top; frame.bottom = bottom;
    if (snap) cam.ready = false;
  }

  function updateCamera(dt, radius) {
    const tanV = Math.tan((VFOV * Math.PI) / 360);
    // Vertical span on screen, in world units at the table's depth.
    const up = radius * SIN_P + frame.top;
    const down = radius * SIN_P + frame.bottom;
    const needW = ((radius + 0.42) * height) / (frame.w * tanV);
    const needH = (((up + down) / 2) * height) / (frame.h * tanV);
    const dist = Math.max(needW, needH) + radius * COS_P * 0.12;
    const pxPerUnit = height / (2 * dist * tanV);
    const cx = frame.x + frame.w / 2;
    const cy = frame.y + frame.h / 2 + ((up - down) / 2) * pxPerUnit;
    if (!cam.ready) { cam.dist = dist; cam.cx = cx; cam.cy = cy; cam.ready = true; } else {
      const k = 1 - Math.exp(-dt * 3.2);
      cam.dist += (dist - cam.dist) * k;
      cam.cx += (cx - cam.cx) * k;
      cam.cy += (cy - cam.cy) * k;
    }
    camera.position.set(0, SIN_P * cam.dist, COS_P * cam.dist);
    camera.lookAt(0, 0, 0);
    let ox = width / 2 - cam.cx;
    let oy = height / 2 - cam.cy;
    if (shake > 0.01 && !reducedMotion) {
      ox += (Math.random() - 0.5) * shake * 14;
      oy += (Math.random() - 0.5) * shake * 14;
    }
    camera.setViewOffset(width, height, ox, oy, width, height);
    camera.updateMatrixWorld();
    tmpV.set(-0.42, 0.78, 0.46).normalize().transformDirection(camera.matrixWorldInverse);
    shared.uLight.value.copy(tmpV);
    cloudMat.uniforms.uFogNear.value = cam.dist + 6;
    cloudMat.uniforms.uFogFar.value = cam.dist + 95;
  }

  function groundPoint(x, y) {
    tmpV2.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
    raycaster.setFromCamera(tmpV2, camera);
    const hit = raycaster.ray.intersectPlane(ground, tmpV);
    return hit ? { x: hit.x, z: hit.z } : null;
  }
  /** Screen drag (px, y down) to the launch direction on the table: opposite the drag, as seen on screen. */
  const aimAngle = (dx, dy) => Math.atan2(-dy / SIN_P, -dx);

  // ───────────── arena state ─────────────
  let arena = { rings: 3, fallAt: null };
  const noFall = new Array(TILE_COUNT).fill(1e9);
  let liveRadius = arenaRadius(3);
  let lastRound = -1;
  let slamAt = -9;
  let slamX = 0;
  let slamZ = 0;
  let confettiAt = 0;
  let windPuffAt = 0;

  function setArena(rings, fallAt = null) {
    arena = { rings, fallAt };
    for (const t of tiles) { t.fellAt = -1; t.state = 0; }
    liveRadius = arenaRadius(rings);
  }
  function setCast(flavours) {
    for (let i = 0; i < MAX_BLOBS; i++) {
      const b = blobs[i];
      const f = flavours[i];
      if (f === undefined || f === b.f) continue;
      b.f = f;
      b.colour.set(FLAVOURS[f].base);
      b.u.uColor.value.copy(b.colour);
      b.u.uShade.value.set(FLAVOURS[f].dark).lerp(WHITE, 0.42);
      b.hat.geometry = hatGeos[f];
    }
  }
  /** Forget everyone so the next frame's blobs drop in fresh. */
  function resetCast() {
    for (const b of blobs) { b.present = false; b.root.visible = false; b.ring.visible = false; }
    seeds.length = 0; puffs.length = 0; stars.length = 0;
    pickupSeen.clear();
    slamAt = -9;
  }

  const ghostSpot = (i, count, out) => {
    const r = arenaRadius(arena.rings);
    out.x = (i - (count - 1) / 2) * Math.min(1.45, (r * 1.7) / Math.max(1, count - 1));
    out.z = -(r + 1.25) + Math.abs(out.x) * 0.12;
    out.y = 0.9;
    return out;
  };
  const spot = { x: 0, y: 0, z: 0 };
  let nowS = 0;

  function supportedAt(x, z, time, ahead) {
    const idx = tileIndexAt(x, z, arena.rings);
    if (idx === -1) return true;
    if (idx === -2) return false;
    return time + ahead < (arena.fallAt || noFall)[idx];
  }

  // ───────────── events from the sim ─────────────
  function event(type, a, b, c, d, e) {
    switch (type) {
      case EV.HIT: {
        const strength = c;
        puff(a, 0.55, b, Math.min(10, 2 + Math.round(strength * 0.6)), 1.5 + strength * 0.22, FLOUR, 0.2);
        if (strength > 6.5) burst(a, 0.8, b, Math.min(6, Math.round(strength / 3)), 3, 4);
        for (const i of [d, e]) {
          const v = blobs[i];
          if (!v) continue;
          v.av -= Math.min(11, 2 + strength * 0.7);
          v.flash = Math.min(0.75, strength * 0.07);
          v.hitUntil = nowS + 0.25 + strength * 0.02;
          if (strength > 7) v.dizzyUntil = nowS + 0.9;
        }
        if (strength > 8) shake = Math.max(shake, Math.min(0.6, strength * 0.04));
        sound('hit', strength);
        break;
      }
      case EV.LAUNCH: {
        const v = blobs[a];
        if (!v) break;
        if (nowS - v.predicted > 0.6) { v.hopV = 2.4 + 2.6 * b; v.av += 3 + 3 * b; sound('launch', b, a); }
        v.predicted = -9;
        const rx = v.root.position.x;
        const rz = v.root.position.z;
        puff(rx, 0.15, rz, 3 + Math.round(b * 4), 1.6, FLOUR, 0.17, 0.8);
        if (c) burst(rx, 0.6, rz, 5, 3, 3);
        break;
      }
      case EV.KO: {
        burst(c, 0.4, d, 10, 4.5, 6);
        puff(c, 0.2, d, 8, 2.6, FLOUR, 0.26);
        const by = blobs[b];
        if (by) by.smugUntil = nowS + 1.8;
        shake = Math.max(shake, 0.35);
        sound('ko', a, b);
        break;
      }
      case EV.SLAM:
        slamAt = nowS; slamX = a; slamZ = b;
        for (let k = 0; k < 16; k++) {
          const ang = (k / 16) * TAU;
          puff(a + Math.cos(ang) * 1.1, 0.15, b + Math.sin(ang) * 1.1, 1, 0.01, FLOUR, 0.34, 0.6);
          const p = puffs[puffs.length - 1];
          if (p) { p.vx = Math.cos(ang) * 6; p.vz = Math.sin(ang) * 6; }
        }
        burst(a, 0.5, b, 8, 5, 7);
        for (const v of blobs) if (v.present && Math.hypot(v.root.position.x - a, v.root.position.z - b) < 5) v.av += 5;
        shake = 1;
        sound('slam');
        break;
      case EV.WARN:
        sound('warn');
        break;
      case EV.SEED: {
        ghostSpot(a, activeCount, spot);
        if (seeds.length < SEEDS) seeds.push({ x0: spot.x, y0: spot.y + 0.4, z0: spot.z, x1: b, z1: c, t0: nowS, dur: Math.max(0.2, d / 60) });
        const v = blobs[a];
        if (v) v.seedPop = 1;
        sound('seed');
        break;
      }
      case EV.SEEDHIT:
        puff(a, 0.1, b, 4, 1.6, FLOUR, 0.13, 1);
        sound('tok');
        break;
      case EV.PICKUP: {
        burst(c, 0.7, d, 9, 3.5, 5);
        const v = blobs[a];
        if (v) v.av += 7;
        sound('pickup', b);
        break;
      }
      default:
    }
  }
  /** The local player let go: play the pop now, before the host confirms. */
  function predictLaunch(i, power) {
    const v = blobs[i];
    if (!v) return;
    v.predicted = nowS;
    v.hopV = 2.4 + 2.6 * power;
    v.av += 3 + 3 * power;
  }
  function poke(i) {
    const v = blobs[i];
    if (v && v.hop <= 0.001) { v.hopV = 4.2; v.av += 3; }
  }

  // ───────────── per-frame ─────────────
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const e4 = new THREE.Euler();
  const p4 = new THREE.Vector3();
  const s4 = new THREE.Vector3();
  const col = new THREE.Color();
  const POWER_LO = new THREE.Color('#7fe3c0');
  const POWER_MID = new THREE.Color('#ffd95e');
  const POWER_HI = new THREE.Color('#ff5f8f');
  const DANGER = new THREE.Color('#ff3b5c');
  const HOT = new THREE.Color('#ff8a5c');
  let activeCount = 0;
  let shadowCount = 0;
  const addShadow = (x, y, z, r) => {
    if (shadowCount >= SHADOWS) return;
    p4.set(x, y, z); s4.set(r, 1, r);
    m4.compose(p4, q4.identity(), s4);
    shadows.setMatrixAt(shadowCount++, m4);
  };
  const powerColour = (p, out) => (p < 0.5 ? out.copy(POWER_LO).lerp(POWER_MID, p * 2) : out.copy(POWER_MID).lerp(POWER_HI, (p - 0.5) * 2));

  function updateTiles(time, dt) {
    const fallAt = arena.fallAt || noFall;
    let outer = CORE_R;
    let warned = false;
    for (let k = 0; k < tiles.length; k++) {
      const t = tiles[k];
      const when = t.ring < arena.rings ? fallAt[k] : -1;
      let y = 0;
      let scale = 1;
      let rx = 0;
      let rz = 0;
      let heat = 0;
      if (when < 0) scale = 0;
      else if (time >= when) {
        if (t.fellAt < 0) {
          const late = Math.min(4, time - when);
          t.fellAt = nowS - late;
          if (late < 0.2) {
            const x = Math.cos(t.mid) * t.rMid;
            const z = Math.sin(t.mid) * t.rMid;
            puff(x, 0, z, 6, 2.2, CRUMB, 0.2, 1.2);
            sound('crumble');
          }
        }
        const f = nowS - t.fellAt;
        y = -0.5 * 20 * f * f;
        rx = f * (1.2 + (t.seed % 1)) * 1.4;
        rz = f * ((t.seed % 2) - 1) * 1.6;
        if (f > 2.2) scale = 0;
        heat = 0.5;
      } else {
        outer = Math.max(outer, CORE_R + (t.ring + 1) * RING_W);
        const left = when - time;
        if (left < TILE_WARN) {
          const u = 1 - left / TILE_WARN;
          const wob = Math.sin(nowS * (22 + u * 26) + t.seed) * (0.012 + 0.03 * u);
          rx = wob; rz = Math.cos(nowS * 31 + t.seed) * (0.01 + 0.025 * u);
          y = -0.02 - 0.06 * u + Math.abs(wob) * 0.4;
          heat = 0.25 + 0.75 * u * (0.6 + 0.4 * Math.sin(nowS * (10 + u * 18)));
          if (t.state === 0) { t.state = 1; warned = true; }
        }
      }
      // Rotate about the tile's own middle so it tumbles instead of orbiting the table.
      const mx = Math.cos(t.mid) * t.rMid;
      const mz = Math.sin(t.mid) * t.rMid;
      e4.set(rx, -t.angle, rz, 'YXZ');
      q4.setFromEuler(e4);
      if (rx !== 0 || rz !== 0) {
        // offset so the pivot is the tile centre
        p4.set(mx, 0, mz);
        tmpV.set(Math.cos(t.mid - t.angle) * t.rMid, 0, Math.sin(t.mid - t.angle) * t.rMid).applyQuaternion(q4);
        p4.sub(tmpV);
        p4.y += y;
      } else p4.set(0, y, 0);
      s4.set(scale, scale, scale);
      m4.compose(p4, q4, s4);
      t.mesh.setMatrixAt(t.sector, m4);
      col.copy((t.sector + t.ring) % 2 ? TILE_A : TILE_B);
      if (heat > 0) col.lerp(TILE_HOT, heat);
      t.mesh.setColorAt(t.sector, col);
    }
    for (const mesh of rings) { mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true; }
    if (warned) sound('creak');
    liveRadius += (outer - liveRadius) * (1 - Math.exp(-dt * 1.6));
  }

  function updateBlob(i, v, view, extras, dt) {
    const b = blobs[i];
    if (i >= view.count) { b.root.visible = false; b.ring.visible = false; b.present = false; return; }
    if (!b.present) {
      b.present = true;
      b.landed = !extras.drop;
      b.dropAt = nowS + (extras.stagger ? i * 0.1 : 0);
      b.a = 0; b.av = 0; b.hop = 0; b.hopV = 0; b.ghost = 0; b.wasFalling = false; b.tumble = 0; b.flat = 0;
      b.hitUntil = 0; b.dizzyUntil = 0; b.smugUntil = 0; b.flash = 0; b.size = VISUAL_R; b.sizeV = 0; b.stretch = 1;
    }
    const mood = extras.moods ? extras.moods[i] : 0;
    const isSelf = i === extras.self;
    const ghost = !v.alive && !v.falling && !extras.idle;
    let x = v.x;
    let z = v.z;
    let y = v.falling ? v.y : (extras.idle ? v.y : 0);
    let visible = true;
    const baseY = y;

    // Dropping in from the sky.
    if (!b.landed) {
      const t = nowS - b.dropAt;
      if (t < 0) visible = false;
      else {
        const h = DROP_HEIGHT - 0.5 * DROP_G * t * t;
        if (h <= 0) {
          b.landed = true;
          b.av -= 10;
          puff(x, baseY + 0.1, z, 6, 2, FLOUR, 0.2, 0.8);
          sound('land', i);
        } else y += h;
      }
    }

    // Jelly spring and the little launch hop.
    const targetA = 0;
    b.av += (-(b.a - targetA) * 260 - b.av * 11) * dt;
    b.a += b.av * dt;
    if (b.a < -0.5) { b.a = -0.5; b.av = 0; } else if (b.a > 0.6) { b.a = 0.6; b.av = 0; }
    if (b.hop > 0 || b.hopV > 0) {
      b.hopV -= 24 * dt;
      b.hop += b.hopV * dt;
      if (b.hop <= 0) { b.hop = 0; b.hopV = 0; b.av -= 5; if (!ghost) puff(x, baseY + 0.08, z, 2, 1.2, FLOUR, 0.13, 0.5); }
    }
    b.flat += ((v.stun ? 1 : 0) - b.flat) * (1 - Math.exp(-dt * 18));
    const wantSize = VISUAL_R * (v.big ? BIG_SCALE : 1);
    b.sizeV += ((wantSize - b.size) * 160 - b.sizeV * 13) * dt;
    b.size += b.sizeV * dt;

    // Idle life in menus and on the podium.
    if (extras.idle && b.landed && nowS > b.idleAt) {
      b.idleAt = nowS + (mood === 1 ? 0.55 + Math.random() * 0.25 : 2.5 + Math.random() * 4);
      b.hopV = mood === 1 ? 4.4 : 3;
      b.av += 2;
    } else if (!extras.idle && mood === 1 && b.hop <= 0 && v.alive) {
      b.hopV = 4.6; b.av += 2; // round winner celebrates
    }

    const speed = Math.hypot(v.vx, v.vz);
    const aiming = isSelf && extras.aim?.on ? extras.aim.p : (!isSelf && v.alive ? v.aimP : 0);
    const aimA = isSelf && extras.aim?.on ? extras.aim.a : v.aimA;

    // Deformation axis: aim while charging, velocity while sliding.
    let stretch = 1;
    let sy = 1 + b.a;
    if (aiming > 0.02 && v.alive) {
      b.axis = Math.atan2(Math.cos(aimA), Math.sin(aimA));
      stretch = 1 - 0.26 * aiming;
      sy *= 1 + 0.1 * aiming + Math.sin(nowS * 46) * 0.012 * aiming;
      // lean back, away from where it will go
      x -= Math.cos(aimA) * 0.22 * aiming;
      z -= Math.sin(aimA) * 0.22 * aiming;
    } else if (speed > 0.6 && !ghost) {
      b.axis = Math.atan2(v.vx, v.vz);
      const s = Math.min(0.34, speed * 0.024);
      stretch = 1 + s;
      sy *= 1 - s * 0.35;
    }
    b.stretch += (stretch - b.stretch) * (1 - Math.exp(-dt * 20));
    sy *= 1 - 0.62 * b.flat;
    sy = Math.max(0.25, sy);
    const sxz = 1 / Math.sqrt(sy);
    const along = sxz * Math.sqrt(b.stretch);
    const perp = sxz / Math.sqrt(b.stretch);

    // Ghosts: knocked-out mochi float in the stands behind the table.
    let scale = b.size;
    let alpha = 1;
    if (ghost) {
      b.ghost = Math.min(1, b.ghost + dt * 2.5);
      ghostSpot(i, view.count, spot);
      x = spot.x; z = spot.z;
      y = spot.y + Math.sin(nowS * 2 + i * 1.7) * 0.16 + b.seedPop * 0.35;
      b.seedPop = Math.max(0, b.seedPop - dt * 4);
      const pop = b.ghost < 1 ? 1 - (1 - b.ghost) ** 3 : 1;
      scale = VISUAL_R * 0.62 * pop;
      alpha = 0.78;
      b.tumble = 0;
    } else b.ghost = 0;

    if (v.falling) {
      b.tumble += dt * 7;
      if (!b.wasFalling) { b.wasFalling = true; b.av += 4; }
      if (v.y < -15.5) visible = false;
    } else if (!ghost) { b.tumble = 0; b.wasFalling = false; }
    if (v.gone && !ghost) visible = false;

    b.root.visible = visible;
    b.root.position.set(x, y + b.hop, z);
    b.root.scale.setScalar(scale);
    b.squash.rotation.y = b.axis;
    b.squash.scale.set(perp, sy, along);
    b.unrot.rotation.set(v.falling ? b.tumble * 0.7 : 0, -b.axis, v.falling ? b.tumble : 0);
    b.hat.visible = !ghost && b.flat < 0.5;
    b.halo.visible = ghost;
    b.body.material.transparent = alpha < 1;
    b.u.uAlpha.value = alpha;
    b.flash = Math.max(0, b.flash - dt * 4.5);
    b.u.uFlash.value = b.flash;
    if (v.hot && !ghost) {
      b.u.uTint.value.copy(HOT);
      b.u.uTintAmt.value = 0.35 + 0.2 * Math.sin(nowS * 14);
      if (Math.random() < dt * 9) puff(x, 1.1 * scale, z, 1, 0.3, WHITE, 0.1, 2.2);
    } else b.u.uTintAmt.value = 0;

    // Face: where it looks and how it feels.
    let heading = 0;
    if (aiming > 0.02) heading = Math.atan2(Math.cos(aimA), Math.sin(aimA));
    else if (speed > 1.2) heading = Math.atan2(v.vx, v.vz);
    else if (ghost) heading = Math.atan2(-x, -z) * 0.5;
    const mag = Math.abs(heading) <= Math.PI / 2 ? Math.abs(heading) : Math.PI - Math.abs(heading);
    const wantYaw = Math.sign(heading) * Math.min(0.85, mag);
    b.yaw += (wantYaw - b.yaw) * (1 - Math.exp(-dt * 10));
    const el = 0.5;
    b.u.uFaceF.value.set(Math.sin(b.yaw) * Math.cos(el), Math.sin(el), Math.cos(b.yaw) * Math.cos(el));
    b.u.uFaceR.value.set(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
    b.u.uFaceU.value.crossVectors(b.u.uFaceF.value, b.u.uFaceR.value);

    let face = FACE.IDLE;
    if (nowS > b.blinkAt) { if (nowS > b.blinkAt + 0.13) b.blinkAt = nowS + 1.5 + Math.random() * 3.5; face = FACE.BLINK; }
    if (v.falling) face = FACE.SCREAM;
    else if (ghost) face = b.seedPop > 0.05 ? FACE.CHEER : (face === FACE.BLINK ? FACE.BLINK : FACE.POUT);
    else if (mood === 1) face = FACE.CHEER;
    else if (mood === 2) face = FACE.SMUG;
    else if (mood === 3) face = FACE.DIZZY;
    else if (b.flat > 0.3) face = FACE.FLAT;
    else if (nowS < b.hitUntil) face = FACE.OUCH;
    else if (nowS < b.dizzyUntil) face = FACE.DIZZY;
    else if (nowS < b.smugUntil) face = FACE.SMUG;
    else if (aiming > 0.02) face = FACE.STRAIN;
    else if (v.dash) face = FACE.SHOUT;
    else if (!extras.idle && v.alive) {
      const r = Math.hypot(v.x, v.z);
      if ((r > 0.4 && !supportedAt(v.x + (v.x / r) * 1.15, v.z + (v.z / r) * 1.15, view.time, 0.2)) || !supportedAt(v.x, v.z, view.time, 1.3)) face = FACE.PANIC;
    }
    if (!b.landed && visible) face = FACE.PANIC;
    b.face = face;
    b.u.uFaceOff.value.set(face % FACE_COLS, Math.floor(face / FACE_COLS));

    // Shadow on whatever it stands on.
    if (visible && !v.falling && !ghost) {
      const lift = y + b.hop - baseY;
      const k = 1 / (1 + lift * 0.22);
      addShadow(v.x, baseY + 0.025, v.z, scale * 1.12 * sxz * k);
    }

    // The ring on the floor: your cooldown and charge gauge; for rivals it only shows while they wind up.
    const ring = b.ring;
    const showRing = visible && v.alive && b.landed && !extras.idle && (isSelf || aiming > 0.05);
    ring.visible = showRing;
    if (showRing) {
      const ru = ring.material.uniforms;
      let fill = 1;
      let a = 0.55;
      let size = 1.42;
      if (aiming > 0.02) {
        fill = isSelf ? Math.max(0.04, aiming) : 1;
        if (isSelf) powerColour(aiming, ru.uColor.value); else ru.uColor.value.copy(b.colour).lerp(WHITE, 0.25);
        a = isSelf ? 0.95 : 0.5 + 0.3 * aiming;
        size = isSelf ? 1.5 + 0.12 * aiming : 1.25 + 0.2 * aiming;
      } else if (v.cd > 0.01) { fill = 1 - v.cd; ru.uColor.value.set('#ffffff'); a = 0.4; } else ru.uColor.value.set('#ffffff');
      ru.uFill.value = fill;
      ru.uAlpha.value = a;
      ring.position.set(v.x, 0.03, v.z);
      ring.scale.setScalar(scale * size);
    }
    return visible && v.alive;
  }

  function updateAim(view, extras) {
    const aim = extras.aim;
    const me = extras.self >= 0 && extras.self < view.count ? view.blobs[extras.self] : null;
    const show = Boolean(aim?.on && me?.alive && aim.p > 0.02);
    dots.visible = show;
    arrowHead.visible = show;
    if (!show) return;
    const dx = Math.cos(aim.a);
    const dz = Math.sin(aim.a);
    const reach = stopDistance(launchSpeed(aim.p) * (me.hot ? HOT_BOOST : 1));
    const start = BLOB_R + 0.25;
    const len = Math.max(start + 0.3, reach + BLOB_R * 0.2);
    const endX = me.x + dx * len;
    const endZ = me.z + dz * len;
    const danger = !supportedAt(me.x + dx * reach, me.z + dz * reach, view.time, 0.4);
    powerColour(aim.p, col);
    if (danger) col.lerp(DANGER, 0.65 + 0.35 * Math.sin(nowS * 16));
    const notReady = me.cd > 0.3;
    dotMat.opacity = notReady ? 0.4 : 0.92;
    arrowHead.material.opacity = notReady ? 0.4 : 0.95;
    for (let k = 0; k < DOTS; k++) {
      const u = (k + ((nowS * 1.4) % 1)) / DOTS;
      const d = start + (len - start - 0.5) * u;
      const size = 0.17 - 0.07 * u;
      p4.set(me.x + dx * d, 0.035, me.z + dz * d);
      s4.set(size, 1, size);
      m4.compose(p4, q4.identity(), s4);
      dots.setMatrixAt(k, m4);
      dots.setColorAt(k, col);
    }
    dots.instanceMatrix.needsUpdate = true;
    dots.instanceColor.needsUpdate = true;
    arrowHead.material.color.copy(col);
    arrowHead.position.set(endX, 0.04, endZ);
    arrowHead.rotation.y = Math.atan2(dx, dz);
    arrowHead.scale.setScalar(0.62 + 0.3 * aim.p);
  }

  function updateMallet(view) {
    const m = view.mallet;
    const sinceSlam = nowS - slamAt;
    let show = false;
    targetMat.opacity = 0;
    if (sinceSlam < 1.0) {
      // Impact, a beat of rest, then it lifts away.
      show = true;
      const lift = sinceSlam < 0.22 ? 0 : ((sinceSlam - 0.22) / 0.78) ** 2 * 16;
      mallet.position.set(slamX, lift, slamZ);
      const sq = sinceSlam < 0.22 ? 1 - 0.12 * Math.sin((sinceSlam / 0.22) * Math.PI) : 1;
      mallet.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      addShadow(slamX, 0.03, slamZ, MALLET_FLAT * (1.1 - lift * 0.04));
    } else if (m.on && view.time >= m.t0 && view.time < m.t1 + 0.05) {
      show = true;
      const left = m.t1 - view.time;
      const total = m.t1 - m.t0;
      const u = 1 - left / total;
      const hover = 7.5 + Math.sin(nowS * 5) * 0.2 - u * 1.2;
      const y = left < 0.14 ? hover * (left / 0.14) ** 2 : hover + Math.max(0, 0.3 - (view.time - m.t0)) * 30;
      mallet.position.set(m.x, y, m.z);
      mallet.scale.set(1, 1, 1);
      addShadow(m.x, 0.03, m.z, MALLET_FLAT * (0.5 + 0.6 * u));
      target.visible = true;
      target.position.set(m.x, 0.02, m.z);
      const pulse = 1 + 0.06 * Math.sin(nowS * (8 + u * 14));
      target.scale.setScalar(MALLET_FLAT * 1.22 * pulse);
      target.rotation.y = nowS * 0.8;
      targetMat.opacity = Math.min(1, u * 3) * (0.75 + 0.25 * Math.sin(nowS * (8 + u * 14)));
    }
    if (targetMat.opacity <= 0) target.visible = false;
    mallet.visible = show;
    mallet.rotation.y = -0.5;
  }

  function updateProps(view, dt) {
    for (const list of pickupMeshes) for (const m of list) m.visible = false;
    const used = [0, 0];
    for (let k = 0; k < view.pickupCount; k++) {
      const p = view.pickups[k];
      const m = pickupMeshes[p.type]?.[used[p.type]++];
      if (!m) continue;
      if (!pickupSeen.has(p.id)) { pickupSeen.set(p.id, nowS); puff(p.x, 0.4, p.z, 5, 1.5, WHITE, 0.14, 1.5); sound('spawn'); }
      const age = nowS - pickupSeen.get(p.id);
      const pop = age < 0.35 ? 1 + 0.5 * Math.sin((age / 0.35) * Math.PI) - (1 - age / 0.35) : 1;
      m.visible = true;
      m.position.set(p.x, 0.3 + Math.sin(nowS * 3 + p.id) * 0.14, p.z);
      m.rotation.y = nowS * 1.6 + p.id;
      m.scale.setScalar(Math.max(0.01, pop) * 1.35);
      addShadow(p.x, 0.025, p.z, 0.7);
      if (Math.random() < dt * 2.5) burst(p.x, 0.9, p.z, 1, 1.2, 2.5);
    }
    // Seeds in flight.
    let n = 0;
    for (let k = seeds.length - 1; k >= 0; k--) {
      const s = seeds[k];
      const u = (nowS - s.t0) / s.dur;
      if (u >= 1) { seeds.splice(k, 1); continue; }
      const x = s.x0 + (s.x1 - s.x0) * u;
      const z = s.z0 + (s.z1 - s.z0) * u;
      const y = s.y0 * (1 - u) + 4.5 * u * (1 - u);
      p4.set(x, y, z);
      e4.set(u * 9, u * 5, 0);
      q4.setFromEuler(e4);
      s4.set(1, 1, 1);
      m4.compose(p4, q4, s4);
      seedMesh.setMatrixAt(n++, m4);
    }
    seedMesh.count = n;
    if (n) seedMesh.instanceMatrix.needsUpdate = true;

    // Flour, crumbs, wind streaks.
    n = 0;
    for (let k = puffs.length - 1; k >= 0; k--) {
      const p = puffs[k];
      p.life -= dt;
      if (p.life <= 0) { puffs[k] = puffs[puffs.length - 1]; puffs.pop(); continue; }
      const drag = p.streak ? 1 : Math.exp(-dt * 4);
      p.vx *= drag; p.vz *= drag;
      if (!p.streak) p.vy -= 2.5 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (let k = 0; k < puffs.length && n < PUFFS; k++) {
      const p = puffs[k];
      const u = p.life / p.max;
      const size = p.size * (p.streak ? Math.sin(u * Math.PI) : Math.min(1, (1 - u) * 6) * (0.35 + 0.65 * u));
      p4.set(p.x, p.y, p.z);
      if (p.streak) { e4.set(0, -p.angle, 0); q4.setFromEuler(e4); s4.set(size * 9, size * 0.5, size * 0.5); } else { q4.identity(); s4.set(size, size, size); }
      m4.compose(p4, q4, s4);
      puffMesh.setMatrixAt(n, m4);
      puffMesh.setColorAt(n, p.colour);
      n++;
    }
    puffMesh.count = n;
    if (n) { puffMesh.instanceMatrix.needsUpdate = true; puffMesh.instanceColor.needsUpdate = true; }

    n = 0;
    for (let k = stars.length - 1; k >= 0; k--) {
      const s = stars[k];
      s.life -= dt;
      if (s.life <= 0) { stars[k] = stars[stars.length - 1]; stars.pop(); continue; }
      s.vy -= s.g * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      s.spin += s.sv * dt;
    }
    for (let k = 0; k < stars.length && n < STARS; k++) {
      const s = stars[k];
      const u = s.life / s.max;
      const size = s.size * Math.min(1, u * 4) * Math.min(1, (1 - u) * 10 + 0.3);
      p4.set(s.x, s.y, s.z);
      e4.set(-PITCH + (s.g ? 0 : Math.sin(s.spin) * 1.2), s.g ? 0 : s.spin, s.spin);
      q4.setFromEuler(e4);
      s4.set(size, size, size);
      m4.compose(p4, q4, s4);
      starMesh.setMatrixAt(n, m4);
      starMesh.setColorAt(n, s.colour);
      n++;
    }
    starMesh.count = n;
    if (n) { starMesh.instanceMatrix.needsUpdate = true; starMesh.instanceColor.needsUpdate = true; }
  }

  function updateSky(dt) {
    for (let i = 0; i < CLOUDS; i++) {
      const c = cloudData[i];
      c.x += (c.v * dt) / cloudSpan;
      if (c.x > 1) c.x = -1;
      p4.set(c.x * cloudSpan, c.y, c.z);
      e4.set(0, c.r, 0);
      q4.setFromEuler(e4);
      s4.set(c.s, c.s * 0.8, c.s);
      m4.compose(p4, q4, s4);
      clouds.setMatrixAt(i, m4);
    }
    clouds.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < PETALS; i++) {
      const p = petalData[i];
      p.y -= p.v * dt;
      p.x += Math.sin(nowS * 0.8 + p.p) * 0.4 * dt + 0.25 * dt;
      p.p += dt * 2;
      if (p.y < -6) { p.y = 13; p.x = (Math.random() - 0.5) * 26; }
      p4.set(p.x, p.y, p.z);
      e4.set(p.p, p.p * 0.7, p.p * 0.4);
      q4.setFromEuler(e4);
      s4.set(1, 1, 1);
      m4.compose(p4, q4, s4);
      petals.setMatrixAt(i, m4);
    }
    petals.instanceMatrix.needsUpdate = true;
  }

  /**
   * Draw one frame.
   * @param view   see view.mjs
   * @param dt     seconds since the last frame
   * @param extras { self, aim: { on, a, p }, idle, drop, stagger, moods, podium, festive }
   */
  function render(view, dt, extras) {
    dt = Math.min(0.05, dt);
    nowS += dt;
    shake = Math.max(0, shake - dt * 3.2);
    shadowCount = 0;
    if (view.round !== lastRound) { lastRound = view.round; }
    activeCount = view.count;

    updateSky(dt);
    updateTiles(extras.idle ? 0 : view.time, dt);
    const radius = extras.fit ?? (extras.idle ? frame.radius : Math.max(liveRadius, CORE_R + 0.6));
    updateCamera(dt, radius);

    podium.visible = Boolean(extras.podium);
    let selfVisible = false;
    for (let i = 0; i < MAX_BLOBS; i++) {
      const alive = updateBlob(i, view.blobs[i], view, extras, dt);
      if (i === extras.self) selfVisible = Boolean(alive);
    }
    // The bouncing marker over your own mochi.
    const me = blobs[extras.self];
    youMark.visible = selfVisible && !extras.idle && me?.landed;
    if (youMark.visible) {
      youMark.position.set(me.root.position.x, me.root.position.y + me.size * 1.9 + 0.5 + Math.sin(nowS * 6) * 0.12, me.root.position.z);
      youMark.rotation.y = nowS * 2.4;
      youMark.material.uniforms.uColor.value.copy(me.colour).lerp(WHITE, 0.25);
    }
    updateAim(view, extras);
    if (extras.idle) { mallet.visible = false; target.visible = false; } else updateMallet(view);

    // Gale streaks and festive confetti.
    if (!extras.idle && view.windS > 0.5 && nowS > windPuffAt) {
      windPuffAt = nowS + Math.max(0.03, 0.22 - view.windS * 0.012);
      const r = liveRadius + 2;
      const side = (Math.random() - 0.5) * 2 * r;
      const wx = Math.cos(view.windA);
      const wz = Math.sin(view.windA);
      puff(-wx * r - wz * side, 0.4 + Math.random() * 1.6, -wz * r + wx * side, 1, 9 + view.windS * 0.9, WHITE, 0.16, 0, 1, view.windA);
    }
    if (extras.festive && nowS > confettiAt) {
      confettiAt = nowS + 0.07;
      confetti(0, 7.5, 0, frame.radius * 2.6);
    }
    updateProps(extras.idle ? idleView : view, dt);

    shadows.count = shadowCount;
    shadows.instanceMatrix.needsUpdate = true;
    renderer.render(scene, camera);
  }
  const idleView = { pickupCount: 0, pickups: [] };

  return {
    resize, setFrame, setArena, setCast, resetCast, render, event, predictLaunch, poke, groundPoint, aimAngle,
    cheerBurst(i) { const b = blobs[i]; if (b?.present) burst(b.root.position.x, b.root.position.y + 1.2, b.root.position.z, 12, 3.5, 6); },
    info: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs?.length || 0 }),
    blobScreen(i, out) {
      const b = blobs[i];
      if (!b?.present) return null;
      tmpV.copy(b.root.position).project(camera);
      out.x = (tmpV.x * 0.5 + 0.5) * width;
      out.y = (-tmpV.y * 0.5 + 0.5) * height;
      return out;
    },
    faceOf: (i) => blobs[i]?.face ?? 0,
    dispose() { renderer.dispose(); },
  };
}
