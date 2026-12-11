import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const SIZE = 1024;
const OUT_PATH = path.resolve("src-tauri/icons/app-icon.png");

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

// Signed distance to a rounded box (squircle approximation)
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

// Signed distance to a triangle
function sdTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const e0x = bx - ax, e0y = by - ay;
  const e1x = cx - bx, e1y = cy - by;
  const e2x = ax - cx, e2y = ay - cy;

  const v0x = px - ax, v0y = py - ay;
  const v1x = px - bx, v1y = py - by;
  const v2x = px - cx, v2y = py - cy;

  const pq0t = clamp((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y), 0, 1);
  const pq1t = clamp((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y), 0, 1);
  const pq2t = clamp((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y), 0, 1);

  const pq0x = v0x - e0x * pq0t, pq0y = v0y - e0y * pq0t;
  const pq1x = v1x - e1x * pq1t, pq1y = v1y - e1y * pq1t;
  const pq2x = v2x - e2x * pq2t, pq2y = v2y - e2y * pq2t;

  const s = Math.sign(e0x * e2y - e0y * e2x);
  const d0 = pq0x * pq0x + pq0y * pq0y;
  const s0 = s * (v0x * e0y - v0y * e0x);
  const d1 = pq1x * pq1x + pq1y * pq1y;
  const s1 = s * (v1x * e1y - v1y * e1x);
  const d2 = pq2x * pq2x + pq2y * pq2y;
  const s2 = s * (v2x * e2y - v2y * e2x);

  const minD = Math.min(d0, d1, d2);
  const minS = Math.min(s0, s1, s2);
  return -Math.sqrt(minD) * Math.sign(minS);
}

// Smooth minimum for blending geometric shapes cleanly
function smin(a, b, k) {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

function renderIcon() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);
  const half = SIZE / 2;

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      // Normalized coordinates [-1, 1]
      const nx = (x + 0.5 - half) / half;
      const ny = (y + 0.5 - half) / half;

      // Outer squircle background
      const dBox = sdRoundedBox(nx, ny, 0.9, 0.9, 0.24);
      const bgAlpha = 1 - smoothstep(-0.005, 0.005, dBox);

      if (bgAlpha <= 0.001) {
        const idx = (y * SIZE + x) * 4;
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      // Base obsidian surface gradient + subtle cyan top glow
      const radial = Math.hypot(nx, ny + 0.15);
      const glow = Math.exp(-radial * 2.2);
      let r = mix(12, 24, glow * 0.65);
      let g = mix(12, 32, glow * 0.8);
      let b = mix(16, 44, glow * 0.9);

      // Subtle inner rim highlight
      const rim = smoothstep(-0.025, -0.006, dBox) * (1 - smoothstep(-0.006, 0.004, dBox));
      const topHighlight = clamp((-ny + 0.6) * 0.7, 0.15, 1.0);
      r = mix(r, 90, rim * 0.35 * topHighlight);
      g = mix(g, 210, rim * 0.42 * topHighlight);
      b = mix(b, 238, rim * 0.5 * topHighlight);

      // Geometric Michi Bot Cat-Ear Orb emblem
      // Head: smooth rounded diamond/circle
      const dHead = sdRoundedBox(nx, ny - 0.08, 0.42, 0.34, 0.28);
      // Left and right geometric ears
      const dLeftEar = sdTriangle(nx, ny, -0.38, -0.02, -0.34, -0.48, -0.05, -0.2);
      const dRightEar = sdTriangle(nx, ny, 0.38, -0.02, 0.34, -0.48, 0.05, -0.2);
      const dEars = Math.min(dLeftEar, dRightEar);
      const dEmblem = smin(dHead, dEars, 0.04);

      // Subtle cyan aura around emblem
      const aura = Math.exp(-Math.max(dEmblem, 0) * 9.0) * 0.28;
      r = mix(r, 34, aura);
      g = mix(g, 211, aura);
      b = mix(b, 238, aura);

      // Emblem fill: crisp cyan (#22D3EE) to bright icy white (#F4FBFF) vertical gradient
      const emblemMask = 1 - smoothstep(-0.006, 0.006, dEmblem);
      if (emblemMask > 0) {
        const gradT = clamp((0.45 - ny) / 0.95, 0, 1);
        const er = mix(34, 240, gradT * 0.85);
        const eg = mix(211, 250, gradT * 0.85);
        const ec = mix(238, 255, gradT * 0.85);
        r = mix(r, er, emblemMask);
        g = mix(g, eg, emblemMask);
        b = mix(b, ec, emblemMask);
      }

      // Inner dark visor / geometric slash eyes (Grok-inspired sharp cutout)
      const dVisor = sdRoundedBox(nx, ny - 0.07, 0.27, 0.11, 0.07);
      const visorMask = 1 - smoothstep(-0.005, 0.005, dVisor);
      if (visorMask > 0) {
        r = mix(r, 11, visorMask);
        g = mix(g, 13, visorMask);
        b = mix(b, 18, visorMask);
      }

      // Glowing cyber eyes inside visor
      const dLeftEye = sdRoundedBox(nx + 0.11, ny - 0.07, 0.045, 0.055, 0.025);
      const dRightEye = sdRoundedBox(nx - 0.11, ny - 0.07, 0.045, 0.055, 0.025);
      const eyeMask = 1 - smoothstep(-0.004, 0.004, Math.min(dLeftEye, dRightEye));
      if (eyeMask > 0) {
        r = mix(r, 56, eyeMask);
        g = mix(g, 232, eyeMask);
        b = mix(b, 255, eyeMask);
      }

      const idx = (y * SIZE + x) * 4;
      rgba[idx] = clamp(Math.round(r), 0, 255);
      rgba[idx + 1] = clamp(Math.round(g), 0, 255);
      rgba[idx + 2] = clamp(Math.round(b), 0, 255);
      rgba[idx + 3] = clamp(Math.round(bgAlpha * 255), 0, 255);
    }
  }

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, encodePng(SIZE, SIZE, rgba));
  console.log(`Generated ${OUT_PATH} (${SIZE}x${SIZE})`);
}

renderIcon();
