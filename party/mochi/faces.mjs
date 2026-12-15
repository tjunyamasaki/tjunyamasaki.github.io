// The cast and their faces. Everything is drawn in code to 2D canvases: the
// same drawing feeds the 3D face atlas and the little DOM portraits, so the
// mochi in the lobby list is the mochi on the table.

export const FLAVOURS = [
  { key: 'ichigo', name: 'Ichigo', base: '#ff9ab8', light: '#ffc9d9', dark: '#e56f95', topping: 'berry' },
  { key: 'matcha', name: 'Matcha', base: '#a9d86e', light: '#d2efaa', dark: '#7fb548', topping: 'leaf' },
  { key: 'taro', name: 'Taro', base: '#bda0f3', light: '#dccbfb', dark: '#9475d6', topping: 'swirl' },
  { key: 'mango', name: 'Mango', base: '#ffc54d', light: '#ffe29a', dark: '#f09a25', topping: 'cube' },
  { key: 'ramune', name: 'Ramune', base: '#7fd3f7', light: '#bdeaff', dark: '#4aabdc', topping: 'star' },
  { key: 'kinako', name: 'Kinako', base: '#e3a56c', light: '#f5cea4', dark: '#c07d45', topping: 'bean' },
  { key: 'goma', name: 'Goma', base: '#a5a2b8', light: '#cfcddd', dark: '#7b7892', topping: 'seeds' },
  { key: 'azuki', name: 'Azuki', base: '#cf4f6c', light: '#ee8ea3', dark: '#a8324f', topping: 'cream' },
];

export const FACE = { IDLE: 0, BLINK: 1, STRAIN: 2, DIZZY: 3, PANIC: 4, SMUG: 5, SHOUT: 6, SCREAM: 7, CHEER: 8, FLAT: 9, POUT: 10, OUCH: 11 };
export const FACE_COLS = 4;
export const FACE_ROWS = 4;

const INK = '#4b2e45';
const BLUSH = '#ff7d9c';
const TAU = Math.PI * 2;

/**
 * Draw one expression centred on (cx, cy). `s` is the half-size of the face:
 * features live in a -1..1 box scaled by it.
 */
export function drawFace(ctx, expr, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  const ex = 0.37;
  const ey = -0.06;
  const line = (w) => { ctx.lineWidth = w; };
  const oval = (x, y, rx, ry, fill = INK) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fillStyle = fill; ctx.fill(); };
  const cheeks = (alpha = 0.55, y = 0.2) => {
    ctx.globalAlpha = alpha;
    oval(-0.62, y, 0.15, 0.1, BLUSH);
    oval(0.62, y, 0.15, 0.1, BLUSH);
    ctx.globalAlpha = 1;
  };
  const dotEyes = (ry = 0.17, rx = 0.125) => {
    for (const side of [-1, 1]) {
      oval(side * ex, ey, rx, ry);
      oval(side * ex - 0.04, ey - ry * 0.42, rx * 0.36, rx * 0.36, '#fff');
    }
  };
  const arcEyes = (up) => {
    line(0.085);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      if (up) ctx.arc(side * ex, ey + 0.08, 0.13, Math.PI * 1.12, Math.PI * 1.88);
      else ctx.arc(side * ex, ey - 0.08, 0.13, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    }
  };
  const chevronEyes = () => {
    line(0.085);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * (ex + 0.13), ey - 0.12);
      ctx.lineTo(side * (ex - 0.1), ey);
      ctx.lineTo(side * (ex + 0.13), ey + 0.12);
      ctx.stroke();
    }
  };
  const brows = (tilt, y = -0.34) => {
    line(0.075);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * (ex - 0.15), y + tilt);
      ctx.lineTo(side * (ex + 0.15), y - tilt);
      ctx.stroke();
    }
  };
  const openMouth = (y, rx, ry, tongue = true) => {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, y, rx, ry, 0, 0, TAU);
    ctx.fillStyle = '#6b2a3f';
    ctx.fill();
    if (tongue) {
      ctx.clip();
      oval(0, y + ry * 0.75, rx * 0.8, ry * 0.6, '#ff8fa5');
    }
    ctx.restore();
  };
  const drop = (x, y, r, colour = '#8fdcff') => {
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.7);
    ctx.quadraticCurveTo(x + r * 1.2, y, x, y + r);
    ctx.quadraticCurveTo(x - r * 1.2, y, x, y - r * 1.7);
    ctx.fillStyle = colour;
    ctx.fill();
  };

  switch (expr) {
    case FACE.BLINK:
      cheeks();
      arcEyes(false);
      line(0.07);
      ctx.beginPath(); ctx.arc(0, 0.16, 0.11, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      break;
    case FACE.STRAIN:
      cheeks(0.85);
      chevronEyes();
      // gritted teeth
      ctx.beginPath();
      ctx.roundRect(-0.2, 0.18, 0.4, 0.17, 0.07);
      ctx.fillStyle = '#fff'; ctx.fill();
      line(0.055); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-0.07, 0.18); ctx.lineTo(-0.07, 0.35); ctx.moveTo(0.07, 0.18); ctx.lineTo(0.07, 0.35); ctx.stroke();
      drop(0.78, -0.3, 0.07);
      break;
    case FACE.DIZZY:
      cheeks(0.4);
      line(0.06);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        for (let a = 0; a < TAU * 2.2; a += 0.2) {
          const r = 0.025 + a * 0.012;
          const x = side * ex + Math.cos(a * side) * r;
          const y = ey + Math.sin(a * side) * r;
          if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      line(0.07);
      ctx.beginPath();
      ctx.moveTo(-0.2, 0.28);
      ctx.bezierCurveTo(-0.1, 0.18, -0.05, 0.38, 0.05, 0.28);
      ctx.bezierCurveTo(0.1, 0.22, 0.15, 0.34, 0.2, 0.26);
      ctx.stroke();
      break;
    case FACE.PANIC:
      cheeks(0.3);
      for (const side of [-1, 1]) {
        oval(side * ex, ey - 0.02, 0.19, 0.21, '#fff');
        ctx.beginPath(); ctx.ellipse(side * ex, ey - 0.02, 0.19, 0.21, 0, 0, TAU); line(0.055); ctx.stroke();
        oval(side * ex + 0.02, ey, 0.06, 0.06);
      }
      brows(-0.07, -0.42);
      openMouth(0.34, 0.14, 0.15, false);
      drop(-0.82, -0.28, 0.075);
      drop(0.84, -0.12, 0.06);
      break;
    case FACE.SMUG:
      cheeks(0.7);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * ex, ey - 0.02, 0.14, 0, Math.PI);
        ctx.closePath();
        ctx.fillStyle = INK; ctx.fill();
        line(0.075);
        ctx.beginPath(); ctx.moveTo(side * ex - 0.19, ey - 0.03); ctx.lineTo(side * ex + 0.19, ey - 0.03); ctx.stroke();
      }
      line(0.075);
      ctx.beginPath();
      ctx.moveTo(-0.16, 0.24);
      ctx.quadraticCurveTo(0.05, 0.36, 0.22, 0.16);
      ctx.stroke();
      break;
    case FACE.SHOUT:
      cheeks(0.6);
      dotEyes(0.15, 0.12);
      brows(0.1, -0.3);
      ctx.beginPath();
      ctx.moveTo(-0.2, 0.17);
      ctx.lineTo(0.2, 0.17);
      ctx.quadraticCurveTo(0.2, 0.46, 0, 0.46);
      ctx.quadraticCurveTo(-0.2, 0.46, -0.2, 0.17);
      ctx.closePath();
      ctx.fillStyle = '#6b2a3f'; ctx.fill();
      ctx.save(); ctx.clip(); oval(0, 0.47, 0.15, 0.1, '#ff8fa5'); ctx.restore();
      break;
    case FACE.SCREAM:
      for (const side of [-1, 1]) {
        oval(side * ex, ey - 0.04, 0.2, 0.2, '#fff');
        ctx.beginPath(); ctx.ellipse(side * ex, ey - 0.04, 0.2, 0.2, 0, 0, TAU); line(0.055); ctx.stroke();
        oval(side * ex, ey - 0.04, 0.045, 0.045);
        drop(side * 0.72, ey - 0.3, 0.07);
        drop(side * 0.86, ey - 0.02, 0.05);
      }
      openMouth(0.38, 0.19, 0.24);
      break;
    case FACE.CHEER:
      cheeks(0.8);
      arcEyes(true);
      ctx.beginPath();
      ctx.moveTo(-0.19, 0.14);
      ctx.lineTo(0.19, 0.14);
      ctx.quadraticCurveTo(0.19, 0.42, 0, 0.42);
      ctx.quadraticCurveTo(-0.19, 0.42, -0.19, 0.14);
      ctx.closePath();
      ctx.fillStyle = '#6b2a3f'; ctx.fill();
      ctx.save(); ctx.clip(); oval(0, 0.43, 0.14, 0.1, '#ff8fa5'); ctx.restore();
      break;
    case FACE.FLAT:
      cheeks(0.35);
      line(0.085);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * ex - 0.11, ey - 0.11); ctx.lineTo(side * ex + 0.11, ey + 0.11);
        ctx.moveTo(side * ex + 0.11, ey - 0.11); ctx.lineTo(side * ex - 0.11, ey + 0.11);
        ctx.stroke();
      }
      line(0.07);
      ctx.beginPath();
      ctx.moveTo(-0.17, 0.3); ctx.quadraticCurveTo(-0.08, 0.22, 0, 0.3); ctx.quadraticCurveTo(0.08, 0.38, 0.17, 0.3);
      ctx.stroke();
      break;
    case FACE.POUT:
      cheeks(0.6);
      line(0.085);
      for (const side of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(side * ex - 0.12, ey); ctx.lineTo(side * ex + 0.12, ey); ctx.stroke();
      }
      brows(0.06, -0.26);
      line(0.07);
      ctx.beginPath(); ctx.arc(0, 0.34, 0.09, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      break;
    case FACE.OUCH:
      cheeks(0.7);
      chevronEyes();
      openMouth(0.3, 0.11, 0.12, false);
      break;
    default:
      cheeks();
      dotEyes();
      line(0.07);
      ctx.beginPath(); ctx.arc(0, 0.16, 0.11, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
  }
  ctx.restore();
}

/** One canvas holding every expression in a grid, for the 3D face shader. */
export function buildFaceAtlas(cell = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = cell * FACE_COLS;
  canvas.height = cell * FACE_ROWS;
  const ctx = canvas.getContext('2d');
  for (const expr of Object.values(FACE)) {
    const col = expr % FACE_COLS;
    const row = Math.floor(expr / FACE_COLS);
    drawFace(ctx, expr, (col + 0.5) * cell, (row + 0.5) * cell, cell * 0.46);
  }
  return canvas;
}

function drawTopping(ctx, kind, x, y, s) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  const blob = (px, py, rx, ry, fill, rot = 0) => { ctx.beginPath(); ctx.ellipse(px, py, rx, ry, rot, 0, TAU); ctx.fillStyle = fill; ctx.fill(); };
  switch (kind) {
    case 'berry':
      ctx.beginPath();
      ctx.moveTo(0, 0.1);
      ctx.bezierCurveTo(-0.75, -0.3, -0.5, -1.05, 0, -0.95);
      ctx.bezierCurveTo(0.5, -1.05, 0.75, -0.3, 0, 0.1);
      ctx.fillStyle = '#ff5470'; ctx.fill();
      blob(-0.16, -0.5, 0.05, 0.07, '#ffd9a8'); blob(0.18, -0.42, 0.05, 0.07, '#ffd9a8'); blob(0.02, -0.2, 0.05, 0.07, '#ffd9a8');
      blob(-0.18, -0.95, 0.24, 0.1, '#7fc456', -0.4); blob(0.18, -0.95, 0.24, 0.1, '#7fc456', 0.4);
      break;
    case 'leaf':
      blob(-0.3, -0.5, 0.42, 0.2, '#6fb548', -0.7); blob(0.3, -0.5, 0.42, 0.2, '#86c95c', 0.7);
      ctx.strokeStyle = '#5a9a3a'; ctx.lineWidth = 0.1; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, 0.05); ctx.lineTo(0, -0.35); ctx.stroke();
      break;
    case 'swirl':
      blob(0, -0.2, 0.55, 0.3, '#fff6ea'); blob(0, -0.5, 0.38, 0.24, '#fff6ea'); blob(0.02, -0.78, 0.2, 0.17, '#fff6ea');
      break;
    case 'cube':
      ctx.rotate(0.2);
      ctx.beginPath(); ctx.roundRect(-0.42, -0.85, 0.84, 0.84, 0.16); ctx.fillStyle = '#ff9d2e'; ctx.fill();
      ctx.beginPath(); ctx.roundRect(-0.3, -0.75, 0.3, 0.22, 0.08); ctx.fillStyle = '#ffc470'; ctx.fill();
      break;
    case 'star':
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 0.3 : 0.62;
        const a = (i / 10) * TAU - Math.PI / 2;
        ctx.lineTo(Math.cos(a) * r, -0.5 + Math.sin(a) * r);
      }
      ctx.closePath(); ctx.fillStyle = '#fff6c2'; ctx.lineJoin = 'round'; ctx.lineWidth = 0.14; ctx.strokeStyle = '#fff6c2'; ctx.fill(); ctx.stroke();
      break;
    case 'bean':
      blob(0, -0.35, 0.5, 0.34, '#8f5a34', 0.3); blob(-0.1, -0.45, 0.2, 0.1, '#b07a4c', 0.3);
      break;
    case 'seeds':
      blob(-0.35, -0.2, 0.17, 0.1, '#3f3a4a', 0.6); blob(0.05, -0.38, 0.17, 0.1, '#3f3a4a', -0.3); blob(0.4, -0.18, 0.17, 0.1, '#3f3a4a', 0.2);
      break;
    default: // cream
      blob(0, -0.2, 0.5, 0.26, '#fff6ea');
      blob(0, -0.58, 0.2, 0.2, '#ff5470');
  }
  ctx.restore();
}

/**
 * Paint a 2D portrait of a mochi into a canvas sized for the device pixels.
 * @param size CSS pixels (square)
 */
export function paintMochi(canvas, flavourIndex, expr = FACE.IDLE, size = 48, { ghost = false } = {}) {
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const px = Math.round(size * dpr);
  if (canvas.width !== px) { canvas.width = px; canvas.height = px; }
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d');
  const f = FLAVOURS[flavourIndex] || FLAVOURS[0];
  ctx.clearRect(0, 0, px, px);
  ctx.save();
  ctx.scale(px / 100, px / 100);
  if (ghost) ctx.globalAlpha = 0.55;
  // soft ground shadow
  ctx.beginPath(); ctx.ellipse(50, 90, 36, 6, 0, 0, TAU); ctx.fillStyle = 'rgba(90,50,90,0.16)'; ctx.fill();
  // body: a squat dome
  const body = new Path2D();
  body.moveTo(50, 24);
  body.bezierCurveTo(82, 24, 95, 52, 93, 70);
  body.bezierCurveTo(92, 86, 78, 91, 50, 91);
  body.bezierCurveTo(22, 91, 8, 86, 7, 70);
  body.bezierCurveTo(5, 52, 18, 24, 50, 24);
  const grad = ctx.createRadialGradient(38, 40, 6, 50, 60, 52);
  grad.addColorStop(0, f.light);
  grad.addColorStop(0.55, f.base);
  grad.addColorStop(1, f.dark);
  ctx.fillStyle = grad;
  ctx.fill(body);
  // flour dusting on the crown
  ctx.save();
  ctx.clip(body);
  const dust = ctx.createLinearGradient(0, 22, 0, 52);
  dust.addColorStop(0, 'rgba(255,255,255,0.75)');
  dust.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, 20, 100, 34);
  ctx.restore();
  drawTopping(ctx, f.topping, 50, 28, 17);
  drawFace(ctx, expr, 50, 60, 30);
  ctx.restore();
}

export function mochiCanvas(flavourIndex, expr, size, options) {
  const canvas = document.createElement('canvas');
  canvas.className = 'mochi-pic';
  paintMochi(canvas, flavourIndex, expr, size, options);
  return canvas;
}
