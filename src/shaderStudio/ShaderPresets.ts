import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  ShaderDefinition,
  ShaderMode,
} from './ShaderStudioTypes';

export const BUILTIN_SHADER_PRESETS: ShaderDefinition[] = [
  // =========================================================================
  // MATERIAL SHADERS (3D Mesh Surface)
  // =========================================================================
  {
    id: 'hologram',
    name: 'Sci-Fi Hologram',
    mode: 'material',
    description: 'Animated Fresnel hologram with scrolling scanlines and subtle flicker.',
    transparent: true,
    backFaceCulling: false,
    vertexShader: DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader: `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform float uTime;
uniform vec3 uCameraPosition;
uniform vec3 uColor;
uniform float uScanlineDensity;
uniform float uSpeed;
uniform float uFresnelPower;
uniform float uOpacity;

void main(void) {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(uCameraPosition - vPositionW);
  float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), uFresnelPower);

  float scan = 0.5 + 0.5 * sin(vPositionW.y * uScanlineDensity - uTime * uSpeed * 4.0);
  scan = smoothstep(0.25, 0.95, scan);

  float pulse = 0.88 + 0.12 * sin(uTime * uSpeed * 8.0 + vPositionW.y * 3.0);
  float intensity = (0.28 + fresnel * 1.4) * (0.65 + 0.35 * scan) * pulse;

  vec3 col = uColor * intensity + vec3(0.4, 0.9, 1.0) * fresnel * 0.35;
  float alpha = clamp((0.2 + fresnel * 0.8) * uOpacity * (0.7 + 0.3 * scan), 0.05, 1.0);
  gl_FragColor = vec4(col, alpha);
}
`,
    uniforms: [
      { name: 'uColor', label: 'Hologram Color', type: 'color', value: '#00e5ff' },
      { name: 'uScanlineDensity', label: 'Scanline Density', type: 'float', value: 36.0, min: 4, max: 120, step: 1 },
      { name: 'uSpeed', label: 'Animation Speed', type: 'float', value: 1.5, min: 0, max: 6, step: 0.1 },
      { name: 'uFresnelPower', label: 'Fresnel Rim Power', type: 'float', value: 2.4, min: 0.5, max: 6, step: 0.1 },
      { name: 'uOpacity', label: 'Opacity', type: 'float', value: 0.85, min: 0.1, max: 1.0, step: 0.05 },
    ],
  },

  {
    id: 'stylized_toon',
    name: 'Stylized Toon / Cel',
    mode: 'material',
    description: 'Stepped cel-shaded lighting with crisp rim highlight and warm/cool shadow tint.',
    transparent: false,
    backFaceCulling: true,
    vertexShader: DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader: `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform float uTime;
uniform vec3 uCameraPosition;
uniform vec3 uBaseColor;
uniform vec3 uShadowColor;
uniform vec3 uRimColor;
uniform float uBands;
uniform float uRimStrength;

void main(void) {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(uCameraPosition - vPositionW);
  vec3 L = normalize(vec3(0.6, 0.9, 0.5));

  float ndl = dot(N, L) * 0.5 + 0.5;
  float stepped = floor(ndl * max(uBands, 2.0)) / max(uBands - 1.0, 1.0);
  stepped = clamp(stepped, 0.0, 1.0);

  vec3 diffuse = mix(uShadowColor, uBaseColor, stepped);

  vec3 H = normalize(L + V);
  float spec = smoothstep(0.92, 0.96, max(dot(N, H), 0.0));
  float rim = smoothstep(0.55, 0.85, 1.0 - max(dot(N, V), 0.0)) * uRimStrength;

  vec3 finalColor = diffuse + vec3(0.35) * spec + uRimColor * rim;
  gl_FragColor = vec4(finalColor, 1.0);
}
`,
    uniforms: [
      { name: 'uBaseColor', label: 'Base Color', type: 'color', value: '#ff6b4a' },
      { name: 'uShadowColor', label: 'Shadow Color', type: 'color', value: '#3b2454' },
      { name: 'uRimColor', label: 'Rim Highlight', type: 'color', value: '#ffe082' },
      { name: 'uBands', label: 'Shading Bands', type: 'float', value: 4.0, min: 2, max: 8, step: 1 },
      { name: 'uRimStrength', label: 'Rim Strength', type: 'float', value: 0.65, min: 0, max: 1.5, step: 0.05 },
    ],
  },

  {
    id: 'procedural_marble',
    name: 'Procedural Marble (Bake-Ready)',
    mode: 'material',
    description: 'UV-mapped procedural veined marble ideal for baking directly into a GLB PBR texture.',
    transparent: false,
    backFaceCulling: true,
    vertexShader: DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader: `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform vec3 uBaseColor;
uniform vec3 uVeinColor;
uniform vec3 uAccentColor;
uniform float uScale;
uniform float uTurbulence;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}

void main(void) {
  vec2 p = vUV * uScale;
  float n = fbm(p + fbm(p * 1.5));
  float veinPattern = sin((p.x + p.y * 0.7) * 3.14159 + n * uTurbulence * 6.0);
  float vein = 1.0 - abs(veinPattern);
  float sharpVein = pow(clamp(vein, 0.0, 1.0), 6.0);
  float softVein = pow(clamp(vein, 0.0, 1.0), 2.0);

  vec3 col = mix(uBaseColor, uVeinColor, softVein * 0.65);
  col = mix(col, uAccentColor, sharpVein * 0.85);
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: [
      { name: 'uBaseColor', label: 'Stone Base', type: 'color', value: '#e8e4dc' },
      { name: 'uVeinColor', label: 'Vein Color', type: 'color', value: '#4a5568' },
      { name: 'uAccentColor', label: 'Gold Accent', type: 'color', value: '#d4af37' },
      { name: 'uScale', label: 'Pattern Scale', type: 'float', value: 4.5, min: 1, max: 16, step: 0.25 },
      { name: 'uTurbulence', label: 'Turbulence', type: 'float', value: 1.4, min: 0.2, max: 4.0, step: 0.1 },
    ],
  },

  {
    id: 'molten_lava',
    name: 'Molten Lava & Crust',
    mode: 'material',
    description: 'Animated FBM molten magma veins glowing through cooled volcanic rock.',
    transparent: false,
    backFaceCulling: true,
    vertexShader: `precision highp float;

attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;

uniform mat4 world;
uniform mat4 worldViewProjection;
uniform float uTime;
uniform float uSpeed;
uniform float uPulseHeight;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

void main(void) {
  vUV = uv;
  float wave = sin(position.x * 4.0 + uTime * uSpeed) * cos(position.z * 4.0 - uTime * uSpeed * 0.7);
  vec3 displaced = position + normal * (wave * uPulseHeight);
  vPositionL = displaced;
  vec4 worldPos = world * vec4(displaced, 1.0);
  vPositionW = worldPos.xyz;
  vNormalW = normalize(mat3(world) * normal);
  gl_Position = worldViewProjection * vec4(displaced, 1.0);
}
`,
    fragmentShader: `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform float uTime;
uniform vec3 uRockColor;
uniform vec3 uLavaColor;
uniform vec3 uHotColor;
uniform float uScale;
uniform float uSpeed;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main(void) {
  vec2 p = vUV * uScale;
  float t = uTime * uSpeed * 0.25;
  float n1 = fbm(p + vec2(t, -t * 0.6));
  float n2 = fbm(p * 1.8 - vec2(n1 * 1.4, t * 0.8));
  float crack = smoothstep(0.38, 0.68, n2);

  vec3 magma = mix(uLavaColor, uHotColor, smoothstep(0.55, 0.85, n2));
  vec3 col = mix(uRockColor, magma * 1.5, crack);
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: [
      { name: 'uRockColor', label: 'Crust Color', type: 'color', value: '#1d191c' },
      { name: 'uLavaColor', label: 'Lava Color', type: 'color', value: '#ff3b00' },
      { name: 'uHotColor', label: 'Core Glow', type: 'color', value: '#ffe66d' },
      { name: 'uScale', label: 'Noise Scale', type: 'float', value: 5.0, min: 1, max: 16, step: 0.5 },
      { name: 'uSpeed', label: 'Flow Speed', type: 'float', value: 1.2, min: 0, max: 5, step: 0.1 },
      { name: 'uPulseHeight', label: 'Vertex Pulse', type: 'float', value: 0.03, min: 0, max: 0.25, step: 0.005 },
    ],
  },

  {
    id: 'dissolve_burn',
    name: 'Dissolve Burn',
    mode: 'material',
    description: 'Noise-driven surface dissolve with glowing ember edge.',
    transparent: true,
    backFaceCulling: false,
    vertexShader: DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader: `precision highp float;

varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;

uniform vec3 uBaseColor;
uniform vec3 uEdgeColor;
uniform float uThreshold;
uniform float uEdgeWidth;
uniform float uNoiseScale;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.1;
    a *= 0.5;
  }
  return v;
}

void main(void) {
  float n = fbm(vUV * uNoiseScale);
  if (n < uThreshold) {
    discard;
  }

  vec3 N = normalize(vNormalW);
  vec3 L = normalize(vec3(0.5, 0.8, 0.6));
  float diff = 0.35 + 0.65 * max(dot(N, L), 0.0);
  vec3 lit = uBaseColor * diff;

  float edge = 1.0 - smoothstep(uThreshold, uThreshold + max(uEdgeWidth, 0.01), n);
  vec3 finalColor = mix(lit, uEdgeColor * 2.0, edge);
  gl_FragColor = vec4(finalColor, 1.0);
}
`,
    uniforms: [
      { name: 'uBaseColor', label: 'Surface Color', type: 'color', value: '#5c7cfa' },
      { name: 'uEdgeColor', label: 'Burn Edge Color', type: 'color', value: '#ff7b00' },
      { name: 'uThreshold', label: 'Dissolve Amount', type: 'float', value: 0.35, min: 0.0, max: 0.95, step: 0.01 },
      { name: 'uEdgeWidth', label: 'Burn Edge Width', type: 'float', value: 0.08, min: 0.01, max: 0.3, step: 0.01 },
      { name: 'uNoiseScale', label: 'Noise Scale', type: 'float', value: 7.0, min: 1.0, max: 20.0, step: 0.5 },
    ],
  },

  // =========================================================================
  // POST-PROCESSING SHADERS (Fullscreen Camera Pass)
  // =========================================================================
  {
    id: 'post_crt_retro',
    name: 'CRT Retro Monitor',
    mode: 'postprocess',
    description: 'Fullscreen retro CRT effect with barrel curvature, RGB shift, scanlines, and vignette.',
    vertexShader: '',
    fragmentShader: `precision highp float;

varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float uTime;
uniform vec2 uResolution;
uniform float uCurvature;
uniform float uScanlineIntensity;
uniform float uChromaticShift;
uniform float uVignette;

vec2 curveUV(vec2 uv) {
  vec2 centered = uv * 2.0 - 1.0;
  vec2 offset = centered.yx / max(6.0 - uCurvature * 3.0, 1.5);
  centered += centered * offset * offset;
  return centered * 0.5 + 0.5;
}

void main(void) {
  vec2 uv = curveUV(vUV);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    gl_FragColor = vec4(0.02, 0.02, 0.03, 1.0);
    return;
  }

  vec2 shift = vec2(uChromaticShift * 0.004, 0.0);
  float r = texture2D(textureSampler, uv + shift).r;
  float g = texture2D(textureSampler, uv).g;
  float b = texture2D(textureSampler, uv - shift).b;
  vec3 col = vec3(r, g, b);

  float scanline = sin(uv.y * uResolution.y * 1.5 + uTime * 3.0) * 0.5 + 0.5;
  col *= 1.0 - uScanlineIntensity * (1.0 - scanline) * 0.45;

  float dist = distance(uv, vec2(0.5));
  col *= smoothstep(0.95, 0.95 - uVignette * 0.65, dist);

  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: [
      { name: 'uCurvature', label: 'Screen Curvature', type: 'float', value: 0.45, min: 0.0, max: 1.5, step: 0.05 },
      { name: 'uScanlineIntensity', label: 'Scanlines', type: 'float', value: 0.55, min: 0.0, max: 1.0, step: 0.05 },
      { name: 'uChromaticShift', label: 'RGB Split', type: 'float', value: 0.6, min: 0.0, max: 3.0, step: 0.1 },
      { name: 'uVignette', label: 'Vignette', type: 'float', value: 0.65, min: 0.0, max: 1.0, step: 0.05 },
    ],
  },

  {
    id: 'post_sobel_comic',
    name: 'Comic Ink Outlines (Sobel)',
    mode: 'postprocess',
    description: 'Fullscreen Sobel edge-detection ink outlines combined with quantized comic colors.',
    vertexShader: '',
    fragmentShader: `precision highp float;

varying vec2 vUV;
uniform sampler2D textureSampler;
uniform vec2 uResolution;
uniform vec3 uOutlineColor;
uniform float uEdgeThreshold;
uniform float uColorSteps;
uniform float uOutlineStrength;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

void main(void) {
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));

  float tl = luma(texture2D(textureSampler, vUV + texel * vec2(-1.0,  1.0)).rgb);
  float tc = luma(texture2D(textureSampler, vUV + texel * vec2( 0.0,  1.0)).rgb);
  float tr = luma(texture2D(textureSampler, vUV + texel * vec2( 1.0,  1.0)).rgb);
  float ml = luma(texture2D(textureSampler, vUV + texel * vec2(-1.0,  0.0)).rgb);
  float mr = luma(texture2D(textureSampler, vUV + texel * vec2( 1.0,  0.0)).rgb);
  float bl = luma(texture2D(textureSampler, vUV + texel * vec2(-1.0, -1.0)).rgb);
  float bc = luma(texture2D(textureSampler, vUV + texel * vec2( 0.0, -1.0)).rgb);
  float br = luma(texture2D(textureSampler, vUV + texel * vec2( 1.0, -1.0)).rgb);

  float gx = -tl - 2.0 * ml - bl + tr + 2.0 * mr + br;
  float gy = -tl - 2.0 * tc - tr + bl + 2.0 * bc + br;
  float edge = sqrt(gx * gx + gy * gy);
  float ink = smoothstep(uEdgeThreshold, uEdgeThreshold + 0.12, edge) * uOutlineStrength;

  vec3 base = texture2D(textureSampler, vUV).rgb;
  float steps = max(uColorSteps, 2.0);
  vec3 posterized = floor(base * steps + 0.5) / steps;

  vec3 col = mix(posterized, uOutlineColor, clamp(ink, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: [
      { name: 'uOutlineColor', label: 'Ink Color', type: 'color', value: '#11131a' },
      { name: 'uEdgeThreshold', label: 'Edge Sensitivity', type: 'float', value: 0.22, min: 0.05, max: 0.8, step: 0.02 },
      { name: 'uColorSteps', label: 'Color Quantization', type: 'float', value: 6.0, min: 2.0, max: 24.0, step: 1.0 },
      { name: 'uOutlineStrength', label: 'Ink Opacity', type: 'float', value: 0.9, min: 0.0, max: 1.0, step: 0.05 },
    ],
  },

  {
    id: 'post_glitch_vhs',
    name: 'Glitch & VHS Distortion',
    mode: 'postprocess',
    description: 'Animated horizontal VHS glitch tears, color channel split, and film static.',
    vertexShader: '',
    fragmentShader: `precision highp float;

varying vec2 vUV;
uniform sampler2D textureSampler;
uniform float uTime;
uniform vec2 uResolution;
uniform float uGlitchAmount;
uniform float uSpeed;
uniform float uNoiseAmount;

float rand(vec2 co) {
  return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
}

void main(void) {
  float t = floor(uTime * uSpeed * 12.0);
  float band = floor(vUV.y * 28.0);
  float trigger = step(0.82, rand(vec2(band, t)));
  float offset = (rand(vec2(band * 1.7, t)) - 0.5) * 0.08 * uGlitchAmount * trigger;

  vec2 uv = vec2(fract(vUV.x + offset), vUV.y);
  float split = 0.008 * uGlitchAmount * (0.4 + trigger);

  float r = texture2D(textureSampler, vec2(uv.x + split, uv.y)).r;
  float g = texture2D(textureSampler, uv).g;
  float b = texture2D(textureSampler, vec2(uv.x - split, uv.y)).b;
  vec3 col = vec3(r, g, b);

  float grain = (rand(vUV * uResolution + uTime) - 0.5) * uNoiseAmount * 0.25;
  col += grain;

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`,
    uniforms: [
      { name: 'uGlitchAmount', label: 'Glitch Intensity', type: 'float', value: 0.65, min: 0.0, max: 2.0, step: 0.05 },
      { name: 'uSpeed', label: 'Glitch Speed', type: 'float', value: 1.2, min: 0.1, max: 4.0, step: 0.1 },
      { name: 'uNoiseAmount', label: 'Static Grain', type: 'float', value: 0.35, min: 0.0, max: 1.0, step: 0.05 },
    ],
  },
];

export function getPresetsByMode(mode: ShaderMode): ShaderDefinition[] {
  return BUILTIN_SHADER_PRESETS.filter((p) => p.mode === mode);
}

export function getPresetById(id: string): ShaderDefinition | undefined {
  const found = BUILTIN_SHADER_PRESETS.find((p) => p.id === id);
  if (!found) return undefined;
  return {
    ...found,
    uniforms: found.uniforms.map((u) => ({
      ...u,
      value: Array.isArray(u.value) ? [...u.value] : u.value,
    })),
  };
}
