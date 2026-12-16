import { createZipArchive, ZipEntryInput } from '../utils/zipBuilder';
import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  hexToRgbNormalized,
  sanitizeShaderSlug,
  ShaderDefinition,
  ShaderExportBundle,
  ShaderExportFile,
  ShaderExportPlatform,
  ShaderUniformDef,
  toPascalCase,
} from './ShaderStudioTypes';

export interface PlatformExportOption {
  id: ShaderExportPlatform;
  label: string;
  extension: string;
  usesAIByDefault: boolean;
}

export const SHADER_EXPORT_PLATFORMS: PlatformExportOption[] = [
  { id: 'babylon', label: 'Babylon.js (GLSL + TypeScript)', extension: '.fx / .ts', usesAIByDefault: false },
  { id: 'babylon_webgpu', label: 'Babylon.js WebGPU (WGSL + TypeScript)', extension: '.wgsl / .ts', usesAIByDefault: true },
  { id: 'three', label: 'Three.js (ShaderMaterial GLSL + TS)', extension: '.glsl / .ts', usesAIByDefault: false },
  { id: 'godot', label: 'Godot 4 (.gdshader)', extension: '.gdshader', usesAIByDefault: true },
  { id: 'unity_urp', label: 'Unity URP (ShaderLab + HLSL .shader)', extension: '.shader', usesAIByDefault: true },
  { id: 'webgpu_wgsl', label: 'WebGPU (Raw WGSL + Setup TS)', extension: '.wgsl / .ts', usesAIByDefault: true },
  { id: 'shadertoy', label: 'Shadertoy (GLSL mainImage)', extension: '.glsl', usesAIByDefault: false },
];

export type PlainChatSender = (
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
) => Promise<string>;

function getPlatformLabel(platform: ShaderExportPlatform): string {
  return SHADER_EXPORT_PLATFORMS.find((p) => p.id === platform)?.label || platform;
}

/**
 * Generates a multi-file export bundle for the selected target platform.
 * Babylon.js, Three.js, and Shadertoy are generated deterministically.
 * Godot 4, Unity URP, and WebGPU WGSL use AI conversion when a chat sender is provided,
 * and gracefully fall back to clean platform templates if offline / unconfigured.
 */
export async function generatePlatformExportBundle(
  def: ShaderDefinition,
  platform: ShaderExportPlatform,
  sendPlainChat?: PlainChatSender
): Promise<ShaderExportBundle> {
  const slug = sanitizeShaderSlug(def.name);
  const pascal = toPascalCase(def.name);

  if (platform === 'babylon') {
    return buildBabylonExport(def, slug, pascal);
  }
  if (platform === 'three') {
    return buildThreeExport(def, slug, pascal);
  }
  if (platform === 'shadertoy') {
    return buildShadertoyExport(def, slug);
  }

  // Cross-language platforms (Godot 4, Unity URP, WebGPU WGSL): try AI conversion first
  if (sendPlainChat) {
    try {
      const aiBundle = await convertWithAI(def, platform, slug, pascal, sendPlainChat);
      if (aiBundle) return aiBundle;
    } catch (err: any) {
      console.warn(`[ShaderExporter] AI conversion to ${platform} failed, using template fallback:`, err?.message || err);
    }
  }

  // Deterministic fallback templates when AI is unavailable
  if (platform === 'babylon_webgpu') {
    return buildBabylonWebGpuFallbackExport(def, slug, pascal);
  }
  if (platform === 'godot') {
    return buildGodotFallbackExport(def, slug);
  }
  if (platform === 'unity_urp') {
    return buildUnityUrpFallbackExport(def, slug, pascal);
  }
  return buildWebGpuFallbackExport(def, slug, pascal);
}

/**
 * Packages a ShaderExportBundle into a downloadable ZIP Blob using the existing zipBuilder.
 */
export function buildShaderExportZipBlob(bundle: ShaderExportBundle): Blob {
  const encoder = new TextEncoder();
  const entries: ZipEntryInput[] = bundle.files.map((file) => ({
    name: file.filename,
    data: encoder.encode(file.content),
  }));
  const bytes = createZipArchive(entries);
  return new Blob([bytes as unknown as BlobPart], { type: 'application/zip' });
}

// ============================================================================
// DETERMINISTIC EXPORTERS (Babylon.js, Three.js, Shadertoy)
// ============================================================================

function formatBabylonUniformSetter(u: ShaderUniformDef): string {
  if (u.type === 'color') {
    const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
    return `  material.setColor3('${u.name}', new Color3(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}));`;
  }
  if (u.type === 'vec2' && Array.isArray(u.value)) {
    return `  material.setVector2('${u.name}', new Vector2(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}));`;
  }
  if (u.type === 'vec3' && Array.isArray(u.value)) {
    return `  material.setVector3('${u.name}', new Vector3(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}));`;
  }
  if (u.type === 'vec4' && Array.isArray(u.value)) {
    return `  material.setVector4('${u.name}', new Vector4(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}, ${Number(u.value[3]) || 0}));`;
  }
  if (u.type === 'int') {
    return `  material.setInt('${u.name}', ${Math.round(Number(u.value) || 0)});`;
  }
  if (u.type === 'bool') {
    return `  material.setFloat('${u.name}', ${u.value ? '1.0' : '0.0'});`;
  }
  return `  material.setFloat('${u.name}', ${Number(u.value) || 0});`;
}

function buildBabylonExport(
  def: ShaderDefinition,
  slug: string,
  pascal: string
): ShaderExportBundle {
  const files: ShaderExportFile[] = [];

  if (def.mode === 'postprocess') {
    files.push({
      filename: `${slug}.fragment.fx`,
      language: 'glsl',
      content: def.fragmentShader.trim() + '\n',
    });

    const uniformNames = ['uTime', 'uResolution', ...def.uniforms.map((u) => u.name)];
    const setters = def.uniforms
      .map((u) => {
        if (u.type === 'color') {
          const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
          return `    effect.setColor3('${u.name}', new Color3(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}));`;
        }
        if (u.type === 'vec2' && Array.isArray(u.value)) {
          return `    effect.setVector2('${u.name}', new Vector2(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}));`;
        }
        if (u.type === 'vec3' && Array.isArray(u.value)) {
          return `    effect.setVector3('${u.name}', new Vector3(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}));`;
        }
        if (u.type === 'vec4' && Array.isArray(u.value)) {
          return `    effect.setVector4('${u.name}', new Vector4(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}, ${Number(u.value[3]) || 0}));`;
        }
        if (u.type === 'int') {
          return `    effect.setInt('${u.name}', ${Math.round(Number(u.value) || 0)});`;
        }
        return `    effect.setFloat('${u.name}', ${u.type === 'bool' ? (u.value ? '1.0' : '0.0') : Number(u.value) || 0});`;
      })
      .join('\n');

    files.push({
      filename: `create${pascal}PostProcess.ts`,
      language: 'typescript',
      content: `import { Camera, Color3, Effect, PostProcess, Scene, Vector2, Vector3, Vector4 } from '@babylonjs/core';
import fragmentShader from './${slug}.fragment.fx?raw';

export function create${pascal}PostProcess(scene: Scene, camera: Camera): PostProcess {
  Effect.ShadersStore['${slug}FragmentShader'] = fragmentShader;
  const startTime = performance.now();

  const post = new PostProcess(
    '${pascal}PostProcess',
    '${slug}',
    ${JSON.stringify(uniformNames)},
    null,
    1.0,
    camera
  );

  post.onApply = (effect) => {
    const engine = scene.getEngine();
    effect.setFloat('uTime', (performance.now() - startTime) * 0.001);
    effect.setVector2('uResolution', new Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
${setters}
  };

  return post;
}
`,
    });
  } else {
    files.push({
      filename: `${slug}.vertex.fx`,
      language: 'glsl',
      content: (def.vertexShader || DEFAULT_MATERIAL_VERTEX_SHADER).trim() + '\n',
    });
    files.push({
      filename: `${slug}.fragment.fx`,
      language: 'glsl',
      content: def.fragmentShader.trim() + '\n',
    });

    const uniformNames = [
      'world',
      'worldViewProjection',
      'uTime',
      'uCameraPosition',
      'uResolution',
      ...def.uniforms.map((u) => u.name),
    ];

    files.push({
      filename: `create${pascal}Material.ts`,
      language: 'typescript',
      content: `import { Color3, Effect, Scene, ShaderMaterial, Vector2, Vector3, Vector4 } from '@babylonjs/core';
import vertexShader from './${slug}.vertex.fx?raw';
import fragmentShader from './${slug}.fragment.fx?raw';

export function create${pascal}Material(scene: Scene): ShaderMaterial {
  Effect.ShadersStore['${slug}VertexShader'] = vertexShader;
  Effect.ShadersStore['${slug}FragmentShader'] = fragmentShader;

  const material = new ShaderMaterial(
    '${pascal}Material',
    scene,
    { vertex: '${slug}', fragment: '${slug}' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ${JSON.stringify(uniformNames)},
      needAlphaBlending: ${Boolean(def.transparent)},
    }
  );

  material.backFaceCulling = ${def.backFaceCulling !== false};
${def.uniforms.map(formatBabylonUniformSetter).join('\n')}

  const startTime = performance.now();
  scene.onBeforeRenderObservable.add(() => {
    const engine = scene.getEngine();
    material.setFloat('uTime', (performance.now() - startTime) * 0.001);
    material.setVector2('uResolution', new Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
    if (scene.activeCamera) {
      material.setVector3('uCameraPosition', scene.activeCamera.globalPosition);
    }
  });

  return material;
}
`,
    });
  }

  files.push({
    filename: 'README.md',
    language: 'markdown',
    content: `# ${def.name} (Babylon.js)

Exported from **Mesh Editor Shader Studio** (100% live-verified GLSL).

## Quick Setup
1. Copy the \`.fx\` shader file(s) and the TypeScript helper into your Babylon.js project.
2. Import and call \`create${pascal}${def.mode === 'postprocess' ? 'PostProcess(scene, camera)' : 'Material(scene)'}\`.
3. ${def.mode === 'postprocess' ? 'The post-process attaches automatically to your camera.' : 'Assign the returned material to your imported GLB mesh (`mesh.material = mat`).'}
`,
  });

  return {
    platform: 'babylon',
    platformLabel: getPlatformLabel('babylon'),
    usedAI: false,
    note: '100% deterministic export matching the live Babylon.js viewport.',
    files,
  };
}

function buildThreeExport(
  def: ShaderDefinition,
  slug: string,
  pascal: string
): ShaderExportBundle {
  const files: ShaderExportFile[] = [];

  const threeUniformDecls = def.uniforms
    .map((u) => {
      if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        return `    ${u.name}: { value: new THREE.Color(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}) },`;
      }
      if (u.type === 'vec2' && Array.isArray(u.value)) {
        return `    ${u.name}: { value: new THREE.Vector2(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}) },`;
      }
      if (u.type === 'vec3' && Array.isArray(u.value)) {
        return `    ${u.name}: { value: new THREE.Vector3(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}) },`;
      }
      if (u.type === 'vec4' && Array.isArray(u.value)) {
        return `    ${u.name}: { value: new THREE.Vector4(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}, ${Number(u.value[3]) || 0}) },`;
      }
      if (u.type === 'int') {
        return `    ${u.name}: { value: ${Math.round(Number(u.value) || 0)} },`;
      }
      return `    ${u.name}: { value: ${u.type === 'bool' ? (u.value ? '1.0' : '0.0') : Number(u.value) || 0} },`;
    })
    .join('\n');

  if (def.mode === 'postprocess') {
    const threeFrag = def.fragmentShader.replace(/\btextureSampler\b/g, 'tDiffuse');
    files.push({
      filename: `${slug}.frag.glsl`,
      language: 'glsl',
      content: threeFrag.trim() + '\n',
    });
    files.push({
      filename: `${pascal}Pass.ts`,
      language: 'typescript',
      content: `import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import fragmentShader from './${slug}.frag.glsl?raw';

export function create${pascal}Pass(width = window.innerWidth, height = window.innerHeight): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0.0 },
      uResolution: { value: new THREE.Vector2(width, height) },
${threeUniformDecls}
    },
    vertexShader: \`
      varying vec2 vUV;
      void main() {
        vUV = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader,
  });
}
`,
    });
  } else {
    // Three.js automatically injects `position`, `normal`, `uv`, `modelMatrix`, `modelViewMatrix`, `projectionMatrix`, `cameraPosition`
    const threeVertex = `varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;
uniform float uTime;

void main() {
  vUV = uv;
  vPositionL = position;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vPositionW = worldPos.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;
    const threeFrag = def.fragmentShader
      .replace(/^\s*precision\s+(?:lowp|mediump|highp)\s+float\s*;\s*$/gim, '')
      .replace(/\buCameraPosition\b/g, 'cameraPosition')
      .replace(/^\s*uniform\s+vec3\s+cameraPosition\s*;\s*$/gim, '')
      .trim();

    files.push({
      filename: `${slug}.vert.glsl`,
      language: 'glsl',
      content: threeVertex,
    });
    files.push({
      filename: `${slug}.frag.glsl`,
      language: 'glsl',
      content: threeFrag + '\n',
    });
    files.push({
      filename: `create${pascal}Material.ts`,
      language: 'typescript',
      content: `import * as THREE from 'three';
import vertexShader from './${slug}.vert.glsl?raw';
import fragmentShader from './${slug}.frag.glsl?raw';

export function create${pascal}Material(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: ${Boolean(def.transparent)},
    side: ${def.backFaceCulling === false ? 'THREE.DoubleSide' : 'THREE.FrontSide'},
    uniforms: {
      uTime: { value: 0.0 },
      uResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
${threeUniformDecls}
    },
  });
}

// In your animation loop:
// material.uniforms.uTime.value = clock.getElapsedTime();
`,
    });
  }

  files.push({
    filename: 'README.md',
    language: 'markdown',
    content: `# ${def.name} (Three.js)

Exported from **Mesh Editor Shader Studio**.

## Quick Setup
1. Copy the \`.glsl\` and \`.ts\` files into your Three.js project.
2. ${def.mode === 'postprocess' ? `Add \`const pass = create${pascal}Pass()\` to your \`EffectComposer\` and update \`pass.uniforms.uTime.value\` each frame.` : `Create the material with \`const mat = create${pascal}Material()\`, assign it to your mesh, and update \`mat.uniforms.uTime.value = clock.getElapsedTime()\` in your render loop.`}
`,
  });

  return {
    platform: 'three',
    platformLabel: getPlatformLabel('three'),
    usedAI: false,
    note: 'Adapted uniforms and built-ins automatically for Three.js ShaderMaterial / ShaderPass.',
    files,
  };
}

function buildShadertoyExport(def: ShaderDefinition, slug: string): ShaderExportBundle {
  const uniformConsts = def.uniforms
    .map((u) => {
      if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        return `const vec3 ${u.name} = vec3(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)});`;
      }
      if (u.type === 'vec2' && Array.isArray(u.value)) {
        return `const vec2 ${u.name} = vec2(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0});`;
      }
      if (u.type === 'vec3' && Array.isArray(u.value)) {
        return `const vec3 ${u.name} = vec3(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0});`;
      }
      if (u.type === 'vec4' && Array.isArray(u.value)) {
        return `const vec4 ${u.name} = vec4(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}, ${Number(u.value[3]) || 0});`;
      }
      if (u.type === 'int') {
        return `const int ${u.name} = ${Math.round(Number(u.value) || 0)};`;
      }
      return `const float ${u.name} = ${(u.type === 'bool' ? (u.value ? 1.0 : 0.0) : Number(u.value) || 0).toFixed(4)};`;
    })
    .join('\n');

  const body = def.fragmentShader
    .replace(/^\s*precision\s+(?:lowp|mediump|highp)\s+float\s*;\s*$/gim, '')
    .replace(/^\s*varying\s+[^;]+;\s*$/gim, '')
    .replace(/^\s*uniform\s+[^;]+;\s*$/gim, '')
    .replace(/\buTime\b/g, 'iTime')
    .replace(/\buResolution\b/g, 'iResolution.xy')
    .replace(/\btexture2D\s*\(\s*textureSampler\s*,/g, 'texture(iChannel0,')
    .replace(/void\s+main\s*\(\s*(?:void)?\s*\)\s*\{/, 'void mainImage(out vec4 fragColor, in vec2 fragCoord) {\n  vec2 vUV = fragCoord / iResolution.xy;\n  vec3 vNormalW = vec3(0.0, 0.0, 1.0);\n  vec3 vPositionW = vec3(vUV * 2.0 - 1.0, 0.0);\n  vec3 vPositionL = vPositionW;\n  vec3 uCameraPosition = vec3(0.0, 0.0, 2.5);')
    .replace(/\bgl_FragColor\b/g, 'fragColor')
    .trim();

  const content = `// ${def.name} - Exported from Mesh Editor Shader Studio
${uniformConsts}

${body}
`;

  return {
    platform: 'shadertoy',
    platformLabel: getPlatformLabel('shadertoy'),
    usedAI: false,
    note: 'Paste directly into shadertoy.com/new (bind an image/webcam to iChannel0 for Post-Process shaders).',
    files: [
      { filename: `${slug}_shadertoy.glsl`, language: 'glsl', content },
      {
        filename: 'README.md',
        language: 'markdown',
        content: `# ${def.name} (Shadertoy)\n\n1. Open https://www.shadertoy.com/new\n2. Paste \`${slug}_shadertoy.glsl\` into the Image tab.\n3. Press Alt+Enter to compile.\n`,
      },
    ],
  };
}

// ============================================================================
// AI-ASSISTED CROSS-ENGINE CONVERSION (Godot 4, Unity URP, WebGPU WGSL)
// ============================================================================

async function convertWithAI(
  def: ShaderDefinition,
  platform: 'babylon_webgpu' | 'godot' | 'unity_urp' | 'webgpu_wgsl',
  slug: string,
  pascal: string,
  sendPlainChat: PlainChatSender
): Promise<ShaderExportBundle | null> {
  const targetInstructions: Record<'babylon_webgpu' | 'godot' | 'unity_urp' | 'webgpu_wgsl', string> = {
    babylon_webgpu:
      def.mode === 'postprocess'
        ? `Convert this GLSL fullscreen post-processing shader into a complete, valid **Babylon.js WebGPU (WGSL)** PostProcess package.
- Use Babylon.js WGSL conventions: \`varying vUV: vec2<f32>;\`, \`var textureSamplerSampler: sampler; var textureSampler: texture_2d<f32>;\`, \`uniform uTime: f32;\`, \`uniform uResolution: vec2<f32>;\`, and declare all custom uniforms with \`uniform <name>: <wgsl_type>;\`.
- Access uniforms via \`uniforms.<name>\`, sample the scene via \`textureSample(textureSampler, textureSamplerSampler, fragmentInputs.vUV)\`, and write to \`fragmentOutputs.color\`.
- Entry point: \`@fragment fn main(input: FragmentInputs) -> FragmentOutputs { ... }\`.
- Return JSON with two files: \`${slug}.fragment.wgsl\` and \`create${pascal}WebGpuPostProcess.ts\` (using \`ShaderLanguage.WGSL\`, \`ShaderStore.ShadersStoreWGSL\`, and \`new PostProcess(..., { shaderLanguage: ShaderLanguage.WGSL })\`).`
        : `Convert this GLSL 3D material shader into a complete, valid **Babylon.js WebGPU (WGSL)** ShaderMaterial package.
- Use Babylon.js WGSL conventions:
  - Vertex shader: \`#include<sceneUboDeclaration>\`, \`#include<meshUboDeclaration>\`, \`attribute position: vec3<f32>; attribute normal: vec3<f32>; attribute uv: vec2<f32>;\`, \`varying vUV: vec2<f32>; varying vNormalW: vec3<f32>; varying vPositionW: vec3<f32>;\`, \`@vertex fn main(input: VertexInputs) -> FragmentInputs { ... }\` using \`scene.viewProjection * mesh.world * vec4<f32>(vertexInputs.position, 1.0)\`.
  - Fragment shader: \`uniform uTime: f32;\`, \`uniform uCameraPosition: vec3<f32>;\`, plus all custom uniforms declared with \`uniform <name>: <wgsl_type>;\` and accessed via \`uniforms.<name>\`. Write output to \`fragmentOutputs.color\`.
- Return JSON with three files: \`${slug}.vertex.wgsl\`, \`${slug}.fragment.wgsl\`, and \`create${pascal}WebGpuMaterial.ts\` (using \`ShaderLanguage.WGSL\` and \`ShaderStore.ShadersStoreWGSL\`).`,
    godot: `Convert this GLSL shader into a complete, valid **Godot 4** \`.gdshader\` file.
- Use \`shader_type ${def.mode === 'postprocess' ? 'canvas_item' : 'spatial'};\`.
- ${def.mode === 'postprocess' ? 'Use `uniform sampler2D screen_texture : hint_screen_texture, repeat_disable, filter_linear_mipmap;` and sample via `texture(screen_texture, SCREEN_UV)`.' : 'Map color output to `ALBEDO` (and `EMISSION` / `ALPHA` if glowing or transparent). Use `UV`, `NORMAL`, `TIME`, `CAMERA_POSITION_WORLD`, `NODE_POSITION_WORLD`.'}
- Declare all custom uniforms with Godot 4 hints: \`uniform vec3 u_color : source_color = vec3(...);\` and \`uniform float u_speed : hint_range(min, max) = val;\`.
- Return JSON with a single file \`${slug}.gdshader\`.`,
    unity_urp:
      def.mode === 'postprocess'
        ? `Convert this GLSL fullscreen post-processing shader into a complete, valid **Unity URP (Universal Render Pipeline)** Fullscreen Pass \`.shader\` file (ShaderLab + HLSL).
- Shader name: \`Shader "MeshEditor/${pascal}"\`.
- Expose all custom uniforms inside \`Properties { ... }\` with Unity Range/Color attributes and match them in \`CBUFFER_START(UnityPerMaterial) ... CBUFFER_END\`.
- Use \`ZWrite Off Cull Off ZTest Always\`, \`#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"\`, \`#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"\`, and if depth is used \`#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"\` (\`SampleSceneDepth(uv)\`).
- Sample the screen color with \`SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, input.texcoord)\` and use \`_Time.y\` for time.
- Return JSON with a single file \`${pascal}.shader\`.`
        : `Convert this GLSL shader into a complete, valid **Unity URP (Universal Render Pipeline)** \`.shader\` file (ShaderLab + HLSL).
- Shader name: \`Shader "MeshEditor/${pascal}"\`.
- Expose all custom uniforms inside \`Properties { ... }\` with Unity Range/Color attributes and match them in \`CBUFFER_START(UnityPerMaterial) ... CBUFFER_END\`.
- Include \`Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl\`.
- Use \`_Time.y\` for time, \`TransformObjectToHClip\`, \`TransformObjectToWorld\`, \`TransformObjectToWorldNormal\`, and HLSL syntax (\`float2/float3/float4\`, \`lerp\`, \`frac\`, \`mul\`).
- Return JSON with a single file \`${pascal}.shader\`.`,
    webgpu_wgsl: `Convert this GLSL shader into a complete, valid **WebGPU WGSL** \`.wgsl\` shader module with \`@vertex\` and \`@fragment\` entry points.
- Pack \`uTime\`, \`uResolution\`, \`uCameraPosition\`, and all custom uniforms into a properly 16-byte aligned \`struct Uniforms\` bound at \`@group(0) @binding(0) var<uniform> uniforms: Uniforms;\`.
- Use strict WGSL types (\`vec2<f32>\`, \`vec3<f32>\`, \`vec4<f32>\`, \`f32\`, \`mix\`, \`fract\`).
- Return JSON with two files: \`${slug}.wgsl\` and \`setup_${slug}.ts\` (showing how to create the GPUBuffer uniform layout).`,
  };

  const prompt = `${targetInstructions[platform]}

SOURCE SHADER:
Name: ${def.name}
Mode: ${def.mode}
Transparent: ${Boolean(def.transparent)}
Uniforms: ${JSON.stringify(def.uniforms, null, 2)}

Vertex Shader (GLSL):
\`\`\`glsl
${def.vertexShader || '(fullscreen quad)'}
\`\`\`

Fragment Shader (GLSL):
\`\`\`glsl
${def.fragmentShader}
\`\`\`

Respond ONLY with a single fenced \`\`\`json block of this exact shape:
\`\`\`json
{
  "files": [
    { "filename": "...", "language": "...", "content": "..." }
  ],
  "readme": "Short 3-step markdown instructions for importing into the engine"
}
\`\`\``;

  const raw = await sendPlainChat([
    {
      role: 'system',
      content:
        'You are a senior graphics engineer specializing in accurate shader porting between GLSL, Godot 4 GDShader, Unity URP HLSL, and WebGPU WGSL. Always return clean, valid JSON only.',
    },
    { role: 'user', content: prompt },
  ]);

  const parsed = extractExportJsonObject(raw);
  if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) {
    return null;
  }

  const files: ShaderExportFile[] = parsed.files
    .filter((f: any) => f && typeof f.filename === 'string' && typeof f.content === 'string')
    .map((f: any) => ({
      filename: f.filename,
      language: String(f.language || 'text'),
      content: f.content,
    }));

  if (files.length === 0) return null;

  files.push({
    filename: 'README.md',
    language: 'markdown',
    content:
      typeof parsed.readme === 'string' && parsed.readme.trim()
        ? parsed.readme.trim() + '\n'
        : `# ${def.name} (${getPlatformLabel(platform)})\n\nExported via Mesh Editor Shader Studio AI Converter.\n`,
  });

  return {
    platform,
    platformLabel: getPlatformLabel(platform),
    usedAI: true,
    note: 'Converted using your active AI model + platform template. Drop into your project and verify in engine.',
    files,
  };
}

function extractExportJsonObject(raw: string): any | null {
  const text = String(raw || '').trim();
  if (!text) return null;

  const fences = Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  for (const m of fences) {
    const candidate = (m[1] || '').trim();
    if (!candidate.startsWith('{')) continue;
    try {
      const obj = JSON.parse(candidate);
      if (obj && Array.isArray(obj.files)) return obj;
    } catch {
      // try next fence
    }
  }

  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) {
    try {
      const obj = JSON.parse(text.slice(first, last + 1));
      if (obj && Array.isArray(obj.files)) return obj;
    } catch {
      // ignore
    }
  }
  return null;
}

// ============================================================================
// DETERMINISTIC FALLBACKS (when no AI endpoint is configured)
// ============================================================================

function buildBabylonWebGpuFallbackExport(
  def: ShaderDefinition,
  slug: string,
  pascal: string
): ShaderExportBundle {
  const uniforms = Array.isArray(def.uniforms) ? def.uniforms : [];
  const wgslUniformDecls = uniforms
    .map((u) => {
      if (u.type === 'vec4') return `uniform ${u.name}: vec4<f32>;`;
      if (u.type === 'color' || u.type === 'vec3') return `uniform ${u.name}: vec3<f32>;`;
      if (u.type === 'vec2') return `uniform ${u.name}: vec2<f32>;`;
      if (u.type === 'int') return `uniform ${u.name}: i32;`;
      return `uniform ${u.name}: f32;`;
    })
    .join('\n');

  const isPost = def.mode === 'postprocess';
  const files: ShaderExportFile[] = [];

  if (isPost) {
    files.push({
      filename: `${slug}.fragment.wgsl`,
      language: 'wgsl',
      content: `// ${def.name} - Babylon.js WebGPU (WGSL) PostProcess Template
varying vUV: vec2<f32>;
var textureSamplerSampler: sampler;
var textureSampler: texture_2d<f32>;
uniform uTime: f32;
uniform uResolution: vec2<f32>;
${wgslUniformDecls}

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let src = textureSample(textureSampler, textureSamplerSampler, fragmentInputs.vUV);
  fragmentOutputs.color = src;
}
`,
    });
    files.push({
      filename: `create${pascal}WebGpuPostProcess.ts`,
      language: 'typescript',
      content: `import { Camera, PostProcess, Scene, ShaderLanguage, ShaderStore, Vector2 } from '@babylonjs/core';
import fragmentShader from './${slug}.fragment.wgsl?raw';

export function create${pascal}WebGpuPostProcess(scene: Scene, camera: Camera): PostProcess {
  ShaderStore.ShadersStoreWGSL['${slug}FragmentShader'] = fragmentShader;
  const startTime = performance.now();

  const post = new PostProcess(
    '${pascal}WebGpuPostProcess',
    '${slug}',
    ${JSON.stringify(['uTime', 'uResolution', ...uniforms.map((u) => u.name)])},
    null,
    1.0,
    camera,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    ShaderLanguage.WGSL
  );

  post.onApply = (effect) => {
    const engine = scene.getEngine();
    effect.setFloat('uTime', (performance.now() - startTime) * 0.001);
    effect.setVector2('uResolution', new Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
  };

  return post;
}
`,
    });
  } else {
    files.push({
      filename: `${slug}.vertex.wgsl`,
      language: 'wgsl',
      content: `// ${def.name} - Babylon.js WebGPU (WGSL) Vertex Shader
#include<sceneUboDeclaration>
#include<meshUboDeclaration>

attribute position: vec3<f32>;
attribute normal: vec3<f32>;
attribute uv: vec2<f32>;

varying vUV: vec2<f32>;
varying vNormalW: vec3<f32>;
varying vPositionW: vec3<f32>;

@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  let worldPos = mesh.world * vec4<f32>(vertexInputs.position, 1.0);
  vertexOutputs.vUV = vertexInputs.uv;
  vertexOutputs.vPositionW = worldPos.xyz;
  vertexOutputs.vNormalW = normalize((mesh.world * vec4<f32>(vertexInputs.normal, 0.0)).xyz);
  vertexOutputs.position = scene.viewProjection * worldPos;
}
`,
    });
    files.push({
      filename: `${slug}.fragment.wgsl`,
      language: 'wgsl',
      content: `// ${def.name} - Babylon.js WebGPU (WGSL) Fragment Shader Template
varying vUV: vec2<f32>;
varying vNormalW: vec3<f32>;
varying vPositionW: vec3<f32>;

uniform uTime: f32;
uniform uCameraPosition: vec3<f32>;
uniform uResolution: vec2<f32>;
${wgslUniformDecls}

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  fragmentOutputs.color = vec4<f32>(fragmentInputs.vUV, 0.5 + 0.5 * sin(uniforms.uTime), 1.0);
}
`,
    });
    files.push({
      filename: `create${pascal}WebGpuMaterial.ts`,
      language: 'typescript',
      content: `import { Color3, Scene, ShaderLanguage, ShaderMaterial, ShaderStore, Vector2, Vector3, Vector4 } from '@babylonjs/core';
import vertexShader from './${slug}.vertex.wgsl?raw';
import fragmentShader from './${slug}.fragment.wgsl?raw';

export function create${pascal}WebGpuMaterial(scene: Scene): ShaderMaterial {
  ShaderStore.ShadersStoreWGSL['${slug}VertexShader'] = vertexShader;
  ShaderStore.ShadersStoreWGSL['${slug}FragmentShader'] = fragmentShader;

  const material = new ShaderMaterial(
    '${pascal}WebGpuMaterial',
    scene,
    { vertex: '${slug}', fragment: '${slug}' },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ${JSON.stringify(['uTime', 'uCameraPosition', 'uResolution', ...uniforms.map((u) => u.name)])},
      uniformBuffers: ['Scene', 'Mesh'],
      needAlphaBlending: ${Boolean(def.transparent)},
      shaderLanguage: ShaderLanguage.WGSL,
    }
  );

  material.backFaceCulling = ${def.backFaceCulling !== false};
${uniforms.map(formatBabylonUniformSetter).join('\n')}

  const startTime = performance.now();
  scene.onBeforeRenderObservable.add(() => {
    const engine = scene.getEngine();
    material.setFloat('uTime', (performance.now() - startTime) * 0.001);
    material.setVector2('uResolution', new Vector2(engine.getRenderWidth(), engine.getRenderHeight()));
    if (scene.activeCamera) {
      material.setVector3('uCameraPosition', scene.activeCamera.globalPosition);
    }
  });

  return material;
}
`,
    });
  }

  files.push({
    filename: 'README.md',
    language: 'markdown',
    content: `# ${def.name} (Babylon.js WebGPU / WGSL)\n\n1. Copy the \`.wgsl\` and \`.ts\` files into your Babylon.js WebGPU project.\n2. Ensure your scene uses \`WebGPUEngine\`.\n3. Import and call \`create${pascal}WebGpu${isPost ? 'PostProcess(scene, camera)' : 'Material(scene)'}\` (no GLSL->WGSL twgsl transpiler needed).\n`,
  });

  return {
    platform: 'babylon_webgpu',
    platformLabel: getPlatformLabel('babylon_webgpu'),
    usedAI: false,
    note: 'Template fallback used. Configure an active AI endpoint in Settings for full automatic GLSL -> Babylon WGSL translation.',
    files,
  };
}

function buildGodotFallbackExport(def: ShaderDefinition, slug: string): ShaderExportBundle {
  const uniformLines = def.uniforms
    .map((u) => {
      if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        return `uniform vec3 ${u.name} : source_color = vec3(${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)});`;
      }
      if (u.type === 'vec2' && Array.isArray(u.value)) {
        return `uniform vec2 ${u.name} = vec2(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0});`;
      }
      if (u.type === 'vec3' && Array.isArray(u.value)) {
        return `uniform vec3 ${u.name} = vec3(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0});`;
      }
      if (u.type === 'vec4' && Array.isArray(u.value)) {
        return `uniform vec4 ${u.name} = vec4(${Number(u.value[0]) || 0}, ${Number(u.value[1]) || 0}, ${Number(u.value[2]) || 0}, ${Number(u.value[3]) || 0});`;
      }
      if (u.type === 'int') {
        return `uniform int ${u.name} = ${Math.round(Number(u.value) || 0)};`;
      }
      const min = u.min ?? 0;
      const max = u.max ?? 10;
      const val = u.type === 'bool' ? (u.value ? 1.0 : 0.0) : Number(u.value) || 0;
      return `uniform float ${u.name} : hint_range(${min}, ${max}) = ${val};`;
    })
    .join('\n');

  const isPost = def.mode === 'postprocess';
  const content = `// ${def.name} - Godot 4 Template (Configure an AI endpoint in Settings for full automatic GLSL -> GDShader translation)
shader_type ${isPost ? 'canvas_item' : 'spatial'};
${def.transparent && !isPost ? 'render_mode blend_mix, cull_disabled, unshaded;\n' : ''}
${isPost ? 'uniform sampler2D screen_texture : hint_screen_texture, repeat_disable, filter_linear_mipmap;\n' : ''}${uniformLines}

void fragment() {
${
  isPost
    ? '  vec4 src = texture(screen_texture, SCREEN_UV);\n  COLOR = src;'
    : '  ALBEDO = vec3(UV, 0.5 + 0.5 * sin(TIME));'
}
}

/* --- Original GLSL Fragment Reference ---
${def.fragmentShader.trim()}
*/
`;

  return {
    platform: 'godot',
    platformLabel: getPlatformLabel('godot'),
    usedAI: false,
    note: 'Template fallback used (no AI endpoint active). Configure an AI endpoint in Settings for automatic full GDShader translation.',
    files: [
      { filename: `${slug}.gdshader`, language: 'glsl', content },
      {
        filename: 'README.md',
        language: 'markdown',
        content: `# ${def.name} (Godot 4)\n\n1. Drag \`${slug}.gdshader\` into your Godot 4 project.\n2. Create a \`ShaderMaterial\` on your MeshInstance3D (or ColorRect for Post-Process).\n3. Assign \`${slug}.gdshader\` to the material.\n`,
      },
    ],
  };
}

function buildUnityUrpFallbackExport(
  def: ShaderDefinition,
  slug: string,
  pascal: string
): ShaderExportBundle {
  const uniforms = Array.isArray(def.uniforms) ? def.uniforms : [];
  const props = uniforms
    .map((u) => {
      if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        return `        _${u.name} ("${u.label}", Color) = (${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)}, 1)`;
      }
      if (u.type === 'vec2' || u.type === 'vec3' || u.type === 'vec4') {
        const arr = Array.isArray(u.value) ? u.value : [0, 0, 0, 0];
        return `        _${u.name} ("${u.label}", Vector) = (${Number(arr[0]) || 0}, ${Number(arr[1]) || 0}, ${Number(arr[2]) || 0}, ${Number(arr[3]) || 0})`;
      }
      const min = u.min ?? 0;
      const max = u.max ?? 10;
      const val = u.type === 'bool' ? (u.value ? 1.0 : 0.0) : Number(u.value) || 0;
      return `        _${u.name} ("${u.label}", Range(${min}, ${max})) = ${val}`;
    })
    .join('\n');

  const cbuffer = uniforms
    .map((u) => {
      if (u.type === 'color' || u.type === 'vec2' || u.type === 'vec3' || u.type === 'vec4') {
        return `                float4 _${u.name};`;
      }
      return `                float _${u.name};`;
    })
    .join('\n');

  const isPost = def.mode === 'postprocess';
  const content = isPost
    ? `// ${def.name} - Unity URP Fullscreen Post-Process Template
Shader "MeshEditor/${pascal}"
{
    Properties
    {
${props}
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" "RenderPipeline"="UniversalPipeline" }
        ZWrite Off Cull Off ZTest Always
        Pass
        {
            Name "${pascal}Pass"
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            #include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"

            CBUFFER_START(UnityPerMaterial)
${cbuffer}
            CBUFFER_END

            half4 frag(Varyings input) : SV_Target
            {
                float2 uv = input.texcoord;
                half4 col = SAMPLE_TEXTURE2D_X(_BlitTexture, sampler_LinearClamp, uv);
                return col;
            }
            ENDHLSL
        }
    }
}
`
    : `// ${def.name} - Unity URP Template (Configure an AI endpoint in Settings for full automatic GLSL -> HLSL translation)
Shader "MeshEditor/${pascal}"
{
    Properties
    {
${props}
    }
    SubShader
    {
        Tags { "RenderType"="${def.transparent ? 'Transparent' : 'Opaque'}" "RenderPipeline"="UniversalPipeline" }
        Pass
        {
            HLSLPROGRAM
            #pragma vertex vert
            #pragma fragment frag
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            struct Attributes { float4 positionOS : POSITION; float3 normalOS : NORMAL; float2 uv : TEXCOORD0; };
            struct Varyings { float4 positionHCS : SV_POSITION; float2 uv : TEXCOORD0; float3 normalWS : TEXCOORD1; };

            CBUFFER_START(UnityPerMaterial)
${cbuffer}
            CBUFFER_END

            Varyings vert(Attributes IN)
            {
                Varyings OUT;
                OUT.positionHCS = TransformObjectToHClip(IN.positionOS.xyz);
                OUT.normalWS = TransformObjectToWorldNormal(IN.normalOS);
                OUT.uv = IN.uv;
                return OUT;
            }

            half4 frag(Varyings IN) : SV_Target
            {
                return half4(IN.uv, 0.5 + 0.5 * sin(_Time.y), 1.0);
            }
            ENDHLSL
        }
    }
}
`;

  return {
    platform: 'unity_urp',
    platformLabel: getPlatformLabel('unity_urp'),
    usedAI: false,
    note: 'Template fallback used. Configure an active AI endpoint in Settings for full automatic GLSL -> HLSL translation.',
    files: [
      { filename: `${pascal}.shader`, language: 'hlsl', content },
      {
        filename: 'README.md',
        language: 'markdown',
        content: isPost
          ? `# ${def.name} (Unity URP Fullscreen Post-Process)\n\n1. Copy \`${pascal}.shader\` into \`Assets/Shaders/\`.\n2. Create a Material using \`MeshEditor/${pascal}\`.\n3. Add a **Full Screen Pass Renderer Feature** to your URP Renderer Asset and assign the Material.\n`
          : `# ${def.name} (Unity URP)\n\n1. Copy \`${pascal}.shader\` into \`Assets/Shaders/\`.\n2. Right-click the shader -> Create -> Material.\n3. Drag the material onto your imported GLB mesh.\n`,
      },
    ],
  };
}

function buildWebGpuFallbackExport(
  def: ShaderDefinition,
  slug: string,
  pascal: string
): ShaderExportBundle {
  const wgsl = `// ${def.name} - WebGPU WGSL Template (Configure an AI endpoint in Settings for full automatic GLSL -> WGSL translation)
struct Uniforms {
  uTime: f32,
  _pad0: f32,
  uResolution: vec2<f32>,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;

struct VertexOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) vUV: vec2<f32>,
};

@vertex
fn vs_main(@location(0) position: vec3<f32>, @location(1) uv: vec2<f32>) -> VertexOut {
  var out: VertexOut;
  out.pos = vec4<f32>(position, 1.0);
  out.vUV = uv;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  return vec4<f32>(in.vUV, 0.5 + 0.5 * sin(uniforms.uTime), 1.0);
}
`;

  return {
    platform: 'webgpu_wgsl',
    platformLabel: getPlatformLabel('webgpu_wgsl'),
    usedAI: false,
    note: 'Template fallback used (no AI endpoint active). Configure an AI endpoint in Settings for automatic full WGSL translation.',
    files: [
      { filename: `${slug}.wgsl`, language: 'wgsl', content: wgsl },
      {
        filename: 'README.md',
        language: 'markdown',
        content: `# ${def.name} (WebGPU WGSL)\n\nLoad \`${slug}.wgsl\` via \`device.createShaderModule({ code })\` and bind the \`Uniforms\` buffer at \`@group(0) @binding(0)\`.\n`,
      },
    ],
  };
}
