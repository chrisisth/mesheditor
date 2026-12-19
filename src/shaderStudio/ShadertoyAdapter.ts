import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  ShaderDefinition,
  ShaderMode,
} from './ShaderStudioTypes';

/**
 * Detects whether a GLSL snippet uses the Shadertoy `mainImage(out vec4, in vec2)` entry point.
 */
export function isShadertoyCode(code: string): boolean {
  return /void\s+mainImage\s*\(\s*out\s+vec4\s+\w+\s*,\s*(?:in\s+)?vec2\s+\w+\s*\)/.test(code);
}

/**
 * Wraps a pasted Shadertoy fragment shader so it compiles and runs immediately in Babylon.js
 * either as a 3D Material Shader (UV-mapped onto the mesh) or as a Fullscreen Post-Process Shader
 * (with `iChannel0` bound to the live scene `textureSampler`).
 */
export function wrapShadertoyCode(
  rawCode: string,
  mode: ShaderMode,
  name: string = 'Shadertoy Import'
): ShaderDefinition {
  const cleaned = rawCode
    .replace(/#version\s+\d+\s*(?:es)?/gi, '')
    .replace(/^\s*precision\s+(?:lowp|mediump|highp)\s+float\s*;\s*$/gim, '')
    .trim();

  // Replace texture(iChannel0, uv) (GLSL 300 es style used by Shadertoy) with texture2D for WebGL1/2 Babylon compatibility
  const compatBody = cleaned.replace(/\btexture\s*\(\s*iChannel0\s*,/g, 'stSampleChannel0(');

  if (mode === 'postprocess') {
    const fragmentShader = `precision highp float;

varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float uTime;
uniform vec2 uResolution;
uniform float uSpeed;

#define iTime (uTime * uSpeed)
#define iTimeDelta 0.01667
#define iFrame int(uTime * 60.0)
#define iResolution vec3(max(uResolution, vec2(1.0)), 1.0)
#define iMouse vec4(0.0)

vec4 stSampleChannel0(vec2 uv) {
  return texture2D(textureSampler, uv);
}

// --- Shadertoy Source ---
${compatBody}
// --- End Shadertoy Source ---

void main(void) {
  vec4 fragColor = vec4(0.0, 0.0, 0.0, 1.0);
  vec2 fragCoord = vUV * max(uResolution, vec2(1.0));
  mainImage(fragColor, fragCoord);
  gl_FragColor = vec4(fragColor.rgb, 1.0);
}
`;
    return {
      id: `shadertoy_post_${Date.now()}`,
      name,
      mode: 'postprocess',
      description: 'Wrapped Shadertoy fullscreen effect running over the 3D viewport.',
      vertexShader: '',
      fragmentShader,
      uniforms: [
        { name: 'uSpeed', label: 'Time Speed', type: 'float', value: 1.0, min: 0.0, max: 4.0, step: 0.1 },
      ],
    };
  }

  // Material mode: map mesh UV to virtual Shadertoy resolution and provide procedural fallback for iChannel0
  const fragmentShader = `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uCameraPosition;
uniform float uSpeed;
uniform float uUvScale;

#define iTime (uTime * uSpeed)
#define iTimeDelta 0.01667
#define iFrame int(uTime * 60.0)
#define iResolution vec3(512.0, 512.0, 1.0)
#define iMouse vec4(0.0)

vec4 stSampleChannel0(vec2 uv) {
  float h = fract(sin(dot(floor(uv * 256.0), vec2(127.1, 311.7))) * 43758.5453);
  return vec4(vec3(h), 1.0);
}

// --- Shadertoy Source ---
${compatBody}
// --- End Shadertoy Source ---

void main(void) {
  vec4 fragColor = vec4(0.0, 0.0, 0.0, 1.0);
  vec2 fragCoord = fract(vUV * uUvScale) * iResolution.xy;
  mainImage(fragColor, fragCoord);
  gl_FragColor = vec4(fragColor.rgb, 1.0);
}
`;

  return {
    id: `shadertoy_mat_${Date.now()}`,
    name,
    mode: 'material',
    description: 'Wrapped Shadertoy shader mapped onto mesh UVs.',
    transparent: false,
    backFaceCulling: true,
    vertexShader: DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader,
    uniforms: [
      { name: 'uSpeed', label: 'Time Speed', type: 'float', value: 1.0, min: 0.0, max: 4.0, step: 0.1 },
      { name: 'uUvScale', label: 'UV Tiling', type: 'float', value: 1.0, min: 0.25, max: 8.0, step: 0.25 },
    ],
  };
}
