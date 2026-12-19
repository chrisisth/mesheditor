export type ShaderMode = 'material' | 'postprocess';

export type ShaderUniformType = 'float' | 'int' | 'color' | 'vec2' | 'vec3' | 'vec4' | 'bool';

export interface ShaderUniformDef {
  name: string;
  label: string;
  type: ShaderUniformType;
  /** Default / current value: number for float/int/bool, '#rrggbb' for color, number[] for vec2/vec3/vec4 */
  value: number | string | number[];
  min?: number;
  max?: number;
  step?: number;
}

export interface ShaderSceneMeshInfo {
  name: string;
  selected: boolean;
  worldCenter: [number, number, number];
  worldMin: [number, number, number];
  worldMax: [number, number, number];
  topCenter: [number, number, number];
  size: [number, number, number];
}

export interface ShaderSceneContext {
  selectedMeshes: ShaderSceneMeshInfo[];
  meshes: ShaderSceneMeshInfo[];
  totalMeshCount: number;
  sceneBounds?: {
    min: [number, number, number];
    max: [number, number, number];
    center: [number, number, number];
    size: [number, number, number];
  };
  camera?: {
    position: [number, number, number];
    target?: [number, number, number];
  };
}

export interface ShaderDefinition {
  id: string;
  name: string;
  mode: ShaderMode;
  description?: string;
  vertexShader: string;
  fragmentShader: string;
  uniforms: ShaderUniformDef[];
  transparent?: boolean;
  backFaceCulling?: boolean;
}

export type ShaderExportPlatform =
  | 'babylon'
  | 'babylon_webgpu'
  | 'three'
  | 'godot'
  | 'unity_urp'
  | 'webgpu_wgsl'
  | 'shadertoy';

export interface ShaderExportFile {
  filename: string;
  language: string;
  content: string;
}

export interface ShaderExportBundle {
  platform: ShaderExportPlatform;
  platformLabel: string;
  usedAI: boolean;
  note?: string;
  files: ShaderExportFile[];
}

export interface ShaderCompileResult {
  success: boolean;
  error?: string;
}

export interface ShaderChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  isError?: boolean;
}

export interface ShaderStudioProjectState {
  version: 1;
  currentMode: ShaderMode;
  selectedShaderId: string | null;
  shaders: ShaderDefinition[];
  /** Map of shaderId -> array of mesh names assigned this Material Shader */
  meshAssignments: Record<string, string[]>;
  /** Active Post-Process shader IDs */
  activePostProcessIds: string[];
}

/**
 * Standard canonical vertex shader for 3D Material shaders in Babylon.js.
 */
export const DEFAULT_MATERIAL_VERTEX_SHADER = `precision highp float;

// Attributes
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;

// Built-in Babylon uniforms
uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;

// Varyings passed to fragment shader
varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

void main(void) {
  vUV = uv;
  vPositionL = position;
  vec4 worldPos = world * vec4(position, 1.0);
  vPositionW = worldPos.xyz;
  vNormalW = normalize(mat3(world) * normal);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

/**
 * Parses a HEX color string ('#rrggbb') into normalized RGB [0..1] components.
 */
export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = String(hex || '#ffffff').trim().replace(/^#/, '');
  const expanded =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, 'f').slice(0, 6);
  const num = parseInt(expanded, 16);
  if (Number.isNaN(num)) return [1, 1, 1];
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

/**
 * Converts normalized RGB [0..1] (or 0..255) components into a '#rrggbb' hex string.
 */
export function rgbNormalizedToHex(r: number, g: number, b: number): string {
  const is255 = r > 1 || g > 1 || b > 1;
  const toByte = (v: number) =>
    Math.max(0, Math.min(255, Math.round(is255 ? v : v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

/**
 * Normalizes a uniform value to match its declared ShaderUniformType.
 * Handles arrays, {x,y,z,w} objects, comma-separated strings, and RGB arrays for colors.
 */
export function normalizeUniformValue(
  type: ShaderUniformType,
  raw: unknown
): number | string | number[] {
  const extractVector = (len: number): number[] => {
    if (Array.isArray(raw)) {
      return Array.from({ length: len }, (_, i) => {
        const n = Number(raw[i]);
        return Number.isFinite(n) ? n : 0;
      });
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const keys = ['x', 'y', 'z', 'w'];
      const altKeys = ['r', 'g', 'b', 'a'];
      return Array.from({ length: len }, (_, i) => {
        const v = obj[keys[i]] ?? obj[altKeys[i]];
        const n = Number(v);
        return Number.isFinite(n) ? n : 0;
      });
    }
    if (typeof raw === 'string') {
      const parts = raw
        .replace(/[()[\]]/g, '')
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      return Array.from({ length: len }, (_, i) => (Number.isFinite(parts[i]) ? parts[i] : 0));
    }
    const single = Number(raw);
    const fill = Number.isFinite(single) ? single : 0;
    return Array.from({ length: len }, () => fill);
  };

  if (type === 'color') {
    if (typeof raw === 'string' && raw.trim().startsWith('#')) {
      const [r, g, b] = hexToRgbNormalized(raw.trim());
      return rgbNormalizedToHex(r, g, b);
    }
    if (Array.isArray(raw) && raw.length >= 3) {
      return rgbNormalizedToHex(Number(raw[0]) || 0, Number(raw[1]) || 0, Number(raw[2]) || 0);
    }
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      const r = Number(obj.r ?? obj.x);
      const g = Number(obj.g ?? obj.y);
      const b = Number(obj.b ?? obj.z);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return rgbNormalizedToHex(r, g, b);
      }
    }
    return '#ffffff';
  }

  if (type === 'vec2') return extractVector(2);
  if (type === 'vec3') return extractVector(3);
  if (type === 'vec4') return extractVector(4);

  if (type === 'bool') {
    if (typeof raw === 'boolean') return raw ? 1 : 0;
    if (typeof raw === 'string') {
      const low = raw.trim().toLowerCase();
      return low === 'true' || low === '1' || low === 'on' ? 1 : 0;
    }
    return Number(raw) ? 1 : 0;
  }

  if (type === 'int') {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.round(n) : 0;
  }

  const n = Number(raw);
  return Number.isFinite(n) ? n : 1.0;
}

/**
 * Sanitizes a shader display name into a filesystem- and identifier-safe slug.
 */
export function sanitizeShaderSlug(name: string): string {
  const slug = String(name || 'custom_shader')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || 'custom_shader';
}

/**
 * Converts a shader name into PascalCase for class/Unity shader naming.
 */
export function toPascalCase(name: string): string {
  const parts = String(name || 'CustomShader')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CustomShader';
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
}
