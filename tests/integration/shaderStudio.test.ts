import { describe, expect, it } from 'vitest';
import { BUILTIN_SHADER_PRESETS, getPresetById, getPresetsByMode } from '../../src/shaderStudio/ShaderPresets';
import { isShadertoyCode, wrapShadertoyCode } from '../../src/shaderStudio/ShadertoyAdapter';
import {
  parseAIShaderResponse,
  buildShaderStudioSystemPrompt,
  sanitizeGlslReservedWords,
} from '../../src/shaderStudio/ShaderAIChat';
import {
  buildShaderExportZipBlob,
  generatePlatformExportBundle,
  SHADER_EXPORT_PLATFORMS,
} from '../../src/shaderStudio/ShaderExporter';
import { createBuiltinEditorTools, ShaderStudioEditorTool } from '../../src/tools/editor';

describe('Shader Studio', () => {
  it('registers ShaderStudioEditorTool in built-in editor tools with compiled EJS view', () => {
    const tools = createBuiltinEditorTools();
    const shaderTool = tools.find((t) => t.name === 'shader_studio');
    expect(shaderTool).toBeInstanceOf(ShaderStudioEditorTool);
    expect(shaderTool?.category).toBe('Materials');
    expect(shaderTool?.dialogId).toBe('dialog-shader-studio');
    const html = (shaderTool as ShaderStudioEditorTool).getViewTemplate();
    expect(html).toContain('id="dialog-shader-studio"');
    expect(html).toContain('AI Shader Studio');
    expect(html).toContain('data-lucide="film"');
    expect(html).toContain('btnShaderStudioQuickPrompt');
    expect(html).toContain('shaderStudioSessionSelect');
    expect(html).toContain('btnShaderStudioBakeApply');
    expect(html).toContain('btnShaderStudioDownloadZip');
  });

  it('provides built-in presets for both material and postprocess modes', () => {
    const materials = getPresetsByMode('material');
    const postFx = getPresetsByMode('postprocess');
    expect(materials.length).toBeGreaterThanOrEqual(4);
    expect(postFx.length).toBeGreaterThanOrEqual(3);
    expect(BUILTIN_SHADER_PRESETS.every((p) => p.fragmentShader.includes('precision highp float'))).toBe(true);
  });

  it('detects and wraps Shadertoy mainImage shaders for material and postprocess modes', () => {
    const sample = `
void mainImage(out vec4 fragColor, in vec2 fragCoord) {
  vec2 uv = fragCoord / iResolution.xy;
  vec4 tex = texture(iChannel0, uv);
  fragColor = vec4(uv, 0.5 + 0.5 * sin(iTime), 1.0) * 0.5 + tex * 0.5;
}`;
    expect(isShadertoyCode(sample)).toBe(true);
    expect(isShadertoyCode('void main() { gl_FragColor = vec4(1.0); }')).toBe(false);

    const matWrapped = wrapShadertoyCode(sample, 'material', 'Rainbow');
    expect(matWrapped.mode).toBe('material');
    expect(matWrapped.fragmentShader).toContain('void main(void)');
    expect(matWrapped.fragmentShader).toContain('stSampleChannel0(');
    expect(matWrapped.vertexShader).toContain('worldViewProjection');

    const postWrapped = wrapShadertoyCode(sample, 'postprocess', 'Rainbow Post');
    expect(postWrapped.mode).toBe('postprocess');
    expect(postWrapped.fragmentShader).toContain('textureSampler');
    expect(postWrapped.fragmentShader).toContain('stSampleChannel0(');
  });

  it('parses structured AI shader responses and strips built-in uniforms', () => {
    const aiText = `Here is a pulsing neon shader.
\`\`\`json
{
  "name": "Neon Pulse",
  "mode": "material",
  "transparent": true,
  "uniforms": [
    { "name": "uTime", "label": "Time", "type": "float", "value": 0 },
    { "name": "uColor", "label": "Glow", "type": "color", "value": "#ff00ff" },
    { "name": "uSpeed", "label": "Speed", "type": "float", "value": 2.0, "min": 0, "max": 5, "step": 0.1 }
  ],
  "fragmentShader": "precision highp float; uniform vec3 uColor; void main(void) { gl_FragColor = vec4(uColor, 1.0); }"
}
\`\`\``;
    const parsed = parseAIShaderResponse(aiText, 'material');
    expect(parsed.explanation).toContain('pulsing neon shader');
    expect(parsed.shader).toBeDefined();
    expect(parsed.shader?.name).toBe('Neon Pulse');
    expect(parsed.shader?.uniforms.map((u) => u.name)).toEqual(['uColor', 'uSpeed']);

    const sysPrompt = buildShaderStudioSystemPrompt('material', parsed.shader!);
    expect(sysPrompt).toContain('ACTIVE MODE: "material"');
    expect(sysPrompt).toContain('Neon Pulse');

    const postPrompt = buildShaderStudioSystemPrompt('postprocess', null);
    expect(postPrompt).toContain('depthSampler');
    expect(postPrompt).toContain('uInvViewProjection');
    expect(postPrompt).toContain('uCameraPosition');

    const sanitized = sanitizeGlslReservedWords(
      '// keep active in comment\nfloat active = 1.0;\nfloat sample = active * 0.5;'
    );
    expect(sanitized).toContain('// keep active in comment');
    expect(sanitized).toContain('float active_v = 1.0;');
    expect(sanitized).toContain('float sample_v = active_v * 0.5;');
  });

  it('exports valid file bundles and ZIP archives for all 6 target platforms', async () => {
    const hologram = getPresetById('hologram')!;

    for (const opt of SHADER_EXPORT_PLATFORMS) {
      const bundle = await generatePlatformExportBundle(hologram, opt.id);
      expect(bundle.platform).toBe(opt.id);
      expect(bundle.files.length).toBeGreaterThanOrEqual(2);
      expect(bundle.files.some((f) => f.filename === 'README.md')).toBe(true);

      const zipBlob = buildShaderExportZipBlob(bundle);
      expect(zipBlob.type).toBe('application/zip');
      expect(zipBlob.size).toBeGreaterThan(100);
    }

    // Verify AI-assisted conversion path for Godot 4
    const aiGodot = await generatePlatformExportBundle(hologram, 'godot', async () => {
      return `\`\`\`json
{
  "files": [
    { "filename": "sci_fi_hologram.gdshader", "language": "glsl", "content": "shader_type spatial;\\nvoid fragment() { ALBEDO = vec3(0.0, 0.9, 1.0); }" }
  ],
  "readme": "Drop into Godot 4."
}
\`\`\``;
    });
    expect(aiGodot.usedAI).toBe(true);
    expect(aiGodot.files[0].filename).toBe('sci_fi_hologram.gdshader');
    expect(aiGodot.files[0].content).toContain('shader_type spatial;');

    // Verify Post-Process FX -> Unity URP export (never crashes even on malformed AI response)
    const crtPost = getPresetById('post_crt_retro')!;
    const unityPostFallback = await generatePlatformExportBundle(crtPost, 'unity_urp', async () => {
      return 'Not valid JSON at all';
    });
    expect(unityPostFallback.platform).toBe('unity_urp');
    expect(unityPostFallback.files[0].content).toContain('Blit.hlsl');
    expect(unityPostFallback.files[0].content).toContain('_BlitTexture');
  });

  it('exports and restores AI Shader Studio project state for .babylon files', async () => {
    const tool = new ShaderStudioEditorTool();
    expect(tool.exportProjectState()).toBeUndefined();

    const hologram = getPresetById('hologram')!;
    const crt = getPresetById('post_crt_retro')!;
    const mockApp: any = { service: {}, showToast: () => {} };

    await tool.restoreProjectState(mockApp, {
      version: 1,
      currentMode: 'postprocess',
      selectedShaderId: crt.id,
      shaders: [hologram, crt],
      meshAssignments: { [hologram.id]: ['Box_01'] },
      activePostProcessIds: [crt.id],
    });

    const exported = tool.exportProjectState();
    expect(exported).toBeDefined();
    expect(exported?.version).toBe(1);
    expect(exported?.currentMode).toBe('postprocess');
    expect(exported?.selectedShaderId).toBe(crt.id);
    expect(exported?.shaders.length).toBe(2);
    expect(exported?.shaders.map((s) => s.id)).toEqual([hologram.id, crt.id]);
  });
});
