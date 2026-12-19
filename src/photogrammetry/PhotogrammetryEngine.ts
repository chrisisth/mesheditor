import {
  Color3,
  Mesh,
  PBRMaterial,
  RawTexture,
  Scene,
  Texture,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';

export type PhotogrammetryViewTag =
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'front_right'
  | 'back_right'
  | 'back_left'
  | 'front_left'
  | 'top'
  | 'bottom'
  | 'unassigned';

export const REQUIRED_PHOTOGRAMMETRY_TAGS: PhotogrammetryViewTag[] = [
  'front',
  'back',
  'left',
  'right',
];

export const ALL_ASSIGNABLE_PHOTOGRAMMETRY_TAGS: PhotogrammetryViewTag[] = [
  'front',
  'back',
  'left',
  'right',
  'front_right',
  'back_right',
  'back_left',
  'front_left',
  'top',
  'bottom',
];

export const PHOTOGRAMMETRY_TAG_LABELS: Record<PhotogrammetryViewTag, string> = {
  front: 'Front (N)',
  back: 'Back (S)',
  left: 'Left (W)',
  right: 'Right (E)',
  front_right: 'Front-Right (NE)',
  back_right: 'Back-Right (SE)',
  back_left: 'Back-Left (SW)',
  front_left: 'Front-Left (NW)',
  top: 'Top',
  bottom: 'Bottom',
  unassigned: 'Unassigned',
};

export type PhotogrammetryColorMode = 'baked_texture' | 'vertex_colors' | 'none';

export type PhotogrammetryMaskMode = 'auto_border' | 'color_key';

export interface PhotogrammetryMaskOptions {
  mode?: PhotogrammetryMaskMode;
  /** Color distance tolerance 5..180 (default 38) */
  tolerance?: number;
  /** List of RGB [0..255] background key colors used when mode === 'color_key' */
  keyColors?: Array<[number, number, number]>;
  /** When true (default), only mask background pixels connected to image borders */
  edgeConnected?: boolean;
  /** When true, invert foreground/background mask */
  invertMask?: boolean;
}

export interface PhotogrammetryRawViewInput {
  tag: PhotogrammetryViewTag;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** Optional exact horizontal azimuth angle in degrees [0..360) for turntable / walkaround videos */
  azimuthDeg?: number;
}

export interface PhotogrammetryViewCamera {
  /** Unit vector pointing from object origin toward the camera */
  dir: [number, number, number];
  /** Image +U (right) unit axis in world space */
  right: [number, number, number];
  /** Image +V (up) unit axis in world space */
  up: [number, number, number];
}

export interface NormalizedPhotogrammetryView {
  tag: PhotogrammetryViewTag;
  size: number;
  rgba: Uint8ClampedArray;
  mask: Uint8Array;
  /** 2D signed distance field in normalized world units (negative inside, positive outside) */
  sdf: Float32Array;
  camera: PhotogrammetryViewCamera;
}

export interface LocalPhotogrammetryOptions {
  /** 3D voxel grid resolution per axis (32 to 96, default 56) */
  resolution?: number;
  /** Background color distance threshold 0..180 (default 38) */
  backgroundTolerance?: number;
  /** Optional advanced background mask options (color key, edge-connected, invert) */
  maskOptions?: PhotogrammetryMaskOptions;
  /** Elliptical cross-section rounding 0..1 (0 = boxy visual hull, 1 = smooth organic ellipse; default 0.65) */
  organicRounding?: number;
  /** Surface coloring mode: baked UV texture, vertex colors, or none */
  colorMode?: PhotogrammetryColorMode;
  /** Baked texture size in pixels (256, 512, 1024; default 512) */
  textureSize?: number;
  /** Taubin smoothing iterations (default 4) */
  smoothingIterations?: number;
  /** Final mesh height in meters (default 1.5) */
  targetHeight?: number;
  /** Optional mesh name */
  meshName?: string;
}

export interface RawReconstructedMesh {
  positions: Float32Array;
  indices: Uint32Array;
  normals: Float32Array;
  uvs?: Float32Array;
  colors?: Float32Array;
  bakedTextureRgba?: Uint8ClampedArray;
  bakedTextureSize?: number;
}

/**
 * Heuristically detects a view tag from an uploaded filename.
 */
export function autoDetectViewTagFromFilename(filename: string): PhotogrammetryViewTag {
  const lower = filename.toLowerCase().replace(/\.[^.]+$/, '');
  const tokens = lower.split(/[^a-z0-9]+/).filter(Boolean);
  const has = (...words: string[]) => words.some((w) => tokens.includes(w));

  if (has('ne', 'frontright', 'northeast') || (has('front') && has('right'))) return 'front_right';
  if (has('se', 'backright', 'southeast') || (has('back') && has('right'))) return 'back_right';
  if (has('sw', 'backleft', 'southwest') || (has('back') && has('left'))) return 'back_left';
  if (has('nw', 'frontleft', 'northwest') || (has('front') && has('left'))) return 'front_left';

  if (has('front', 'north', 'n', 'vorne', 'vorn', '0', '000')) return 'front';
  if (has('back', 'rear', 'south', 's', 'hinten', '180')) return 'back';
  if (has('left', 'west', 'w', 'links', '270')) return 'left';
  if (has('right', 'east', 'e', 'o', 'ost', 'rechts', '90', '090')) return 'right';
  if (has('top', 'up', 'oben')) return 'top';
  if (has('bottom', 'down', 'unten')) return 'bottom';

  return 'unassigned';
}

export interface WalkaroundFramePlanItem {
  index: number;
  /** Normalized timestamp fraction in [0, 1) */
  timeFraction: number;
  /** Exact horizontal azimuth angle in degrees [0, 360) */
  azimuthDeg: number;
  /** Auto-assigned canonical view tag (cardinals at 0/90/180/270, diagonals if close, else unassigned) */
  tag: PhotogrammetryViewTag;
}

export interface SpriteFrameRect {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotated?: boolean;
  trimmed?: boolean;
  spriteSourceSize?: { x: number; y: number; w: number; h: number };
  sourceSize?: { w: number; h: number };
}

/**
 * Parses a TexturePacker JSON (Hash or Array) atlas definition into normalized sprite frame rects.
 */
export function parseTexturePackerJson(jsonText: string): SpriteFrameRect[] {
  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err: any) {
    throw new Error(`Invalid TexturePacker JSON: ${err?.message || String(err)}`);
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.frames) {
    throw new Error('TexturePacker JSON is missing the top-level "frames" property.');
  }

  const results: SpriteFrameRect[] = [];

  const pushEntry = (name: string, entry: any) => {
    if (!entry || typeof entry !== 'object') return;
    const f = entry.frame;
    if (
      !f ||
      typeof f.x !== 'number' ||
      typeof f.y !== 'number' ||
      typeof f.w !== 'number' ||
      typeof f.h !== 'number' ||
      f.w <= 0 ||
      f.h <= 0
    ) {
      return;
    }
    results.push({
      name: String(name || `sprite_${results.length + 1}`),
      x: Math.max(0, Math.round(f.x)),
      y: Math.max(0, Math.round(f.y)),
      w: Math.round(f.w),
      h: Math.round(f.h),
      rotated: !!entry.rotated,
      trimmed: !!entry.trimmed,
      spriteSourceSize:
        entry.spriteSourceSize &&
        typeof entry.spriteSourceSize.x === 'number' &&
        typeof entry.spriteSourceSize.y === 'number'
          ? {
              x: Math.round(entry.spriteSourceSize.x),
              y: Math.round(entry.spriteSourceSize.y),
              w: Math.round(entry.spriteSourceSize.w ?? f.w),
              h: Math.round(entry.spriteSourceSize.h ?? f.h),
            }
          : undefined,
      sourceSize:
        entry.sourceSize &&
        typeof entry.sourceSize.w === 'number' &&
        typeof entry.sourceSize.h === 'number'
          ? {
              w: Math.round(entry.sourceSize.w),
              h: Math.round(entry.sourceSize.h),
            }
          : undefined,
    });
  };

  if (Array.isArray(parsed.frames)) {
    // TexturePacker JSON (Array) format
    for (let i = 0; i < parsed.frames.length; i++) {
      const item = parsed.frames[i];
      pushEntry(item?.filename || `sprite_${i + 1}`, item);
    }
  } else if (typeof parsed.frames === 'object') {
    // TexturePacker JSON (Hash) format
    for (const [key, value] of Object.entries(parsed.frames)) {
      pushEntry(key, value);
    }
  }

  if (results.length === 0) {
    throw new Error('No valid sprite frame rectangles were found in the TexturePacker JSON.');
  }

  return results;
}

/**
 * Computes uniform grid cell rectangles for slicing a spritesheet image.
 */
export function computeUniformSpriteGridRects(
  imageWidth: number,
  imageHeight: number,
  cellWidth: number,
  cellHeight: number
): SpriteFrameRect[] {
  const cw = Math.max(4, Math.round(cellWidth));
  const ch = Math.max(4, Math.round(cellHeight));
  const cols = Math.floor(imageWidth / cw);
  const rows = Math.floor(imageHeight / ch);

  if (cols <= 0 || rows <= 0) {
    throw new Error(
      `Cell size (${cw}×${ch}) is larger than spritesheet dimensions (${imageWidth}×${imageHeight}).`
    );
  }

  const rects: SpriteFrameRect[] = [];
  let idx = 1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      rects.push({
        name: `sprite_${String(idx).padStart(2, '0')}.png`,
        x: col * cw,
        y: row * ch,
        w: cw,
        h: ch,
      });
      idx++;
    }
  }
  return rects;
}

/**
 * Computes evenly spaced timestamps, exact 360° azimuth angles, and canonical view tags
 * for a walkaround / turntable video.
 */
export function computeWalkaroundFrameSchedule(
  frameCount: number,
  direction: 'cw' | 'ccw' = 'cw'
): WalkaroundFramePlanItem[] {
  const count = Math.max(4, Math.min(60, Math.round(frameCount)));
  const plan: WalkaroundFramePlanItem[] = [];

  for (let i = 0; i < count; i++) {
    const frac = i / count;
    const rawAngle = direction === 'cw' ? frac * 360 : (360 - frac * 360) % 360;
    const azimuthDeg = ((rawAngle % 360) + 360) % 360;
    plan.push({
      index: i,
      timeFraction: frac,
      azimuthDeg,
      tag: 'unassigned',
    });
  }

  // Assign the 4 required cardinal tags to the closest frames to 0°, 90°, 180°, 270°
  const targets: Array<{ tag: PhotogrammetryViewTag; deg: number }> = [
    { tag: 'front', deg: 0 },
    { tag: 'right', deg: 90 },
    { tag: 'back', deg: 180 },
    { tag: 'left', deg: 270 },
  ];
  const used = new Set<number>();
  const angularDist = (a: number, b: number) => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };

  for (const target of targets) {
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < plan.length; i++) {
      if (used.has(i)) continue;
      const dist = angularDist(plan[i].azimuthDeg, target.deg);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      plan[bestIdx].tag = target.tag;
      used.add(bestIdx);
    }
  }

  // Optionally assign diagonal tags if frameCount >= 8 and close to 45/135/225/315
  if (count >= 8) {
    const diagonals: Array<{ tag: PhotogrammetryViewTag; deg: number }> = [
      { tag: 'front_right', deg: 45 },
      { tag: 'back_right', deg: 135 },
      { tag: 'back_left', deg: 225 },
      { tag: 'front_left', deg: 315 },
    ];
    for (const diag of diagonals) {
      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < plan.length; i++) {
        if (used.has(i)) continue;
        const dist = angularDist(plan[i].azimuthDeg, diag.deg);
        if (dist < bestDist && dist <= 23) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        plan[bestIdx].tag = diag.tag;
        used.add(bestIdx);
      }
    }
  }

  return plan;
}

/**
 * Returns the canonical orthographic camera basis for a view tag or custom azimuth angle
 * in Babylon.js coordinates (Y-up).
 */
export function getCameraForViewTag(
  tag: PhotogrammetryViewTag,
  customAzimuthDeg?: number
): PhotogrammetryViewCamera {
  if (typeof customAzimuthDeg === 'number' && Number.isFinite(customAzimuthDeg)) {
    const rad = (customAzimuthDeg * Math.PI) / 180;
    const sinA = Math.sin(rad);
    const cosA = Math.cos(rad);
    return {
      dir: [sinA, 0, -cosA],
      right: [cosA, 0, sinA],
      up: [0, 1, 0],
    };
  }

  if (tag === 'top') {
    return { dir: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1] };
  }
  if (tag === 'bottom') {
    return { dir: [0, -1, 0], right: [1, 0, 0], up: [0, 0, -1] };
  }

  let azimuthDeg = 0;
  switch (tag) {
    case 'front':
      azimuthDeg = 0;
      break;
    case 'front_right':
      azimuthDeg = 45;
      break;
    case 'right':
      azimuthDeg = 90;
      break;
    case 'back_right':
      azimuthDeg = 135;
      break;
    case 'back':
      azimuthDeg = 180;
      break;
    case 'back_left':
      azimuthDeg = 225;
      break;
    case 'left':
      azimuthDeg = 270;
      break;
    case 'front_left':
      azimuthDeg = 315;
      break;
    default:
      azimuthDeg = 0;
      break;
  }

  const rad = (azimuthDeg * Math.PI) / 180;
  const sinA = Math.sin(rad);
  const cosA = Math.cos(rad);
  return {
    dir: [sinA, 0, -cosA],
    right: [cosA, 0, sinA],
    up: [0, 1, 0],
  };
}

/**
 * Parses a hex color string (e.g. "#e8e4dc") into an [R, G, B] tuple.
 */
export function parseHexColorRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Extracts a binary foreground silhouette mask (1 = object, 0 = background) from an RGBA image.
 * Supports:
 * - Transparent PNG alpha channels directly
 * - 'color_key' mode with one or more user-selected RGB background colors (edge-connected or global)
 * - 'auto_border' mode using border-seeded BFS flood-fill
 */
export function extractSilhouetteMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  toleranceOrOptions: number | PhotogrammetryMaskOptions = 38
): Uint8Array {
  const opts: PhotogrammetryMaskOptions =
    typeof toleranceOrOptions === 'number'
      ? { mode: 'auto_border', tolerance: toleranceOrOptions }
      : toleranceOrOptions || {};

  const tolerance = Math.max(2, Math.min(180, opts.tolerance ?? 38));
  const mode: PhotogrammetryMaskMode = opts.mode ?? 'auto_border';
  const keyColors = (opts.keyColors || []).filter((c) => c && c.length === 3);
  const edgeConnected = opts.edgeConnected !== false;
  const invertMask = !!opts.invertMask;

  const total = width * height;
  const mask = new Uint8Array(total);
  if (total === 0) return mask;

  const finalize = (raw: Uint8Array): Uint8Array => {
    const cleaned = cleanupMask(raw, width, height);
    if (invertMask) {
      for (let i = 0; i < cleaned.length; i++) {
        cleaned[i] = cleaned[i] ? 0 : 1;
      }
    }
    return cleaned;
  };

  // 1. Check if image already has meaningful alpha transparency (unless user explicitly uses color_key)
  if (mode === 'auto_border') {
    let transparentCount = 0;
    for (let i = 0; i < total; i++) {
      if (rgba[i * 4 + 3] < 245) transparentCount++;
    }
    if (transparentCount >= total * 0.02) {
      for (let i = 0; i < total; i++) {
        mask[i] = rgba[i * 4 + 3] >= 128 ? 1 : 0;
      }
      return finalize(mask);
    }
  }

  const tolSq = (tolerance * 1.732) ** 2;

  // 2. Explicit Color Key mode (1 or more user-picked background colors)
  if (mode === 'color_key' && keyColors.length > 0) {
    const matchesAnyKey = (idx: number): boolean => {
      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      for (let c = 0; c < keyColors.length; c++) {
        const kc = keyColors[c];
        const dr = r - kc[0];
        const dg = g - kc[1];
        const db = b - kc[2];
        if (dr * dr + dg * dg + db * db <= tolSq) return true;
      }
      return false;
    };

    if (!edgeConnected) {
      // Global chroma-key across the entire image
      for (let i = 0; i < total; i++) {
        mask[i] = matchesAnyKey(i) ? 0 : 1;
      }
      return finalize(mask);
    }

    // Edge-connected BFS flood-fill through any pixel matching any key color
    const visited = new Uint8Array(total);
    const bgFlags = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const enqueueIfKey = (x: number, y: number) => {
      const idx = y * width + x;
      if (visited[idx]) return;
      if (matchesAnyKey(idx)) {
        visited[idx] = 1;
        bgFlags[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < width; x++) {
      enqueueIfKey(x, 0);
      enqueueIfKey(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      enqueueIfKey(0, y);
      enqueueIfKey(width - 1, y);
    }

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx < width - 1 ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy < height - 1 ? cur + width : -1,
      ];
      for (let k = 0; k < 4; k++) {
        const nIdx = neighbors[k];
        if (nIdx < 0 || visited[nIdx]) continue;
        if (matchesAnyKey(nIdx)) {
          visited[nIdx] = 1;
          bgFlags[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }

    for (let i = 0; i < total; i++) {
      mask[i] = bgFlags[i] ? 0 : 1;
    }
    return finalize(mask);
  }

  // 3. Auto border mode: estimate background color from image borders
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let borderCount = 0;
  const sampleBorder = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    sumR += rgba[idx];
    sumG += rgba[idx + 1];
    sumB += rgba[idx + 2];
    borderCount++;
  };
  for (let x = 0; x < width; x++) {
    sampleBorder(x, 0);
    if (height > 1) sampleBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    sampleBorder(0, y);
    if (width > 1) sampleBorder(width - 1, y);
  }
  const bgR = borderCount > 0 ? sumR / borderCount : 255;
  const bgG = borderCount > 0 ? sumG / borderCount : 255;
  const bgB = borderCount > 0 ? sumB / borderCount : 255;

  // Border-seeded BFS flood-fill for background pixels
  const visited = new Uint8Array(total);
  const bgFlags = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const localStepSq = Math.max(18, tolerance * 0.75) ** 2;

  const isCloseToBg = (idx: number): boolean => {
    const p = idx * 4;
    const dr = rgba[p] - bgR;
    const dg = rgba[p + 1] - bgG;
    const db = rgba[p + 2] - bgB;
    return dr * dr + dg * dg + db * db <= tolSq;
  };

  const enqueueBorder = (x: number, y: number) => {
    const idx = y * width + x;
    if (visited[idx]) return;
    if (isCloseToBg(idx)) {
      visited[idx] = 1;
      bgFlags[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueBorder(x, 0);
    enqueueBorder(x, height - 1);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueBorder(0, y);
    enqueueBorder(width - 1, y);
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur - cx) / width;
    const cp = cur * 4;
    const cr = rgba[cp];
    const cg = rgba[cp + 1];
    const cb = rgba[cp + 2];

    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx < width - 1 ? cur + 1 : -1,
      cy > 0 ? cur - width : -1,
      cy < height - 1 ? cur + width : -1,
    ];

    for (let k = 0; k < 4; k++) {
      const nIdx = neighbors[k];
      if (nIdx < 0 || visited[nIdx]) continue;
      if (isCloseToBg(nIdx)) {
        visited[nIdx] = 1;
        bgFlags[nIdx] = 1;
        queue[tail++] = nIdx;
      } else {
        const np = nIdx * 4;
        const dr = rgba[np] - cr;
        const dg = rgba[np + 1] - cg;
        const db = rgba[np + 2] - cb;
        const bdr = rgba[np] - bgR;
        const bdg = rgba[np + 1] - bgG;
        const bdb = rgba[np + 2] - bgB;
        if (
          dr * dr + dg * dg + db * db <= localStepSq &&
          bdr * bdr + bdg * bdg + bdb * bdb <= tolSq * 1.6
        ) {
          visited[nIdx] = 1;
          bgFlags[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      }
    }
  }

  for (let i = 0; i < total; i++) {
    mask[i] = bgFlags[i] ? 0 : 1;
  }

  return finalize(mask);
}

function cleanupMask(mask: Uint8Array, width: number, height: number): Uint8Array {
  if (width < 3 || height < 3) return mask;
  // Closing (dilate -> erode) to fill pinholes, then opening (erode -> dilate) to remove speckles
  const d1 = morphOp(mask, width, height, true);
  const e1 = morphOp(d1, width, height, false);
  const e2 = morphOp(e1, width, height, false);
  return morphOp(e2, width, height, true);
}

function morphOp(
  src: Uint8Array,
  width: number,
  height: number,
  isDilate: boolean
): Uint8Array {
  const dst = new Uint8Array(src.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let val = isDilate ? 0 : 1;
      for (let ny = y0; ny <= y1; ny++) {
        const row = ny * width;
        for (let nx = x0; nx <= x1; nx++) {
          const s = src[row + nx];
          if (isDilate) {
            if (s === 1) {
              val = 1;
              break;
            }
          } else if (s === 0) {
            val = 0;
            break;
          }
        }
        if ((isDilate && val === 1) || (!isDilate && val === 0)) break;
      }
      dst[y * width + x] = val;
    }
  }
  return dst;
}

/**
 * 1D Felzenszwalb-Huttenlocher squared Euclidean distance transform in O(n).
 */
function edt1d(f: Float32Array, n: number, out: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;

  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    out[q] = dq * dq + f[v[k]];
  }
}

/**
 * Computes an exact 2D Signed Distance Field for a square binary silhouette mask.
 * Negative values are inside the object, positive values are outside.
 * Units are normalized to world span [-0.5, 0.5] (1.0 = full image width).
 */
export function compute2DSignedDistanceField(mask: Uint8Array, size: number): Float32Array {
  const INF = 1e12;
  const total = size * size;
  const distOutside = new Float32Array(total);
  const distInside = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    distOutside[i] = mask[i] ? 0 : INF;
    distInside[i] = mask[i] ? INF : 0;
  }

  const run2dEdt = (grid: Float32Array) => {
    const f = new Float32Array(size);
    const out = new Float32Array(size);
    const v = new Int32Array(size);
    const z = new Float32Array(size + 1);

    // Transform columns
    for (let x = 0; x < size; x++) {
      for (let y = 0; y < size; y++) f[y] = grid[y * size + x];
      edt1d(f, size, out, v, z);
      for (let y = 0; y < size; y++) grid[y * size + x] = out[y];
    }
    // Transform rows
    for (let y = 0; y < size; y++) {
      const row = y * size;
      for (let x = 0; x < size; x++) f[x] = grid[row + x];
      edt1d(f, size, out, v, z);
      for (let x = 0; x < size; x++) grid[row + x] = out[x];
    }
  };

  run2dEdt(distOutside);
  run2dEdt(distInside);

  const sdf = new Float32Array(total);
  const invSize = 1 / size;
  for (let i = 0; i < total; i++) {
    const dOut = Math.sqrt(Math.max(0, distOutside[i]));
    const dIn = Math.sqrt(Math.max(0, distInside[i]));
    // Subtract 0.5px so the zero isocontour sits cleanly on the boundary between 0 and 1
    const signedPx = mask[i] ? -(dIn - 0.5) : dOut - 0.5;
    sdf[i] = signedPx * invSize;
  }
  return sdf;
}

/**
 * Normalizes a raw view image & silhouette mask into a centered, uniformly padded square buffer
 * with its precomputed 2D SDF and canonical camera basis.
 */
export function normalizePhotogrammetryView(
  input: PhotogrammetryRawViewInput,
  toleranceOrOptions: number | PhotogrammetryMaskOptions = 38,
  targetSize = 128
): NormalizedPhotogrammetryView {
  const { width, height, rgba, tag } = input;
  const rawMask = extractSilhouetteMask(rgba, width, height, toleranceOrOptions);

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (rawMask[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // Fallback if mask is completely empty: use central 70% box
  if (maxX < minX || maxY < minY) {
    minX = Math.floor(width * 0.15);
    maxX = Math.ceil(width * 0.85);
    minY = Math.floor(height * 0.15);
    maxY = Math.ceil(height * 0.85);
    for (let y = minY; y <= Math.min(height - 1, maxY); y++) {
      for (let x = minX; x <= Math.min(width - 1, maxX); x++) {
        rawMask[y * width + x] = 1;
      }
    }
  }

  const bboxW = Math.max(1, maxX - minX + 1);
  const bboxH = Math.max(1, maxY - minY + 1);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  // Preserve aspect ratio while fitting largest dimension into 84% of targetSize
  const maxDim = Math.max(bboxW, bboxH);
  const scale = maxDim / (targetSize * 0.84);

  const normRgba = new Uint8ClampedArray(targetSize * targetSize * 4);
  const normMask = new Uint8Array(targetSize * targetSize);
  const halfTarget = (targetSize - 1) * 0.5;

  for (let ty = 0; ty < targetSize; ty++) {
    const sy = cy + (ty - halfTarget) * scale;
    const iy = Math.round(sy);
    for (let tx = 0; tx < targetSize; tx++) {
      const sx = cx + (tx - halfTarget) * scale;
      const ix = Math.round(sx);
      const dstIdx = ty * targetSize + tx;
      if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
        const srcIdx = iy * width + ix;
        normMask[dstIdx] = rawMask[srcIdx];
        const sp = srcIdx * 4;
        const dp = dstIdx * 4;
        normRgba[dp] = rgba[sp];
        normRgba[dp + 1] = rgba[sp + 1];
        normRgba[dp + 2] = rgba[sp + 2];
        normRgba[dp + 3] = rawMask[srcIdx] ? 255 : 0;
      }
    }
  }

  const sdf = compute2DSignedDistanceField(normMask, targetSize);

  return {
    tag,
    size: targetSize,
    rgba: normRgba,
    mask: normMask,
    sdf,
    camera: getCameraForViewTag(tag, input.azimuthDeg),
  };
}

function sample2DFloatBilinear(grid: Float32Array, size: number, u: number, v: number): number {
  const fx = u * (size - 1);
  const fy = v * (size - 1);
  if (fx < 0 || fx > size - 1 || fy < 0 || fy > size - 1) {
    // Distance outside image frame
    const dx = fx < 0 ? -fx : fx > size - 1 ? fx - (size - 1) : 0;
    const dy = fy < 0 ? -fy : fy > size - 1 ? fy - (size - 1) : 0;
    const clampedX = Math.max(0, Math.min(size - 1, Math.round(fx)));
    const clampedY = Math.max(0, Math.min(size - 1, Math.round(fy)));
    return Math.max(0, grid[clampedY * size + clampedX]) + Math.hypot(dx, dy) / size;
  }
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(size - 1, x0 + 1);
  const y1 = Math.min(size - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const v00 = grid[y0 * size + x0];
  const v10 = grid[y0 * size + x1];
  const v01 = grid[y1 * size + x0];
  const v11 = grid[y1 * size + x1];
  return (v00 * (1 - tx) + v10 * tx) * (1 - ty) + (v01 * (1 - tx) + v11 * tx) * ty;
}

/**
 * Smooth maximum (CSG intersection of SDFs) to gently round harsh 90-degree visual hull ridges.
 */
function smoothMax(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

/**
 * Computes per-row horizontal extent [center, halfWidth] in normalized [-0.5, 0.5] world units
 * for a set of views sharing the same horizontal axis (e.g. Front/Back for X, Left/Right for Z).
 */
function computeAxisHorizontalProfile(
  views: NormalizedPhotogrammetryView[],
  flipSignByTag: Record<string, number>,
  rows: number
): { center: Float32Array; halfWidth: Float32Array; valid: Uint8Array } {
  const center = new Float32Array(rows);
  const halfWidth = new Float32Array(rows);
  const valid = new Uint8Array(rows);

  if (views.length === 0) return { center, halfWidth, valid };

  for (let ry = 0; ry < rows; ry++) {
    const vNorm = ry / Math.max(1, rows - 1);
    let minCoord = Infinity;
    let maxCoord = -Infinity;

    for (const view of views) {
      const sign = flipSignByTag[view.tag] ?? 1;
      const iy = Math.min(view.size - 1, Math.max(0, Math.round(vNorm * (view.size - 1))));
      const rowOffset = iy * view.size;
      let rowMinPx = view.size;
      let rowMaxPx = -1;
      for (let ix = 0; ix < view.size; ix++) {
        if (view.mask[rowOffset + ix]) {
          if (ix < rowMinPx) rowMinPx = ix;
          if (ix > rowMaxPx) rowMaxPx = ix;
        }
      }
      if (rowMaxPx >= rowMinPx) {
        const u0 = rowMinPx / Math.max(1, view.size - 1) - 0.5;
        const u1 = rowMaxPx / Math.max(1, view.size - 1) - 0.5;
        const c0 = sign * u0;
        const c1 = sign * u1;
        const lo = Math.min(c0, c1);
        const hi = Math.max(c0, c1);
        if (lo < minCoord) minCoord = lo;
        if (hi > maxCoord) maxCoord = hi;
      }
    }

    if (maxCoord > minCoord) {
      center[ry] = (minCoord + maxCoord) * 0.5;
      halfWidth[ry] = Math.max(0.01, (maxCoord - minCoord) * 0.5);
      valid[ry] = 1;
    }
  }

  return { center, halfWidth, valid };
}

/**
 * Builds a 3D Signed Distance Field by intersecting the 2D silhouette SDFs of all tagged views.
 * When `organicRounding > 0`, blends in an elliptical cross-section envelope per horizontal slice
 * so 4-view cardinal silhouettes produce smooth round forms (heads, torsos) instead of boxy 45° corners.
 * Evaluates over [-boundsHalf, +boundsHalf]^3.
 */
export function build3DVisualHullSDF(
  views: NormalizedPhotogrammetryView[],
  resolution = 56,
  boundsHalf = 0.55,
  organicRounding = 0.65
): Float32Array {
  const n = resolution;
  const sdf3d = new Float32Array(n * n * n);
  const step = (boundsHalf * 2) / (n - 1);
  const smoothK = 0.025;
  const rounding = Math.max(0, Math.min(1, organicRounding));

  // Precompute per-row X (Front/Back) and Z (Right/Left) horizontal extents for elliptical rounding
  const fbViews = views.filter((v) => v.tag === 'front' || v.tag === 'back');
  const lrViews = views.filter((v) => v.tag === 'left' || v.tag === 'right');
  const useElliptical = rounding > 0.01 && fbViews.length > 0 && lrViews.length > 0;
  const profileRows = useElliptical ? Math.max(64, views[0]?.size || 96) : 0;
  const xProfile = useElliptical
    ? computeAxisHorizontalProfile(fbViews, { front: 1, back: -1 }, profileRows)
    : null;
  const zProfile = useElliptical
    ? computeAxisHorizontalProfile(lrViews, { right: 1, left: -1 }, profileRows)
    : null;

  for (let iz = 0; iz < n; iz++) {
    const z = -boundsHalf + iz * step;
    const zOffset = iz * n * n;
    for (let iy = 0; iy < n; iy++) {
      const y = -boundsHalf + iy * step;
      const yzOffset = zOffset + iy * n;

      // Look up horizontal ellipse center & radii for this Y slice
      let hasEllipse = false;
      let cx = 0;
      let rx = 0.5;
      let cz = 0;
      let rz = 0.5;
      if (useElliptical && xProfile && zProfile) {
        const vNorm = 0.5 - y;
        if (vNorm >= 0 && vNorm <= 1) {
          const rowIdx = Math.min(
            profileRows - 1,
            Math.max(0, Math.round(vNorm * (profileRows - 1)))
          );
          if (xProfile.valid[rowIdx] && zProfile.valid[rowIdx]) {
            hasEllipse = true;
            cx = xProfile.center[rowIdx];
            rx = xProfile.halfWidth[rowIdx];
            cz = zProfile.center[rowIdx];
            rz = zProfile.halfWidth[rowIdx];
          }
        }
      }

      for (let ix = 0; ix < n; ix++) {
        const x = -boundsHalf + ix * step;

        // Force boundary shell to be strictly positive so the extracted mesh is watertight
        if (ix === 0 || iy === 0 || iz === 0 || ix === n - 1 || iy === n - 1 || iz === n - 1) {
          sdf3d[yzOffset + ix] = 0.25;
          continue;
        }

        let d = -1e6;
        for (let vIdx = 0; vIdx < views.length; vIdx++) {
          const view = views[vIdx];
          const cam = view.camera;
          const projU = x * cam.right[0] + y * cam.right[1] + z * cam.right[2];
          const projV = x * cam.up[0] + y * cam.up[1] + z * cam.up[2];
          // Map [-0.5, 0.5] to [0, 1] (image Y goes top-to-bottom, so invert V)
          const u = projU + 0.5;
          const v = 0.5 - projV;
          const dv = sample2DFloatBilinear(view.sdf, view.size, u, v);
          d = vIdx === 0 ? dv : smoothMax(d, dv, smoothK);
        }

        // Carve boxy 45° corners into a smooth elliptical cross-section when organicRounding > 0
        if (hasEllipse) {
          const nx = (x - cx) / rx;
          const nz = (z - cz) / rz;
          const ellipDist = (Math.hypot(nx, nz) - 1) * Math.min(rx, rz);
          const blended = d + (ellipDist - d) * rounding;
          if (blended > d) {
            d = blended;
          }
        }

        sdf3d[yzOffset + ix] = d;
      }
    }
  }

  return sdf3d;
}

/**
 * Extracts a smooth, watertight, indexed triangle mesh from a 3D SDF using Surface Nets.
 */
export function extractSurfaceNetsMesh(
  sdf: Float32Array,
  resolution: number,
  boundsHalf = 0.55
): { positions: Float32Array; indices: Uint32Array } {
  const n = resolution;
  const cells = n - 1;
  const step = (boundsHalf * 2) / (n - 1);

  const cellVertexIndex = new Int32Array(cells * cells * cells);
  cellVertexIndex.fill(-1);

  const positionsArr: number[] = [];
  const indicesArr: number[] = [];

  const cornerOffsets: [number, number, number][] = [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [1, 1, 0],
    [0, 0, 1],
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 1],
  ];

  const cubeEdges: [number, number][] = [
    [0, 1],
    [2, 3],
    [4, 5],
    [6, 7],
    [0, 2],
    [1, 3],
    [4, 6],
    [5, 7],
    [0, 4],
    [1, 5],
    [2, 6],
    [3, 7],
  ];

  const sdfAt = (x: number, y: number, z: number) => sdf[z * n * n + y * n + x];

  // 1. Generate one vertex per active cell at the average of its edge zero-crossings
  for (let z = 0; z < cells; z++) {
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        let mask = 0;
        const vals = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = cornerOffsets[c];
          const val = sdfAt(x + ox, y + oy, z + oz);
          vals[c] = val;
          if (val <= 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        let crossings = 0;

        for (let e = 0; e < 12; e++) {
          const [c0, c1] = cubeEdges[e];
          const v0 = vals[c0];
          const v1 = vals[c1];
          if ((v0 <= 0) === (v1 <= 0)) continue;
          const denom = v0 - v1;
          const t = Math.abs(denom) > 1e-8 ? v0 / denom : 0.5;
          const clampedT = Math.max(0, Math.min(1, t));
          const [x0, y0, z0] = cornerOffsets[c0];
          const [x1, y1, z1] = cornerOffsets[c1];
          sumX += x0 + (x1 - x0) * clampedT;
          sumY += y0 + (y1 - y0) * clampedT;
          sumZ += z0 + (z1 - z0) * clampedT;
          crossings++;
        }

        if (crossings === 0) continue;
        const vx = -boundsHalf + (x + sumX / crossings) * step;
        const vy = -boundsHalf + (y + sumY / crossings) * step;
        const vz = -boundsHalf + (z + sumZ / crossings) * step;

        const vIdx = positionsArr.length / 3;
        positionsArr.push(vx, vy, vz);
        cellVertexIndex[z * cells * cells + y * cells + x] = vIdx;
      }
    }
  }

  const getCellV = (cx: number, cy: number, cz: number): number => {
    if (cx < 0 || cy < 0 || cz < 0 || cx >= cells || cy >= cells || cz >= cells) return -1;
    return cellVertexIndex[cz * cells * cells + cy * cells + cx];
  };

  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      indicesArr.push(a, c, b, a, d, c);
    } else {
      indicesArr.push(a, b, c, a, c, d);
    }
  };

  // 2. For every interior grid edge with a sign change, emit a quad connecting the 4 adjacent cells
  for (let z = 1; z < n - 1; z++) {
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const s0 = sdfAt(x, y, z) <= 0;

        // Edge along +X: (x,y,z) -> (x+1,y,z)
        if (x < n - 1) {
          const sx = sdfAt(x + 1, y, z) <= 0;
          if (s0 !== sx) {
            emitQuad(
              getCellV(x, y - 1, z - 1),
              getCellV(x, y, z - 1),
              getCellV(x, y, z),
              getCellV(x, y - 1, z),
              !s0
            );
          }
        }

        // Edge along +Y: (x,y,z) -> (x,y+1,z)
        if (y < n - 1) {
          const sy = sdfAt(x, y + 1, z) <= 0;
          if (s0 !== sy) {
            emitQuad(
              getCellV(x - 1, y, z - 1),
              getCellV(x - 1, y, z),
              getCellV(x, y, z),
              getCellV(x, y, z - 1),
              !s0
            );
          }
        }

        // Edge along +Z: (x,y,z) -> (x,y,z+1)
        if (z < n - 1) {
          const sz = sdfAt(x, y, z + 1) <= 0;
          if (s0 !== sz) {
            emitQuad(
              getCellV(x - 1, y - 1, z),
              getCellV(x, y - 1, z),
              getCellV(x, y, z),
              getCellV(x - 1, y, z),
              !s0
            );
          }
        }
      }
    }
  }

  return {
    positions: new Float32Array(positionsArr),
    indices: new Uint32Array(indicesArr),
  };
}

/**
 * Volume-preserving Taubin smoothing (alternating shrink + inflate Laplacian steps).
 */
export function applyTaubinSmoothing(
  positions: Float32Array,
  indices: Uint32Array,
  iterations = 4,
  lambda = 0.5,
  mu = -0.53
): void {
  const vertexCount = positions.length / 3;
  if (vertexCount === 0 || iterations <= 0) return;

  const adj: number[][] = Array.from({ length: vertexCount }, () => []);
  const addEdge = (a: number, b: number) => {
    if (!adj[a].includes(b)) adj[a].push(b);
    if (!adj[b].includes(a)) adj[b].push(a);
  };

  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i];
    const b = indices[i + 1];
    const c = indices[i + 2];
    addEdge(a, b);
    addEdge(b, c);
    addEdge(c, a);
  }

  const tmp = new Float32Array(positions.length);

  const step = (factor: number) => {
    for (let v = 0; v < vertexCount; v++) {
      const neighbors = adj[v];
      const base = v * 3;
      if (neighbors.length === 0) {
        tmp[base] = positions[base];
        tmp[base + 1] = positions[base + 1];
        tmp[base + 2] = positions[base + 2];
        continue;
      }
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (let k = 0; k < neighbors.length; k++) {
        const nb = neighbors[k] * 3;
        ax += positions[nb];
        ay += positions[nb + 1];
        az += positions[nb + 2];
      }
      const inv = 1 / neighbors.length;
      tmp[base] = positions[base] + factor * (ax * inv - positions[base]);
      tmp[base + 1] = positions[base + 1] + factor * (ay * inv - positions[base + 1]);
      tmp[base + 2] = positions[base + 2] + factor * (az * inv - positions[base + 2]);
    }
    positions.set(tmp);
  };

  for (let iter = 0; iter < iterations; iter++) {
    step(lambda);
    step(mu);
  }
}

/**
 * Computes smooth area-weighted vertex normals and ensures outward winding.
 */
export function computeSmoothNormals(
  positions: Float32Array,
  indices: Uint32Array
): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3;
    const i1 = indices[i + 1] * 3;
    const i2 = indices[i + 2] * 3;
    const e1x = positions[i1] - positions[i0];
    const e1y = positions[i1 + 1] - positions[i0 + 1];
    const e1z = positions[i1 + 2] - positions[i0 + 2];
    const e2x = positions[i2] - positions[i0];
    const e2y = positions[i2 + 1] - positions[i0 + 1];
    const e2z = positions[i2 + 2] - positions[i0 + 2];
    // Left-handed Babylon.js cross product for outward normal
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    normals[i0] += nx;
    normals[i0 + 1] += ny;
    normals[i0 + 2] += nz;
    normals[i1] += nx;
    normals[i1 + 1] += ny;
    normals[i1 + 2] += nz;
    normals[i2] += nx;
    normals[i2 + 1] += ny;
    normals[i2 + 2] += nz;
  }

  // Verify overall outward orientation using dot(position, normal)
  let outwardScore = 0;
  for (let i = 0; i < positions.length; i += 3) {
    outwardScore +=
      positions[i] * normals[i] +
      positions[i + 1] * normals[i + 1] +
      positions[i + 2] * normals[i + 2];
  }
  if (outwardScore < 0) {
    // Flip triangle winding and normals
    for (let i = 0; i < indices.length; i += 3) {
      const tmp = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = tmp;
    }
    for (let i = 0; i < normals.length; i++) normals[i] = -normals[i];
  }

  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (len > 1e-8) {
      normals[i] /= len;
      normals[i + 1] /= len;
      normals[i + 2] /= len;
    } else {
      normals[i + 1] = 1;
    }
  }
  return normals;
}

/**
 * Samples blended RGB color [0..1] for a 3D surface point and normal across all tagged views.
 */
export function sampleMultiViewColor(
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
  views: NormalizedPhotogrammetryView[]
): [number, number, number] {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let totalW = 0;

  for (let i = 0; i < views.length; i++) {
    const view = views[i];
    const cam = view.camera;
    const dot = nx * cam.dir[0] + ny * cam.dir[1] + nz * cam.dir[2];
    if (dot <= 0.01) continue;

    const projU = px * cam.right[0] + py * cam.right[1] + pz * cam.right[2];
    const projV = px * cam.up[0] + py * cam.up[1] + pz * cam.up[2];
    const u = Math.max(0, Math.min(1, projU + 0.5));
    const v = Math.max(0, Math.min(1, 0.5 - projV));

    const fx = u * (view.size - 1);
    const fy = v * (view.size - 1);
    const ix = Math.round(fx);
    const iy = Math.round(fy);
    const idx = iy * view.size + ix;

    // Prefer pixels strictly inside the silhouette mask to avoid background color fringe
    const insideFactor = view.mask[idx] ? 1.0 : 0.05;
    const w = Math.pow(dot, 4) * insideFactor;
    if (w <= 1e-6) continue;

    const p = idx * 4;
    sumR += (view.rgba[p] / 255) * w;
    sumG += (view.rgba[p + 1] / 255) * w;
    sumB += (view.rgba[p + 2] / 255) * w;
    totalW += w;
  }

  if (totalW > 1e-6) {
    return [sumR / totalW, sumG / totalW, sumB / totalW];
  }

  // Fallback: nearest view regardless of mask
  let bestDot = -Infinity;
  let bestView = views[0];
  for (let i = 0; i < views.length; i++) {
    const cam = views[i].camera;
    const dot = nx * cam.dir[0] + ny * cam.dir[1] + nz * cam.dir[2];
    if (dot > bestDot) {
      bestDot = dot;
      bestView = views[i];
    }
  }
  const cam = bestView.camera;
  const u = Math.max(0, Math.min(1, px * cam.right[0] + py * cam.right[1] + pz * cam.right[2] + 0.5));
  const v = Math.max(0, Math.min(1, 0.5 - (px * cam.up[0] + py * cam.up[1] + pz * cam.up[2])));
  const ix = Math.round(u * (bestView.size - 1));
  const iy = Math.round(v * (bestView.size - 1));
  const p = (iy * bestView.size + ix) * 4;
  return [bestView.rgba[p] / 255, bestView.rgba[p + 1] / 255, bestView.rgba[p + 2] / 255];
}

/**
 * Generates non-overlapping 6-tile Box-Atlas UVs (splitting vertices per triangle so chart seams are clean)
 * and bakes multi-view camera projections into an RGBA texture buffer.
 */
function buildBoxAtlasAndBakeTexture(
  positions: Float32Array,
  indices: Uint32Array,
  normals: Float32Array,
  views: NormalizedPhotogrammetryView[],
  textureSize: number
): {
  positions: Float32Array;
  indices: Uint32Array;
  normals: Float32Array;
  uvs: Float32Array;
  rgba: Uint8ClampedArray;
} {
  const triCount = indices.length / 3;
  const outPositions = new Float32Array(triCount * 9);
  const outNormals = new Float32Array(triCount * 9);
  const outUvs = new Float32Array(triCount * 6);
  const outIndices = new Uint32Array(triCount * 3);

  // Compute mesh bounds for [0..1] tile normalization
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const spanX = Math.max(1e-4, maxX - minX);
  const spanY = Math.max(1e-4, maxY - minY);
  const spanZ = Math.max(1e-4, maxZ - minZ);

  // 3x2 atlas grid for 6 dominant normal directions: +X, -X, +Y, -Y, +Z, -Z
  const pad = 0.03;
  const tileW = 1 / 3;
  const tileH = 1 / 2;

  const projectToTile = (x: number, y: number, z: number, faceId: number): [number, number] => {
    let lu = 0;
    let lv = 0;
    switch (faceId) {
      case 0: // +X
        lu = (z - minZ) / spanZ;
        lv = (y - minY) / spanY;
        break;
      case 1: // -X
        lu = 1 - (z - minZ) / spanZ;
        lv = (y - minY) / spanY;
        break;
      case 2: // +Y
        lu = (x - minX) / spanX;
        lv = (z - minZ) / spanZ;
        break;
      case 3: // -Y
        lu = (x - minX) / spanX;
        lv = 1 - (z - minZ) / spanZ;
        break;
      case 4: // +Z
        lu = 1 - (x - minX) / spanX;
        lv = (y - minY) / spanY;
        break;
      default: // -Z
        lu = (x - minX) / spanX;
        lv = (y - minY) / spanY;
        break;
    }
    const col = faceId % 3;
    const row = Math.floor(faceId / 3);
    const u = (col + pad + lu * (1 - 2 * pad)) * tileW;
    const v = (row + pad + lv * (1 - 2 * pad)) * tileH;
    return [u, v];
  };

  const rgba = new Uint8ClampedArray(textureSize * textureSize * 4);
  const filled = new Uint8Array(textureSize * textureSize);

  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3];
    const b = indices[t * 3 + 1];
    const c = indices[t * 3 + 2];

    // Dominant triangle normal determines atlas tile
    const fnx = normals[a * 3] + normals[b * 3] + normals[c * 3];
    const fny = normals[a * 3 + 1] + normals[b * 3 + 1] + normals[c * 3 + 1];
    const fnz = normals[a * 3 + 2] + normals[b * 3 + 2] + normals[c * 3 + 2];
    const ax = Math.abs(fnx);
    const ay = Math.abs(fny);
    const az = Math.abs(fnz);

    let faceId = 5;
    if (ax >= ay && ax >= az) faceId = fnx >= 0 ? 0 : 1;
    else if (ay >= ax && ay >= az) faceId = fny >= 0 ? 2 : 3;
    else faceId = fnz >= 0 ? 4 : 5;

    const verts = [a, b, c];
    const uvCoords: [number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const vi = verts[k];
      const outV = t * 3 + k;
      outIndices[outV] = outV;
      const px = positions[vi * 3];
      const py = positions[vi * 3 + 1];
      const pz = positions[vi * 3 + 2];
      outPositions[outV * 3] = px;
      outPositions[outV * 3 + 1] = py;
      outPositions[outV * 3 + 2] = pz;
      outNormals[outV * 3] = normals[vi * 3];
      outNormals[outV * 3 + 1] = normals[vi * 3 + 1];
      outNormals[outV * 3 + 2] = normals[vi * 3 + 2];

      const [u, v] = projectToTile(px, py, pz, faceId);
      outUvs[outV * 2] = u;
      outUvs[outV * 2 + 1] = v;
      uvCoords.push([u, v]);
    }

    // Rasterize triangle into texture atlas
    const x0 = uvCoords[0][0] * (textureSize - 1);
    const y0 = uvCoords[0][1] * (textureSize - 1);
    const x1 = uvCoords[1][0] * (textureSize - 1);
    const y1 = uvCoords[1][1] * (textureSize - 1);
    const x2 = uvCoords[2][0] * (textureSize - 1);
    const y2 = uvCoords[2][1] * (textureSize - 1);

    const minPx = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxPx = Math.min(textureSize - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minPy = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxPy = Math.min(textureSize - 1, Math.ceil(Math.max(y0, y1, y2)));

    const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(denom) < 1e-6) continue;
    const invDenom = 1 / denom;

    for (let py = minPy; py <= maxPy; py++) {
      for (let px = minPx; px <= maxPx; px++) {
        const w0 = ((y1 - y2) * (px - x2) + (x2 - x1) * (py - y2)) * invDenom;
        const w1 = ((y2 - y0) * (px - x2) + (x0 - x2) * (py - y2)) * invDenom;
        const w2 = 1 - w0 - w1;
        if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;

        const wx =
          positions[a * 3] * w0 + positions[b * 3] * w1 + positions[c * 3] * w2;
        const wy =
          positions[a * 3 + 1] * w0 + positions[b * 3 + 1] * w1 + positions[c * 3 + 1] * w2;
        const wz =
          positions[a * 3 + 2] * w0 + positions[b * 3 + 2] * w1 + positions[c * 3 + 2] * w2;

        const nx = normals[a * 3] * w0 + normals[b * 3] * w1 + normals[c * 3] * w2;
        const ny = normals[a * 3 + 1] * w0 + normals[b * 3 + 1] * w1 + normals[c * 3 + 1] * w2;
        const nz = normals[a * 3 + 2] * w0 + normals[b * 3 + 2] * w1 + normals[c * 3 + 2] * w2;
        const nLen = Math.hypot(nx, ny, nz) || 1;

        const [r, g, bl] = sampleMultiViewColor(wx, wy, wz, nx / nLen, ny / nLen, nz / nLen, views);
        const texIdx = py * textureSize + px;
        filled[texIdx] = 1;
        const p = texIdx * 4;
        rgba[p] = Math.round(Math.max(0, Math.min(1, r)) * 255);
        rgba[p + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
        rgba[p + 2] = Math.round(Math.max(0, Math.min(1, bl)) * 255);
        rgba[p + 3] = 255;
      }
    }
  }

  // Gutter dilation (2 passes) to prevent black UV seam bleeding
  for (let pass = 0; pass < 2; pass++) {
    const nextFilled = new Uint8Array(filled);
    for (let y = 0; y < textureSize; y++) {
      for (let x = 0; x < textureSize; x++) {
        const idx = y * textureSize + x;
        if (filled[idx]) continue;
        let sr = 0,
          sg = 0,
          sb = 0,
          cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= textureSize) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= textureSize) continue;
            const nIdx = ny * textureSize + nx;
            if (filled[nIdx]) {
              const np = nIdx * 4;
              sr += rgba[np];
              sg += rgba[np + 1];
              sb += rgba[np + 2];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          const p = idx * 4;
          rgba[p] = Math.round(sr / cnt);
          rgba[p + 1] = Math.round(sg / cnt);
          rgba[p + 2] = Math.round(sb / cnt);
          rgba[p + 3] = 255;
          nextFilled[idx] = 1;
        }
      }
    }
    filled.set(nextFilled);
  }

  // Ensure any remaining unfilled background texels have opaque neutral alpha
  for (let i = 0; i < textureSize * textureSize; i++) {
    if (!filled[i]) {
      const p = i * 4;
      rgba[p] = 160;
      rgba[p + 1] = 160;
      rgba[p + 2] = 160;
      rgba[p + 3] = 255;
    }
  }

  return {
    positions: outPositions,
    indices: outIndices,
    normals: outNormals,
    uvs: outUvs,
    rgba,
  };
}

/**
 * Pure geometry/texture reconstruction pipeline (independent of Babylon.js Scene, ideal for testing).
 */
export function reconstructLocalPhotogrammetryData(
  rawViews: PhotogrammetryRawViewInput[],
  options: LocalPhotogrammetryOptions = {}
): RawReconstructedMesh {
  // Include all tagged views as well as walkaround frames that carry an exact azimuthDeg
  const activeViews = rawViews.filter(
    (v) =>
      v.tag !== 'unassigned' ||
      (typeof v.azimuthDeg === 'number' && Number.isFinite(v.azimuthDeg))
  );
  for (const req of REQUIRED_PHOTOGRAMMETRY_TAGS) {
    if (!activeViews.some((v) => v.tag === req)) {
      throw new Error(
        `Missing required view tag "${PHOTOGRAMMETRY_TAG_LABELS[req]}". All 4 cardinal views (Front, Back, Left, Right) must be assigned.`
      );
    }
  }

  const resolution = Math.max(24, Math.min(96, Math.round(options.resolution ?? 52)));
  const tolerance = Math.max(2, Math.min(180, options.maskOptions?.tolerance ?? options.backgroundTolerance ?? 38));
  const maskOptions: PhotogrammetryMaskOptions = {
    ...(options.maskOptions || {}),
    tolerance,
  };
  const smoothingIterations = Math.max(0, Math.min(12, options.smoothingIterations ?? 4));
  const colorMode: PhotogrammetryColorMode = options.colorMode ?? 'baked_texture';
  const textureSize = options.textureSize ?? 512;
  const targetHeight = options.targetHeight ?? 1.5;

  const normalizedViews = activeViews.map((v) =>
    normalizePhotogrammetryView(v, maskOptions, Math.max(96, resolution * 2))
  );

  const organicRounding = Math.max(0, Math.min(1, options.organicRounding ?? 0.65));
  const sdf3d = build3DVisualHullSDF(normalizedViews, resolution, 0.55, organicRounding);
  const { positions, indices } = extractSurfaceNetsMesh(sdf3d, resolution, 0.55);

  if (positions.length === 0 || indices.length === 0) {
    throw new Error(
      'Local silhouette reconstruction produced an empty volume. Try adjusting the Background Tolerance slider or checking the silhouette masks.'
    );
  }

  applyTaubinSmoothing(positions, indices, smoothingIterations);
  const normals = computeSmoothNormals(positions, indices);

  // Sample colors/textures in normalized [-0.5, 0.5] coordinate space BEFORE rescaling to targetHeight
  let finalPositions = positions;
  let finalIndices = indices;
  let finalNormals = normals;
  let finalUvs: Float32Array | undefined;
  let finalColors: Float32Array | undefined;
  let bakedTextureRgba: Uint8ClampedArray | undefined;
  let bakedTextureSize: number | undefined;

  if (colorMode === 'vertex_colors') {
    const vCount = positions.length / 3;
    finalColors = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) {
      const [r, g, b] = sampleMultiViewColor(
        positions[i * 3],
        positions[i * 3 + 1],
        positions[i * 3 + 2],
        normals[i * 3],
        normals[i * 3 + 1],
        normals[i * 3 + 2],
        normalizedViews
      );
      finalColors[i * 4] = r;
      finalColors[i * 4 + 1] = g;
      finalColors[i * 4 + 2] = b;
      finalColors[i * 4 + 3] = 1.0;
    }
  } else if (colorMode === 'baked_texture') {
    const baked = buildBoxAtlasAndBakeTexture(
      positions,
      indices,
      normals,
      normalizedViews,
      textureSize
    );
    finalPositions = baked.positions;
    finalIndices = baked.indices;
    finalNormals = baked.normals;
    finalUvs = baked.uvs;
    bakedTextureRgba = baked.rgba;
    bakedTextureSize = textureSize;
  }

  // Scale to targetHeight and ground at Y = 0
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < finalPositions.length; i += 3) {
    const x = finalPositions[i];
    const y = finalPositions[i + 1];
    const z = finalPositions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const currentHeight = Math.max(1e-4, maxY - minY);
  const scaleFactor = targetHeight / currentHeight;
  const centerX = (minX + maxX) * 0.5;
  const centerZ = (minZ + maxZ) * 0.5;

  for (let i = 0; i < finalPositions.length; i += 3) {
    finalPositions[i] = (finalPositions[i] - centerX) * scaleFactor;
    finalPositions[i + 1] = (finalPositions[i + 1] - minY) * scaleFactor;
    finalPositions[i + 2] = (finalPositions[i + 2] - centerZ) * scaleFactor;
  }

  return {
    positions: finalPositions,
    indices: finalIndices,
    normals: finalNormals,
    uvs: finalUvs,
    colors: finalColors,
    bakedTextureRgba,
    bakedTextureSize,
  };
}

/**
 * Reconstructs a Babylon.js Mesh from tagged multi-view images using the local SDF engine.
 */
export function buildLocalPhotogrammetryMesh(
  scene: Scene,
  rawViews: PhotogrammetryRawViewInput[],
  options: LocalPhotogrammetryOptions = {}
): Mesh {
  const data = reconstructLocalPhotogrammetryData(rawViews, options);
  const meshName = options.meshName?.trim() || `photogrammetry_mesh_${Date.now()}`;
  const mesh = new Mesh(meshName, scene);

  const vd = new VertexData();
  vd.positions = Array.from(data.positions);
  vd.indices = Array.from(data.indices);
  vd.normals = Array.from(data.normals);
  if (data.uvs) {
    vd.uvs = Array.from(data.uvs);
  }
  if (data.colors) {
    vd.colors = Array.from(data.colors);
  }
  vd.applyToMesh(mesh, true);

  const mat = new PBRMaterial(`${meshName}_mat`, scene);
  mat.roughness = 0.72;
  mat.metallic = 0.05;
  mat.backFaceCulling = false;

  if (data.bakedTextureRgba && data.bakedTextureSize) {
    const tex = RawTexture.CreateRGBATexture(
      data.bakedTextureRgba,
      data.bakedTextureSize,
      data.bakedTextureSize,
      scene,
      true,
      false,
      Texture.TRILINEAR_SAMPLINGMODE
    );
    tex.name = `${meshName}_albedo`;
    mat.albedoTexture = tex;
    mat.albedoColor = Color3.White();
  } else if (data.colors) {
    mat.albedoColor = Color3.White();
    mesh.useVertexColors = true;
    if (!mesh.isVerticesDataPresent(VertexBuffer.ColorKind)) {
      mesh.setVerticesData(VertexBuffer.ColorKind, Array.from(data.colors), true);
    }
  } else {
    mat.albedoColor = new Color3(0.76, 0.78, 0.82);
  }

  mesh.material = mat;
  mesh.refreshBoundingInfo();
  return mesh;
}

/**
 * Projects multi-view colors (either as a baked 6-tile Box-Atlas PBR texture or Vertex Colors)
 * onto an existing untextured Babylon.js mesh (e.g. a white_mesh.glb returned by Hunyuan3D
 * when running with --disable_tex on macOS).
 */
export function applyMultiViewColoringToMesh(
  mesh: Mesh,
  rawViews: PhotogrammetryRawViewInput[],
  options: {
    colorMode: PhotogrammetryColorMode;
    textureSize?: number;
    maskOptions?: PhotogrammetryMaskOptions;
  }
): void {
  if (options.colorMode === 'none') return;

  const activeViews = rawViews.filter(
    (v) =>
      v.tag !== 'unassigned' ||
      (typeof v.azimuthDeg === 'number' && Number.isFinite(v.azimuthDeg))
  );
  if (activeViews.length === 0) return;

  const rawPos = mesh.getVerticesData(VertexBuffer.PositionKind);
  const rawInd = mesh.getIndices();
  if (!rawPos || rawPos.length === 0 || !rawInd || rawInd.length === 0) return;

  const positions = new Float32Array(rawPos);
  const indices = new Uint32Array(rawInd);
  const rawNorm = mesh.getVerticesData(VertexBuffer.NormalKind);
  const normals =
    rawNorm && rawNorm.length === positions.length
      ? new Float32Array(rawNorm)
      : computeSmoothNormals(positions, indices);

  // Normalize vertex coordinates into [-0.42, 0.42] matching NormalizedPhotogrammetryView space
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    const z = positions[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const maxSpan = Math.max(1e-4, maxX - minX, maxY - minY, maxZ - minZ);
  const normScale = 0.84 / maxSpan;

  const normPositions = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    normPositions[i] = (positions[i] - cx) * normScale;
    normPositions[i + 1] = (positions[i + 1] - cy) * normScale;
    normPositions[i + 2] = (positions[i + 2] - cz) * normScale;
  }

  const normalizedViews = activeViews.map((v) =>
    normalizePhotogrammetryView(v, options.maskOptions ?? 38, 128)
  );
  const scene = mesh.getScene();

  if (options.colorMode === 'vertex_colors') {
    const vCount = positions.length / 3;
    const colors = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) {
      const [r, g, b] = sampleMultiViewColor(
        normPositions[i * 3],
        normPositions[i * 3 + 1],
        normPositions[i * 3 + 2],
        normals[i * 3],
        normals[i * 3 + 1],
        normals[i * 3 + 2],
        normalizedViews
      );
      colors[i * 4] = r;
      colors[i * 4 + 1] = g;
      colors[i * 4 + 2] = b;
      colors[i * 4 + 3] = 1.0;
    }
    mesh.setVerticesData(VertexBuffer.ColorKind, Array.from(colors), true);
    mesh.useVertexColors = true;
    const mat = new PBRMaterial(`${mesh.name}_mv_vcol_mat`, scene);
    mat.albedoColor = Color3.White();
    mat.roughness = 0.72;
    mat.metallic = 0.05;
    mat.backFaceCulling = false;
    mesh.material = mat;
    return;
  }

  // Baked UV texture mode
  const textureSize = options.textureSize ?? 512;
  const baked = buildBoxAtlasAndBakeTexture(
    normPositions,
    indices,
    normals,
    normalizedViews,
    textureSize
  );

  // Map split triangle vertices back to original mesh world coordinates
  const invScale = 1 / normScale;
  const worldPositions = new Float32Array(baked.positions.length);
  for (let i = 0; i < baked.positions.length; i += 3) {
    worldPositions[i] = baked.positions[i] * invScale + cx;
    worldPositions[i + 1] = baked.positions[i + 1] * invScale + cy;
    worldPositions[i + 2] = baked.positions[i + 2] * invScale + cz;
  }

  const vd = new VertexData();
  vd.positions = Array.from(worldPositions);
  vd.indices = Array.from(baked.indices);
  vd.normals = Array.from(baked.normals);
  vd.uvs = Array.from(baked.uvs);
  vd.applyToMesh(mesh, true);

  const tex = RawTexture.CreateRGBATexture(
    baked.rgba,
    textureSize,
    textureSize,
    scene,
    true,
    false,
    Texture.TRILINEAR_SAMPLINGMODE
  );
  tex.name = `${mesh.name}_mv_albedo`;

  const mat = new PBRMaterial(`${mesh.name}_mv_tex_mat`, scene);
  mat.albedoTexture = tex;
  mat.albedoColor = Color3.White();
  mat.roughness = 0.72;
  mat.metallic = 0.05;
  mat.backFaceCulling = false;
  mesh.material = mat;
  mesh.refreshBoundingInfo();
}
