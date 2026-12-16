import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  normalizeUniformValue,
  ShaderDefinition,
  ShaderMode,
  ShaderSceneContext,
  ShaderUniformDef,
  ShaderUniformType,
} from './ShaderStudioTypes';

export interface ParsedAIShaderResponse {
  explanation: string;
  shader?: ShaderDefinition;
}

export const SHADER_STUDIO_QUICK_PROMPTS: Array<{
  label: string;
  mode: ShaderMode;
  prompt: string;
}> = [
  {
    label: 'Sci-Fi Forcefield',
    mode: 'material',
    prompt:
      'Create a glowing sci-fi hexagonal energy forcefield shader with Fresnel edge glow, animated pulse waves, and customizable color, hex scale, and opacity.',
  },
  {
    label: 'Stylized Water',
    mode: 'material',
    prompt:
      'Create a stylized animated water surface shader with gentle vertex waves, foam crests, deep/shallow color gradient, and Fresnel reflections.',
  },
  {
    label: 'Procedural Wood (Bake)',
    mode: 'material',
    prompt:
      'Create a static UV-based procedural wood grain shader with warm oak rings and subtle knots, suitable for baking into a PBR texture for GLB export.',
  },
  {
    label: 'Convert Shadertoy to 3D',
    mode: 'material',
    prompt:
      'Refactor the current shader into a clean 3D surface shader with diffuse/Fresnel lighting, remove any Shadertoy boilerplate, and expose clean color and speed parameters.',
  },
  {
    label: 'Volumetric Smoke (3D Depth)',
    mode: 'postprocess',
    prompt:
      'Create a 3D world-space ray-marched volumetric smoke plume anchored around (0, 1.5, 0) using uInvViewProjection, uCameraPosition, and depthSampler for true geometry occlusion.',
  },
  {
    label: 'Glowing 3D Fireflies',
    mode: 'postprocess',
    prompt:
      'Create glowing warm fireflies drifting in 3D world space around the scene using uInvViewProjection, uCameraPosition, and depthSampler so meshes properly occlude fireflies behind them.',
  },
  {
    label: 'Dreamy Bloom + Vignette',
    mode: 'postprocess',
    prompt:
      'Create a fullscreen post-processing shader that adds a soft dreamy bloom glow around bright highlights, warm film color grading, and a subtle vignette.',
  },
  {
    label: 'Retro Pixelate & Dither',
    mode: 'postprocess',
    prompt:
      'Create a retro pixel-art post-processing shader with adjustable pixel size, ordered Bayer dithering, and limited color palette quantization.',
  },
];

function formatVec3(v: [number, number, number]): string {
  return `[${v.map((n) => Number(n.toFixed(3))).join(', ')}]`;
}

function buildSceneContextBlock(sceneContext?: ShaderSceneContext | null): string {
  if (!sceneContext) return '';
  const lines: string[] = ['\n3D SCENE & SELECTION CONTEXT (live world-space coordinates, Y-up):'];

  if (sceneContext.selectedMeshes.length > 0) {
    lines.push('Currently Selected Mesh(es):');
    for (const m of sceneContext.selectedMeshes) {
      lines.push(
        `- "${m.name}" | topCenter: ${formatVec3(m.topCenter)} | center: ${formatVec3(m.worldCenter)} | min: ${formatVec3(m.worldMin)} | max: ${formatVec3(m.worldMax)} | size: ${formatVec3(m.size)}`
      );
    }
  } else {
    lines.push('Currently Selected Mesh(es): none');
  }

  if (sceneContext.meshes.length > 0) {
    lines.push(
      `Scene Meshes (${sceneContext.meshes.length} of ${sceneContext.totalMeshCount} visible):`
    );
    for (const m of sceneContext.meshes) {
      const selTag = m.selected ? ' [SELECTED]' : '';
      lines.push(
        `- "${m.name}"${selTag} | topCenter: ${formatVec3(m.topCenter)} | center: ${formatVec3(m.worldCenter)} | size: ${formatVec3(m.size)}`
      );
    }
  }

  if (sceneContext.sceneBounds) {
    const b = sceneContext.sceneBounds;
    lines.push(
      `Overall Scene Bounds: min=${formatVec3(b.min)}, max=${formatVec3(b.max)}, center=${formatVec3(b.center)}, size=${formatVec3(b.size)}`
    );
  }

  if (sceneContext.camera) {
    const targetStr = sceneContext.camera.target
      ? `, target=${formatVec3(sceneContext.camera.target)}`
      : '';
    lines.push(`Active Camera: pos=${formatVec3(sceneContext.camera.position)}${targetStr}`);
  }

  lines.push(
    'SPATIAL ANCHORING GUIDANCE: When the user refers to the selected object or a named mesh in the scene (e.g. "get the chimney smoking", "add glow to the lamp", "ground fog"), use its exact world-space coordinates above (such as `topCenter` for rising smoke/fire or `worldCenter` for halos) as default values for exposed `vec3` uniforms, and scale effect radius/height proportionally to the mesh `size`.'
  );
  return lines.join('\n') + '\n';
}

/**
 * Builds the specialized Shader Studio system prompt instructing the LLM to author
 * valid WebGL/GLSL ES 1.00 shaders for Babylon.js and return a structured JSON block.
 */
export function buildShaderStudioSystemPrompt(
  mode: ShaderMode,
  currentShader: ShaderDefinition | null,
  sceneContext?: ShaderSceneContext | null
): string {
  const modeSpec =
    mode === 'material'
      ? `ACTIVE MODE: "material" (Babylon.js ShaderMaterial applied to a 3D mesh)
- Standard attributes available in vertexShader: attribute vec3 position; attribute vec3 normal; attribute vec2 uv;
- Standard built-in uniforms (always bound automatically):
  - uniform mat4 world;
  - uniform mat4 worldViewProjection;
  - uniform float uTime;
  - uniform vec3 uCameraPosition;
  - uniform vec2 uResolution;
- Standard varyings: varying vec2 vUV; varying vec3 vNormalW; varying vec3 vPositionW; varying vec3 vPositionL;
- Always start BOTH vertexShader and fragmentShader with: precision highp float;
- Use GLSL ES 1.00 syntax (attribute / varying / gl_FragColor / texture2D) for maximum WebGL compatibility. Do NOT use #version 300 es, in/out, or texture().
- If you do not need vertex displacement, keep the standard vertexShader.`
      : `ACTIVE MODE: "postprocess" (Babylon.js fullscreen PostProcess over the 3D camera render)
- vertexShader MUST be an empty string "".
- fragmentShader MUST start with: precision highp float;
- Built-in inputs already bound automatically (declare only the ones you use):
  - varying vec2 vUV;
  - uniform sampler2D textureSampler; // rendered 3D scene color
  - uniform sampler2D depthSampler; // linear scene depth in [0..1] (0 = near plane, 1 = far/sky). Declare this whenever you want 3D occlusion, volumetric fog/smoke, depth-of-field, or depth outlines!
  - uniform float uTime;
  - uniform vec2 uResolution;
  - uniform vec3 uCameraPosition; // world-space camera origin
  - uniform mat4 uInvViewProjection; // inverse(View * Projection) matrix for exact 3D world ray reconstruction
  - uniform float uCameraMinZ; // camera near plane
  - uniform float uCameraMaxZ; // camera far plane
- World-space ray & depth reconstruction formula (use this for volumetric smoke, fog, 3D fireflies, god rays, etc.):
  vec4 ndc = vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
  vec4 worldFar = uInvViewProjection * ndc;
  vec3 rayDir = normalize(worldFar.xyz / worldFar.w - uCameraPosition);
  float linearDepth01 = texture2D(depthSampler, vUV).r; // 0=near, 1=far
  float sceneDist = mix(uCameraMinZ, uCameraMaxZ, linearDepth01); // distance along camera view depth for geometry occlusion
- Sample the rendered 3D scene with texture2D(textureSampler, uv).
- Use GLSL ES 1.00 syntax (varying / gl_FragColor / texture2D). Do NOT use #version 300 es or texture().`;

  const currentContext = currentShader
    ? `\nCURRENT SHADER IN EDITOR:\nName: ${currentShader.name}\nMode: ${currentShader.mode}\nUniforms: ${JSON.stringify(
        currentShader.uniforms
      )}\nVertex Shader:\n\`\`\`glsl\n${currentShader.vertexShader || '(none)'}\n\`\`\`\nFragment Shader:\n\`\`\`glsl\n${
        currentShader.fragmentShader
      }\n\`\`\`\n`
    : '';

  return `You are an expert Graphics & Shader Engineer inside Mesh Editor's Shader Studio.
Your job is to design mathematically clean, visually stunning real-time GLSL shaders (procedural noise, FBM, SDFs, Fresnel, cel/toon shading, dissolve, holograms, water, post-processing filters, and refactoring Shadertoy code into clean 3D shaders).

${modeSpec}

UNIFORM PARAMETER SCHEMA:
Expose 3 to 7 artist-friendly custom uniforms so the user gets live sliders, vector inputs, toggles, and color pickers.
Supported uniform types (all have dedicated live UI controls in the Params tab):
- "float": declared as \`uniform float uName;\` with numeric \`value\`, \`min\`, \`max\`, \`step\`.
- "int": declared as \`uniform int uName;\` with integer \`value\`, \`min\`, \`max\`, \`step\` (default 1).
- "color": declared as \`uniform vec3 uName;\` with hex string \`value\` like "#00e5ff".
- "bool": declared as \`uniform float uName;\` (0.0 or 1.0) with \`value\` 0 or 1.
- "vec2": declared as \`uniform vec2 uName;\` with \`value\` [x, y] and optional \`step\`.
- "vec3": declared as \`uniform vec3 uName;\` with \`value\` [x, y, z] and optional \`step\` (ideal for 3D world-space anchor positions, wind velocity, or light direction).
- "vec4": declared as \`uniform vec4 uName;\` with \`value\` [x, y, z, w] and optional \`step\`.
Every custom uniform you declare in GLSL MUST appear in the \`uniforms\` array, and vice versa. Never redeclare built-ins (\`uTime\`, \`uResolution\`, \`uCameraPosition\`, \`uInvViewProjection\`, \`uCameraMinZ\`, \`uCameraMaxZ\`, \`world\`, \`worldViewProjection\`, \`textureSampler\`, \`depthSampler\`) inside the \`uniforms\` array.

OUTPUT FORMAT:
Always reply with a brief 1-3 sentence explanation in English, followed by EXACTLY ONE fenced \`\`\`json block matching this schema:
\`\`\`json
{
  "name": "Short Shader Name",
  "mode": "${mode}",
  "description": "One-sentence summary",
  "transparent": false,
  "backFaceCulling": true,
  "uniforms": [
    { "name": "uColor", "label": "Primary Color", "type": "color", "value": "#00e5ff" },
    { "name": "uSpeed", "label": "Speed", "type": "float", "value": 1.2, "min": 0.0, "max": 5.0, "step": 0.1 }
  ],
  "vertexShader": "...",
  "fragmentShader": "..."
}
\`\`\`

RULES:
- Double-check all GLSL types (use 1.0 not 1 for floats, match vec3/vec4 operations).
- NEVER use GLSL ES reserved keywords as variable or function names: \`active\`, \`sample\`, \`filter\`, \`output\`, \`input\`, \`common\`, \`partition\`, \`fixed\`, \`half\`, \`double\`, \`long\`, \`short\`, \`class\`, \`union\`, \`enum\`, \`this\`, \`static\`, \`public\`, \`interface\`, \`namespace\`, \`using\`, \`superp\`, \`cast\`, \`goto\`, \`default\`, \`switch\`.
- Avoid non-constant loop bounds (use constant integer loops like \`for (int i = 0; i < 5; i++)\`).
- Make sure the shader compiles cleanly on WebGL1 & WebGL2 without any warnings or errors.
${buildSceneContextBlock(sceneContext)}${currentContext}`;
}

/**
 * Extracts a structured ShaderDefinition and plain explanation text from an LLM response.
 */
export function parseAIShaderResponse(
  rawText: string,
  fallbackMode: ShaderMode
): ParsedAIShaderResponse {
  const text = String(rawText || '').trim();
  if (!text) {
    return { explanation: 'Empty response from AI model.' };
  }

  // Try to locate a fenced ```json ... ``` block (or generic ``` ... ``` containing JSON)
  const fenceMatches = Array.from(text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  let parsedObj: any = null;
  let matchedBlock = '';

  for (const m of fenceMatches) {
    const candidate = (m[1] || '').trim();
    if (!candidate.startsWith('{')) continue;
    try {
      const obj = JSON.parse(candidate);
      if (obj && typeof obj.fragmentShader === 'string') {
        parsedObj = obj;
        matchedBlock = m[0];
        break;
      }
    } catch {
      // try next block
    }
  }

  // Fallback: try raw JSON substring if model omitted code fences
  if (!parsedObj) {
    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const candidate = text.slice(firstBrace, lastBrace + 1);
        const obj = JSON.parse(candidate);
        if (obj && typeof obj.fragmentShader === 'string') {
          parsedObj = obj;
          matchedBlock = candidate;
        }
      } catch {
        // ignore
      }
    }
  }

  const explanation = (matchedBlock ? text.replace(matchedBlock, '') : text)
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!parsedObj) {
    return { explanation: explanation || text };
  }

  const mode: ShaderMode =
    parsedObj.mode === 'postprocess' || parsedObj.mode === 'material'
      ? parsedObj.mode
      : fallbackMode;

  const builtInNames = new Set([
    'world',
    'worldView',
    'worldViewProjection',
    'view',
    'projection',
    'uTime',
    'uResolution',
    'uCameraPosition',
    'uInvViewProjection',
    'uCameraMinZ',
    'uCameraMaxZ',
    'textureSampler',
    'depthSampler',
  ]);

  const validTypes = new Set<ShaderUniformType>([
    'float',
    'int',
    'color',
    'vec2',
    'vec3',
    'vec4',
    'bool',
  ]);

  const rawUniforms: any[] = Array.isArray(parsedObj.uniforms) ? parsedObj.uniforms : [];
  const uniforms: ShaderUniformDef[] = rawUniforms
    .filter((u) => u && typeof u.name === 'string' && !builtInNames.has(u.name))
    .map((u) => {
      const rawType = typeof u.type === 'string' ? u.type.trim().toLowerCase() : 'float';
      const type: ShaderUniformType = validTypes.has(rawType as ShaderUniformType)
        ? (rawType as ShaderUniformType)
        : 'float';
      const value = normalizeUniformValue(type, u.value);
      const isVec = type === 'vec2' || type === 'vec3' || type === 'vec4';
      const isScalar = type === 'float' || type === 'int';
      const defaultMin = isScalar ? Math.min(0, Number(value) || 0) : undefined;
      const defaultMax = isScalar ? Math.max(10, (Number(value) || 0) * 2) : undefined;
      return {
        name: u.name.trim(),
        label: String(u.label || u.name).trim(),
        type,
        value,
        min: typeof u.min === 'number' ? u.min : defaultMin,
        max: typeof u.max === 'number' ? u.max : defaultMax,
        step:
          typeof u.step === 'number'
            ? u.step
            : type === 'int'
            ? 1
            : isVec
            ? 0.1
            : 0.05,
      };
    });

  const shader: ShaderDefinition = {
    id: `ai_shader_${Date.now()}`,
    name: String(parsedObj.name || 'AI Custom Shader').trim(),
    mode,
    description: typeof parsedObj.description === 'string' ? parsedObj.description.trim() : undefined,
    transparent: Boolean(parsedObj.transparent),
    backFaceCulling: parsedObj.backFaceCulling !== false,
    vertexShader:
      mode === 'postprocess'
        ? ''
        : typeof parsedObj.vertexShader === 'string' && parsedObj.vertexShader.trim().length > 0
        ? sanitizeGlslReservedWords(parsedObj.vertexShader.trim())
        : DEFAULT_MATERIAL_VERTEX_SHADER,
    fragmentShader: sanitizeGlslReservedWords(String(parsedObj.fragmentShader || '').trim()),
    uniforms,
  };

  return {
    explanation: explanation || `Generated "${shader.name}" shader.`,
    shader,
  };
}

/**
 * Replaces commonly-hallucinated GLSL ES 1.00 reserved keywords (e.g. `active`, `sample`, `filter`,
 * `output`, `input`, `common`, `partition`) when used as standalone identifiers outside comments.
 */
export function sanitizeGlslReservedWords(glsl: string): string {
  if (!glsl) return glsl;
  const reservedPattern = /\b(active|sample|filter|output|input|common|partition)\b/g;
  // Split out single-line and block comments so we only touch executable GLSL code
  return glsl
    .split(/(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/g)
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment; // comment
      return segment.replace(reservedPattern, '$1_v');
    })
    .join('');
}
