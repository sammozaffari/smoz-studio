import * as THREE from 'three';
import {
  ALL_BAMBU_FILAMENTS,
  FilamentSlot,
  ImportedMeshData,
  ProceduralConfig,
  StudioConfig,
} from '../types';

export interface PreviewImageBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const BAYER_4X4 = [
  [0 / 16 - 0.46875, 8 / 16 - 0.46875, 2 / 16 - 0.46875, 10 / 16 - 0.46875],
  [12 / 16 - 0.46875, 4 / 16 - 0.46875, 14 / 16 - 0.46875, 6 / 16 - 0.46875],
  [3 / 16 - 0.46875, 11 / 16 - 0.46875, 1 / 16 - 0.46875, 9 / 16 - 0.46875],
  [15 / 16 - 0.46875, 7 / 16 - 0.46875, 13 / 16 - 0.46875, 5 / 16 - 0.46875],
];

export function evaluatePolygonMultiplier(
  thetaRad: number,
  sides: number,
  cornerRoundness: number
): number {
  if (sides < 3) return 1.0;
  const sector = (2 * Math.PI) / sides;
  const raw = (((thetaRad + 0.5 * sector) % sector) + sector) % sector;
  const alpha = raw - 0.5 * sector;
  const rFlat = Math.cos(0.5 * sector) / Math.max(0.25, Math.cos(alpha));
  const rho = Math.max(0.04, Math.min(1.0, cornerRoundness));
  if (rho >= 0.99) return 1.0;
  const p = 2.0 + 18.0 * (1.0 - rho);
  const rCap = Math.max(1.0, 1.0 + (rFlat - 1.0) * (1.0 - 0.55 * rho));
  const rOut = Math.pow(0.5 * (Math.pow(rFlat, -p) + Math.pow(rCap, -p)), -1.0 / p);
  return Math.max(0.7, Math.min(1.45, rOut));
}

export function evaluateProceduralPattern(
  u: number,
  v: number,
  proc: ProceduralConfig
): number {
  const pid = proc.pattern_id || 'knit_braid';
  const fu = Math.max(1, proc.freq_u || 24);
  const fv = Math.max(1, proc.freq_v || 16);
  const sharp = proc.sharpness || 1.1;
  const bias = proc.angle_bias || 0;

  const uu = (((u + bias * v) % 1.0) + 1.0) % 1.0;
  const vv = Math.max(0, Math.min(1, v));
  let val = 0.5;

  if (pid === 'knit_braid') {
    const col = (uu * fu) % 1.0;
    const row = (vv * fv) % 1.0;
    const vShift = Math.abs(col - 0.5) * 1.4;
    const loop = 0.5 + 0.5 * Math.cos(2 * Math.PI * (row + vShift));
    const rib = 0.5 + 0.5 * Math.cos(2 * Math.PI * col);
    val = 0.62 * loop * (0.45 + 0.55 * rib) + 0.38 * rib;
  } else if (pid === 'basket_weave') {
    const cu = uu * fu;
    const cv = vv * fv;
    const parity = (Math.floor(cu) + Math.floor(cv)) % 2;
    const warp = 0.5 + 0.5 * Math.cos(2 * Math.PI * cu);
    const weft = 0.5 + 0.5 * Math.cos(2 * Math.PI * cv);
    val = parity === 0 ? warp : weft;
  } else if (pid === 'herringbone') {
    const tri = 2.0 * Math.abs(((uu * fu) % 1.0) - 0.5);
    val = 0.5 + 0.5 * Math.cos(2 * Math.PI * (vv * fv + 0.65 * tri));
  } else if (pid === 'diamond_quilt') {
    const du = Math.abs(((uu * fu) % 1.0) - 0.5) * 2.0;
    const dv = Math.abs(((vv * fv) % 1.0) - 0.5) * 2.0;
    const dMan = Math.abs(du + dv - 1.0);
    const py = Math.max(0, Math.min(1, 1.0 - Math.min(du + dv, 2.0 - (du + dv)) * 0.95));
    val = 0.5 * py + 0.5 * (0.5 + 0.5 * Math.cos(Math.PI * dMan));
  } else if (pid === 'vertical_ribs') {
    val = 0.5 + 0.5 * Math.cos(2 * Math.PI * uu * fu);
  } else if (pid === 'spiral_helix') {
    val = 0.5 + 0.5 * Math.cos(2 * Math.PI * (uu * fu + vv * fv));
  } else if (pid === 'fish_scales') {
    const rowIdx = Math.floor(vv * fv);
    const uShift = ((uu * fu + 0.5 * (rowIdx % 2)) % 1.0) - 0.5;
    const vLoc = (vv * fv) % 1.0;
    const rad = Math.hypot(uShift * 2.0, vLoc * 1.15);
    val = Math.max(0, Math.min(1, 1.0 - Math.abs(rad - 0.85) * 1.6));
  } else if (pid === 'fabric_mesh') {
    const wu = 0.5 + 0.5 * Math.cos(2 * Math.PI * uu * fu);
    const wv = 0.5 + 0.5 * Math.cos(2 * Math.PI * vv * fv);
    val = Math.max(wu, wv) * 0.7 + wu * wv * 0.3;
  } else {
    const g1 = Math.sin(2 * Math.PI * (uu * fu + 0.37 * Math.sin(2 * Math.PI * vv * fv * 0.5)));
    const g2 = Math.cos(2 * Math.PI * (vv * fv + 0.41 * Math.cos(2 * Math.PI * uu * fu * 0.5)));
    const g3 = Math.sin(2 * Math.PI * (uu * fu * 1.5 - vv * fv * 1.5));
    val = 0.5 + 0.24 * g1 + 0.2 * g2 + 0.12 * g3;
  }

  return Math.max(0, Math.min(1, (val - 0.5) * sharp + 0.5));
}

export function loadImageToBuffer(
  dataUrl: string,
  denoisePx = 0.55
): Promise<PreviewImageBuffer> {
  return new Promise((resolve) => {
    if (!dataUrl) {
      const w = 128;
      const h = 128;
      const arr = new Uint8ClampedArray(w * h * 4);
      arr.fill(240);
      resolve({ width: w, height: h, data: arr });
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(16, Math.round(img.width * scale));
      const h = Math.max(16, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      if (denoisePx > 0.05) {
        ctx.filter = `blur(${denoisePx.toFixed(2)}px)`;
      }
      ctx.drawImage(img, 0, 0, w, h);
      ctx.filter = 'none';
      resolve({
        width: w,
        height: h,
        data: ctx.getImageData(0, 0, w, h).data,
      });
    };
    img.onerror = () => {
      const w = 64;
      const h = 64;
      const arr = new Uint8ClampedArray(w * h * 4);
      arr.fill(220);
      resolve({ width: w, height: h, data: arr });
    };
    img.src = dataUrl;
  });
}

export function normalizeImageFileToDataUrl(
  file: File,
  maxDim = 1024
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(16, Math.round(img.width * scale));
      const h = Math.max(16, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode image file'));
    };
    img.src = url;
  });
}

export function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.trim().replace('#', '');
  if (clean.length !== 6) return [0.92, 0.9, 0.86];
  return [
    parseInt(clean.slice(0, 2), 16) / 255,
    parseInt(clean.slice(2, 4), 16) / 255,
    parseInt(clean.slice(4, 6), 16) / 255,
  ];
}

export function autoMatchBambuFilamentsToImage(
  buf: PreviewImageBuffer,
  slotCount: 2 | 3 | 4
): FilamentSlot[] {
  const samples: [number, number, number][] = [];
  const step = Math.max(1, Math.floor((buf.width * buf.height) / 1600));
  for (let i = 0; i < buf.width * buf.height; i += step) {
    const o = i * 4;
    samples.push([buf.data[o] / 255, buf.data[o + 1] / 255, buf.data[o + 2] / 255]);
  }
  if (samples.length === 0) {
    return [
      { slot: 1, name: 'Desert Tan', series: 'Bambu PLA Matte', hex: '#E8DBB7' },
      { slot: 2, name: 'Dark Red', series: 'Bambu PLA Matte', hex: '#BB3D43' },
    ];
  }

  const sortedByLum = [...samples].sort(
    (a, b) =>
      0.299 * b[0] +
      0.587 * b[1] +
      0.114 * b[2] -
      (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2])
  );
  const centroids: [number, number, number][] = [];
  for (let k = 0; k < slotCount; k++) {
    const idx = Math.min(
      sortedByLum.length - 1,
      Math.floor(((k + 0.5) / slotCount) * sortedByLum.length)
    );
    centroids.push([...sortedByLum[idx]]);
  }

  for (let iter = 0; iter < 10; iter++) {
    const sums = Array.from({ length: slotCount }, () => [0, 0, 0]);
    const counts = new Array(slotCount).fill(0);
    for (const s of samples) {
      let bestK = 0;
      let bestD = Infinity;
      for (let k = 0; k < slotCount; k++) {
        const dr = s[0] - centroids[k][0];
        const dg = s[1] - centroids[k][1];
        const db = s[2] - centroids[k][2];
        const d =
          dr * dr * 0.3 +
          dg * dg * 0.59 +
          db * db * 0.11 +
          (dr * dr + dg * dg + db * db) * 0.5;
        if (d < bestD) {
          bestD = d;
          bestK = k;
        }
      }
      sums[bestK][0] += s[0];
      sums[bestK][1] += s[1];
      sums[bestK][2] += s[2];
      counts[bestK]++;
    }
    for (let k = 0; k < slotCount; k++) {
      if (counts[k] > 0) {
        centroids[k] = [
          sums[k][0] / counts[k],
          sums[k][1] / counts[k],
          sums[k][2] / counts[k],
        ];
      }
    }
  }

  centroids.sort(
    (a, b) =>
      0.299 * b[0] +
      0.587 * b[1] +
      0.114 * b[2] -
      (0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2])
  );

  const usedHex = new Set<string>();
  const matched: FilamentSlot[] = [];
  for (let k = 0; k < slotCount; k++) {
    const [cr, cg, cb] = centroids[k];
    let bestOpt = ALL_BAMBU_FILAMENTS[0];
    let bestDist = Infinity;
    for (const opt of ALL_BAMBU_FILAMENTS) {
      if (usedHex.has(opt.hex)) continue;
      const [or, og, ob] = hexToRgb01(opt.hex);
      const matteBias = opt.series === 'Bambu PLA Matte' ? 0.94 : 1.0;
      const d =
        ((cr - or) ** 2 * 1.1 + (cg - og) ** 2 * 1.2 + (cb - ob) ** 2 * 1.0) * matteBias;
      if (d < bestDist) {
        bestDist = d;
        bestOpt = opt;
      }
    }
    usedHex.add(bestOpt.hex);
    matched.push({
      slot: k + 1,
      name: bestOpt.name,
      series: bestOpt.series,
      hex: bestOpt.hex,
    });
  }
  return matched;
}

export function evaluateProfileRadius(pts: [number, number][], zNorm: number): number {
  if (!pts || pts.length === 0) return 0.8;
  if (pts.length === 1) return pts[0][0];
  const sorted = [...pts].sort((a, b) => a[1] - b[1]);
  if (zNorm <= sorted[0][1]) return sorted[0][0];
  if (zNorm >= sorted[sorted.length - 1][1]) return sorted[sorted.length - 1][0];

  let idx = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (zNorm >= sorted[i][1] && zNorm <= sorted[i + 1][1]) {
      idx = i;
      break;
    }
  }
  const p0 = sorted[Math.max(0, idx - 1)];
  const p1 = sorted[idx];
  const p2 = sorted[idx + 1];
  const p3 = sorted[Math.min(sorted.length - 1, idx + 2)];

  const span = Math.max(1e-5, p2[1] - p1[1]);
  const t = (zNorm - p1[1]) / span;
  const t2 = t * t;
  const t3 = t2 * t;

  let m1 = ((p2[0] - p0[0]) / Math.max(1e-4, p2[1] - p0[1])) * span;
  let m2 = ((p3[0] - p1[0]) / Math.max(1e-4, p3[1] - p1[1])) * span;
  const delta = p2[0] - p1[0];
  if (Math.abs(delta) < 1e-6) {
    m1 = 0;
    m2 = 0;
  } else {
    if (m1 * delta < 0) m1 = 0;
    if (m2 * delta < 0) m2 = 0;
    const maxSlope = 3 * Math.abs(delta);
    m1 = Math.max(-maxSlope, Math.min(maxSlope, m1));
    m2 = Math.max(-maxSlope, Math.min(maxSlope, m2));
  }

  return Math.max(
    0.08,
    (2 * t3 - 3 * t2 + 1) * p1[0] +
      (t3 - 2 * t2 + t) * m1 +
      (-2 * t3 + 3 * t2) * p2[0] +
      (t3 - t2) * m2
  );
}

function evaluateRepeatDraftRgb(
  uIn: number,
  vIn: number,
  config: StudioConfig,
  filRgbs: [number, number, number][]
): [number, number, number] {
  const { shape, mapping, printer } = config;
  const draft = mapping.draft;
  const nFil = Math.max(1, filRgbs.length);
  if (!draft) return filRgbs[0] ?? [0.85, 0.85, 0.85];

  const cols = Math.max(1, draft.columns || 8);
  const courses = Math.max(1, draft.courses || 4);
  const repeatsPerFace = Math.max(1, draft.repeats_per_face || 4);
  const layersPerCourse = Math.max(1, draft.layers_per_course || 5);
  const startingCourse = Math.max(1, draft.starting_course || 1);
  const opticalMode = draft.optical_mode || 'grid';

  const heightMm = shape.height_mm || 50;
  const layerH = Math.max(0.08, printer.layer_height_mm || 0.2);
  const polySides = shape.polygon_sides || 0;
  const aspectX = shape.aspect_x || 1.0;

  let totalRepU = repeatsPerFace * 4;
  if (aspectX > 2.0) {
    totalRepU = Math.max(1, repeatsPerFace * 2);
  } else if (polySides >= 3) {
    totalRepU = Math.max(1, repeatsPerFace * polySides);
  }

  const uu = ((uIn % 1.0) + 1.0) % 1.0;
  const vv = Math.max(0, Math.min(0.99999, vIn));
  const totalLayers = Math.max(4, heightMm / layerH);
  const layerIdx = Math.floor(vv * totalLayers);
  const cycleIdx = Math.floor(layerIdx / Math.max(1, nFil));

  if (opticalMode === 'layered_check') {
    const edgeL = Math.max(1, draft.edge_layers || 5);
    const crossL = Math.max(2, draft.crossing_lines || 25);
    const bandTotal = edgeL * 2 + crossL;
    const plainTotal = Math.max(4, Math.round(bandTotal * 0.45));
    const period = bandTotal + plainTotal;
    const rowIn = layerIdx % period;
    const colParity = Math.floor(uu * totalRepU * 2) % 2;

    const colSlot = Math.min(1, nFil - 1);
    const bandSlot = Math.min(2, nFil - 1);

    let slot = bandSlot;
    if (rowIn < plainTotal) {
      slot = colParity === 0 ? 0 : colSlot;
    } else {
      const bandRow = rowIn - plainTotal;
      if (bandRow < edgeL || bandRow >= edgeL + crossL) {
        slot = bandSlot;
      } else if (colParity === 1) {
        slot = cycleIdx % 2 === 0 ? bandSlot : colSlot;
      } else {
        slot = bandSlot;
      }
    }
    return filRgbs[Math.max(0, Math.min(nFil - 1, slot))] ?? filRgbs[0];
  }

  if (opticalMode === 'optical_fade') {
    const pWave = 0.5 - 0.5 * Math.cos(2 * Math.PI * vv * Math.max(1, repeatsPerFace * 0.5));
    const ditherSeq = ((cycleIdx * 7) % 16) / 16.0;
    const slot = ditherSeq < pWave ? Math.min(1, nFil - 1) : 0;
    return filRgbs[Math.max(0, Math.min(nFil - 1, slot))] ?? filRgbs[0];
  }

  const courseIdx =
    ((Math.floor(layerIdx / layersPerCourse) + (startingCourse - 1)) % courses + courses) %
    courses;
  const colIdx = Math.floor(((uu * totalRepU) % 1.0) * cols) % cols;
  const row = draft.cells[courseIdx] || [0];
  const rawSlot = row[colIdx] ?? 0;
  const slot = ((rawSlot % nFil) + nFil) % nFil;
  return filRgbs[slot] ?? filRgbs[0];
}

function samplePatternRgb(
  buf: PreviewImageBuffer,
  uIn: number,
  vIn: number,
  mapping: StudioConfig['mapping'],
  filRgbs: [number, number, number][],
  fullConfig?: StudioConfig
): [number, number, number] {
  if (mapping.pattern_source === 'draft' && fullConfig) {
    return evaluateRepeatDraftRgb(uIn, vIn, fullConfig, filRgbs);
  }
  if (mapping.pattern_source === 'procedural') {
    let val = evaluateProceduralPattern(uIn, vIn, mapping.procedural);
    if (mapping.invert) val = 1 - val;
    if (filRgbs.length >= 2) {
      const c0 = filRgbs[0];
      const c1 = filRgbs[1];
      return [
        c0[0] * (1 - val) + c1[0] * val,
        c0[1] * (1 - val) + c1[1] * val,
        c0[2] * (1 - val) + c1[2] * val,
      ];
    }
    return [val, val, val];
  }

  let u = uIn;
  let v = vIn;

  if (Math.abs(mapping.rotation_deg) > 0.01) {
    const rad = (mapping.rotation_deg * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const uc = u - 0.5;
    const vc = v - 0.5;
    u = uc * ca - vc * sa + 0.5;
    v = uc * sa + vc * ca + 0.5;
  }
  if (mapping.flip_x) u = 1.0 - u;
  if (mapping.flip_y) v = 1.0 - v;

  u = (((u * mapping.tile_u + mapping.offset_u) % 1.0) + 1.0) % 1.0;
  if (mapping.wrap_v) {
    v = (((v * mapping.tile_v + mapping.offset_v) % 1.0) + 1.0) % 1.0;
  } else {
    v = Math.max(0.0, Math.min(1.0, v * mapping.tile_v + mapping.offset_v));
  }

  if (mapping.pixelate_grid > 4) {
    const gU = mapping.pixelate_grid;
    const gV = Math.max(4, Math.round(gU * (buf.height / Math.max(1, buf.width))));
    u = (Math.floor(u * gU) + 0.5) / gU;
    v = (Math.floor(v * gV) + 0.5) / gV;
  }

  const fxFull = u * (buf.width - 1);
  const fyFull = (1.0 - v) * (buf.height - 1);
  const x0 = Math.max(0, Math.min(buf.width - 1, Math.floor(fxFull)));
  const y0 = Math.max(0, Math.min(buf.height - 1, Math.floor(fyFull)));
  const x1 = Math.min(buf.width - 1, x0 + 1);
  const y1 = Math.min(buf.height - 1, y0 + 1);
  const tx = fxFull - x0;
  const ty = fyFull - y0;

  const i00 = (y0 * buf.width + x0) * 4;
  const i10 = (y0 * buf.width + x1) * 4;
  const i01 = (y1 * buf.width + x0) * 4;
  const i11 = (y1 * buf.width + x1) * 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  let r =
    (buf.data[i00] * w00 +
      buf.data[i10] * w10 +
      buf.data[i01] * w01 +
      buf.data[i11] * w11) /
    255;
  let g =
    (buf.data[i00 + 1] * w00 +
      buf.data[i10 + 1] * w10 +
      buf.data[i01 + 1] * w01 +
      buf.data[i11 + 1] * w11) /
    255;
  let b =
    (buf.data[i00 + 2] * w00 +
      buf.data[i10 + 2] * w10 +
      buf.data[i01 + 2] * w01 +
      buf.data[i11 + 2] * w11) /
    255;

  if (mapping.invert) {
    r = 1 - r;
    g = 1 - g;
    b = 1 - b;
  }
  if (Math.abs(mapping.gamma - 1) > 0.01) {
    r = Math.pow(Math.max(1e-4, r), mapping.gamma);
    g = Math.pow(Math.max(1e-4, g), mapping.gamma);
    b = Math.pow(Math.max(1e-4, b), mapping.gamma);
  }
  if (Math.abs(mapping.contrast - 1) > 0.01) {
    r = Math.max(0, Math.min(1, (r - 0.5) * mapping.contrast + 0.5));
    g = Math.max(0, Math.min(1, (g - 0.5) * mapping.contrast + 0.5));
    b = Math.max(0, Math.min(1, (b - 0.5) * mapping.contrast + 0.5));
  }
  return [r, g, b];
}

function unmixAllFilamentWeights(
  rgb: [number, number, number],
  filRgbs: [number, number, number][],
  paletteMode: StudioConfig['ams']['palette_mode'],
  out: Float32Array,
  offset: number
): void {
  const nFil = filRgbs.length;
  const [r, g, b] = rgb;
  if (nFil === 1 || paletteMode === 'monochrome') {
    out[offset] = 0.299 * r + 0.587 * g + 0.114 * b;
    return;
  }
  if (nFil === 2 || paletteMode === 'duotone') {
    const c0 = filRgbs[0];
    const c1 = filRgbs[1];
    const dx = c1[0] - c0[0];
    const dy = c1[1] - c0[1];
    const dz = c1[2] - c0[2];
    const denom = dx * dx + dy * dy + dz * dz;
    let t = 0;
    if (denom > 0.02) {
      t = ((r - c0[0]) * dx + (g - c0[1]) * dy + (b - c0[2]) * dz) / denom;
    } else {
      t = 1.0 - (0.299 * r + 0.587 * g + 0.114 * b);
    }
    t = Math.max(0, Math.min(1, t));
    out[offset] = 1.0 - t;
    out[offset + 1] = t;
    for (let i = 2; i < nFil; i++) out[offset + i] = 0;
    return;
  }

  if (paletteMode === 'cmyw' && nFil >= 4) {
    const c = 1 - r;
    const m = 1 - g;
    const y = 1 - b;
    const w = Math.max(0, Math.min(1, 0.299 * r + 0.587 * g + 0.114 * b));
    const tot = Math.max(1e-4, c + m + y + w);
    out[offset] = c / tot;
    out[offset + 1] = m / tot;
    out[offset + 2] = y / tot;
    out[offset + 3] = w / tot;
    return;
  }

  if (paletteMode === 'cmyk' && nFil >= 4) {
    const k = Math.min(1 - r, 1 - g, 1 - b);
    const invK = Math.max(1e-4, 1 - k);
    const c = Math.max(0, Math.min(1, (1 - r - k * 0.75) / invK));
    const m = Math.max(0, Math.min(1, (1 - g - k * 0.75) / invK));
    const y = Math.max(0, Math.min(1, (1 - b - k * 0.75) / invK));
    const tot = Math.max(1e-4, c + m + y + k);
    out[offset] = c / tot;
    out[offset + 1] = m / tot;
    out[offset + 2] = y / tot;
    out[offset + 3] = k / tot;
    return;
  }

  let tot = 0;
  for (let i = 0; i < nFil; i++) {
    const dr = r - filRgbs[i][0];
    const dg = g - filRgbs[i][1];
    const db = b - filRgbs[i][2];
    const a = Math.exp(-(dr * dr * 1.1 + dg * dg * 1.25 + db * db * 1.0) * 18.0);
    out[offset + i] = a;
    tot += a;
  }
  const inv = 1 / Math.max(1e-6, tot);
  for (let i = 0; i < nFil; i++) out[offset + i] *= inv;
}

function computeGridLockedLayerDelta(
  cellWeights: Float32Array,
  K: number,
  nFil: number,
  activeFilIdx: number,
  cycleRowIdx: number,
  S: number,
  halftone: StudioConfig['halftone'],
  reliefDepth: number,
  isMonochrome: boolean,
  outDelta: Float32Array,
  outTangentTilt: Float32Array,
  slopeMag = 0,
  cellArcWidthMm = 2.0
): void {
  outTangentTilt.fill(0);

  const lobe = new Float32Array(S);
  const tilt = new Float32Array(S);
  for (let s = 0; s < S; s++) {
    const phi = s / S - 0.5;
    lobe[s] = Math.pow(Math.max(0, Math.cos(Math.PI * phi)), 1.35);
    tilt[s] = Math.sin(Math.PI * phi) * 0.62;
  }

  // MODE 3: KOLESNIKOVA EXP. 8 — KNIT GROUND + RIDGE-LOCKED BEADS
  if (halftone.style === 'knit_beads') {
    const knitAmp = halftone.knit_amplitude_mm ?? 0.55;
    const vLoop = 0.55 + 0.45 * Math.cos(2 * Math.PI * (cycleRowIdx * 0.35));

    if (isMonochrome || nFil === 1) {
      for (let k = 0; k < K; k++) {
        const picOn = cellWeights[k] >= 0.52;
        const mOff = k * S;
        for (let s = 0; s < S; s++) {
          const kGround = knitAmp * (0.35 + 0.65 * lobe[s] * vLoop);
          const beadAdd = picOn ? reliefDepth * 1.45 * lobe[s] : 0;
          outDelta[mOff + s] = kGround + beadAdd;
          outTangentTilt[mOff + s] = tilt[s] * (picOn ? 1.0 : 0.55);
        }
      }
      return;
    }

    const cellIsOn = new Uint8Array(K);
    for (let k = 0; k < K; k++) {
      let bestW = -1;
      let win = 0;
      for (let f = 0; f < nFil; f++) {
        if (cellWeights[k * nFil + f] > bestW) {
          bestW = cellWeights[k * nFil + f];
          win = f;
        }
      }
      cellIsOn[k] = win === activeFilIdx ? 1 : 0;
    }

    for (let k = 0; k < K; k++) {
      const on = cellIsOn[k] === 1;
      const prevOn = cellIsOn[(k - 1 + K) % K] === 1;
      const mOff = k * S;
      if (activeFilIdx === 0) {
        if (on) {
          for (let s = 0; s < S; s++) {
            outDelta[mOff + s] = knitAmp * (0.35 + 0.65 * lobe[s] * vLoop);
            outTangentTilt[mOff + s] = tilt[s] * 0.55;
          }
        } else {
          for (let s = 0; s < S; s++) outDelta[mOff + s] = -reliefDepth * 0.65;
        }
      } else {
        if (on) {
          for (let s = 0; s < S; s++) {
            outDelta[mOff + s] =
              knitAmp * 0.45 + (knitAmp * 0.55 + reliefDepth * 1.35) * lobe[s];
            outTangentTilt[mOff + s] = tilt[s];
          }
        } else {
          outDelta[mOff] = prevOn ? knitAmp * 0.25 : -reliefDepth * 0.75;
          for (let s = 1; s < S; s++) outDelta[mOff + s] = -reliefDepth * 0.75;
        }
      }
    }
    return;
  }

  // 1-SPOOL MONOCHROME SCULPTURAL RELIEF
  if (isMonochrome || nFil === 1) {
    for (let k = 0; k < K; k++) {
      const w = cellWeights[k];
      const mOff = k * S;
      if (halftone.style === 'beaded_dots') {
        const on = w >= 0.5;
        for (let s = 0; s < S; s++) {
          outDelta[mOff + s] = on ? reliefDepth * 1.45 * lobe[s] : 0;
          outTangentTilt[mOff + s] = on ? tilt[s] : 0;
        }
      } else {
        const d = w * reliefDepth * 1.8;
        const wPrev = cellWeights[(k - 1 + K) % K];
        const wNext = cellWeights[(k + 1) % K];
        const slopeTilt = Math.max(-0.55, Math.min(0.55, (wNext - wPrev) * 1.2));
        for (let s = 0; s < S; s++) {
          outDelta[mOff + s] = d;
          outTangentTilt[mOff + s] = slopeTilt;
        }
      }
    }
    return;
  }

  // MULTI-SPOOL (2–4 AMS SPOOLS)
  const ditherAmt = halftone.gradient_dither;
  const bayerRow = BAYER_4X4[cycleRowIdx % 4];
  const cellIsOn = new Uint8Array(K);

  for (let k = 0; k < K; k++) {
    const base = k * nFil;
    let winner = 0;
    if (ditherAmt > 1e-3) {
      const thresh = 0.5 + bayerRow[k % 4] * ditherAmt;
      if (nFil === 2) {
        const w1 = cellWeights[base + 1];
        const sharp = Math.min(6.0, 1.0 / Math.max(0.05, ditherAmt));
        const w1Adj = Math.max(0, Math.min(1, 0.5 + (w1 - 0.5) * sharp));
        winner = w1Adj >= thresh ? 1 : 0;
      } else {
        const tc = Math.max(0.02, Math.min(0.98, thresh));
        let cum = 0;
        winner = nFil - 1;
        for (let f = 0; f < nFil; f++) {
          cum += cellWeights[base + f];
          if (cum >= tc) {
            winner = f;
            break;
          }
        }
      }
    } else {
      let bestW = -1;
      for (let f = 0; f < nFil; f++) {
        if (cellWeights[base + f] > bestW) {
          bestW = cellWeights[base + f];
          winner = f;
        }
      }
    }
    cellIsOn[k] = winner === activeFilIdx ? 1 : 0;
  }

  if (halftone.style === 'beaded_dots') {
    const beadProtrude = reliefDepth * 1.25;
    const tuckDepth = reliefDepth * 0.85;
    for (let k = 0; k < K; k++) {
      const on = cellIsOn[k] === 1;
      const prevOn = cellIsOn[(k - 1 + K) % K] === 1;
      const mOff = k * S;
      if (on) {
        for (let s = 0; s < S; s++) {
          outDelta[mOff + s] = beadProtrude * lobe[s];
          outTangentTilt[mOff + s] = tilt[s];
        }
      } else {
        outDelta[mOff] = prevOn ? 0.0 : -tuckDepth;
        for (let s = 1; s < S; s++) outDelta[mOff + s] = -tuckDepth;
      }
    }
    if (halftone.dot_alignment === 'staggered_halftone' && cycleRowIdx % 2 === 1) {
      const shift = Math.floor(S / 2);
      const copyD = new Float32Array(outDelta);
      const copyT = new Float32Array(outTangentTilt);
      const M = K * S;
      for (let i = 0; i < M; i++) {
        outDelta[(i + shift) % M] = copyD[i];
        outTangentTilt[(i + shift) % M] = copyT[i];
      }
    }
    return;
  }

  // TYPE 1: TWO-TRACK CONCENTRIC SMOOTH WEAVE
  // Remove unprintable sub-nozzle 1-column isolated flecks on narrow collars/tips
  if (cellArcWidthMm < 1.35 && K >= 16) {
    const cleaned = new Uint8Array(cellIsOn);
    for (let k = 0; k < K; k++) {
      const prev = cellIsOn[(k - 1 + K) % K];
      const next = cellIsOn[(k + 1) % K];
      if (cellIsOn[k] === 1 && prev === 0 && next === 0) cleaned[k] = 0;
      else if (cellIsOn[k] === 0 && prev === 1 && next === 1) cleaned[k] = 1;
    }
    cellIsOn.set(cleaned);
  }

  const slopeScale = 1.0 / Math.sqrt(1.0 + slopeMag * slopeMag * 0.65);
  const tuckSpan = reliefDepth * 1.15 * slopeScale;
  for (let k = 0; k < K; k++) {
    const on = cellIsOn[k] === 1;
    const prevOn = cellIsOn[(k - 1 + K) % K] === 1;
    const nextOn = cellIsOn[(k + 1) % K] === 1;
    const mOff = k * S;
    const val = on ? 0.0 : -tuckSpan;
    for (let s = 0; s < S; s++) outDelta[mOff + s] = val;
    if (on && !prevOn) {
      outDelta[mOff] = -0.5 * tuckSpan;
      outTangentTilt[mOff] = -0.45;
    }
    if (on && !nextOn) {
      outDelta[mOff + S - 1] = -0.5 * tuckSpan;
      outTangentTilt[mOff + S - 1] = 0.45;
    }
  }
}

export interface PreviewBuildStats {
  trueLayerCount: number;
  previewLayerCount: number;
  columnCount: number;
  estimatedSwaps: number;
  maxWidthMm: number;
  maxDepthMm: number;
}

export interface TopDownLayerSliceData {
  layerNumber: number;
  totalLayers: number;
  zMm: number;
  columnCount: number;
  subPerCol: number;
  baseRadiusMm: number;
  activeHex: string;
  activeName: string;
  prevHex: string;
  prevName: string;
  activeOuterXY: Float32Array;
  prevOuterXY: Float32Array;
  innerXY: Float32Array;
}

export function computeTopDownLayerSlice(
  config: StudioConfig,
  imgBuf: PreviewImageBuffer,
  cutawayRatio: number
): TopDownLayerSliceData {
  const { shape, mapping, ams, halftone, printer } = config;
  const layerH = printer.layer_height_mm;
  const totalLayers = Math.max(8, Math.round(shape.height_mm / layerH));
  const L = Math.max(1, Math.min(totalLayers - 1, Math.round(totalLayers * cutawayRatio) - 1));
  const zMm = (L + 0.5) * layerH;
  const zNorm = Math.min(1, Math.max(0, zMm / shape.height_mm));

  const nFilRaw = Math.max(1, Math.min(4, ams.filaments.length));
  const isMono = nFilRaw === 1 || ams.palette_mode === 'monochrome';
  const nFil = isMono ? 1 : nFilRaw;
  const filRgbs = ams.filaments.slice(0, nFilRaw).map((f) => hexToRgb01(f.hex));

  const aspectX = Math.max(0.3, Math.min(4.0, shape.aspect_x || 1.0));
  const meanCirc = 2 * Math.PI * shape.max_radius_mm * 0.78 * (0.5 * (1 + 1 / Math.max(1, aspectX)));
  let K = Math.max(32, Math.min(220, Math.round(meanCirc / Math.max(0.9, halftone.dot_pitch_mm))));
  if (K % 2 === 1) K++;
  const S = halftone.style === 'beaded_dots' || halftone.style === 'knit_beads' ? 8 : 4;
  const M = K * S;

  const rBaseProf = evaluateProfileRadius(shape.profile_points, zNorm) * shape.max_radius_mm;
  const reliefDepth = Math.min(
    halftone.relief_depth_mm,
    shape.hollow
      ? Math.max(0.16, (shape.wall_thickness_mm - 0.7) / 1.25)
      : halftone.relief_depth_mm
  );

  const adjL = Math.max(0, L - halftone.base_solid_layers);
  const cycleP = Math.floor(adjL / nFil);
  const cellWeights = new Float32Array(K * nFil);
  const du = 0.25 / K;
  for (let k = 0; k < K; k++) {
    const uCenter = (k + 0.5) / K;
    if (mapping.pattern_source === 'draft') {
      const rgb = samplePatternRgb(imgBuf, uCenter, zNorm, mapping, filRgbs, config);
      unmixAllFilamentWeights(rgb, filRgbs, ams.palette_mode, cellWeights, k * nFil);
    } else {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      for (const su of [-du, du]) {
        const u = (uCenter + su + 1) % 1;
        const [sr, sg, sb] = samplePatternRgb(imgBuf, u, zNorm, mapping, filRgbs, config);
        rAcc += sr * 0.5;
        gAcc += sg * 0.5;
        bAcc += sb * 0.5;
      }
      unmixAllFilamentWeights([rAcc, gAcc, bAcc], filRgbs, ams.palette_mode, cellWeights, k * nFil);
    }
  }

  const activeFilIdx = L < halftone.base_solid_layers || isMono ? 0 : adjL % nFil;
  const prevL = Math.max(0, L - 1);
  const prevAdjL = Math.max(0, prevL - halftone.base_solid_layers);
  const prevFilIdx = prevL < halftone.base_solid_layers || isMono ? 0 : prevAdjL % nFil;

  const deltaActive = new Float32Array(M);
  const deltaPrev = new Float32Array(M);
  const dummyTilt = new Float32Array(M);

  if (L >= halftone.base_solid_layers) {
    computeGridLockedLayerDelta(
      cellWeights,
      K,
      nFil,
      activeFilIdx,
      cycleP,
      S,
      halftone,
      reliefDepth,
      isMono,
      deltaActive,
      dummyTilt
    );
  }
  if (prevL >= halftone.base_solid_layers) {
    computeGridLockedLayerDelta(
      cellWeights,
      K,
      nFil,
      prevFilIdx,
      Math.floor(prevAdjL / nFil),
      S,
      halftone,
      reliefDepth,
      isMono,
      deltaPrev,
      dummyTilt
    );
  }

  const activeOuterXY = new Float32Array(M * 2);
  const prevOuterXY = new Float32Array(M * 2);
  const innerXY = new Float32Array(M * 2);
  const twistRad = zNorm * ((shape.twist_deg || 0) * Math.PI) / 180;

  for (let j = 0; j < M; j++) {
    const tn = j / M;
    const rad = tn * Math.PI * 2;
    const ct = Math.cos(rad);
    const st = Math.sin(rad);
    const radTw = rad + twistRad;
    let rb =
      rBaseProf *
      evaluatePolygonMultiplier(radTw, shape.polygon_sides || 0, shape.corner_roundness ?? 0.16);
    if (shape.pleat_count > 0 && shape.pleat_depth_mm > 0.01) {
      const tnTw = (((radTw / (Math.PI * 2)) % 1) + 1) % 1;
      const pp = Math.abs(((tnTw * shape.pleat_count + 0.5) % 1.0) - 0.5) * 2.0;
      rb = Math.max(
        3.0,
        rb -
          shape.pleat_depth_mm * Math.pow(1.0 - pp, 4.0) +
          0.35 * shape.pleat_depth_mm * 0.25 * Math.sin(Math.PI * pp)
      );
    }
    const r0 = rb + deltaActive[j];
    const r1 = rb + deltaPrev[j];
    const ri = shape.hollow ? Math.max(1.2, rb - shape.wall_thickness_mm) : 0;

    activeOuterXY[j * 2] = r0 * ct;
    activeOuterXY[j * 2 + 1] = (r0 / aspectX) * st;
    prevOuterXY[j * 2] = r1 * ct;
    prevOuterXY[j * 2 + 1] = (r1 / aspectX) * st;
    innerXY[j * 2] = ri * ct;
    innerXY[j * 2 + 1] = Math.max(0.8, rb / aspectX - shape.wall_thickness_mm) * st;
  }

  return {
    layerNumber: L + 1,
    totalLayers,
    zMm,
    columnCount: K,
    subPerCol: S,
    baseRadiusMm: rBaseProf,
    activeHex: ams.filaments[activeFilIdx]?.hex ?? '#E8DBB7',
    activeName: ams.filaments[activeFilIdx]?.name ?? 'Spool A1',
    prevHex: ams.filaments[prevFilIdx]?.hex ?? '#9D2235',
    prevName: ams.filaments[prevFilIdx]?.name ?? 'Spool A2',
    activeOuterXY,
    prevOuterXY,
    innerXY,
  };
}

export function buildPhysicalHalftonePreviewGeometry(
  config: StudioConfig,
  imgBuf: PreviewImageBuffer,
  importedMesh: ImportedMeshData | null,
  viewMode: 'halftone' | 'uv_source',
  cutawayRatio: number
): { geometry: THREE.BufferGeometry; stats: PreviewBuildStats } {
  const { shape, mapping, ams, halftone, printer } = config;
  const heightMm = shape.height_mm;
  const maxRadiusMm = shape.max_radius_mm;
  const layerH = printer.layer_height_mm;
  const trueLayerCount = Math.max(8, Math.round(heightMm / layerH));
  const aspectX = Math.max(0.3, Math.min(4.0, shape.aspect_x || 1.0));

  const nFilRaw = Math.max(1, Math.min(4, ams.filaments.length));
  const isMono = nFilRaw === 1 || ams.palette_mode === 'monochrome';
  const nFil = isMono ? 1 : nFilRaw;
  const filRgbs = ams.filaments.slice(0, nFilRaw).map((f) => hexToRgb01(f.hex));

  if (viewMode === 'uv_source') {
    return buildSmoothUvCheckGeometry(
      config,
      imgBuf,
      importedMesh,
      filRgbs,
      cutawayRatio,
      trueLayerCount
    );
  }

  const rawMaxLayers =
    halftone.style === 'beaded_dots' || halftone.style === 'knit_beads' ? 260 : 320;
  const previewTotalLayers = Math.min(
    trueLayerCount,
    Math.max(nFil * 4, Math.floor(rawMaxLayers / nFil) * nFil)
  );
  const stepMm = heightMm / previewTotalLayers;
  const visibleLayers = Math.max(
    2,
    Math.min(previewTotalLayers, Math.round(previewTotalLayers * cutawayRatio))
  );

  const useImported =
    shape.mode === 'imported' &&
    importedMesh !== null &&
    importedMesh.preview_layers.length >= 4;

  const impScaleXY = shape.imported_scale_xy ?? 1.0;
  const impRotRad = ((shape.imported_rotate_z ?? 0) * Math.PI) / 180;
  const impCos = Math.cos(impRotRad);
  const impSin = Math.sin(impRotRad);

  const approxMaxR = useImported
    ? importedMesh!.max_r_over_height * heightMm * impScaleXY
    : maxRadiusMm;
  const meanCirc = 2 * Math.PI * approxMaxR * 0.78 * (0.5 * (1 + 1 / Math.max(1, aspectX)));
  let K = Math.max(32, Math.min(200, Math.round(meanCirc / Math.max(0.9, halftone.dot_pitch_mm))));
  if (K % 2 === 1) K++;

  const S = halftone.style === 'beaded_dots' || halftone.style === 'knit_beads' ? 8 : 4;
  const M = useImported ? importedMesh!.preview_layers[0].xy.length : K * S;
  const effectiveK = useImported ? Math.max(16, Math.floor(M / S)) : K;
  const effectiveS = useImported ? Math.max(1, Math.floor(M / effectiveK)) : S;

  const reliefDepth = Math.min(
    halftone.relief_depth_mm,
    shape.hollow
      ? Math.max(0.16, (shape.wall_thickness_mm - 0.7) / 1.25)
      : halftone.relief_depth_mm
  );
  const subRatio = Math.min(2.0, Math.max(1.0, stepMm / Math.max(0.08, layerH)));
  const visualScale =
    halftone.style === 'beaded_dots' || halftone.style === 'knit_beads' || isMono
      ? 1.0
      : subRatio;
  const maxTuckVisual =
    (halftone.style === 'beaded_dots' ? reliefDepth * 0.85 : reliefDepth * 1.15) * visualScale;

  const vertsPerLayer = 3 * M;
  const outerVertCount = visibleLayers * vertsPerLayer;
  const linerVertCount = (visibleLayers + 1) * M;
  const totalVerts = outerVertCount + linerVertCount + 1;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  const cosT = new Float32Array(M);
  const sinT = new Float32Array(M);
  const thetaNorm = new Float32Array(M);
  for (let j = 0; j < M; j++) {
    const tn = j / M;
    thetaNorm[j] = tn;
    cosT[j] = Math.cos(tn * Math.PI * 2);
    sinT[j] = Math.sin(tn * Math.PI * 2);
  }

  const baseSolidPreview = Math.max(
    1,
    Math.round((halftone.base_solid_layers / trueLayerCount) * previewTotalLayers)
  );

  const nCycles = Math.max(1, Math.ceil((visibleLayers - baseSolidPreview) / nFil));
  const cycleCellWeights = new Float32Array(nCycles * effectiveK * nFil);
  const du = 0.25 / effectiveK;

  for (let P = 0; P < nCycles; P++) {
    const midL = Math.min(visibleLayers - 1, baseSolidPreview + P * nFil + Math.floor(nFil / 2));
    const zNormCycle = Math.min(1, Math.max(0, ((midL + 0.5) * stepMm) / heightMm));
    const rCycle = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNormCycle) * maxRadiusMm
      : approxMaxR;

    for (let k = 0; k < effectiveK; k++) {
      const uCenter = (k + 0.5) / effectiveK;
      if (mapping.pattern_source === 'draft') {
        const rgb = samplePatternRgb(imgBuf, uCenter, zNormCycle, mapping, filRgbs, config);
        unmixAllFilamentWeights(
          rgb,
          filRgbs,
          ams.palette_mode,
          cycleCellWeights,
          (P * effectiveK + k) * nFil
        );
      } else {
        let rAcc = 0;
        let gAcc = 0;
        let bAcc = 0;
        for (const su of [-du, du]) {
          const uSample = (uCenter + su + 1) % 1;
          const radS = uSample * Math.PI * 2;
          const bx = rCycle * Math.cos(radS);
          const by = rCycle * Math.sin(radS);
          let u = uSample;
          let v = zNormCycle;
          if (mapping.projection === 'conical_cap') {
            const rr = Math.hypot(bx, by) / Math.max(1, approxMaxR);
            v = Math.max(0, Math.min(1, 1.0 - 0.65 * rr + 0.35 * zNormCycle));
          } else if (mapping.projection === 'planar') {
            u = Math.max(0, Math.min(1, 0.5 + bx / (2 * Math.max(1, approxMaxR))));
          } else if (mapping.projection === 'spherical') {
            const zc = (zNormCycle - 0.5) * 2 * approxMaxR;
            const r3 = Math.max(1e-4, Math.hypot(bx, by, zc));
            v = Math.asin(Math.max(-1, Math.min(1, zc / r3))) / Math.PI + 0.5;
          }
          const [sr, sg, sb] = samplePatternRgb(imgBuf, u, v, mapping, filRgbs, config);
          rAcc += sr * 0.5;
          gAcc += sg * 0.5;
          bAcc += sb * 0.5;
        }
        unmixAllFilamentWeights(
          [rAcc, gAcc, bAcc],
          filRgbs,
          ams.palette_mode,
          cycleCellWeights,
          (P * effectiveK + k) * nFil
        );
      }
    }
  }

  const layerDelta = new Float32Array(M);
  const layerTilt = new Float32Array(M);
  let maxAbsX = 0;
  let maxAbsY = 0;

  for (let L = 0; L < visibleLayers; L++) {
    const zCenter = (L + 0.5) * stepMm;
    const zNorm = Math.min(1, Math.max(0, zCenter / heightMm));
    const adjL = Math.max(0, L - baseSolidPreview);
    const filIdx = L < baseSolidPreview || isMono ? 0 : adjL % nFil;
    const cycleP = Math.min(nCycles - 1, Math.floor(adjL / nFil));
    const filCol = filRgbs[filIdx];

    const rProf = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNorm) * maxRadiusMm
      : approxMaxR;
    let drDz = 0;
    if (!useImported) {
      const eps = 0.012;
      const rUp = evaluateProfileRadius(shape.profile_points, Math.min(1, zNorm + eps)) * maxRadiusMm;
      const rDn = evaluateProfileRadius(shape.profile_points, Math.max(0, zNorm - eps)) * maxRadiusMm;
      drDz = (rUp - rDn) / Math.max(0.5, Math.min(1, zNorm + eps) * heightMm - Math.max(0, zNorm - eps) * heightMm);
    }
    const slopeMag = Math.abs(drDz);
    const cellArcWidthMm = (2 * Math.PI * Math.max(4, rProf)) / Math.max(1, effectiveK);

    if (L < baseSolidPreview) {
      layerDelta.fill(0);
      layerTilt.fill(0);
    } else {
      const cSlice = cycleCellWeights.subarray(
        cycleP * effectiveK * nFil,
        (cycleP + 1) * effectiveK * nFil
      );
      computeGridLockedLayerDelta(
        cSlice,
        effectiveK,
        nFil,
        filIdx,
        cycleP,
        effectiveS,
        halftone,
        reliefDepth,
        isMono,
        layerDelta,
        layerTilt,
        slopeMag,
        cellArcWidthMm
      );
    }

    let impSlice = null;
    if (useImported) {
      const sArr = importedMesh!.preview_layers;
      const sIdx = Math.min(
        sArr.length - 1,
        Math.max(0, Math.round(zNorm * (sArr.length - 1)))
      );
      impSlice = sArr[sIdx];
    }
    const twistRad = zNorm * ((shape.twist_deg || 0) * Math.PI) / 180;

    const layerBaseVert = L * vertsPerLayer;
    for (let j = 0; j < M; j++) {
      let bx = 0;
      let by = 0;
      let nx = cosT[j];
      let ny = sinT[j];
      const tn = thetaNorm[j];

      if (useImported && impSlice) {
        const rx0 = impSlice.xy[j][0] * heightMm * impScaleXY;
        const ry0 = impSlice.xy[j][1] * heightMm * impScaleXY;
        bx = rx0 * impCos - ry0 * impSin;
        by = rx0 * impSin + ry0 * impCos;
        const nx0 = impSlice.normals[j][0];
        const ny0 = impSlice.normals[j][1];
        nx = nx0 * impCos - ny0 * impSin;
        ny = nx0 * impSin + ny0 * impCos;
      } else {
        const radTw = tn * Math.PI * 2 + twistRad;
        let rb =
          rProf *
          evaluatePolygonMultiplier(
            radTw,
            shape.polygon_sides || 0,
            shape.corner_roundness ?? 0.16
          );
        if (shape.pleat_count > 0 && shape.pleat_depth_mm > 0.01) {
          const tnTw = (((radTw / (Math.PI * 2)) % 1) + 1) % 1;
          const pp = Math.abs(((tnTw * shape.pleat_count + 0.5) % 1.0) - 0.5) * 2.0;
          rb = Math.max(
            3.0,
            rb -
              shape.pleat_depth_mm * Math.pow(1.0 - pp, 4.0) +
              0.35 * shape.pleat_depth_mm * 0.25 * Math.sin(Math.PI * pp)
          );
        }
        bx = rb * nx;
        by = (rb / aspectX) * ny;
      }

      const dN = layerDelta[j];
      const tilt = layerTilt[j];
      const tx = -ny;
      const ty = nx;
      const outNx = nx * Math.cos(tilt) + tx * Math.sin(tilt);
      const outNy = ny * Math.cos(tilt) + ty * Math.sin(tilt);

      const prom = isMono
        ? Math.max(0, Math.min(1, 0.35 + dN / Math.max(0.2, reliefDepth * 2.2)))
        : halftone.style === 'beaded_dots' || halftone.style === 'knit_beads'
        ? Math.max(
            0,
            Math.min(1, (dN + reliefDepth * 0.85) / Math.max(1e-4, reliefDepth * 2.2))
          )
        : Math.max(0, Math.min(1, 1.0 + dN / Math.max(1e-4, reliefDepth * 1.15)));

      const slopeBlend = Math.min(1, slopeMag / 0.45);
      const rawHalfH = isMono
        ? stepMm * 0.52
        : halftone.style === 'beaded_dots' || halftone.style === 'knit_beads'
        ? stepMm * (0.28 + 0.70 * prom)
        : stepMm * (0.25 + 0.56 * prom);
      const halfH = rawHalfH * (1 - slopeBlend) + stepMm * 0.52 * slopeBlend;
      const lipTuck =
        (halftone.style === 'beaded_dots' || halftone.style === 'knit_beads'
          ? 0.16 * prom + 0.04
          : 0.09) *
        (1 - 0.55 * slopeBlend);
      const effVisScale = visualScale * (1 - slopeBlend) + 1.0 * slopeBlend;
      const dVis = dN * effVisScale;

      const eqX = bx + nx * dVis;
      const eqY = by + (ny / Math.max(1, aspectX * 0.5 + 0.5)) * dVis;
      const drBot = -halfH * drDz * 0.92;
      const drTop = halfH * drDz * 0.92;
      const botLipX = bx + nx * (dVis - lipTuck + drBot);
      const botLipY = by + (ny / Math.max(1, aspectX * 0.5 + 0.5)) * (dVis - lipTuck + drBot);
      const topLipX = bx + nx * (dVis - lipTuck + drTop);
      const topLipY = by + (ny / Math.max(1, aspectX * 0.5 + 0.5)) * (dVis - lipTuck + drTop);

      if (Math.abs(eqX) > maxAbsX) maxAbsX = Math.abs(eqX);
      if (Math.abs(eqY) > maxAbsY) maxAbsY = Math.abs(eqY);

      const cavityAo = isMono
        ? 0.65 + 0.35 * prom
        : 0.24 + 0.76 * Math.pow(prom, 0.82);
      const cr = filCol[0] * cavityAo;
      const cg = filCol[1] * cavityAo;
      const cb = filCol[2] * cavityAo;

      const i0 = (layerBaseVert + j) * 3;
      positions[i0] = botLipX;
      positions[i0 + 1] = zCenter - halfH;
      positions[i0 + 2] = -botLipY;
      normals[i0] = outNx * 0.65;
      normals[i0 + 1] = -0.76;
      normals[i0 + 2] = -outNy * 0.65;
      colors[i0] = cr * 0.85;
      colors[i0 + 1] = cg * 0.85;
      colors[i0 + 2] = cb * 0.85;

      const i1 = (layerBaseVert + M + j) * 3;
      positions[i1] = eqX;
      positions[i1 + 1] = zCenter;
      positions[i1 + 2] = -eqY;
      normals[i1] = outNx;
      normals[i1 + 1] = 0.06;
      normals[i1 + 2] = -outNy;
      colors[i1] = cr;
      colors[i1 + 1] = cg;
      colors[i1 + 2] = cb;

      const i2 = (layerBaseVert + 2 * M + j) * 3;
      positions[i2] = topLipX;
      positions[i2 + 1] = zCenter + halfH;
      positions[i2 + 2] = -topLipY;
      normals[i2] = outNx * 0.65;
      normals[i2 + 1] = 0.76;
      normals[i2 + 2] = -outNy * 0.65;
      colors[i2] = cr * 0.94;
      colors[i2 + 1] = cg * 0.94;
      colors[i2 + 2] = cb * 0.94;

      const linerInSet = shape.hollow
        ? Math.max(shape.wall_thickness_mm, maxTuckVisual + 0.2)
        : maxTuckVisual + 0.35;
      const lx = bx - nx * linerInSet;
      const ly = by - ny * Math.min(linerInSet, Math.abs(by) * 0.65);
      const li = (outerVertCount + L * M + j) * 3;
      positions[li] = lx;
      positions[li + 1] = Math.max(shape.hollow ? shape.bottom_thickness_mm : 0, L * stepMm);
      positions[li + 2] = -ly;
      normals[li] = -nx;
      normals[li + 1] = 0;
      normals[li + 2] = ny;
      colors[li] = filCol[0] * 0.82;
      colors[li + 1] = filCol[1] * 0.82;
      colors[li + 2] = filCol[2] * 0.82;

      if (L === visibleLayers - 1) {
        const topLi = (outerVertCount + visibleLayers * M + j) * 3;
        positions[topLi] = lx;
        positions[topLi + 1] = visibleLayers * stepMm;
        positions[topLi + 2] = -ly;
        normals[topLi] = -nx;
        normals[topLi + 1] = 0.2;
        normals[topLi + 2] = ny;
        colors[topLi] = filCol[0] * 0.88;
        colors[topLi + 1] = filCol[1] * 0.88;
        colors[topLi + 2] = filCol[2] * 0.88;
      }
    }
  }

  const quadsCount = visibleLayers * 2 * M + visibleLayers * M + M;
  const indices = new Uint32Array(quadsCount * 6);
  let ptr = 0;

  for (let L = 0; L < visibleLayers; L++) {
    const base = L * vertsPerLayer;
    for (let ring = 0; ring < 2; ring++) {
      const rA = base + ring * M;
      const rB = base + (ring + 1) * M;
      for (let j = 0; j < M; j++) {
        const jn = (j + 1) % M;
        const a = rA + j;
        const b = rA + jn;
        const c = rB + jn;
        const d = rB + j;
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
  }

  for (let L = 0; L < visibleLayers; L++) {
    const rA = outerVertCount + L * M;
    const rB = outerVertCount + (L + 1) * M;
    for (let j = 0; j < M; j++) {
      const jn = (j + 1) % M;
      const a = rA + j;
      const b = rA + jn;
      const c = rB + jn;
      const d = rB + j;
      if (shape.hollow) {
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = a;
        indices[ptr++] = d;
        indices[ptr++] = c;
      } else {
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
  }

  const topLipStart = (visibleLayers - 1) * vertsPerLayer + 2 * M;
  const topLinerStart = outerVertCount + visibleLayers * M;
  if (shape.hollow) {
    for (let j = 0; j < M; j++) {
      const jn = (j + 1) % M;
      const o0 = topLipStart + j;
      const o1 = topLipStart + jn;
      const i0 = topLinerStart + j;
      const i1 = topLinerStart + jn;
      indices[ptr++] = o0;
      indices[ptr++] = o1;
      indices[ptr++] = i1;
      indices[ptr++] = o0;
      indices[ptr++] = i1;
      indices[ptr++] = i0;
    }
  } else {
    const cIdx = outerVertCount + linerVertCount;
    const topFil =
      visibleLayers - 1 < baseSolidPreview || isMono
        ? filRgbs[0]
        : filRgbs[(visibleLayers - 1 - baseSolidPreview) % nFil];
    positions[cIdx * 3] = 0;
    positions[cIdx * 3 + 1] = visibleLayers * stepMm;
    positions[cIdx * 3 + 2] = 0;
    normals[cIdx * 3 + 1] = 1;
    colors[cIdx * 3] = topFil[0];
    colors[cIdx * 3 + 1] = topFil[1];
    colors[cIdx * 3 + 2] = topFil[2];
    for (let j = 0; j < M; j++) {
      const jn = (j + 1) % M;
      indices[ptr++] = cIdx;
      indices[ptr++] = topLipStart + j;
      indices[ptr++] = topLipStart + jn;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(new THREE.BufferAttribute(indices.subarray(0, ptr), 1));

  const baseTrue = Math.min(trueLayerCount, halftone.base_solid_layers);
  const estSwaps = nFil > 1 ? Math.max(0, trueLayerCount - baseTrue - 1) : 0;

  return {
    geometry: geom,
    stats: {
      trueLayerCount,
      previewLayerCount: visibleLayers,
      columnCount: effectiveK,
      estimatedSwaps: estSwaps,
      maxWidthMm: Math.round(maxAbsX * 2),
      maxDepthMm: Math.round(maxAbsY * 2),
    },
  };
}

function buildSmoothUvCheckGeometry(
  config: StudioConfig,
  imgBuf: PreviewImageBuffer,
  importedMesh: ImportedMeshData | null,
  filRgbs: [number, number, number][],
  cutawayRatio: number,
  trueLayerCount: number
): { geometry: THREE.BufferGeometry; stats: PreviewBuildStats } {
  const { shape, mapping, ams, halftone } = config;
  const rows = Math.max(12, Math.round(180 * cutawayRatio));
  const useImported =
    shape.mode === 'imported' && importedMesh && importedMesh.preview_layers.length >= 4;
  const M = useImported ? importedMesh!.preview_layers[0].xy.length : 240;
  const impScaleXY = shape.imported_scale_xy ?? 1.0;
  const approxMaxR = useImported
    ? importedMesh!.max_r_over_height * shape.height_mm * impScaleXY
    : shape.max_radius_mm;
  const aspectX = Math.max(0.3, Math.min(4.0, shape.aspect_x || 1.0));

  const positions = new Float32Array(rows * M * 3);
  const colors = new Float32Array(rows * M * 3);

  for (let r = 0; r < rows; r++) {
    const zNorm = (r / Math.max(1, rows - 1)) * cutawayRatio;
    const zMm = zNorm * shape.height_mm;
    const rProf = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNorm) * shape.max_radius_mm
      : 0;
    const twistRad = zNorm * ((shape.twist_deg || 0) * Math.PI) / 180;
    const impSlice = useImported
      ? importedMesh!.preview_layers[
          Math.min(
            importedMesh!.preview_layers.length - 1,
            Math.round(zNorm * (importedMesh!.preview_layers.length - 1))
          )
        ]
      : null;

    for (let j = 0; j < M; j++) {
      const tn = j / M;
      const ang = tn * Math.PI * 2;
      let bx = 0;
      let by = 0;
      if (useImported && impSlice) {
        bx = impSlice.xy[j][0] * shape.height_mm * impScaleXY;
        by = impSlice.xy[j][1] * shape.height_mm * impScaleXY;
      } else {
        const rb =
          rProf *
          evaluatePolygonMultiplier(
            ang + twistRad,
            shape.polygon_sides || 0,
            shape.corner_roundness ?? 0.16
          );
        bx = rb * Math.cos(ang);
        by = (rb / aspectX) * Math.sin(ang);
      }
      let u = useImported ? ((Math.atan2(by, bx) / (Math.PI * 2)) % 1 + 1) % 1 : tn;
      let v = zNorm;
      if (mapping.projection === 'conical_cap') {
        const rr = Math.hypot(bx, by) / Math.max(1, approxMaxR);
        v = Math.max(0, Math.min(1, 1.0 - 0.65 * rr + 0.35 * zNorm));
      } else if (mapping.projection === 'planar') {
        u = Math.max(0, Math.min(1, 0.5 + bx / (2 * Math.max(1, approxMaxR))));
      }
      const [cr, cg, cb] = samplePatternRgb(imgBuf, u, v, mapping, filRgbs, config);
      const o = (r * M + j) * 3;
      positions[o] = bx;
      positions[o + 1] = zMm;
      positions[o + 2] = -by;
      colors[o] = cr;
      colors[o + 1] = cg;
      colors[o + 2] = cb;
    }
  }

  const indices = new Uint32Array((rows - 1) * M * 6);
  let ptr = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let j = 0; j < M; j++) {
      const jn = (j + 1) % M;
      const a = r * M + j;
      const b = r * M + jn;
      const c = (r + 1) * M + jn;
      const d = (r + 1) * M + j;
      indices[ptr++] = a;
      indices[ptr++] = b;
      indices[ptr++] = c;
      indices[ptr++] = a;
      indices[ptr++] = c;
      indices[ptr++] = d;
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geom.setIndex(new THREE.BufferAttribute(indices, 1));
  geom.computeVertexNormals();

  const nCols = Math.max(32, Math.round((2 * Math.PI * approxMaxR * 0.78) / halftone.dot_pitch_mm));
  return {
    geometry: geom,
    stats: {
      trueLayerCount,
      previewLayerCount: rows,
      columnCount: nCols,
      estimatedSwaps:
        ams.filaments.length > 1 ? trueLayerCount - halftone.base_solid_layers - 1 : 0,
      maxWidthMm: Math.round(approxMaxR * 2),
      maxDepthMm: Math.round((approxMaxR * 2) / aspectX),
    },
  };
}


export interface ClientMeshPart {
  slot: number;
  hex: string;
  verts: number[];
  faces: number[];
}

export interface ClientExportModel {
  parts: ClientMeshPart[];
  layerCount: number;
  layerHeightMm: number;
  heightMm: number;
  diameterMm: number;
  columnCount: number;
  estimatedSwaps: number;
  totalTriangles: number;
}

/**
 * Generates exact watertight per-filament-slot 3D meshes directly in the browser
 * for static GitHub Pages `.3MF` export (mirrors backend/halftone_engine.py 1:1).
 */
export function generateClientLayerParts(
  config: StudioConfig,
  imgBuf: PreviewImageBuffer,
  importedMesh: ImportedMeshData | null
): ClientExportModel {
  const { shape, mapping, ams, halftone, printer } = config;
  const heightMm = shape.height_mm;
  const maxRadiusMm = shape.max_radius_mm;
  const layerH = Math.max(0.08, printer.layer_height_mm || 0.2);
  const wallMm = Math.max(1.2, shape.wall_thickness_mm || 2.0);
  const bottomMm = Math.max(0, shape.bottom_thickness_mm || 0);
  const hollow = Boolean(shape.hollow);
  const aspectX = Math.max(0.3, Math.min(4.0, shape.aspect_x || 1.0));

  const nFilRaw = Math.max(1, Math.min(4, ams.filaments.length));
  const isMono = nFilRaw === 1 || ams.palette_mode === 'monochrome';
  const nFil = isMono ? 1 : nFilRaw;
  const filRgbs = ams.filaments.slice(0, nFilRaw).map((f) => hexToRgb01(f.hex));

  const nLayers = Math.max(8, Math.round(heightMm / layerH));
  const actualHeight = nLayers * layerH;

  const useImported =
    shape.mode === 'imported' &&
    importedMesh !== null &&
    importedMesh.preview_layers.length >= 4;
  const impScaleXY = shape.imported_scale_xy ?? 1.0;
  const impRotRad = ((shape.imported_rotate_z ?? 0) * Math.PI) / 180;
  const impCos = Math.cos(impRotRad);
  const impSin = Math.sin(impRotRad);

  const approxMaxR = useImported
    ? importedMesh!.max_r_over_height * actualHeight * impScaleXY
    : maxRadiusMm;

  const meanCirc =
    2 * Math.PI * approxMaxR * 0.78 * (0.5 * (1 + 1 / Math.max(1, aspectX)));
  let K = Math.max(
    32,
    Math.min(180, Math.round(meanCirc / Math.max(0.9, halftone.dot_pitch_mm)))
  );
  if (K % 2 === 1) K++;
  const S =
    halftone.style === 'beaded_dots' || halftone.style === 'knit_beads' ? 6 : 4;
  const M = useImported ? importedMesh!.preview_layers[0].xy.length : K * S;
  const effectiveK = useImported ? Math.max(16, Math.floor(M / S)) : K;
  const effectiveS = useImported ? Math.max(1, Math.floor(M / effectiveK)) : S;

  const reliefDepth = Math.min(
    halftone.relief_depth_mm,
    hollow ? Math.max(0.16, (wallMm - 0.7) / 1.25) : halftone.relief_depth_mm
  );

  const cosT = new Float32Array(M);
  const sinT = new Float32Array(M);
  const thetaRad = new Float32Array(M);
  for (let j = 0; j < M; j++) {
    const rad = (j / M) * Math.PI * 2;
    thetaRad[j] = rad;
    cosT[j] = Math.cos(rad);
    sinT[j] = Math.sin(rad);
  }

  const baseSolid = Math.max(0, Math.round(halftone.base_solid_layers || 2));
  const nCycles = Math.max(1, Math.ceil((nLayers - baseSolid) / nFil));
  const cycleCellWeights = new Float32Array(nCycles * effectiveK * nFil);
  const du = 0.25 / effectiveK;

  for (let P = 0; P < nCycles; P++) {
    const midL = Math.min(nLayers - 1, baseSolid + P * nFil + Math.floor(nFil / 2));
    const zNormCycle = Math.min(1, Math.max(0, ((midL + 0.5) * layerH) / actualHeight));
    const rCycle = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNormCycle) * maxRadiusMm
      : approxMaxR;

    for (let k = 0; k < effectiveK; k++) {
      const uCenter = (k + 0.5) / effectiveK;
      if (mapping.pattern_source === 'draft') {
        const rgb = samplePatternRgb(imgBuf, uCenter, zNormCycle, mapping, filRgbs, config);
        unmixAllFilamentWeights(
          rgb,
          filRgbs,
          ams.palette_mode,
          cycleCellWeights,
          (P * effectiveK + k) * nFil
        );
      } else {
        let rAcc = 0;
        let gAcc = 0;
        let bAcc = 0;
        for (const su of [-du, du]) {
          const uSample = (uCenter + su + 1) % 1;
          const radS = uSample * Math.PI * 2;
          const bx = rCycle * Math.cos(radS);
          const by = rCycle * Math.sin(radS);
          let u = uSample;
          let v = zNormCycle;
          if (mapping.projection === 'conical_cap') {
            const rr = Math.hypot(bx, by) / Math.max(1, approxMaxR);
            v = Math.max(0, Math.min(1, 1.0 - 0.65 * rr + 0.35 * zNormCycle));
          } else if (mapping.projection === 'planar') {
            u = Math.max(0, Math.min(1, 0.5 + bx / (2 * Math.max(1, approxMaxR))));
          } else if (mapping.projection === 'spherical') {
            const zc = (zNormCycle - 0.5) * 2 * approxMaxR;
            const r3 = Math.max(1e-4, Math.hypot(bx, by, zc));
            v = Math.asin(Math.max(-1, Math.min(1, zc / r3))) / Math.PI + 0.5;
          }
          const [sr, sg, sb] = samplePatternRgb(imgBuf, u, v, mapping, filRgbs, config);
          rAcc += sr * 0.5;
          gAcc += sg * 0.5;
          bAcc += sb * 0.5;
        }
        unmixAllFilamentWeights(
          [rAcc, gAcc, bAcc],
          filRgbs,
          ams.palette_mode,
          cycleCellWeights,
          (P * effectiveK + k) * nFil
        );
      }
    }
  }

  const partBuilders: ClientMeshPart[] = Array.from({ length: nFil }, (_, idx) => ({
    slot: ams.filaments[idx]?.slot ?? idx + 1,
    hex: ams.filaments[idx]?.hex ?? '#FFFFFF',
    verts: [],
    faces: [],
  }));

  const layerDelta = new Float32Array(M);
  const layerTilt = new Float32Array(M);
  const outerX = new Float32Array(M);
  const outerY = new Float32Array(M);
  const innerX = new Float32Array(M);
  const innerY = new Float32Array(M);

  let maxR = 0;
  let swaps = 0;
  let prevFilIdx = -1;

  for (let L = 0; L < nLayers; L++) {
    const z0 = L * layerH;
    const z1 = (L + 1) * layerH;
    const zNorm = Math.min(1, Math.max(0, (z0 + 0.5 * layerH) / actualHeight));
    const adjL = Math.max(0, L - baseSolid);
    const filIdx = L < baseSolid || isMono ? 0 : adjL % nFil;
    if (prevFilIdx >= 0 && filIdx !== prevFilIdx) swaps++;
    prevFilIdx = filIdx;

    const rProfExport = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNorm) * maxRadiusMm
      : approxMaxR;
    let slopeMagExport = 0;
    if (!useImported) {
      const eps = 0.012;
      const rUp = evaluateProfileRadius(shape.profile_points, Math.min(1, zNorm + eps)) * maxRadiusMm;
      const rDn = evaluateProfileRadius(shape.profile_points, Math.max(0, zNorm - eps)) * maxRadiusMm;
      slopeMagExport = Math.abs(
        (rUp - rDn) /
          Math.max(0.5, (Math.min(1, zNorm + eps) - Math.max(0, zNorm - eps)) * actualHeight)
      );
    }
    const cellArcExport = (2 * Math.PI * Math.max(4, rProfExport)) / Math.max(1, effectiveK);

    const cycleP = Math.min(nCycles - 1, Math.floor(adjL / nFil));
    if (L < baseSolid) {
      layerDelta.fill(0);
    } else {
      const cSlice = cycleCellWeights.subarray(
        cycleP * effectiveK * nFil,
        (cycleP + 1) * effectiveK * nFil
      );
      computeGridLockedLayerDelta(
        cSlice,
        effectiveK,
        nFil,
        filIdx,
        cycleP,
        effectiveS,
        halftone,
        reliefDepth,
        isMono,
        layerDelta,
        layerTilt,
        slopeMagExport,
        cellArcExport
      );
    }

    const rProf = !useImported
      ? evaluateProfileRadius(shape.profile_points, zNorm) * maxRadiusMm
      : 0;
    const twistRad = (zNorm * (shape.twist_deg || 0) * Math.PI) / 180;
    const impSlice = useImported
      ? importedMesh!.preview_layers[
          Math.min(
            importedMesh!.preview_layers.length - 1,
            Math.max(0, Math.round(zNorm * (importedMesh!.preview_layers.length - 1)))
          )
        ]
      : null;

    for (let j = 0; j < M; j++) {
      let ox = 0;
      let oy = 0;
      let ix = 0;
      let iy = 0;
      if (useImported && impSlice) {
        const rx = impSlice.xy[j][0] * actualHeight * impScaleXY;
        const ry = impSlice.xy[j][1] * actualHeight * impScaleXY;
        const bx = rx * impCos - ry * impSin;
        const by = rx * impSin + ry * impCos;
        const rnx = impSlice.normals[j][0];
        const rny = impSlice.normals[j][1];
        const nx = rnx * impCos - rny * impSin;
        const ny = rnx * impSin + rny * impCos;
        ox = bx + nx * layerDelta[j];
        oy = by + ny * layerDelta[j];
        ix = bx - nx * wallMm;
        iy = by - ny * wallMm;
      } else {
        const radTw = thetaRad[j] + twistRad;
        let rb =
          rProf *
          evaluatePolygonMultiplier(
            radTw,
            shape.polygon_sides || 0,
            shape.corner_roundness ?? 0.16
          );
        if (shape.pleat_count > 0 && shape.pleat_depth_mm > 0.01) {
          const tnTw = (((radTw / (Math.PI * 2)) % 1) + 1) % 1;
          const pp = Math.abs(((tnTw * shape.pleat_count + 0.5) % 1) - 0.5) * 2;
          rb = Math.max(
            3.0,
            rb -
              shape.pleat_depth_mm * Math.pow(1 - pp, 4) +
              0.35 * shape.pleat_depth_mm * 0.25 * Math.sin(Math.PI * pp)
          );
        }
        const rOut = Math.max(2.0, rb + layerDelta[j]);
        const rIn = Math.max(1.0, rb - wallMm);
        ox = rOut * cosT[j];
        oy = (rOut / aspectX) * sinT[j];
        ix = rIn * cosT[j];
        iy = Math.max(0.8, rb / aspectX - wallMm) * sinT[j];
      }
      outerX[j] = ox;
      outerY[j] = oy;
      innerX[j] = ix;
      innerY[j] = iy;
      const radMag = Math.hypot(ox, oy);
      if (radMag > maxR) maxR = radMag;
    }

    const part = partBuilders[filIdx];
    const verts = part.verts;
    const faces = part.faces;
    const isSolidFloor = !hollow || (bottomMm > 0 && z1 <= bottomMm + 1e-4);
    const vBase = verts.length / 3;

    if (isSolidFloor) {
      // Bottom ring (M) + Top ring (M) + bottom center + top center
      for (let j = 0; j < M; j++) verts.push(outerX[j], outerY[j], z0);
      for (let j = 0; j < M; j++) verts.push(outerX[j], outerY[j], z1);
      const cBot = vBase + 2 * M;
      const cTop = vBase + 2 * M + 1;
      verts.push(0, 0, z0, 0, 0, z1);

      for (let j = 0; j < M; j++) {
        const jn = (j + 1) % M;
        const ob = vBase + j;
        const obn = vBase + jn;
        const ot = vBase + M + j;
        const otn = vBase + M + jn;
        faces.push(ob, obn, otn, ob, otn, ot);
        faces.push(cTop, ot, otn);
        faces.push(cBot, obn, ob);
      }
    } else {
      // Hollow annular slab: outer bottom (0..M-1), outer top (M..2M-1), inner top (2M..3M-1), inner bottom (3M..4M-1)
      for (let j = 0; j < M; j++) verts.push(outerX[j], outerY[j], z0);
      for (let j = 0; j < M; j++) verts.push(outerX[j], outerY[j], z1);
      for (let j = 0; j < M; j++) verts.push(innerX[j], innerY[j], z1);
      for (let j = 0; j < M; j++) verts.push(innerX[j], innerY[j], z0);

      for (let j = 0; j < M; j++) {
        const jn = (j + 1) % M;
        const ob = vBase + j;
        const obn = vBase + jn;
        const ot = vBase + M + j;
        const otn = vBase + M + jn;
        const it = vBase + 2 * M + j;
        const itn = vBase + 2 * M + jn;
        const ib = vBase + 3 * M + j;
        const ibn = vBase + 3 * M + jn;
        // Outer wall
        faces.push(ob, obn, otn, ob, otn, ot);
        // Inner wall
        faces.push(ibn, ib, it, ibn, it, itn);
        // Top rim
        faces.push(ot, otn, itn, ot, itn, it);
        // Bottom rim
        faces.push(ib, ibn, obn, ib, obn, ob);
      }
    }
  }

  const nonEmptyParts = partBuilders.filter((p) => p.faces.length > 0);
  const totalTriangles = nonEmptyParts.reduce((acc, p) => acc + p.faces.length / 3, 0);

  return {
    parts: nonEmptyParts,
    layerCount: nLayers,
    layerHeightMm: layerH,
    heightMm: actualHeight,
    diameterMm: Math.round(maxR * 2),
    columnCount: effectiveK,
    estimatedSwaps: swaps,
    totalTriangles,
  };
}
