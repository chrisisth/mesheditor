export type ShaderMode = 'material' | 'postprocess';

export type ShaderUniformType = 'float' | 'color' | 'vec2' | 'vec3' | 'bool';

export interface ShaderUniformDef {
  name: string;
  label: string;
  type: ShaderUniformType;
  /** Default / current value: number for float/bool, '#rrggbb' for color, [x,y] for vec2, [x,y,z] for vec3 */
  value: number | string | number[];
  min?: number;
  max?: number;
  step?: number;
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
