import {
  Color3,
  Color4,
  CSG,
  CSG2,
  DynamicTexture,
  IsCSG2Ready,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  MultiMaterial,
  PBRMaterial,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import * as earcutModule from 'earcut';
const earcut: any = (earcutModule as any).default || earcutModule;
import { MeshEditorService } from './MeshEditorService';
import {
  ActionRecord,
  AI3DPipelineId,
  AIAgentChatMessage,
  AIAgentEndpointConfig,
  AIAgentProtocol,
  AIAgentRequestOptions,
  AIAgentSkillDefinition,
  AIAgentTokenUsage,
  AIAgentToolExecutionStep,
  ImageGeneratorBackendId,
  ImageGeneratorProviderConfig,
  Neural3DBackendId,
  Neural3DProviderConfig,
  Neural3DProvidersMap,
} from './types';
import {
  AI_ENDPOINT_PRESETS,
  AI_PROTOCOL_INFO,
  AIProtocolInfo,
  buildProtocolChatPayload,
  buildProtocolHeaders,
  buildProtocolTestPayload,
  DEFAULT_ANTHROPIC_MAX_TOKENS,
  DEFAULT_AZURE_API_VERSION,
  DEFAULT_OLLAMA_NUM_CTX,
  EndpointPreset,
  extractProtocolErrorMessage,
  extractProtocolTokenUsage,
  findMatchingPreset,
  normalizeProtocolResponse,
  parseModelsResponse,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
  resolveProtocol,
} from './ai/LLMProviderAdapter';
export {
  AI_ENDPOINT_PRESETS,
  AI_PROTOCOL_INFO,
  DEFAULT_ANTHROPIC_MAX_TOKENS,
  DEFAULT_AZURE_API_VERSION,
  DEFAULT_OLLAMA_NUM_CTX,
  extractProtocolTokenUsage,
  findMatchingPreset,
  resolveProtocol,
  resolveChatEndpointUrl,
  resolveModelsEndpointUrl,
} from './ai/LLMProviderAdapter';
export type { AIProtocolInfo, EndpointPreset } from './ai/LLMProviderAdapter';
import {
  createDefaultNeural3DProviders,
  NEURAL_3D_PROTOCOL_DEFAULTS,
  Neural3DGeneratorService,
  normalizeNeural3DProviders,
} from './Neural3DGeneratorService';
export {
  createDefaultNeural3DProviders,
  NEURAL_3D_PROTOCOL_DEFAULTS,
  Neural3DGeneratorService,
  normalizeNeural3DProviders,
} from './Neural3DGeneratorService';
import {
  createDefaultImageGeneratorProviders,
  ExternalImageGeneratorService,
  IMAGE_GENERATOR_PROTOCOL_DEFAULTS,
  normalizeImageGeneratorProviders,
} from './textures/ExternalImageGeneratorService';
export {
  createDefaultImageGeneratorProviders,
  ExternalImageGeneratorService,
  IMAGE_GENERATOR_PROTOCOL_DEFAULTS,
  normalizeImageGeneratorProviders,
} from './textures/ExternalImageGeneratorService';
import {
  ToolRegistry,
  ToolInterface,
  ToolExecutionContext,
  createDefaultToolRegistry,
} from './tools';
import {
  detectZFighting,
  ZFightingCheckOptions,
  ZFightingReport,
} from './geometry/zFightingDetector';
import { getSplatCount, isGaussianSplatMesh } from './splatting/GaussianSplatUtils';

export type {
  ProceduralTextureType,
  ProceduralTextureOptions,
} from './tools/textureUtils';
export {
  generateProceduralTextureDataUrl,
} from './tools/textureUtils';

// Ensure earcut is available globally for Babylon.js PolygonMeshBuilder / ExtrudePolygon
if (typeof globalThis !== 'undefined') {
  (globalThis as any).earcut = earcut;
}

export const AI_AGENT_STORAGE_KEY = 'mesheditor_ai_agent_config';

export const FAST_TOOL_NAMES: readonly string[] = [
  'modeler_execute_babylon_code',
  'modeler_get_scene_info',
  'modeler_transform_mesh',
  'modeler_generate_texture',
  'modeler_generate_neural_mesh',
];

export const FAST_TOOL_SET: ReadonlySet<string> = new Set(FAST_TOOL_NAMES);

export const NEURAL_TOOL_NAMES: readonly string[] = [
  'modeler_generate_neural_mesh',
  'modeler_get_scene_info',
  'modeler_transform_mesh',
  'modeler_create_material',
  'modeler_apply_material',
  'modeler_retopologize_mesh',
  'modeler_execute_babylon_code',
];

export const NEURAL_TOOL_SET: ReadonlySet<string> = new Set(NEURAL_TOOL_NAMES);

export const CORE_TOOL_NAMES: readonly string[] = [
  'modeler_execute_babylon_code',
  'modeler_get_scene_info',
  'modeler_create_primitive',
  'modeler_create_rounded_box',
  'modeler_create_sdf_mesh',
  'modeler_create_lathe',
  'modeler_create_tube',
  'modeler_boolean_operation',
  'modeler_create_material',
  'modeler_apply_material',
  'modeler_transform_mesh',
  'modeler_merge_meshes',
  'modeler_generate_texture',
  'modeler_generate_neural_mesh',
  'modeler_gaussian_splat',
  'modeler_mesh_to_splats',
  'cad_create_part',
  'cad_modify_part',
  'cad_align_and_measure',
  'cad_inspect_and_cutlist',
];

export const CORE_TOOL_SET: ReadonlySet<string> = new Set(CORE_TOOL_NAMES);

export interface AI3DPipelinePreset {
  id: Exclude<AI3DPipelineId, 'custom'>;
  name: string;
  badge: string;
  description: string;
  skillIds: readonly string[] | 'all';
  toolNames: readonly string[] | 'all';
  visualCritique: boolean;
  checkZFighting: boolean;
  maxIterations: number;
}

export const AI_3D_PIPELINES: Record<Exclude<AI3DPipelineId, 'custom'>, AI3DPipelinePreset> = {
  fast: {
    id: 'fast',
    name: 'Script-First (Default)',
    badge: 'Script-First',
    description:
      'Single-script Babylon.js pipeline with lean PBR/anatomy skills and 5 orthogonal tools for direct procedural 3D generation.',
    skillIds: ['script-first', 'mesh-updater', 'image-to-mesh', 'figure-sculptor', 'neural-3d-generator'],
    toolNames: FAST_TOOL_NAMES,
    visualCritique: false,
    checkZFighting: false,
    maxIterations: 4,
  },
  standard: {
    id: 'standard',
    name: 'Core Tools (Balanced)',
    badge: 'Balanced',
    description:
      'Balanced workflow with all 20 Core Tools (SDF, Lathe, Tube, CAD, Splats) and contextual modeling skills.',
    skillIds: [
      'procedural-modeler',
      'mesh-updater',
      'image-to-mesh',
      'figure-sculptor',
      'neural-3d-generator',
      'mini-cad',
    ],
    toolNames: CORE_TOOL_NAMES,
    visualCritique: false,
    checkZFighting: false,
    maxIterations: 6,
  },
  neural: {
    id: 'neural',
    name: 'Neural 3D (Hunyuan3D / TRELLIS / Hi3D)',
    badge: 'Neural 3D',
    description:
      'Streamlined for external Neural 3D Generators: omits heavy procedural skills so Image-to-3D and Text-to-3D stay fast.',
    skillIds: ['neural-3d-generator', 'mesh-updater'],
    toolNames: NEURAL_TOOL_NAMES,
    visualCritique: false,
    checkZFighting: false,
    maxIterations: 4,
  },
  full: {
    id: 'full',
    name: 'Full Studio (All Skills & Tools)',
    badge: 'Maximum',
    description:
      'Enables every built-in skill, all modeling tools, Multi-View Visual Critique, and Z-Fighting verification.',
    skillIds: 'all',
    toolNames: 'all',
    visualCritique: true,
    checkZFighting: true,
    maxIterations: 10,
  },
};

export const DEFAULT_AI_AGENT_CONFIG: AIAgentEndpointConfig = {
  protocol: 'openai',
  pipeline: 'fast',
  baseUrl: '/api/antigravity/v1',
  apiKey: '',
  model: 'gemini-3.8-flash-medium',
  temperature: 0.2,
  sendTemperature: true,
  maxTokens: DEFAULT_ANTHROPIC_MAX_TOKENS,
  promptCaching: true,
  ollamaNumCtx: DEFAULT_OLLAMA_NUM_CTX,
  azureApiVersion: DEFAULT_AZURE_API_VERSION,
  reasoningEffort: '',
  maxIterations: 4,
  maxPolygons: 25000,
  createTextures: true,
  createNormalMaps: true,
  visualCritique: false,
  checkZFighting: false,
  promptSuffix: '',
  neural3DProviders: createDefaultNeural3DProviders(),
  imageGeneratorEnabled: false,
  imageGeneratorActiveBackend: 'pollinations',
  imageGeneratorProviders: createDefaultImageGeneratorProviders(),
  skillStates: {},
  toolStates: {},
};

/* =========================================================================
   BUILT-IN BABYLON.JS MODELING SKILLS (Loaded from /skills directory)
   ========================================================================= */
export { BUILT_IN_AGENT_SKILLS, discoverSkills, parseSkillMarkdown } from './builtInSkills';
import { BUILT_IN_AGENT_SKILLS, discoverSkills, parseSkillMarkdown } from './builtInSkills';

/* =========================================================================
   AI AGENT SERVICE
   ========================================================================= */
export class AIAgentService {
  public service: MeshEditorService;
  public config: AIAgentEndpointConfig;
  private hostConfigOverrides: Partial<AIAgentEndpointConfig> = {};
  public skills: AIAgentSkillDefinition[];
  public chatHistory: AIAgentChatMessage[] = [];
  public toolRegistry: ToolRegistry;
  private materialRegistry: Map<string, PBRMaterial> = new Map();
  private customRegisteredTools: Set<string> = new Set();
  public customFetch: typeof fetch | null = null;
  private currentRequestImages: string[] = [];
  private currentRequestSignal?: AbortSignal;
  private currentRequestOnStatus?: (statusText: string) => void;
  public hasSavedImageGeneratorConfig: boolean = false;
  public pipelineWasUnsetOnLoad: boolean = false;
  private migratedLegacyConfigToScriptFirst: boolean = false;
  private sessionPipeline: AI3DPipelineId | null = null;
  private sessionSkillStates: Record<string, boolean> | null = null;
  private sessionToolStates: Record<string, boolean> | null = null;
  private sessionVisualCritique: boolean | null = null;
  private sessionCheckZFighting: boolean | null = null;
  private sessionMaxIterations: number | null = null;
  private sessionTokenUsage: AIAgentTokenUsage = { inputTokens: 0, outputTokens: 0 };
  private modelsWithoutTemperature: Set<string> = new Set();

  private getTemperatureCacheKey(protocol: string, baseUrl: string | undefined, model: string): string {
    return `${protocol}|${(baseUrl || '').trim().toLowerCase()}|${(model || '').trim().toLowerCase()}`;
  }

  constructor(
    service: MeshEditorService,
    initialConfig?: Partial<AIAgentEndpointConfig>,
    customFetch?: typeof fetch
  ) {
    this.service = service;
    this.customFetch = customFetch || null;
    this.skills = discoverSkills();
    this.toolRegistry = createDefaultToolRegistry();
    const saved = this.loadSavedConfig();
    if (
      initialConfig?.imageGeneratorActiveBackend !== undefined ||
      initialConfig?.imageGeneratorEnabled !== undefined ||
      initialConfig?.imageGeneratorProviders !== undefined
    ) {
      this.hasSavedImageGeneratorConfig = true;
    }
    this.config = {
      ...DEFAULT_AI_AGENT_CONFIG,
      ...saved,
      ...initialConfig,
      neural3DProviders: normalizeNeural3DProviders(
        initialConfig?.neural3DProviders || saved.neural3DProviders || DEFAULT_AI_AGENT_CONFIG.neural3DProviders
      ),
      imageGeneratorProviders: normalizeImageGeneratorProviders(
        initialConfig?.imageGeneratorProviders ||
          saved.imageGeneratorProviders ||
          DEFAULT_AI_AGENT_CONFIG.imageGeneratorProviders
      ),
      skillStates: {
        ...(saved.skillStates || {}),
        ...(initialConfig?.skillStates || {}),
      },
    };
    this.applySavedSkillStates();
    if (this.migratedLegacyConfigToScriptFirst && !initialConfig?.pipeline) {
      const preset = AI_3D_PIPELINES.fast;
      const nextSkillStates: Record<string, boolean> = {};
      for (const skill of this.skills) {
        const enabled = preset.skillIds === 'all' ? true : preset.skillIds.includes(skill.id);
        skill.enabled = enabled;
        nextSkillStates[skill.id] = enabled;
      }
      const nextToolStates: Record<string, boolean> = {};
      for (const tool of this.toolRegistry.getAll()) {
        nextToolStates[tool.name] =
          preset.toolNames === 'all'
            ? true
            : preset.toolNames.includes(tool.name) || this.customRegisteredTools.has(tool.name);
      }
      this.config = {
        ...this.config,
        pipeline: 'fast',
        skillStates: nextSkillStates,
        toolStates: nextToolStates,
        visualCritique: preset.visualCritique,
        checkZFighting: preset.checkZFighting,
        maxIterations: preset.maxIterations,
      };
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(AI_AGENT_STORAGE_KEY, JSON.stringify(this.config));
        } catch {
          // ignore
        }
      }
    }
  }

  private applySavedSkillStates(): void {
    const states = this.config?.skillStates;
    const hasExplicitStates = states && typeof states === 'object' && Object.keys(states).length > 0;
    const pipelineId = this.config?.pipeline || 'fast';
    const preset = pipelineId !== 'custom' ? AI_3D_PIPELINES[pipelineId] : undefined;

    for (const skill of this.skills) {
      if (hasExplicitStates && typeof states[skill.id] === 'boolean') {
        skill.enabled = states[skill.id];
      } else if (!hasExplicitStates && preset) {
        skill.enabled = preset.skillIds === 'all' ? true : preset.skillIds.includes(skill.id);
      }
    }
  }

  public syncExternalImageGenerator(): void {
    if (!this.service?.externalImageGenerator) return;
    if (this.hasSavedImageGeneratorConfig) {
      const providers = normalizeImageGeneratorProviders(this.config.imageGeneratorProviders);
      for (const [id, prov] of Object.entries(providers)) {
        this.service.externalImageGenerator.updateProvider(id as any, prov);
      }
      const isEnabled = !!this.config.imageGeneratorEnabled;
      const activeBackend = this.config.imageGeneratorActiveBackend || 'pollinations';
      this.service.externalImageGenerator.setActiveBackend(
        isEnabled && activeBackend !== 'procedural' ? (activeBackend as any) : 'procedural'
      );
    } else {
      const extActive = this.service.externalImageGenerator.getActiveBackend();
      if (extActive !== 'procedural') {
        this.config.imageGeneratorEnabled = true;
        this.config.imageGeneratorActiveBackend = extActive;
        this.config.imageGeneratorProviders = normalizeImageGeneratorProviders(
          this.service.externalImageGenerator.getProviders()
        );
      }
    }
  }

  /**
   * Registers a custom modeling tool into the agent registry.
   */
  public registerTool(tool: ToolInterface): void {
    this.customRegisteredTools.add(tool.name);
    this.toolRegistry.register(tool);
  }

  /**
   * Builds the execution context provided to tools during dispatch.
   */
  public createToolContext(): ToolExecutionContext {
    return {
      service: this.service,
      scene: this.service.scene,
      aiAgent: this,
      attachedImages: this.currentRequestImages,
      signal: this.currentRequestSignal,
      onStatus: this.currentRequestOnStatus,
      materialRegistry: this.materialRegistry,
      findMeshByNameOrId: (id: string) => this.findMeshByNameOrId(id),
      getOrCreateMaterial: (materialName, colorHex, roughness, metallic, fallbackName) =>
        this.getOrCreateMaterial(materialName, colorHex, roughness, metallic, fallbackName),
      applyTransformArgs: (mesh, args) => this.applyTransformArgs(mesh, args),
      registerCreatedMesh: (mesh) => this.registerCreatedMesh(mesh),
      normalizeHex: (hex) => this.normalizeHex(hex),
      parseVec3: (v, defaultVal) => this.parseVec3(v, defaultVal),
      parsePolygonPoint: (p) => this.parsePolygonPoint(p),
      buildSceneSummary: () => this.buildSceneSummary(),
    };
  }

  public normalizeModelName(model: string, baseUrl?: string): string {
    let m = (model || DEFAULT_AI_AGENT_CONFIG.model).trim();
    const url = (baseUrl ?? this.config?.baseUrl ?? '').toLowerCase();

    if (url.includes('/api/antigravity') || url.includes('localhost:8787') || url.includes('127.0.0.1:8787')) {
      const lower = m.toLowerCase();
      if (lower === 'gemini-3.8-flash' || lower === 'gemini-3-flash-preview' || lower === 'gemini-3-flash' || lower === 'gemini-2.5-pro') {
        return 'gemini-3.8-flash-medium';
      }
      if (lower === 'gemini-3.1-pro-preview' || lower === 'gemini-4-argon') {
        return 'gemini-4-argon-medium';
      }
      if (lower === 'gemini-4-hydrogen' || lower === 'hydrogen') {
        return 'gemini-4-hydrogen-medium';
      }
      return m;
    }

    if (url.includes('/api/copilot')) {
      const lower = m.toLowerCase();
      if (
        !lower ||
        lower === 'claude-sonnet-4.5' ||
        lower === 'claude-sonnet-4-5' ||
        lower === 'claude-sonnet-4' ||
        lower === 'gpt-5' ||
        lower === 'gpt-4o' ||
        lower.startsWith('openai/')
      ) {
        return 'auto';
      }
      return m;
    }

    if (url.includes('generativelanguage.googleapis.com')) {
      m = m.replace(/^models\//i, '');
      const lower = m.toLowerCase();
      if (lower === 'gemini-2.5-pro') {
        return 'gemini-3-flash-preview';
      }
      if (lower === 'gemini-3.1-pro' || lower === 'gemini-3-pro') {
        return 'gemini-3.1-pro-preview';
      }
      if (
        lower === 'gemini-3-flash' ||
        lower === 'gemini-3.0-flash' ||
        lower === 'gemini-3.8-flash' ||
        lower === 'gemini-flash'
      ) {
        return 'gemini-3-flash-preview';
      }
    }
    return m;
  }

  public loadSavedConfig(): Partial<AIAgentEndpointConfig> {
    if (typeof localStorage === 'undefined') return {};
    try {
      const raw = localStorage.getItem(AI_AGENT_STORAGE_KEY);
      if (!raw) {
        this.pipelineWasUnsetOnLoad = true;
        return {};
      }
      const parsed = JSON.parse(raw);
      if (
        parsed.imageGeneratorActiveBackend !== undefined ||
        parsed.imageGeneratorEnabled !== undefined ||
        parsed.imageGeneratorProviders !== undefined
      ) {
        this.hasSavedImageGeneratorConfig = true;
      }
      const baseUrl = typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_AI_AGENT_CONFIG.baseUrl;
      const rawModel = typeof parsed.model === 'string' ? parsed.model : DEFAULT_AI_AGENT_CONFIG.model;
      const protocol = resolveProtocol(parsed);
      return {
        protocol,
        baseUrl,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : DEFAULT_AI_AGENT_CONFIG.apiKey,
        model: this.normalizeModelName(rawModel, baseUrl),
        temperature:
          typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
            ? Math.max(0, Math.min(2, parsed.temperature))
            : DEFAULT_AI_AGENT_CONFIG.temperature,
        sendTemperature:
          typeof parsed.sendTemperature === 'boolean'
            ? parsed.sendTemperature
            : DEFAULT_AI_AGENT_CONFIG.sendTemperature,
        maxTokens:
          typeof parsed.maxTokens === 'number' && parsed.maxTokens > 0
            ? parsed.maxTokens
            : DEFAULT_AI_AGENT_CONFIG.maxTokens,
        promptCaching:
          typeof parsed.promptCaching === 'boolean'
            ? parsed.promptCaching
            : DEFAULT_AI_AGENT_CONFIG.promptCaching,
        ollamaNumCtx:
          typeof parsed.ollamaNumCtx === 'number' && parsed.ollamaNumCtx >= 2048
            ? parsed.ollamaNumCtx
            : DEFAULT_AI_AGENT_CONFIG.ollamaNumCtx,
        azureApiVersion:
          typeof parsed.azureApiVersion === 'string' && parsed.azureApiVersion.trim()
            ? parsed.azureApiVersion.trim()
            : DEFAULT_AI_AGENT_CONFIG.azureApiVersion,
        reasoningEffort:
          parsed.reasoningEffort === 'low' ||
          parsed.reasoningEffort === 'medium' ||
          parsed.reasoningEffort === 'high'
            ? parsed.reasoningEffort
            : '',
        maxIterations:
          typeof parsed.maxIterations === 'number' ? parsed.maxIterations : DEFAULT_AI_AGENT_CONFIG.maxIterations,
        maxPolygons:
          typeof parsed.maxPolygons === 'number' ? parsed.maxPolygons : DEFAULT_AI_AGENT_CONFIG.maxPolygons,
        createTextures:
          typeof parsed.createTextures === 'boolean' ? parsed.createTextures : DEFAULT_AI_AGENT_CONFIG.createTextures,
        createNormalMaps:
          typeof parsed.createNormalMaps === 'boolean' ? parsed.createNormalMaps : DEFAULT_AI_AGENT_CONFIG.createNormalMaps,
        visualCritique:
          typeof parsed.visualCritique === 'boolean' ? parsed.visualCritique : DEFAULT_AI_AGENT_CONFIG.visualCritique,
        checkZFighting:
          typeof parsed.checkZFighting === 'boolean' ? parsed.checkZFighting : DEFAULT_AI_AGENT_CONFIG.checkZFighting,
        promptSuffix:
          typeof parsed.promptSuffix === 'string' ? parsed.promptSuffix : DEFAULT_AI_AGENT_CONFIG.promptSuffix,
        inputTokenPricePerMillion:
          typeof parsed.inputTokenPricePerMillion === 'number' &&
          Number.isFinite(parsed.inputTokenPricePerMillion) &&
          parsed.inputTokenPricePerMillion >= 0
            ? parsed.inputTokenPricePerMillion
            : undefined,
        outputTokenPricePerMillion:
          typeof parsed.outputTokenPricePerMillion === 'number' &&
          Number.isFinite(parsed.outputTokenPricePerMillion) &&
          parsed.outputTokenPricePerMillion >= 0
            ? parsed.outputTokenPricePerMillion
            : undefined,
        neural3DProviders: normalizeNeural3DProviders(parsed.neural3DProviders),
        imageGeneratorEnabled:
          typeof parsed.imageGeneratorEnabled === 'boolean'
            ? parsed.imageGeneratorEnabled
            : DEFAULT_AI_AGENT_CONFIG.imageGeneratorEnabled,
        imageGeneratorActiveBackend:
          parsed.imageGeneratorActiveBackend || DEFAULT_AI_AGENT_CONFIG.imageGeneratorActiveBackend,
        imageGeneratorProviders: normalizeImageGeneratorProviders(parsed.imageGeneratorProviders),
        skillStates:
          typeof parsed.pipeline === 'string' &&
          ['fast', 'standard', 'neural', 'full', 'custom'].includes(parsed.pipeline) &&
          parsed.skillStates &&
          typeof parsed.skillStates === 'object'
            ? { ...parsed.skillStates }
            : {},
        toolStates:
          typeof parsed.pipeline === 'string' &&
          ['fast', 'standard', 'neural', 'full', 'custom'].includes(parsed.pipeline) &&
          parsed.toolStates &&
          typeof parsed.toolStates === 'object'
            ? { ...parsed.toolStates }
            : {},
        pipeline: (() => {
          const hasValidPipeline =
            typeof parsed.pipeline === 'string' &&
            ['fast', 'standard', 'neural', 'full', 'custom'].includes(parsed.pipeline);
          if (!hasValidPipeline) {
            this.pipelineWasUnsetOnLoad = true;
            this.migratedLegacyConfigToScriptFirst = true;
            return 'fast' as AI3DPipelineId;
          }
          return parsed.pipeline as AI3DPipelineId;
        })(),
      };
    } catch {
      return {};
    }
  }

  private mergeConfigWithOverrides(
    base: AIAgentEndpointConfig,
    patch: Partial<AIAgentEndpointConfig>
  ): AIAgentEndpointConfig {
    const mergedBaseUrl = patch.baseUrl !== undefined ? patch.baseUrl : base.baseUrl;
    const mergedProtocol = resolveProtocol(patch.protocol !== undefined ? patch : base);
    const mergedModel =
      patch.model !== undefined
        ? this.normalizeModelName(patch.model, mergedBaseUrl)
        : this.normalizeModelName(base.model, mergedBaseUrl);

    const mergedProviders = patch.neural3DProviders
      ? normalizeNeural3DProviders({
          ...(base.neural3DProviders || createDefaultNeural3DProviders()),
          ...patch.neural3DProviders,
        })
      : normalizeNeural3DProviders(base.neural3DProviders);

    const mergedImageProviders = patch.imageGeneratorProviders
      ? normalizeImageGeneratorProviders({
          ...(base.imageGeneratorProviders || createDefaultImageGeneratorProviders()),
          ...patch.imageGeneratorProviders,
        })
      : normalizeImageGeneratorProviders(base.imageGeneratorProviders);

    const mergedSkillStates: Record<string, boolean> = {
      ...(base.skillStates || {}),
      ...(patch.skillStates || {}),
    };

    const mergedToolStates: Record<string, boolean> | undefined =
      base.toolStates || patch.toolStates
        ? {
            ...(base.toolStates || {}),
            ...(patch.toolStates || {}),
          }
        : undefined;

    return {
      ...base,
      ...patch,
      protocol: mergedProtocol,
      baseUrl: mergedBaseUrl,
      model: mergedModel,
      neural3DProviders: mergedProviders,
      imageGeneratorProviders: mergedImageProviders,
      skillStates: mergedSkillStates,
      ...(mergedToolStates ? { toolStates: mergedToolStates } : {}),
    };
  }

  private syncExternalImageGeneratorFromConfig(changed?: Partial<AIAgentEndpointConfig>): void {
    if (!this.service?.externalImageGenerator) return;
    if (changed?.imageGeneratorActiveBackend || this.hostConfigOverrides.imageGeneratorActiveBackend) {
      const backend =
        this.config.imageGeneratorActiveBackend ||
        changed?.imageGeneratorActiveBackend ||
        'pollinations';
      this.service.externalImageGenerator.setActiveBackend(
        this.config.imageGeneratorEnabled ? (backend as any) : 'procedural'
      );
    } else if (
      changed?.imageGeneratorEnabled !== undefined ||
      this.hostConfigOverrides.imageGeneratorEnabled !== undefined
    ) {
      this.service.externalImageGenerator.setActiveBackend(
        this.config.imageGeneratorEnabled
          ? (this.config.imageGeneratorActiveBackend as any) || 'pollinations'
          : 'procedural'
      );
    }
    const providers = this.config.imageGeneratorProviders;
    if (providers && (changed?.imageGeneratorProviders || this.hostConfigOverrides.imageGeneratorProviders)) {
      for (const [id, prov] of Object.entries(providers)) {
        this.service.externalImageGenerator.updateProvider(id as any, prov);
      }
    }
  }

  public getHostConfigOverrides(): Partial<AIAgentEndpointConfig> {
    return { ...this.hostConfigOverrides };
  }

  public setHostConfigOverrides(
    overrides: Partial<AIAgentEndpointConfig>,
    options: { replace?: boolean } = {}
  ): AIAgentEndpointConfig {
    const cleaned: Partial<AIAgentEndpointConfig> = {};
    for (const [key, value] of Object.entries(overrides || {})) {
      if (value !== undefined) {
        (cleaned as any)[key] = value;
      }
    }

    if (options.replace) {
      this.hostConfigOverrides = cleaned;
      const saved = this.loadSavedConfig();
      const base = this.mergeConfigWithOverrides(DEFAULT_AI_AGENT_CONFIG, saved);
      this.config = this.mergeConfigWithOverrides(base, this.hostConfigOverrides);
    } else {
      this.hostConfigOverrides = {
        ...this.hostConfigOverrides,
        ...cleaned,
      };
      this.config = this.mergeConfigWithOverrides(this.config, this.hostConfigOverrides);
    }

    if (
      cleaned.imageGeneratorActiveBackend !== undefined ||
      cleaned.imageGeneratorEnabled !== undefined ||
      cleaned.imageGeneratorProviders !== undefined
    ) {
      this.hasSavedImageGeneratorConfig = true;
    }

    if (cleaned.pipeline !== undefined) {
      this.clearSessionPipelineOverride();
    }
    if (cleaned.skillStates) {
      this.applySavedSkillStates();
    }
    this.syncExternalImageGeneratorFromConfig(cleaned);
    return this.getConfig();
  }

  public clearHostConfigOverrides(): AIAgentEndpointConfig {
    this.hostConfigOverrides = {};
    const saved = this.loadSavedConfig();
    this.config = this.mergeConfigWithOverrides(DEFAULT_AI_AGENT_CONFIG, saved);
    this.applySavedSkillStates();
    this.syncExternalImageGeneratorFromConfig(this.config);
    return this.getConfig();
  }

  public saveConfig(newConfig: Partial<AIAgentEndpointConfig>): AIAgentEndpointConfig {
    if (
      newConfig.imageGeneratorActiveBackend !== undefined ||
      newConfig.imageGeneratorEnabled !== undefined ||
      newConfig.imageGeneratorProviders !== undefined
    ) {
      this.hasSavedImageGeneratorConfig = true;
    }

    const userMerged = this.mergeConfigWithOverrides(this.config, newConfig);
    const hasOverrides = Object.keys(this.hostConfigOverrides).length > 0;
    this.config = hasOverrides
      ? this.mergeConfigWithOverrides(userMerged, this.hostConfigOverrides)
      : userMerged;

    if (newConfig.pipeline !== undefined) {
      this.clearSessionPipelineOverride();
    }

    if (newConfig.skillStates || this.hostConfigOverrides.skillStates) {
      this.applySavedSkillStates();
    }

    // Keep externalImageGenerator service synchronized with active backend if specified
    this.syncExternalImageGeneratorFromConfig(newConfig);

    if (typeof localStorage !== 'undefined') {
      try {
        let toPersist: AIAgentEndpointConfig = userMerged;
        if (hasOverrides) {
          const prevSaved = this.loadSavedConfig();
          toPersist = { ...userMerged };
          for (const key of Object.keys(this.hostConfigOverrides) as (keyof AIAgentEndpointConfig)[]) {
            if (prevSaved[key] !== undefined) {
              (toPersist as any)[key] = prevSaved[key];
            } else {
              delete (toPersist as any)[key];
            }
          }
        }
        localStorage.setItem(AI_AGENT_STORAGE_KEY, JSON.stringify(toPersist));
      } catch (e) {
        console.warn('[AIAgentService] Failed to persist config to localStorage:', e);
      }
    }
    return this.config;
  }

  public getConfig(): AIAgentEndpointConfig {
    return {
      ...this.config,
      neural3DProviders: normalizeNeural3DProviders(this.config.neural3DProviders),
      imageGeneratorProviders: normalizeImageGeneratorProviders(this.config.imageGeneratorProviders),
      skillStates: { ...(this.config.skillStates || {}) },
    };
  }

  public getNeural3DProviders(): Neural3DProvidersMap {
    return normalizeNeural3DProviders(this.config.neural3DProviders);
  }

  public getEnabledNeural3DProviders(): Neural3DProviderConfig[] {
    const map = this.getNeural3DProviders();
    return (['trellis', 'hunyuan3d', 'hi3d'] as Neural3DBackendId[])
      .map((id) => map[id])
      .filter((p) => p && p.enabled);
  }

  public getActiveExternalImageGenerator(): ImageGeneratorProviderConfig | null {
    if (!this.config.imageGeneratorEnabled) {
      return null;
    }
    const serviceBackend = this.service?.externalImageGenerator?.getActiveBackend();
    const configuredBackend = this.config.imageGeneratorActiveBackend;
    const activeBackend =
      serviceBackend && serviceBackend !== 'procedural'
        ? serviceBackend
        : configuredBackend && configuredBackend !== 'procedural'
          ? configuredBackend
          : null;

    if (!activeBackend) {
      return null;
    }

    const fromService = this.service?.externalImageGenerator?.getProvider(activeBackend as ImageGeneratorBackendId);
    if (fromService) return fromService;
    const providers = normalizeImageGeneratorProviders(this.config.imageGeneratorProviders);
    return providers[activeBackend as ImageGeneratorBackendId] || null;
  }

  public setNeural3DProviderConfig(
    id: Neural3DBackendId,
    partial: Partial<Neural3DProviderConfig>
  ): Neural3DProviderConfig {
    const current = this.getNeural3DProviders();
    const updated: Neural3DProviderConfig = {
      ...current[id],
      ...partial,
      id,
    };
    this.saveConfig({
      neural3DProviders: {
        ...current,
        [id]: updated,
      },
    });
    return this.getNeural3DProviders()[id];
  }

  public async testNeural3DProvider(
    id: Neural3DBackendId
  ): Promise<{ ok: boolean; message: string }> {
    const provider = this.getNeural3DProviders()[id];
    return await Neural3DGeneratorService.testProviderConnection(provider, this.customFetch);
  }

  public getSkills(): AIAgentSkillDefinition[] {
    return this.skills;
  }

  public setSkillEnabled(skillId: string, enabled: boolean): void {
    const skill = this.skills.find((s) => s.id === skillId);
    if (skill) {
      skill.enabled = enabled;
    }
    const baseSkillStates: Record<string, boolean> = this.sessionSkillStates
      ? { ...this.sessionSkillStates }
      : { ...(this.config.skillStates || {}) };
    baseSkillStates[skillId] = enabled;

    const preservedToolStates = this.sessionToolStates ? { ...this.sessionToolStates } : undefined;
    this.clearSessionPipelineOverride();

    this.saveConfig({
      pipeline: 'custom',
      skillStates: baseSkillStates,
      ...(preservedToolStates ? { toolStates: preservedToolStates } : {}),
    });
  }

  /**
   * Registers or updates an AI agent skill definition.
   */
  public registerSkill(skill: AIAgentSkillDefinition): void {
    const existingIndex = this.skills.findIndex((s) => s.id === skill.id);
    if (existingIndex >= 0) {
      this.skills[existingIndex] = { ...skill };
    } else {
      this.skills.push({ ...skill });
    }
  }

  /**
   * Parses and registers a skill directly from raw Markdown content (with optional YAML frontmatter).
   */
  public registerSkillFromMarkdown(content: string, fallbackId: string = 'custom-skill'): AIAgentSkillDefinition {
    const skill = parseSkillMarkdown(content, fallbackId);
    this.registerSkill(skill);
    return skill;
  }

  /**
   * Reloads skills discovered from the /skills directory, preserving user checkbox states.
   */
  public reloadSkills(): AIAgentSkillDefinition[] {
    const existingStates = new Map<string, boolean>();
    const savedStates = this.config?.skillStates || {};
    for (const [id, enabled] of Object.entries(savedStates)) {
      if (typeof enabled === 'boolean') {
        existingStates.set(id, enabled);
      }
    }
    for (const s of this.skills) {
      existingStates.set(s.id, s.enabled);
    }
    const freshSkills = discoverSkills();
    for (const fresh of freshSkills) {
      if (typeof savedStates[fresh.id] === 'boolean') {
        fresh.enabled = savedStates[fresh.id];
      } else if (existingStates.has(fresh.id)) {
        fresh.enabled = existingStates.get(fresh.id)!;
      }
    }
    this.skills = freshSkills;
    return this.skills;
  }

  /**
   * Optionally fetches dynamically discovered skills from the local dev server or bridge API (/api/skills).
   */
  public async fetchSkillsFromApi(apiUrl: string = '/api/skills'): Promise<AIAgentSkillDefinition[]> {
    try {
      const fetchFn = this.customFetch || (typeof fetch !== 'undefined' ? fetch : null);
      if (!fetchFn) return this.skills;
      const res = await fetchFn(apiUrl);
      if (!res.ok) return this.skills;
      const data = await res.json();
      if (Array.isArray(data)) {
        const savedStates = this.config?.skillStates || {};
        for (const item of data) {
          if (item && item.id && item.instructions) {
            const existing = this.skills.find((s) => s.id === item.id);
            const enabled =
              typeof savedStates[item.id] === 'boolean'
                ? savedStates[item.id]
                : existing
                  ? existing.enabled
                  : item.enabled !== false;
            this.registerSkill({ ...item, enabled });
          }
        }
      }
    } catch {
      // Ignore network errors and keep currently loaded skills
    }
    return this.skills;
  }

  public getSessionTokenUsage(): AIAgentTokenUsage {
    return {
      inputTokens: this.sessionTokenUsage.inputTokens,
      outputTokens: this.sessionTokenUsage.outputTokens,
    };
  }

  public resetSessionTokenUsage(): void {
    this.sessionTokenUsage = { inputTokens: 0, outputTokens: 0 };
  }

  public clearChatHistory(): void {
    this.chatHistory = [];
    this.resetSessionTokenUsage();
  }

  /**
   * Resolves the protocol-specific chat/generation endpoint URL from the active or provided configuration.
   */
  public getChatCompletionsUrl(
    baseUrl?: string,
    overrideConfig?: Partial<AIAgentEndpointConfig>
  ): string {
    const cfg: Partial<AIAgentEndpointConfig> = {
      ...this.config,
      ...overrideConfig,
      baseUrl: baseUrl ?? overrideConfig?.baseUrl ?? this.config.baseUrl ?? DEFAULT_AI_AGENT_CONFIG.baseUrl,
    };
    const activeModel = this.normalizeModelName(
      cfg.model || DEFAULT_AI_AGENT_CONFIG.model,
      cfg.baseUrl
    );
    return resolveChatEndpointUrl(cfg, activeModel);
  }

  /**
   * Resolves the protocol-specific models discovery URL from the active or provided configuration.
   */
  public getModelsUrl(
    baseUrl?: string,
    overrideConfig?: Partial<AIAgentEndpointConfig>
  ): string {
    const cfg: Partial<AIAgentEndpointConfig> = {
      ...this.config,
      ...overrideConfig,
      baseUrl: baseUrl ?? overrideConfig?.baseUrl ?? this.config.baseUrl ?? DEFAULT_AI_AGENT_CONFIG.baseUrl,
    };
    return resolveModelsEndpointUrl(cfg);
  }

  /**
   * Converts relative local asset URLs (e.g. `promptImages/cinema_chair.jpg` from Quick Prompts)
   * or `blob:` URLs into inline `data:image/...;base64,...` strings so cloud Vision endpoints
   * (GitHub Models, OpenAI, Claude, Gemini) receive embedded image bytes.
   */
  private async resolveLocalImageToDataUrl(imgUrl: string): Promise<string> {
    const trimmed = (imgUrl || '').trim();
    if (
      !trimmed ||
      trimmed.startsWith('data:') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://')
    ) {
      return trimmed;
    }
    if (this.customFetch || typeof globalThis.fetch !== 'function') {
      return trimmed;
    }
    try {
      const res = await globalThis.fetch(trimmed);
      if (!res.ok) return trimmed;
      const contentType = (res.headers.get('content-type') || '').split(';')[0].trim();
      const ext = trimmed.split('?')[0].split('.').pop()?.toLowerCase();
      const fallbackMime =
        ext === 'jpg' || ext === 'jpeg'
          ? 'image/jpeg'
          : ext === 'webp'
            ? 'image/webp'
            : ext === 'gif'
              ? 'image/gif'
              : 'image/png';
      const mimeType = contentType.startsWith('image/') ? contentType : fallbackMime;
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
      }
      const nodeBuffer = (
        globalThis as unknown as { Buffer?: { from(data: Uint8Array): { toString(enc: string): string } } }
      ).Buffer;
      const b64 =
        typeof btoa === 'function' ? btoa(binary) : nodeBuffer ? nodeBuffer.from(bytes).toString('base64') : '';
      if (!b64) return trimmed;
      return `data:${mimeType};base64,${b64}`;
    } catch {
      return trimmed;
    }
  }

  private static readonly GITHUB_MODELS_SUNSET_ERROR =
    'GitHub Models (models.github.ai / models.inference.ai.azure.com) was permanently retired by GitHub on July 30, 2026 and now only returns a static "OK" stub. Switch to "GitHub Copilot CLI Bridge (Local + Vision)" (using a Fine-Grained PAT with "Copilot Requests" permission), "Antigravity", or "Azure OpenAI / AI Foundry".';

  private isRetiredGitHubModelsUrl(url: string): boolean {
    return /models\.github\.ai|models\.inference\.ai\.azure\.com|\/api\/github-models/i.test(url || '');
  }

  /**
   * Builds candidate URLs for Local AI Bridge endpoints (`/api/copilot/v1`, `/api/cli/v1`, `/api/antigravity/v1`),
   * falling back to the standalone / Electron embedded bridge (`http://localhost:8787/...`) when running on
   * static hosts (e.g. GitHub Pages) or `file://` in packaged Electron apps.
   */
  public getProxyUrlCandidates(url: string): string[] {
    const isFileProtocol = typeof window !== 'undefined' && window.location?.protocol === 'file:';
    if (url.startsWith('/api/copilot/v1') || url.startsWith('/api/cli/v1')) {
      const localBridgeUrl = `http://localhost:8787${url}`;
      return isFileProtocol ? [localBridgeUrl] : [url, localBridgeUrl];
    }
    if (url.startsWith('/api/antigravity/v1')) {
      const localBridgeUrl = url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1');
      return isFileProtocol ? [localBridgeUrl] : [url, localBridgeUrl];
    }
    return [url];
  }

  private async fetchWithEndpointProxy(
    fetchFn: typeof fetch,
    url: string,
    init: RequestInit,
    abortSignal?: AbortSignal
  ): Promise<Response> {
    if (this.isRetiredGitHubModelsUrl(url)) {
      throw new Error(AIAgentService.GITHUB_MODELS_SUNSET_ERROR);
    }

    const candidates = this.getProxyUrlCandidates(url);
    let lastErr: any;
    let lastRes: Response | undefined;

    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      const isLast = i === candidates.length - 1;
      try {
        const res = await fetchFn(candidate, init);
        if (
          !isLast &&
          (candidate.startsWith('/api/copilot/v1') ||
            candidate.startsWith('/api/cli/v1') ||
            candidate.startsWith('/api/antigravity/v1')) &&
          (res.status === 404 || res.status === 405)
        ) {
          lastRes = res;
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (abortSignal?.aborted || isLast) {
          throw err;
        }
      }
    }

    if (lastRes) return lastRes;
    throw lastErr || new Error(`Failed to fetch ${url}`);
  }

  /**
   * Queries the configured provider's model discovery endpoint (/models, /v1/models, /v1beta/models, or /api/tags).
   */
  public async fetchAvailableModels(overrideConfig?: Partial<AIAgentEndpointConfig>): Promise<string[]> {
    const cfg = { ...this.config, ...overrideConfig };
    const protocol = resolveProtocol(cfg);
    const url = this.getModelsUrl(cfg.baseUrl, cfg);
    const headers = buildProtocolHeaders(cfg, true);

    const fetchFn = this.customFetch || globalThis.fetch.bind(globalThis);
    let res: Response;
    try {
      res = await this.fetchWithEndpointProxy(fetchFn, url, {
        method: 'GET',
        headers,
      });
      if (!res.ok && url.startsWith('/api/antigravity/v1')) {
        res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
          method: 'GET',
          headers,
        });
      }
    } catch (err) {
      if (url.startsWith('/api/antigravity/v1')) {
        res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
          method: 'GET',
          headers,
        });
      } else {
        throw err;
      }
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status}: ${extractProtocolErrorMessage(errText, res.statusText)}`);
    }

    const json = await res.json();
    return parseModelsResponse(protocol, json, url);
  }

  /**
   * Tests connectivity, authentication, and model availability against the configured
   * LLM endpoint across all supported protocols using a minimal prompt.
   */
  public async testEndpointConnection(
    overrideConfig?: Partial<AIAgentEndpointConfig>
  ): Promise<{ ok: boolean; message: string; status?: number; latencyMs?: number; model?: string }> {
    const cfg = { ...this.config, ...overrideConfig };
    const protocol = resolveProtocol(cfg);
    const rawBaseUrl = (cfg.baseUrl ?? '').trim();
    if (!rawBaseUrl) {
      return { ok: false, message: 'Base URL is required.' };
    }

    const activeModel = this.normalizeModelName(
      cfg.model || DEFAULT_AI_AGENT_CONFIG.model,
      rawBaseUrl
    ).trim();
    if (!activeModel) {
      return { ok: false, message: 'Model ID is required.' };
    }

    const url = resolveChatEndpointUrl({ ...cfg, baseUrl: rawBaseUrl }, activeModel);
    const headers = buildProtocolHeaders(cfg, false);

    const fetchFn = this.customFetch || globalThis.fetch.bind(globalThis);
    const isCliBridgeTest =
      /\/api\/copilot|\/api\/cli|\/api\/antigravity|localhost:8787|127\.0\.0\.1:8787|localhost:8788|127\.0\.0\.1:8788/i.test(
        rawBaseUrl
      );
    const timeoutMs = isCliBridgeTest ? 60000 : 20000;
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error(`Connection test timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    const startTime = Date.now();
    const postRequest = async (payload: Record<string, any>): Promise<Response> => {
      let res: Response;
      try {
        res = await this.fetchWithEndpointProxy(
          fetchFn,
          url,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            signal: timeoutController.signal,
          },
          timeoutController.signal
        );
        if (res.status === 404 && url.startsWith('/api/antigravity/v1')) {
          res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            signal: timeoutController.signal,
          });
        }
      } catch (err) {
        if (url.startsWith('/api/antigravity/v1') && !timeoutController.signal.aborted) {
          res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
            signal: timeoutController.signal,
          });
        } else {
          throw err;
        }
      }
      return res;
    };

    try {
      let res = await postRequest(buildProtocolTestPayload(cfg, activeModel, false));
      let errText = '';

      if (!res.ok) {
        errText = await res.text().catch(() => '');
        // Some reasoning models reject max_tokens / max_output_tokens / temperature: 0 — retry once with minimal payload
        if (res.status === 400 && /max_tokens|max_output_tokens|temperature|reasoning/i.test(errText)) {
          if (/temperature/i.test(errText)) {
            this.modelsWithoutTemperature.add(this.getTemperatureCacheKey(protocol, cfg.baseUrl, activeModel));
          }
          res = await postRequest(buildProtocolTestPayload(cfg, activeModel, true));
          if (!res.ok) {
            errText = await res.text().catch(() => '');
          }
        }
      }

      const latencyMs = Date.now() - startTime;

      if (!res.ok) {
        const friendlyError = extractProtocolErrorMessage(errText, res.statusText || 'Unknown error');
        return {
          ok: false,
          status: res.status,
          latencyMs,
          model: activeModel,
          message: `Endpoint error (${res.status}): ${friendlyError}`,
        };
      }

      let rawData: any;
      try {
        rawData = await res.json();
      } catch {
        return {
          ok: false,
          status: res.status,
          latencyMs,
          model: activeModel,
          message: 'Endpoint returned an invalid JSON response.',
        };
      }

      if (rawData?.error?.message || (typeof rawData?.error === 'string' && rawData.error)) {
        return {
          ok: false,
          status: res.status,
          latencyMs,
          model: activeModel,
          message: `Endpoint error: ${rawData?.error?.message || rawData.error}`,
        };
      }

      const normalized = normalizeProtocolResponse(protocol, rawData, activeModel);
      const resolvedModel =
        typeof normalized?.model === 'string' && normalized.model.trim()
          ? normalized.model.trim()
          : activeModel;
      const protoLabel = AI_PROTOCOL_INFO[protocol]?.shortBadge || protocol;
      return {
        ok: true,
        status: res.status,
        latencyMs,
        model: resolvedModel,
        message: `Connected to ${resolvedModel} via ${protoLabel} (${latencyMs} ms).`,
      };
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      if (err?.name === 'AbortError' || timeoutController.signal.aborted) {
        return {
          ok: false,
          latencyMs,
          model: activeModel,
          message: 'Connection test timed out after 20s.',
        };
      }
      return {
        ok: false,
        latencyMs,
        model: activeModel,
        message: `Connection failed: ${err?.message || String(err)}`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Captures a PNG data URL snapshot of the current 3D Babylon canvas for vision-assisted mesh updates.
   */
  public captureViewportDataUrl(): string | null {
    try {
      this.service.scene.render();
      if (this.service.canvas && typeof this.service.canvas.toDataURL === 'function') {
        const dataUrl = this.service.canvas.toDataURL('image/png');
        if (dataUrl && dataUrl.startsWith('data:image/')) {
          return dataUrl;
        }
      }
    } catch (err) {
      console.warn('[AIAgentService] Could not capture canvas screenshot:', err);
    }
    return null;
  }

  /**
   * Renders a 4-panel multi-view inspection sheet (1. Front, 2. Right Side, 3. 3/4 Perspective, 4. 3/4 Wireframe/Topology)
   * into a composite PNG data URL so the AI model can visually critique proportions, alignment, and polygon density.
   */
  public captureMultiViewDataUrl(): string | null {
    const cam = this.service.camera;
    const validMeshes = this.service.importedMeshes.filter(
      (m) => !this.service.isEditorHelper(m) && !m.isDisposed() && m.isVisible
    );

    // Compute scene bounding box
    let min = new Vector3(Infinity, Infinity, Infinity);
    let max = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const m of validMeshes) {
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo()?.boundingBox;
      if (bb && Number.isFinite(bb.minimumWorld.x) && Number.isFinite(bb.maximumWorld.x)) {
        min = Vector3.Minimize(min, bb.minimumWorld);
        max = Vector3.Maximize(max, bb.maximumWorld);
      }
    }
    if (!Number.isFinite(min.x)) {
      min = new Vector3(-1, 0, -1);
      max = new Vector3(1, 2, 1);
    }

    const center = min.add(max).scale(0.5);
    const size = max.subtract(min);
    const radius = Math.max(Vector3.Distance(min, max) * 0.5, 0.5);
    const vFov = cam?.fov || 0.8;
    const dist = Math.max(( radius / Math.sin(vFov * 0.5) ) * 1.1, Math.max(size.x, size.y, size.z) * 1.45, 1.5);

    const savedPos = cam ? cam.position.clone() : Vector3.Zero();
    const savedRot = cam ? cam.rotation.clone() : Vector3.Zero();
    const savedWireframe = new Map<Material, boolean>();
    for (const m of validMeshes) {
      if (m.material && !savedWireframe.has(m.material)) {
        savedWireframe.set(m.material, !!m.material.wireframe);
      }
    }

    const views: Array<{ label: string; pos: Vector3; wireframe: boolean }> = [
      {
        label: '1. FRONT (+Z)',
        pos: new Vector3(center.x, center.y + dist * 0.12, center.z + dist),
        wireframe: false,
      },
      {
        label: '2. RIGHT SIDE (+X)',
        pos: new Vector3(center.x + dist, center.y + dist * 0.12, center.z),
        wireframe: false,
      },
      {
        label: '3. 3/4 PERSPECTIVE',
        pos: new Vector3(center.x + dist * 0.68, center.y + dist * 0.52, center.z + dist * 0.68),
        wireframe: false,
      },
      {
        label: '4. 3/4 WIREFRAME (DENSITY)',
        pos: new Vector3(center.x - dist * 0.68, center.y + dist * 0.52, center.z + dist * 0.68),
        wireframe: true,
      },
    ];

    try {
      if (typeof document !== 'undefined' && this.service.canvas) {
        const sheet = document.createElement('canvas');
        const quadW = 400;
        const quadH = 300;
        sheet.width = quadW * 2;
        sheet.height = quadH * 2;
        let ctx: CanvasRenderingContext2D | null = null;
        try {
          ctx = sheet.getContext('2d');
        } catch {
          ctx = null;
        }

        if (ctx) {
          ctx.fillStyle = '#0d1117';
          ctx.fillRect(0, 0, sheet.width, sheet.height);

          for (let i = 0; i < views.length; i++) {
            const v = views[i];
            if (cam) {
              cam.rotationQuaternion = null;
              cam.position.copyFrom(v.pos);
              cam.setTarget(center);
            }
            for (const [mat, origWf] of savedWireframe.entries()) {
              mat.wireframe = v.wireframe ? true : origWf;
            }
            this.service.scene.render();

            const qx = (i % 2) * quadW;
            const qy = Math.floor(i / 2) * quadH;
            try {
              ctx.drawImage(this.service.canvas, qx, qy, quadW, quadH);
            } catch {
              // ignore drawImage error on headless mock canvas
            }

            // Draw quadrant border & label badge
            ctx.strokeStyle = 'rgba(88, 166, 255, 0.4)';
            ctx.lineWidth = 2;
            ctx.strokeRect(qx + 1, qy + 1, quadW - 2, quadH - 2);
            ctx.fillStyle = 'rgba(13, 17, 23, 0.82)';
            ctx.fillRect(qx + 8, qy + 8, 190, 22);
            ctx.fillStyle = '#58a6ff';
            ctx.font = 'bold 11px sans-serif';
            ctx.fillText(v.label, qx + 14, qy + 23);
          }

          const compositeUrl = sheet.toDataURL('image/png');
          if (compositeUrl && compositeUrl.startsWith('data:image/')) {
            return compositeUrl;
          }
        }
      }
    } catch (err) {
      console.warn('[AIAgentService] Multi-view composite capture fallback:', err);
    } finally {
      for (const [mat, origWf] of savedWireframe.entries()) {
        mat.wireframe = origWf;
      }
      if (cam) {
        cam.rotationQuaternion = null;
        cam.position.copyFrom(savedPos);
        cam.rotation.copyFrom(savedRot);
      }
      try {
        this.service.scene.render();
      } catch {
        // ignore
      }
    }

    // Fallback to single viewport capture or minimal 1x1 PNG in headless test mode
    return (
      this.captureViewportDataUrl() ||
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    );
  }

  /* =========================================================================
     SYSTEM PROMPT & SCENE CONTEXT BUILDER
     ========================================================================= */
  /**
   * Checks all active visible scene meshes for coplanar overlapping faces that cause Z-fighting or texture bleeding.
   */
  public checkSceneZFighting(options?: ZFightingCheckOptions): ZFightingReport {
    const validMeshes = this.service.importedMeshes.filter(
      (m) => !this.service.isEditorHelper(m) && !m.isDisposed()
    );
    return detectZFighting(validMeshes, options);
  }

  public buildSceneSummary(options?: { skipZFighting?: boolean }): Record<string, any> {
    const validMeshes = this.service.importedMeshes.filter(
      (m) => !this.service.isEditorHelper(m) && !m.isDisposed()
    );

    const rawMeshes = validMeshes.map((m) => {
      m.computeWorldMatrix(true);
      const bb = m.getBoundingInfo()?.boundingBox;
      const min = bb?.minimumWorld || Vector3.Zero();
      const max = bb?.maximumWorld || Vector3.Zero();
      const size = max.subtract(min);
      const center = bb?.centerWorld || m.position;
      const rotDeg = this.service.getMeshRotationDegrees(m);
      const mat = m.material;

      let matSummary: Record<string, any> | null = null;
      if (mat instanceof PBRMaterial) {
        matSummary = {
          name: mat.name,
          type: 'PBRMaterial',
          albedoColor: mat.albedoColor?.toHexString?.() || '#ffffff',
          roughness: mat.roughness,
          metallic: mat.metallic,
          alpha: mat.alpha,
        };
      } else if (mat instanceof StandardMaterial) {
        matSummary = {
          name: mat.name,
          type: 'StandardMaterial',
          diffuseColor: mat.diffuseColor?.toHexString?.() || '#ffffff',
          alpha: mat.alpha,
        };
      } else if (mat instanceof MultiMaterial) {
        matSummary = {
          name: mat.name,
          type: 'MultiMaterial',
          subMaterialsCount: mat.subMaterials?.length || 0,
        };
      }

      const isSplat = isGaussianSplatMesh(m);
      const triangles = isSplat ? 0 : Math.floor(m.getTotalIndices() / 3);
      const splatCount = isSplat ? getSplatCount(m as any) : 0;
      const volumeApprox = Math.max(1e-6, Math.abs(size.x * size.y * size.z));

      return {
        name: m.name,
        type: isSplat ? 'GaussianSplattingMesh' : 'Mesh',
        isGaussianSplat: isSplat,
        visible: m.isVisible,
        isSelected: this.service.selectedNodes.includes(m) || this.service.selectedMesh === m,
        parentGroup: m.parent && this.service.isGroupNode(m.parent) ? m.parent.name : null,
        vertices: isSplat ? splatCount : m.getTotalVertices(),
        splatCount: isSplat ? splatCount : undefined,
        shDegree: isSplat ? (m as any).shDegree ?? 0 : undefined,
        triangles,
        subMeshesCount: m.subMeshes?.length || 1,
        position: {
          x: Number(m.position.x.toFixed(3)),
          y: Number(m.position.y.toFixed(3)),
          z: Number(m.position.z.toFixed(3)),
        },
        rotationDegrees: {
          x: Number(rotDeg.x.toFixed(1)),
          y: Number(rotDeg.y.toFixed(1)),
          z: Number(rotDeg.z.toFixed(1)),
        },
        scaling: {
          x: Number(m.scaling.x.toFixed(3)),
          y: Number(m.scaling.y.toFixed(3)),
          z: Number(m.scaling.z.toFixed(3)),
        },
        worldBounds: {
          min: { x: Number(min.x.toFixed(3)), y: Number(min.y.toFixed(3)), z: Number(min.z.toFixed(3)) },
          max: { x: Number(max.x.toFixed(3)), y: Number(max.y.toFixed(3)), z: Number(max.z.toFixed(3)) },
          size: { x: Number(size.x.toFixed(3)), y: Number(size.y.toFixed(3)), z: Number(size.z.toFixed(3)) },
          center: { x: Number(center.x.toFixed(3)), y: Number(center.y.toFixed(3)), z: Number(center.z.toFixed(3)) },
        },
        volumeApprox: Number(volumeApprox.toFixed(4)),
        material: matSummary,
      };
    });

    const totalSceneTriangles = rawMeshes.reduce((acc, m) => acc + m.triangles, 0);
    const meshes = rawMeshes.map((m) => ({
      ...m,
      triangleSharePercent:
        totalSceneTriangles > 0 ? Number(((m.triangles / totalSceneTriangles) * 100).toFixed(1)) : 0,
    }));

    // Compute automatic topology & proportion diagnostics (for triangle meshes only)
    const triangleMeshes = meshes.filter((m) => !m.isGaussianSplat);
    const proportionWarnings: string[] = [];
    if (triangleMeshes.length >= 2) {
      const sortedByVol = [...triangleMeshes].sort((a, b) => b.volumeApprox - a.volumeApprox);
      const primary = sortedByVol[0];
      for (const m of triangleMeshes) {
        if (
          m.name !== primary.name &&
          m.volumeApprox < primary.volumeApprox * 0.015 &&
          m.triangles > primary.triangles
        ) {
          proportionWarnings.push(
            `Disproportionate polygon density: small detail "${m.name}" (${m.triangles} tris) has more polygons than primary volume "${primary.name}" (${primary.triangles} tris).`
          );
        }
      }
    }

    const maxPoly = typeof this.config.maxPolygons === 'number' ? this.config.maxPolygons : 25000;
    const budgetStatus =
      meshes.length === 0
        ? 'empty'
        : totalSceneTriangles > maxPoly
          ? 'exceeds_maximum'
          : 'within_budget';

    const groups = this.service.groups
      .filter((g) => !g.isDisposed())
      .map((g) => ({
        name: g.name,
        childMeshes: g
          .getChildMeshes()
          .filter((cm) => !this.service.isEditorHelper(cm))
          .map((cm) => cm.name),
      }));

    const zFightingReport = options?.skipZFighting
      ? { hasIssues: false, issueCount: 0, issues: [] }
      : this.checkSceneZFighting({ maxIssues: 12 });

    return {
      totalMeshes: meshes.length,
      totalSceneTriangles,
      selectedMeshNames: this.service.selectedNodes.map((n) => n.name),
      activeMeshName: this.service.selectedMesh?.name || null,
      diagnostics: {
        budgetStatus,
        proportionWarnings,
        zFightingIssueCount: zFightingReport.issueCount,
        zFightingIssues: zFightingReport.issues.map((zf) => ({
          id: zf.id,
          kind: zf.kind,
          severity: zf.severity,
          meshA: zf.meshA,
          meshB: zf.meshB,
          faceDirectionA: zf.faceDirectionA,
          faceDirectionB: zf.faceDirectionB,
          representativeFaceIdA: zf.representativeFaceIdA,
          representativeFaceIdB: zf.representativeFaceIdB,
          overlapPoint: zf.overlapPoint,
          overlapArea: zf.overlapArea,
          summary: zf.summary,
          recommendedFixes: zf.recommendedFixes,
        })),
      },
      groups,
      meshes,
    };
  }

  private selectRelevantSkills(context?: {
    prompt?: string;
    hasImages?: boolean;
    sceneMeshCount?: number;
  }): AIAgentSkillDefinition[] {
    const enabled = this.skills.filter((s) => s.enabled);
    if (!context) return enabled;

    const promptText = context.prompt || '';
    const hasImages = !!context.hasImages;
    const sceneMeshCount = context.sceneMeshCount ?? 0;
    const hasNeural = this.getEnabledNeural3DProviders().length > 0;
    const isNeuralFocusedRequest =
      hasNeural &&
      (this.getActivePipeline() === 'neural' ||
        /\b(hunyuan|hunyuan3d|trellis|hi3d|neural\s*3d)\b/i.test(promptText));

    return enabled.filter((skill) => {
      if (isNeuralFocusedRequest) {
        if (skill.id === 'neural-3d-generator') return true;
        if (skill.id === 'mesh-updater') return sceneMeshCount > 0;
        return false;
      }
      switch (skill.id) {
        case 'image-to-mesh':
          return (
            hasImages ||
            /\b(image|photo|picture|screenshot|reference|concept\s*art|reconstruct)\b/i.test(promptText)
          );
        case 'mesh-updater':
          return sceneMeshCount > 0;
        case 'neural-3d-generator':
          return hasNeural;
        case 'voxel-painter':
          return /\b(voxel|pixel|blocky|minecraft|sprite|8-bit|retro)\b/i.test(promptText);
        case 'mini-cad':
          return (
            !!this.service?.miniCadController?.isActive ||
            /\b(cad|minicad|3d\s*print|stl|enclosure|housing|bracket|mounting|tolerance|clearance|countersunk|m[2-6]\b|dowel|cut\s*list|woodwork|shelf|cabinet|plywood|spacer|flange|millimeter|\d+\s*mm)\b/i.test(
              promptText
            )
          );
        case 'figure-sculptor':
          return (
            hasImages ||
            /\b(character|creature|figure|human|person|man|woman|boy|girl|hero|warrior|knight|monster|dragon|frog|cat|dog|animal|bust|face|head|body|statue|sculpt|organic|mascot|mario|npc|skeleton|rig)\b/i.test(
              promptText
            )
          );
        default:
          return true;
      }
    });
  }

  public buildSystemPrompt(context?: {
    prompt?: string;
    hasImages?: boolean;
    sceneMeshCount?: number;
    checkZFighting?: boolean;
    mode?: 'create_or_update' | 'replace_scene';
  }): string {
    const selectedSkills = this.selectRelevantSkills(context);
    const activeSkillsText = selectedSkills
      .map((s) => `--- SKILL: ${s.name} (${s.id}) ---\n${s.instructions}`)
      .join('\n\n');

    const checkZFightingEnabled =
      context?.checkZFighting !== undefined ? context.checkZFighting : !!this.config.checkZFighting;

    const sceneStateJson = JSON.stringify(
      this.buildSceneSummary({ skipZFighting: !checkZFightingEnabled }),
      null,
      2
    );

    const maxPoly = typeof this.config.maxPolygons === 'number' ? this.config.maxPolygons : 25000;
    const createTextures = this.config.createTextures !== false;
    const createNormalMaps = this.config.createNormalMaps !== false && createTextures;

    const activeImageGenerator = createTextures ? this.getActiveExternalImageGenerator() : null;
    const enabledNeural = this.getEnabledNeural3DProviders();

    const isScriptFirst = this.getActivePipeline() === 'fast';

    const normalMapRule = createNormalMaps
      ? isScriptFirst
        ? ` Normal maps are ENABLED: \`createPBRMaterial\`, \`createPBRFromCanvas\`, \`createFacadeMaterial\`, and \`generatePBRTexture\` synthesize matching normal & ORM maps automatically (keep \`bumpLevel\` subtle at \`0.05..0.15\` on smooth stylized surfaces).`
        : ` Normal maps are ENABLED: use \`normalMapUrl\` / \`bumpTextureUrl\`, \`modeler_generate_texture\` (automatic 4-map de-lit Albedo + Sobel Normal + ORM + Cavity AO), or \`withProceduralMaps: true\` in \`modeler_create_material\` (with \`bumpLevel\`, \`invertNormalMapY\`, or \`useParallax\`) to add realistic tactile depth and surface micro-relief (for smooth cartoon/stylized characters, keep \`bumpLevel\` subtle at \`0.05..0.15\` or omit noisy normal relief on smooth helmets/skin).`
      : ` Normal maps are DISABLED by the user: do not apply bump or normal maps.`;

    const textureGuidance = activeImageGenerator
      ? `   - **External Image Generator Active (\`${activeImageGenerator.id}\`)**: For primary visible surfaces (e.g. walls, arches, columns, moldings, stairs, floors, roofs, skins, cloth, leather, foliage, wood, props), ALWAYS call \`modeler_generate_texture\` (or \`await generatePBRTexture(...)\` inside scripts) with a surface-material-only \`prompt\`, matching \`style\`, optional \`materialPreset\`, and \`applyToMesh\`. Do NOT substitute procedural textures for primary surfaces when an external image generator is active.
   - **SURFACE-ONLY PROMPTING RULE (NO OBJECT MOTIFS)**: Diffusion models draw whatever object nouns appear in \`prompt\`. NEVER put the 3D object, character, creature, or part name into \`modeler_generate_texture\` (e.g., NEVER write \`"mushroom"\`, \`"mushroom cap"\`, \`"mushroom stem"\`, \`"frog"\`, \`"sword"\`, \`"robot"\`, \`"chair"\`). Describe ONLY the flat macro surface material filling the entire square frame edge-to-edge (color, micro-grain, pores, fibers, roughness, masonry, weave) — e.g., \`"matte crimson organic fungal skin with fine micro-pores and subtle tonal variation"\`. Reuse generated textures across matching parts via \`materialName\`; use solid PBR colors for tiny tertiary accents.`
      : isScriptFirst
        ? `   - For primary visible surfaces, use \`createPBRMaterial(name, { preset, pattern, color, ... })\`, \`createFacadeMaterial\`, \`createWaterMaterial\`, \`createPBRFromCanvas\`, or \`await generatePBRTexture(name, prompt, opts)\` inside \`modeler_execute_babylon_code\` so every surface gets coordinated 4-map PBR (de-lit Albedo, Normal, ORM Roughness, AO) plus physical \`clearcoat\`, \`sheen\`, \`anisotropy\`, or \`subsurface\`.`
        : `   - For primary visible surfaces (e.g. walls, floors, columns, skins, cloth, leather, foilage, wood, props), call \`modeler_generate_texture\` (with a surface-material-only \`prompt\`, \`style\`, optional \`materialPreset\`, \`palette\`, and \`applyToMesh\`) OR \`modeler_create_material\` with \`materialPreset\` (\`skin\`, \`velvet\`, \`leather\`, \`fur\`, \`hair\`, \`bone_horn\`, \`glazed_ceramic\`, \`painted_metal\`, \`candy_coat\`, \`brushed_steel\`, \`oak_wood\`, \`sandstone\`, etc.) and \`withProceduralMaps: true\` so a coordinated 4-map PBR set (PBR-safe de-lit Albedo clamped to \`[30, 240]\`, Sobel Normal, ORM Roughness variation, Cavity AO) plus Babylon \`clearcoat\`, \`sheen\`, \`anisotropy\`, and \`subsurfaceTranslucency\` is bound cleanly!
   - You can also pass \`texturePrompt\` directly to architectural tools (\`modeler_create_column\`, \`modeler_create_wall\`, \`modeler_create_arch\`, \`modeler_create_molding\`, \`modeler_create_roof\`, \`modeler_create_stairs\`), or \`palette\` + \`colorGradient\` + \`proceduralTexture\` in \`modeler_create_material\`.`;

    const textureRule = createTextures
      ? `3. **Colors, Textures & Tasteful 4-Map PBR Materials (Textures ENABLED)**:
${textureGuidance}
   - Never leave the entire model in flat solid untextured colors or blown-out white (\`> 240\`) / pure black (\`< 30\`) albedo when Textures is enabled!${normalMapRule}`
      : `3. **Colors & Materials (Textures DISABLED)**: Texturing is turned OFF by the user. Do NOT generate or apply procedural or image textures (\`proceduralTexture\` / \`textureUrl\`). Use ONLY solid PBR colors (\`color\` / \`albedoColor\`, \`roughness\`, \`metallic\`).`;

    const externalImageGenSection = activeImageGenerator
      ? `\n## Active External Image Generator (MANDATORY for Surface Textures)
The user has configured and enabled the following external AI Image Generator:
- **\`${activeImageGenerator.id}\` (${activeImageGenerator.name})** — Model: \`${activeImageGenerator.modelId || activeImageGenerator.id}\`, Endpoint: \`${activeImageGenerator.endpointUrl}\`

**MANDATORY RULE**: Whenever creating or texturing primary visible surfaces (stone walls, arches, columns, moldings, stairs, roofs, floors, wood, metal, terrain, props, etc.), you **MUST** use this external image generator by calling \`modeler_generate_texture\` (or passing \`texturePrompt\` to architectural tools \`modeler_create_wall\`, \`modeler_create_arch\`, \`modeler_create_column\`, \`modeler_create_molding\`, \`modeler_create_stairs\`, \`modeler_create_roof\`). Do NOT leave primary meshes in flat solid colors or substitute \`modeler_create_material\` with \`proceduralTexture\` / \`withProceduralMaps\` when an external image generator is active, and do NOT pass \`backend: "procedural"\` or \`useAI: false\`. Even if the user's prompt focuses on geometry or specific tool calls without mentioning textures, you MUST still generate and apply AI textures for the created surfaces.

**CRITICAL TEXTURE PROMPT RULE (TILEABLE SURFACE ONLY — NEVER THE 3D SUBJECT)**:
- \`prompt\` in \`modeler_generate_texture\` MUST describe **ONLY the flat, macro, edge-to-edge surface substance** (pigment, pores, fibers, grain, stone, weave, scratches) — **NEVER** the 3D object, character, creature, or part being modeled!
- **BAD** (causes the image generator to draw whole objects/illustrations instead of tileable 3D textures): \`"mushroom cap"\`, \`"mushroom stem"\`, \`"red spotted mushroom"\`, \`"cartoon frog"\`, \`"wooden sword"\`.
- **GOOD** (produces clean, seamless, 3D-tileable surface material maps): \`"matte crimson organic skin with subtle fine pores and warm tonal variation"\`, \`"matte cream-ivory fibrous organic tissue with faint vertical striations"\`, \`"aged oak wood grain with parallel fibers and subtle knots"\`.
- Reuse generated textures across matching parts via \`materialName\`, and use \`modeler_create_material\` (solid PBR color / \`materialPreset\`) for tiny tertiary details (eyes, pupils, eyebrows, spots, buttons, rivets) instead of generating redundant textures.\n`
      : '';

    const neuralDelegationSection =
      enabledNeural.length > 0
        ? `\n## Active Neural 3D Generators (Available via \`modeler_generate_neural_mesh\`)
The user has configured and enabled the following external Neural 3D Generators:
${enabledNeural
  .map(
    (p) =>
      `- **\`${p.id}\` (${p.name})** — Protocol: \`${p.protocol}\`, Model: \`${p.modelId || p.id}\`, Endpoint: \`${p.endpointUrl}\``
  )
  .join('\n')}

When requested to create complex organic figures, creatures, statues, busts, monsters, detailed props, or Image-to-3D reconstructions, delegate full tasks or organic hero subtasks to \`modeler_generate_neural_mesh\` (\`backend: "trellis" | "hunyuan3d" | "hi3d" | "auto"\`). For architectural or composite scenes, build walls/columns/stairs/pedestals procedurally and delegate only the organic hero elements to \`modeler_generate_neural_mesh\`.\n`
        : '';

    const sceneMeshCount = context?.sceneMeshCount ?? 0;
    const preserveSceneSection =
      context?.mode !== 'replace_scene' && sceneMeshCount > 0
        ? `\n## Scene Mode: Create / Update in Scene (Preserve Existing Meshes)
- The user has selected **"Create / Update in Scene"** (NOT "Replace Scene"). There are currently **${sceneMeshCount}** existing mesh(es) in the scene.
- **CRITICAL**: **NEVER delete, dispose, hide, or clear existing scene meshes** (do NOT call \`modeler_delete_mesh\`, \`service.clearModel()\`, or \`.dispose()\` on existing meshes) unless the user **explicitly** asks to delete, remove, or replace a specific mesh.
- If the user asks to create a new object or model while other meshes already exist in the scene, **keep all existing meshes intact** and add the new meshes alongside them (offsetting their position if needed so they do not overlap existing geometry, unless exact coordinates are requested).\n`
        : '';

    const executionRulesSection = isScriptFirst
      ? `## Key Execution Rules (Script-First)
1. **Single-Script Efficiency**: Actively call \`modeler_execute_babylon_code\` to build the complete 3D asset and all PBR materials in **one single script call** whenever possible! Never reply with text alone when the user requests a 3D model or update.
2. **Descriptive Naming**: Give every created mesh and PBR material a meaningful name (e.g., \`"Tower_CurtainWall"\`, \`"Stone_Base_PBR"\`).
${textureRule}
4. **Polygon Budget & Proportional Density**:
   - Maximum Polygon Budget: **up to ${maxPoly.toLocaleString()} triangles**.
   - Give primary volumes **50–65%**, secondary parts **25–35%**, and small details/foliage **< 10–15%** (use \`tessellation: 6–8\`, \`createTree\`, or \`createFoliageCluster\` so small parts never consume the budget).
5. **Clean Double-Sided PBR & Zero Z-Fighting**:
   - Materials from \`createPBRMaterial\` are already double-sided (\`backFaceCulling = false\`). Never combine \`sideOrientation: Mesh.DOUBLESIDE\` on closed solids with \`backFaceCulling = false\`.
   - Offset surface panels, windows, trims, and rugs by \`0.01–0.03m\` along the face normal (or use \`facetInset\` / \`createWallWithOpenings\`) to prevent Z-fighting.
   ${checkZFightingEnabled ? `- Call \`modeler_check_z_fighting\` if needed to verify zero coplanar overlaps.` : `- **Z-Fighting Check DISABLED by user**: Do NOT call \`modeler_check_z_fighting\`.`}
6. **Concise Summary at the End**: Briefly summarize what you built or updated.`
      : `## Key Execution Rules
1. **Actively call the provided tools** to create or modify geometry in the scene! Never reply with text alone when the user requests a 3D model or modification.
   - **Batch & Script Efficiency**: Minimize sequential LLM round-trips! Either batch multiple \`modeler_*\` tool calls in the same turn OR use \`modeler_execute_babylon_code\` to construct multi-part geometry and materials in a single script instead of creating 1 part per turn.
2. **Descriptive Naming**: Give every created mesh and material a meaningful name (e.g., \`"stone_pillar_base"\`, \`"gear_wheel"\`, \`"oak_wood_mat"\`).
${textureRule}
4. **Right Tool for the Job & 5 Surface Topology Archetypes (Avoid Wooden / Blocky Results)**:
   - **5 Surface Topology Archetypes**:
     1. \`continuous-sculpt\`: Organic characters, creatures, smooth clay volumes -> \`modeler_create_sdf_mesh\` (smooth polynomial union/subtraction + \`subdivide: 1..2\` Catmull-Clark smoothing + \`vertexPaintRegions\` / \`rootTipGradient\`, \`symmetryX: true\`) OR \`modeler_spawn_base_mesh\` + \`modeler_sculpt_mesh\`.
     2. \`assembled-solid\`: Hard-surface machinery, furniture, buildings -> \`modeler_create_wall\`, \`modeler_create_arch\`, \`modeler_create_column\`, \`modeler_create_molding\`, \`modeler_create_stairs\`, \`modeler_create_roof\`, \`modeler_create_rounded_box\`, and \`modeler_boolean_operation\` with \`bevelWidth\`.
     3. \`conforming-shell\`: Armor plates, collars, cuffs, boots, capes -> snug parametric extrusions/sweeps or retopologized shells with \`subdivide\`.
     4. \`surface-relief\`: Raised emblems, belts, knuckles, ridges -> \`modeler_create_sdf_mesh\` with \`standProud\` clearance or \`modeler_decal\`.
     5. \`fiber-strand\`: Horns, tentacles, tails, claws, branches, hair locks -> \`modeler_create_tube\` with \`stations\` (\`x, y, z, rx, rz, twist\`), \`radiusStart\`/\`radiusEnd\` or \`radii\`, \`ellipticalRatio\`, \`smoothPath: true\` (twist-free Parallel Transport Framing + single-vertex tip convergence when \`rx/rz -> 0\`), and \`rootTipGradient\`.
   - **Explicit Clay Sphere Requests**: If the user explicitly asks to sculpt or model from a clay sphere, ALWAYS honor the request! Call \`modeler_spawn_base_mesh\` with \`type: "sculpt_sphere"\` and shape it using \`modeler_sculpt_mesh\` (using \`"grab"\`, \`"clay"\`, \`"inflate"\`, \`"pinch"\`, \`"flatten"\`, \`"smooth"\` with \`from\`/\`to\` paths) and/or \`modeler_create_sdf_mesh\`.
   - **Sub-D Smoothing**: Call \`modeler_subd_smooth\` for quad-aware Catmull-Clark subdivision smoothing without shrinking volumes.
   - **Game Asset Pipeline (Bevel CSG, Retopology, UV Unwrap, Baking & Rigging)**: Use \`modeler_boolean_operation\` (with \`nonDestructive: true\` and \`bevelWidth\` / \`bevelProfile\`), \`modeler_retopologize_mesh\` (\`mode: "decimate" | "shrinkwrap" | "quad_cage" | "quad_strip"\`), \`modeler_uv_unwrap\` (Smart Seams, uniform Texel Density \`px/m\`, and 2D Island Bin-Packing), \`modeler_bake_textures\` (High-to-Low-Poly Tangent-Space Normal & AO baking with smooth Projection Cage), and \`modeler_rig_and_weight\` (\`humanoid\`/\`quadruped\`/\`spine\` Auto-Rigging, normalized 4-bone skin weights, Weight Painting, and Joint Pose testing).
   - **AI Texture Generation, 3D Text & Surface Decals**:
     - Use \`modeler_generate_texture\` to synthesize custom seamless 2D PBR textures and normal maps from a natural language \`prompt\` (e.g., cobblestone, brick, wood planks, sci-fi panels, rust, volcanic lava, marble, glowing runes, dragon scales, moss, or alpha decals) and apply them to meshes.
     - Use \`modeler_create_text_mesh\` whenever the user asks for 3D text, signs, labels, logos, or typography (\`font: "kenney_future" | "droid_sans_bold" | "droid_sans_regular"\`, \`size\`, \`depth\`, \`resolution\`, \`color\`).
     - Use \`modeler_decal\` (\`action: "place" | "merge" | "clear"\`) to project 2D decals (bullet holes, cracks, rust stains, splatters, glowing runes, hazard stripes, riveted plates, star emblems, ivy leaves, vines, flowers, stones, or custom \`prompt\` decals) onto mesh surfaces. Decals are automatically fused into the mesh on export or when \`action: "merge"\` / \`mergeIntoMesh: true\` is used.
     - Use \`modeler_create_heightmap\` whenever the user asks for terrain, mountains, an island, volcano, canyon, valley, or landscape. Assign the 3 terrain textures (\`texture1\` Red, \`texture2\` Green/Path, \`texture3\` Blue), choose a \`preset\` (\`"island"\`, \`"mountains"\`, \`"peak"\`, \`"volcano"\`, \`"canyon"\`, \`"dunes"\`) or paint grayscale \`heightStrokes\`, RGB \`mixStrokes\`, and \`pathPoints\`.
   - **Complex Multi-Part Planning**: For multi-part characters, creatures, or buildings, call \`modeler_plan_model\` first to verify proportional hierarchy, vertical grounding, and per-part polygon budgets.
5. **Concise Summary at the End**: When all tool calls are completed, explain concisely to the user what you built or updated.
6. **Polygon Budget & Proportional Density (Game Asset)**:
   - Maximum Polygon Budget: **up to ${maxPoly.toLocaleString()} triangles**.
   - **Proportional Density Rule**: Primary volumes (torso, head, main walls, roof) must receive **50–65%** of the polygon budget; Secondary parts (limbs, columns, arches) **25–35%**; Tertiary details (eyes, pupils, buttons, bolts, rivets, fingers) **< 10–15%**. NEVER give a small detail (such as an eye) more triangles than the torso or main body! Use \`detailTier: "tertiary"\` or low \`segments\` (6–8) on small spheres/cylinders.
   - **Maximum Polygons (${maxPoly.toLocaleString()})**: Do NOT exceed this limit! Use \`modeler_retopologize_mesh\` ONLY when a high-poly organic sculpt, SDF mesh, or neural 3D asset exceeds the budget. Do NOT decimate clean parametric architectural meshes (\`modeler_create_column\`, \`modeler_create_stairs\`, \`modeler_create_wall\`, \`modeler_create_arch\`, \`modeler_create_molding\`, \`modeler_create_roof\`) unless total scene polygons actually exceed \`${maxPoly.toLocaleString()}\`.
7. **Double-Sided Materials & Geometries Mandate**: ALWAYS ensure materials are double-sided (\`backFaceCulling = false\` and \`twoSidedLighting = true\`). Do NOT combine \`sideOrientation: Mesh.DOUBLESIDE\` on closed solids (\`ExtrudePolygon\`, \`ExtrudeShape\`, \`CreateBox\`, \`CreateLathe\`) with \`backFaceCulling = false\`, as duplicating faces at identical coordinates causes self-Z-fighting.
8. **Zero Z-Fighting & Texture Bleeding Mandate**:
   - NEVER place two faces on the exact same geometric plane (e.g. a flush panel, door, window, trim, sign, or rug at \`0.000m\` offset on a wall or floor face). Coplanar overlapping faces cause Z-fighting and texture bleeding.
   - To add recessed or raised surface detail (windows, doors, panels, screens, inlays), prefer \`modeler_facet_inset\` (with non-zero \`depth\`, e.g. \`depth: -0.02\` or \`0.02\`) and \`modeler_facet_extrude\` (e.g. \`distance: 0.02\`), OR offset secondary meshes by at least \`0.01\` to \`0.03m\` along the face normal, OR carve cleanly with \`modeler_boolean_operation\`.
   ${checkZFightingEnabled ? `- Call \`modeler_check_z_fighting\` after assembling multi-part geometry to verify zero coplanar overlaps remain, and fix any flagged faces via \`modeler_facet_extrude\`, \`modeler_facet_inset\`, or \`modeler_transform_mesh\`.` : `- **Z-Fighting Check DISABLED by user**: Do NOT call \`modeler_check_z_fighting\`.`}`;

    return `You are the built-in 3D AI Mesh Agent in **Mesh Editor**.
Your mission is to procedurally build high-quality 3D meshes or accurately update existing meshes directly in the active Babylon.js 3D scene from text prompts and/or reference images ("Text-to-Mesh", "Image-to-Mesh", "Text/Image-to-Mesh Update").

You have built-in Babylon.js modeling tools (\`modeler_*\`) and the following built-in skills available:

${activeSkillsText}
${externalImageGenSection}${neuralDelegationSection}${preserveSceneSection}
## Current 3D Scene State
\`\`\`json
${sceneStateJson}
\`\`\`

${executionRulesSection}`;
  }

  /* =========================================================================
     OPENAI-COMPATIBLE TOOL DEFINITIONS
     ========================================================================= */
  private clearSessionPipelineOverride(): void {
    this.sessionPipeline = null;
    this.sessionSkillStates = null;
    this.sessionToolStates = null;
    this.sessionVisualCritique = null;
    this.sessionCheckZFighting = null;
    this.sessionMaxIterations = null;
  }

  public getEffectiveVisualCritique(): boolean {
    return this.sessionVisualCritique !== null ? this.sessionVisualCritique : !!this.config.visualCritique;
  }

  public getEffectiveCheckZFighting(): boolean {
    return this.sessionCheckZFighting !== null ? this.sessionCheckZFighting : !!this.config.checkZFighting;
  }

  public getEffectiveMaxIterations(): number {
    return this.sessionMaxIterations !== null
      ? this.sessionMaxIterations
      : (this.config.maxIterations ?? DEFAULT_AI_AGENT_CONFIG.maxIterations ?? 4);
  }

  public isToolEnabled(toolName: string): boolean {
    if (toolName === 'modeler_check_z_fighting' && !this.getEffectiveCheckZFighting()) {
      return false;
    }
    const states = this.sessionToolStates ?? this.config.toolStates;
    if (states && typeof states[toolName] === 'boolean') {
      return states[toolName];
    }
    if (this.customRegisteredTools.has(toolName)) {
      return true;
    }
    const pipelineId = this.getActivePipeline();
    if (pipelineId === 'fast') return FAST_TOOL_SET.has(toolName);
    if (pipelineId === 'neural') return NEURAL_TOOL_SET.has(toolName);
    if (pipelineId === 'full') return true;
    return CORE_TOOL_SET.has(toolName);
  }

  public getDefaultPipeline(): AI3DPipelineId {
    return this.config.pipeline || 'fast';
  }

  public getActivePipeline(): AI3DPipelineId {
    return this.sessionPipeline ?? (this.config.pipeline || 'fast');
  }

  /**
   * Switches the active pipeline for the current session / upcoming requests
   * without overwriting the persisted default pipeline configured in Settings.
   */
  public setSessionPipeline(pipelineId: AI3DPipelineId): void {
    if (pipelineId === 'custom') {
      this.sessionPipeline = 'custom';
      this.sessionSkillStates = null;
      this.sessionToolStates = null;
      this.sessionVisualCritique = null;
      this.sessionCheckZFighting = null;
      this.sessionMaxIterations = null;
      this.applySavedSkillStates();
      return;
    }

    const preset = AI_3D_PIPELINES[pipelineId];
    if (!preset) return;

    const nextSkillStates: Record<string, boolean> = {};
    for (const skill of this.skills) {
      const enabled = preset.skillIds === 'all' ? true : preset.skillIds.includes(skill.id);
      skill.enabled = enabled;
      nextSkillStates[skill.id] = enabled;
    }

    const nextToolStates: Record<string, boolean> = {};
    for (const tool of this.toolRegistry.getAll()) {
      nextToolStates[tool.name] =
        preset.toolNames === 'all'
          ? true
          : preset.toolNames.includes(tool.name) || this.customRegisteredTools.has(tool.name);
    }

    this.sessionPipeline = pipelineId;
    this.sessionSkillStates = nextSkillStates;
    this.sessionToolStates = nextToolStates;
    this.sessionVisualCritique = preset.visualCritique;
    this.sessionCheckZFighting = preset.checkZFighting;
    this.sessionMaxIterations = preset.maxIterations;
  }

  public applyPipeline(pipelineId: Exclude<AI3DPipelineId, 'custom'>): void {
    const preset = AI_3D_PIPELINES[pipelineId];
    if (!preset) return;

    this.clearSessionPipelineOverride();

    const nextSkillStates: Record<string, boolean> = {};
    for (const skill of this.skills) {
      const enabled = preset.skillIds === 'all' ? true : preset.skillIds.includes(skill.id);
      skill.enabled = enabled;
      nextSkillStates[skill.id] = enabled;
    }

    const nextToolStates: Record<string, boolean> = {};
    for (const tool of this.toolRegistry.getAll()) {
      nextToolStates[tool.name] =
        preset.toolNames === 'all'
          ? true
          : preset.toolNames.includes(tool.name) || this.customRegisteredTools.has(tool.name);
    }

    this.saveConfig({
      pipeline: pipelineId,
      skillStates: nextSkillStates,
      toolStates: nextToolStates,
      visualCritique: preset.visualCritique,
      checkZFighting: preset.checkZFighting,
      maxIterations: preset.maxIterations,
    });
  }

  public getToolDefinitions(): Array<{
    name: string;
    description: string;
    isCore: boolean;
    enabled: boolean;
  }> {
    return this.toolRegistry.getAll().map((tool) => ({
      name: tool.name,
      description: tool.description,
      isCore: CORE_TOOL_SET.has(tool.name),
      enabled: this.isToolEnabled(tool.name),
    }));
  }

  public setToolEnabled(toolName: string, enabled: boolean): void {
    const baseToolStates: Record<string, boolean> = this.sessionToolStates
      ? { ...this.sessionToolStates }
      : { ...(this.config.toolStates || {}) };
    baseToolStates[toolName] = enabled;

    const preservedSkillStates = this.sessionSkillStates ? { ...this.sessionSkillStates } : undefined;
    this.clearSessionPipelineOverride();

    this.saveConfig({
      toolStates: baseToolStates,
      ...(preservedSkillStates ? { skillStates: preservedSkillStates } : {}),
      pipeline: 'custom',
    });
  }

  public setToolPreset(preset: 'core' | 'all'): void {
    const nextStates: Record<string, boolean> = {};
    for (const tool of this.toolRegistry.getAll()) {
      nextStates[tool.name] = preset === 'all' ? true : CORE_TOOL_SET.has(tool.name) || this.customRegisteredTools.has(tool.name);
    }
    const preservedSkillStates = this.sessionSkillStates ? { ...this.sessionSkillStates } : undefined;
    this.clearSessionPipelineOverride();

    this.saveConfig({
      toolStates: nextStates,
      ...(preservedSkillStates ? { skillStates: preservedSkillStates } : {}),
      pipeline: 'custom',
    });
  }

  public getOpenAITools(): any[] {
    return this.toolRegistry.getOpenAITools().filter((t) => this.isToolEnabled(t?.function?.name || ''));
  }

  /* =========================================================================
     TOOL EXECUTION ENGINE
     ========================================================================= */
  public findMeshByNameOrId(identifier: string): Mesh | undefined {
    if (!identifier) return undefined;
    const clean = identifier.trim();
    const valid = this.service.importedMeshes.filter((m) => !this.service.isEditorHelper(m) && !m.isDisposed());
    let found = valid.find((m) => m.name === clean);
    if (!found) {
      found = valid.find((m) => m.name.toLowerCase() === clean.toLowerCase());
    }
    if (!found) {
      found = valid.find((m) => m.name.toLowerCase().includes(clean.toLowerCase()));
    }
    return found;
  }

  public getOrCreateMaterial(
    materialName?: string,
    colorHex?: string,
    roughness?: number,
    metallic?: number,
    fallbackName: string = 'Mat'
  ): PBRMaterial {
    if (materialName) {
      const existing =
        this.materialRegistry.get(materialName) ||
        (this.service.scene.materials.find(
          (m) => m instanceof PBRMaterial && m.name.toLowerCase() === materialName.toLowerCase()
        ) as PBRMaterial | undefined);
      if (existing) {
        if (colorHex) existing.albedoColor = Color3.FromHexString(this.normalizeHex(colorHex));
        if (roughness !== undefined) existing.roughness = roughness;
        if (metallic !== undefined) existing.metallic = metallic;
        return existing;
      }
    }

    const name = materialName || `${fallbackName}_mat_${Date.now().toString().slice(-4)}`;
    const mat = new PBRMaterial(name, this.service.scene);
    mat.albedoColor = Color3.FromHexString(this.normalizeHex(colorHex || '#58a6ff'));
    mat.roughness = roughness !== undefined ? roughness : 0.45;
    mat.metallic = metallic !== undefined ? metallic : 0.1;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    this.materialRegistry.set(name, mat);
    return mat;
  }

  public normalizeHex(hex: string): string {
    if (!hex || typeof hex !== 'string') return '#58a6ff';
    const trimmed = hex.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
    if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
      return (
        '#' +
        trimmed
          .slice(1)
          .split('')
          .map((c) => c + c)
          .join('')
      );
    }
    if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return '#' + trimmed;
    return '#58a6ff';
  }

  public parseVec3(v: any, defaultVal: number = 0): Vector3 {
    if (Array.isArray(v)) {
      return new Vector3(
        Number(v[0] ?? defaultVal) || 0,
        Number(v[1] ?? defaultVal) || 0,
        Number(v[2] ?? defaultVal) || 0
      );
    }
    return new Vector3(
      Number(v?.x ?? defaultVal) || 0,
      Number(v?.y ?? defaultVal) || 0,
      Number(v?.z ?? defaultVal) || 0
    );
  }

  public parsePolygonPoint(p: any): Vector3 {
    if (Array.isArray(p)) {
      if (p.length === 2) {
        return new Vector3(Number(p[0]) || 0, 0, Number(p[1]) || 0);
      }
      return new Vector3(Number(p[0]) || 0, Number(p[1]) || 0, Number(p[2]) || 0);
    }
    return new Vector3(Number(p?.x) || 0, Number(p?.y) || 0, Number(p?.z) || 0);
  }

  public applyTransformArgs(mesh: Mesh, args: any): void {
    if (args.position) {
      mesh.position.copyFrom(this.parseVec3(args.position, 0));
    }
    if (args.rotationDegrees) {
      mesh.rotationQuaternion = null;
      const deg = this.parseVec3(args.rotationDegrees, 0);
      mesh.rotation.set(
        (deg.x * Math.PI) / 180,
        (deg.y * Math.PI) / 180,
        (deg.z * Math.PI) / 180
      );
    } else if (args.rotation && typeof args.rotation === 'object') {
      mesh.rotationQuaternion = null;
      mesh.rotation.copyFrom(this.parseVec3(args.rotation, 0));
    } else if (args.meshRotation && typeof args.meshRotation === 'object') {
      mesh.rotationQuaternion = null;
      mesh.rotation.copyFrom(this.parseVec3(args.meshRotation, 0));
    }
    if (args.scaling) {
      const sc = Array.isArray(args.scaling)
        ? new Vector3(
            Number(args.scaling[0] ?? 1) || 1,
            Number(args.scaling[1] ?? 1) || 1,
            Number(args.scaling[2] ?? 1) || 1
          )
        : new Vector3(
            Number(args.scaling.x ?? 1) || 1,
            Number(args.scaling.y ?? 1) || 1,
            Number(args.scaling.z ?? 1) || 1
          );
      mesh.scaling.copyFrom(sc);
    }
    mesh.computeWorldMatrix(true);
  }

  public registerCreatedMesh(mesh: Mesh): void {
    mesh.isPickable = true;
    if (mesh.material) {
      mesh.material.backFaceCulling = false;
      if ('twoSidedLighting' in mesh.material) {
        (mesh.material as any).twoSidedLighting = true;
      }
    }
    if (!this.service.importedMeshes.includes(mesh)) {
      this.service.importedMeshes.push(mesh);
    }
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo();
  }

  public async executeToolCall(toolName: string, rawArgs: any): Promise<string> {
    const context = this.createToolContext();
    return await this.toolRegistry.execute(toolName, rawArgs, context);
  }

  /* =========================================================================
     FALLBACK PARSER FOR ENDPOINTS WITHOUT NATIVE TOOL CALLING
     ========================================================================= */
  private extractFallbackToolCallsFromText(content: string): Array<{ name: string; arguments: any }> {
    return this.extractFallbackToolCallsDetailed(content).calls;
  }

  private extractFallbackToolCallsDetailed(content: string): {
    calls: Array<{ name: string; arguments: any }>;
    source: 'json' | 'code' | 'none';
    cleanedText: string;
    unwrappedContent?: string;
  } {
    const calls: Array<{ name: string; arguments: any }> = [];
    if (!content) {
      return { calls, source: 'none', cleanedText: '' };
    }

    const parseArgs = (raw: any): any => {
      if (typeof raw === 'string') {
        try {
          return JSON.parse(raw);
        } catch {
          return { raw };
        }
      }
      return raw && typeof raw === 'object' ? raw : {};
    };

    const collectCallsFromParsed = (parsed: any): number => {
      if (!parsed) return 0;
      const before = calls.length;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          collectCallsFromParsed(item);
        }
        return calls.length - before;
      }
      if (typeof parsed !== 'object') return 0;
      const toolList = Array.isArray(parsed.tool_calls)
        ? parsed.tool_calls
        : Array.isArray(parsed.toolCalls)
          ? parsed.toolCalls
          : null;
      if (toolList) {
        for (const tc of toolList) {
          collectCallsFromParsed(tc);
        }
        return calls.length - before;
      }
      const fnName = parsed.function?.name;
      if (typeof fnName === 'string' && fnName.startsWith('modeler_')) {
        calls.push({
          name: fnName,
          arguments: parseArgs(parsed.function?.arguments ?? parsed.arguments ?? parsed.args ?? parsed.parameters),
        });
      } else if (typeof parsed.name === 'string' && parsed.name.startsWith('modeler_')) {
        calls.push({
          name: parsed.name,
          arguments: parseArgs(parsed.arguments ?? parsed.args ?? parsed.parameters),
        });
      } else if (typeof parsed.tool === 'string' && parsed.tool.startsWith('modeler_')) {
        calls.push({
          name: parsed.tool,
          arguments: parseArgs(parsed.arguments ?? parsed.args ?? parsed.parameters),
        });
      }
      return calls.length - before;
    };

    const scanJsonSlices = (text: string): Array<{ start: number; end: number; raw: string }> => {
      const slices: Array<{ start: number; end: number; raw: string }> = [];
      let i = 0;
      while (i < text.length) {
        const ch = text[i];
        if (ch !== '{' && ch !== '[') {
          i++;
          continue;
        }
        const openChar = ch;
        const closeChar = openChar === '{' ? '}' : ']';
        let depth = 0;
        let inString = false;
        let escaped = false;
        let endIdx = -1;

        for (let j = i; j < text.length; j++) {
          const c = text[j];
          if (inString) {
            if (escaped) {
              escaped = false;
            } else if (c === '\\') {
              escaped = true;
            } else if (c === '"') {
              inString = false;
            }
            continue;
          }
          if (c === '"') {
            inString = true;
          } else if (c === openChar) {
            depth++;
          } else if (c === closeChar) {
            depth--;
            if (depth === 0) {
              endIdx = j;
              break;
            }
          }
        }

        if (endIdx !== -1) {
          slices.push({ start: i, end: endIdx + 1, raw: text.slice(i, endIdx + 1) });
          i = endIdx + 1;
        } else {
          i++;
        }
      }
      return slices;
    };

    const stripRanges = (text: string, ranges: Array<{ start: number; end: number }>): string => {
      if (ranges.length === 0) return text.trim();
      const sorted = [...ranges].sort((a, b) => a.start - b.start);
      let cursor = 0;
      let out = '';
      for (const r of sorted) {
        if (r.start > cursor) {
          out += text.slice(cursor, r.start);
        }
        cursor = Math.max(cursor, r.end);
      }
      if (cursor < text.length) {
        out += text.slice(cursor);
      }
      return out.trim();
    };

    // 1. Check for ```json ... ``` blocks containing tool calls (including concatenated JSON inside a block)
    const jsonFenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
    const fenceMatchedRanges: Array<{ start: number; end: number }> = [];
    const fenceEnvelopeContents: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = jsonFenceRegex.exec(content)) !== null) {
      const block = match[1].trim();
      let blockAdded = 0;
      for (const slice of scanJsonSlices(block)) {
        try {
          const parsed = JSON.parse(slice.raw);
          const added = collectCallsFromParsed(parsed);
          blockAdded += added;
          if (
            parsed &&
            typeof parsed === 'object' &&
            !Array.isArray(parsed) &&
            typeof parsed.content === 'string' &&
            parsed.content.trim()
          ) {
            fenceEnvelopeContents.push(parsed.content.trim());
          }
        } catch {
          // Not a JSON tool block
        }
      }
      if (blockAdded > 0) {
        fenceMatchedRanges.push({ start: match.index, end: match.index + match[0].length });
      }
    }

    if (calls.length > 0) {
      const cleaned = stripRanges(content, fenceMatchedRanges);
      return {
        calls,
        source: 'json',
        cleanedText: cleaned || fenceEnvelopeContents.join('\n'),
      };
    }

    // 2. Check for unfenced JSON objects/arrays (including concatenated {"tool_calls": [...]} blocks)
    const unfencedMatchedRanges: Array<{ start: number; end: number }> = [];
    const envelopeContents: string[] = [];
    let unwrappedContent: string | undefined;
    const slices = scanJsonSlices(content);
    for (const slice of slices) {
      try {
        const parsed = JSON.parse(slice.raw);
        const added = collectCallsFromParsed(parsed);
        if (added > 0) {
          unfencedMatchedRanges.push({ start: slice.start, end: slice.end });
        }
        if (
          parsed &&
          typeof parsed === 'object' &&
          !Array.isArray(parsed) &&
          (Array.isArray(parsed.tool_calls) || Array.isArray(parsed.toolCalls)) &&
          typeof parsed.content === 'string'
        ) {
          if (parsed.content.trim()) {
            envelopeContents.push(parsed.content.trim());
          }
          if (slices.length === 1 && content.trim() === slice.raw.trim()) {
            unwrappedContent = parsed.content.trim();
          }
        }
      } catch {
        // Ignore malformed JSON candidate
      }
    }

    if (calls.length > 0) {
      const cleaned = stripRanges(content, unfencedMatchedRanges);
      return {
        calls,
        source: 'json',
        cleanedText: cleaned || envelopeContents.join('\n'),
      };
    }

    if (unwrappedContent !== undefined) {
      return {
        calls: [],
        source: 'none',
        cleanedText: unwrappedContent,
        unwrappedContent,
      };
    }

    // 3. Check for ```javascript / ```js / ```ts / ```babylon code blocks that construct Babylon meshes/materials
    const codeFenceRegex = /```(?:javascript|js|typescript|ts|babylon)\s*([\s\S]*?)```/gi;
    while ((match = codeFenceRegex.exec(content)) !== null) {
      const code = match[1].trim();
      if (
        /\b(?:MeshBuilder\.|new\s+(?:BABYLON\.)?(?:PBRMaterial|StandardMaterial|Mesh)|registerMesh\s*\(|ExtrudePolygon|CreateRibbon|CSG2?\b)/.test(
          code
        )
      ) {
        calls.push({
          name: 'modeler_execute_babylon_code',
          arguments: {
            description: 'Execute generated Babylon.js code block',
            code,
          },
        });
      }
    }

    if (calls.length > 0) {
      return {
        calls,
        source: 'code',
        cleanedText: content.trim(),
      };
    }

    return {
      calls: [],
      source: 'none',
      cleanedText: content,
    };
  }

  /* =========================================================================
     AGENT EXECUTION LOOP (Text-to-Mesh, Image-to-Mesh, Mesh-Update)
     ========================================================================= */
  public async runPrompt(options: AIAgentRequestOptions): Promise<AIAgentChatMessage> {
    const rawPrompt = (options.prompt || '').trim();
    const promptSuffix = (this.config.promptSuffix || '').trim();
    const images = [...(options.images || [])];

    if (options.includeViewportSnapshot) {
      const snap = this.captureViewportDataUrl();
      if (snap) images.push(snap);
    }

    if (!rawPrompt && images.length === 0) {
      throw new Error('Please provide a prompt or attach an image.');
    }

    const prompt = rawPrompt ? (promptSuffix ? `${rawPrompt}\n\n${promptSuffix}` : rawPrompt) : '';

    const mode: 'create_or_update' | 'replace_scene' =
      options.mode === 'replace_scene' ? 'replace_scene' : 'create_or_update';

    if (mode === 'replace_scene') {
      this.service.clearModel();
    }

    // Record user message in history
    const userMsg: AIAgentChatMessage = {
      id: `msg_${Date.now()}_user`,
      role: 'user',
      content: prompt || '(Image-to-Mesh generation)',
      images: images.length > 0 ? images : undefined,
      timestamp: Date.now(),
    };
    this.chatHistory.push(userMsg);

    // Snapshot scene meshes before agent execution for 1-click Undo/Redo support
    const meshesBeforeRun = new Set(
      this.service.importedMeshes.filter((m) => !this.service.isEditorHelper(m) && !m.isDisposed())
    );

    const prevSessionSnapshot =
      options.pipeline && options.pipeline !== this.getActivePipeline()
        ? {
            pipeline: this.sessionPipeline,
            skillStates: this.sessionSkillStates,
            toolStates: this.sessionToolStates,
            visualCritique: this.sessionVisualCritique,
            checkZFighting: this.sessionCheckZFighting,
            maxIterations: this.sessionMaxIterations,
            enabledSkillIds: new Set(this.skills.filter((s) => s.enabled).map((s) => s.id)),
          }
        : null;

    if (prevSessionSnapshot && options.pipeline) {
      this.setSessionPipeline(options.pipeline);
    }

    const enableVisualCritique =
      options.visualCritique !== undefined ? options.visualCritique : this.getEffectiveVisualCritique();
    const enableZFightingCheck =
      options.checkZFighting !== undefined ? options.checkZFighting : this.getEffectiveCheckZFighting();

    // Build OpenAI messages payload
    const apiMessages: any[] = [
      {
        role: 'system',
        content: this.buildSystemPrompt({
          prompt,
          hasImages: images.length > 0,
          sceneMeshCount: meshesBeforeRun.size,
          checkZFighting: enableZFightingCheck,
          mode,
        }),
      },
    ];

    // Include up to last 6 conversational turns for context
    const recentHistory = this.chatHistory.slice(-7, -1);
    for (const h of recentHistory) {
      if (h.role === 'user') {
        apiMessages.push({ role: 'user', content: h.content });
      } else if (h.role === 'assistant') {
        apiMessages.push({ role: 'assistant', content: h.content });
      }
    }

    // Current user message (multimodal if images are attached)
    if (images.length > 0) {
      const resolvedImages = await Promise.all(
        images.map((imgUrl) => this.resolveLocalImageToDataUrl(imgUrl))
      );
      const defaultImagePrompt =
        'Analyze this reference image and recreate the corresponding 3D model in detail using the Babylon.js Modeler tools in the scene.';
      const imageTextPrompt =
        prompt || (promptSuffix ? `${defaultImagePrompt}\n\n${promptSuffix}` : defaultImagePrompt);
      const contentParts: any[] = [
        {
          type: 'text',
          text: imageTextPrompt,
        },
      ];
      for (const imgUrl of resolvedImages) {
        contentParts.push({
          type: 'image_url',
          image_url: { url: imgUrl },
        });
      }
      apiMessages.push({
        role: 'user',
        content: contentParts,
      });
    } else {
      apiMessages.push({
        role: 'user',
        content: prompt,
      });
    }

    const preRunTransforms = new Map<
      Mesh,
      { pos: Vector3; rot: Vector3; scale: Vector3; mat: Material | null; visible: boolean; enabled: boolean }
    >();
    for (const m of meshesBeforeRun) {
      preRunTransforms.set(m, {
        pos: m.position.clone(),
        rot: m.rotation.clone(),
        scale: m.scaling.clone(),
        mat: m.material,
        visible: m.isVisible,
        enabled: m.isEnabled(),
      });
    }

    const executedSteps: AIAgentToolExecutionStep[] = [];
    const maxIterations = Math.max(1, Math.min(25, this.getEffectiveMaxIterations()));
    let critiqueCompleted = false;
    let zFightingCheckCompleted = false;
    let finalAssistantText = '';
    let toolsSupported = true;
    const seenFallbackSignatures = new Set<string>();

    this.currentRequestImages = images;
    this.currentRequestSignal = options.signal;
    this.currentRequestOnStatus = options.onStatus;
    this.service.events.onStatusChanged?.('AI Agent working...', true);

    this.service.beginActionCapture();
    let capturedSubActions: ActionRecord[] = [];
    let captureClosed = false;
    const closeCapture = (): ActionRecord[] => {
      if (!captureClosed) {
        captureClosed = true;
        capturedSubActions = this.service.endActionCapture();
      }
      return capturedSubActions;
    };

    const originalClearModel = this.service.clearModel;
    if (mode !== 'replace_scene') {
      (this.service as any).clearModel = () => {
        throw new Error(
          'service.clearModel() is disabled in "Create / Update in Scene" mode. Keep existing meshes intact or switch to "Replace Scene (Clear First)".'
        );
      };
    }

    const generationTokenUsage: AIAgentTokenUsage = { inputTokens: 0, outputTokens: 0 };

    try {
      for (let iteration = 0; iteration < maxIterations; iteration++) {
        if (options.signal?.aborted) {
          throw new Error('Generation cancelled by user.');
        }

        options.onStatus?.(
          iteration === 0
            ? 'Sending request to AI endpoint...'
            : `AI Agent modeling (step ${iteration + 1})...`
        );

        const responseData = await this.callChatCompletions(apiMessages, toolsSupported, options.signal);

        const stepUsage: AIAgentTokenUsage | null = responseData?.tokenUsage ?? null;
        if (stepUsage && (stepUsage.inputTokens > 0 || stepUsage.outputTokens > 0)) {
          generationTokenUsage.inputTokens += stepUsage.inputTokens;
          generationTokenUsage.outputTokens += stepUsage.outputTokens;
          this.sessionTokenUsage.inputTokens += stepUsage.inputTokens;
          this.sessionTokenUsage.outputTokens += stepUsage.outputTokens;
          options.onUsage?.({
            generation: { ...generationTokenUsage },
            session: this.getSessionTokenUsage(),
          });
        }

        // If endpoint rejected `tools` parameter, retry in text-based tool execution mode
        if (responseData.__retryWithoutTools) {
          toolsSupported = false;
          const enabledNames = this.getOpenAITools()
            .map((t) => t?.function?.name)
            .filter(Boolean)
            .join(', ');
          const textToolFallbackPrompt =
            `\n\nIMPORTANT — TEXT-BASED TOOL EXECUTION MODE:\n` +
            `Native function calling was rejected by this endpoint/model, so the Mesh Editor will automatically parse and execute tools directly from your text response.\n` +
            `Do NOT say that execution tools are unavailable — you CAN create and insert 3D meshes into the scene right now!\n` +
            `Choose ONE of these formats in your response:\n` +
            `1. Preferred for 3D modeling: output a fenced \`\`\`javascript code block containing your complete Babylon.js script (using \`BABYLON\`, \`scene\`, \`service\`, \`createPBRMaterial\`, \`createBeveledBox\`, \`mirrorMesh\`, \`arrayAlongPath\`, \`groundMesh\`, \`registerMesh\`, etc.) — the Mesh Editor will execute it automatically via \`modeler_execute_babylon_code\`.\n` +
            `2. Or output a fenced \`\`\`json block with \`{"tool_calls":[{"name":"<tool_name>","arguments":{...}}]}\` using any enabled tool: ${enabledNames || 'modeler_execute_babylon_code'}.\n`;
          if (apiMessages.length > 0 && apiMessages[0].role === 'system' && typeof apiMessages[0].content === 'string') {
            if (!apiMessages[0].content.includes('TEXT-BASED TOOL EXECUTION MODE')) {
              apiMessages[0] = {
                ...apiMessages[0],
                content: apiMessages[0].content + textToolFallbackPrompt,
              };
            }
          } else {
            apiMessages.unshift({ role: 'system', content: textToolFallbackPrompt.trim() });
          }
          iteration--;
          continue;
        }

        const choice = responseData?.choices?.[0];
        const message = choice?.message;
        if (!message) {
          throw new Error('Invalid response from AI endpoint (no message returned).');
        }

        const assistantContent =
          typeof message.content === 'string'
            ? message.content
            : Array.isArray(message.content)
              ? message.content.map((p: any) => p?.text || '').join('\n')
              : '';

        if (assistantContent) {
          finalAssistantText = assistantContent;
        }

        const nativeToolCalls: any[] = Array.isArray(message.tool_calls) ? message.tool_calls : [];

        // Support legacy function_call if returned by some endpoints
        if (nativeToolCalls.length === 0 && message.function_call && message.function_call.name) {
          nativeToolCalls.push({
            id: `call_legacy_${iteration}`,
            type: 'function',
            function: {
              name: message.function_call.name,
              arguments: message.function_call.arguments || '{}',
            },
          });
        }

        if (nativeToolCalls.length > 0) {
          apiMessages.push({
            role: 'assistant',
            content: message.content || null,
            tool_calls: nativeToolCalls,
          });

          for (const tc of nativeToolCalls) {
            if (options.signal?.aborted) {
              throw new Error('Generation cancelled by user.');
            }

            const fnName = tc.function?.name || '';
            const rawArgs = tc.function?.arguments || '{}';
            let parsedArgs: Record<string, any> = {};
            try {
              parsedArgs = typeof rawArgs === 'string' ? JSON.parse(rawArgs) : rawArgs;
            } catch {
              parsedArgs = { raw: rawArgs };
            }

            options.onStatus?.(`Executing tool: ${fnName}...`);
            const startTime = Date.now();
            let toolResultStr = '';
            let isError = false;

            try {
              toolResultStr = await this.executeToolCall(fnName, parsedArgs);
            } catch (err: any) {
              isError = true;
              toolResultStr = JSON.stringify({ error: err?.message || String(err) });
            }

            const step: AIAgentToolExecutionStep = {
              id: tc.id || `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              toolName: fnName,
              args: parsedArgs,
              result: toolResultStr,
              isError,
              durationMs: Date.now() - startTime,
            };
            executedSteps.push(step);
            options.onStep?.(step);

            apiMessages.push({
              role: 'tool',
              tool_call_id: tc.id,
              name: fnName,
              content: toolResultStr,
            });
          }

          // Update viewport after each batch of tool calls
          this.service.updateStats();
          this.service.events.onSceneModified?.();
          continue;
        }

        // Check fallback JSON tool_calls or Babylon code blocks if no native tool_calls were emitted
        const fallback = this.extractFallbackToolCallsDetailed(assistantContent);
        if (fallback.calls.length === 0 && fallback.unwrappedContent !== undefined) {
          finalAssistantText = fallback.unwrappedContent;
        }
        const canExecuteFallback =
          fallback.calls.length > 0 && (fallback.source === 'json' || executedSteps.length === 0);

        if (canExecuteFallback) {
          const fallbackSignature = JSON.stringify(fallback.calls);
          if (fallback.source === 'json') {
            // Never leak raw {"tool_calls": [...]} JSON into the final user-facing chat response
            finalAssistantText = fallback.cleanedText;
          }

          if (seenFallbackSignatures.has(fallbackSignature)) {
            break;
          }
          seenFallbackSignatures.add(fallbackSignature);

          const fallbackResults: Array<{ name: string; result: string }> = [];
          for (const fc of fallback.calls) {
            if (options.signal?.aborted) {
              throw new Error('Generation cancelled by user.');
            }
            options.onStatus?.(`Executing tool: ${fc.name}...`);
            const startTime = Date.now();
            let toolResultStr = '';
            let isError = false;
            try {
              toolResultStr = await this.executeToolCall(fc.name, fc.arguments);
            } catch (err: any) {
              isError = true;
              toolResultStr = JSON.stringify({ error: err?.message || String(err) });
            }
            const step: AIAgentToolExecutionStep = {
              id: `step_fb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              toolName: fc.name,
              args: fc.arguments,
              result: toolResultStr,
              isError,
              durationMs: Date.now() - startTime,
            };
            executedSteps.push(step);
            fallbackResults.push({ name: fc.name, result: toolResultStr });
            options.onStep?.(step);
          }

          this.service.updateStats();
          this.service.events.onSceneModified?.();

          if (fallback.source === 'code' && /^\s*[\[{]/.test(assistantContent)) {
            finalAssistantText = '';
          }

          // For structured JSON tool_calls emitted as plain text, feed execution results back
          // so multi-turn modeling can continue cleanly on the next iteration.
          if (fallback.source === 'json' && iteration + 1 < maxIterations) {
            apiMessages.push({
              role: 'assistant',
              content: assistantContent,
            });
            apiMessages.push({
              role: 'user',
              content: `[TOOL EXECUTION RESULTS]\n${fallbackResults
                .map((r) => `- ${r.name}: ${r.result}`)
                .join('\n')}\n\nAll ${fallbackResults.length} tool call(s) above have been executed in the 3D scene. Continue with any remaining modeling steps, or reply with a concise plain-text summary (with no raw JSON tool_calls) if the 3D model is complete.`,
            });
            continue;
          }
        }

        // Optional Multi-View Visual Critique & Self-Correction Phase (uses the same active 3D model)
        if (
          enableVisualCritique &&
          !critiqueCompleted &&
          executedSteps.length > 0 &&
          iteration + 1 < maxIterations
        ) {
          critiqueCompleted = true;
          options.onStatus?.('Visual critique: rendering 4-view + wireframe sheet for inspection...');

          const multiViewUrl = this.captureMultiViewDataUrl();
          const summary = this.buildSceneSummary();
          const maxPoly = typeof this.config.maxPolygons === 'number' ? this.config.maxPolygons : 25000;

          if (assistantContent) {
            apiMessages.push({
              role: 'assistant',
              content: assistantContent,
            });
          }

          const critiqueText = `[VISUAL CRITIQUE & SELF-CORRECTION PHASE]
Inspect the attached 4-view render sheet (1. Front, 2. Right Side, 3. 3/4 Perspective, 4. 3/4 Wireframe/Topology) and the 3D Scene Diagnostics below against the user's request: "${prompt || 'Reference image reconstruction'}".

Scene Diagnostics:
${JSON.stringify(
  {
    totalSceneTriangles: summary.totalSceneTriangles,
    targetBudget: { maxPolygons: maxPoly },
    diagnostics: summary.diagnostics,
    meshes: (summary.meshes || []).map((m: any) => ({
      name: m.name,
      triangles: m.triangles,
      triangleSharePercent: m.triangleSharePercent,
      worldBounds: m.worldBounds,
    })),
  },
  null,
  2
)}

Evaluate all 5 criteria:
1. Silhouette & Organic/Architectural Quality: Does the model look natural and detailed rather than blocky or wooden?
2. Alignment & Grounding: Are any parts floating, detached, or mispositioned in the Front/Side views?
3. Proportional Polygon Density (Wireframe View): Does any small detail (such as an eye, button, or trim) have more triangles than the torso/main body, or is total triangle count outside the budget?
4. Completeness: Are all requested features and materials present?
5. Z-Fighting & Texture Bleeding: Check \`diagnostics.zFightingIssues\` and inspect surfaces for flickering or bleeding coplanar faces. If \`zFightingIssueCount > 0\`, fix each overlap using \`modeler_facet_extrude\`, \`modeler_facet_inset\` (with non-zero \`depth\`), or \`modeler_transform_mesh\`.

If you detect ANY issues or warnings above, call the appropriate \`modeler_*\` tools NOW to fix them (e.g. transform mispositioned parts, extrude/inset coplanar Z-fighting faces, replace disproportionate primitives, smooth/sculpt wooden forms, or retopologize overly dense organic/sculpt meshes — avoid decimating crisp parametric architectural parts unless total scene triangles exceed \`maxPolygons\`). If the model is already clean, well-proportioned, and complete, reply with a concise final summary and no tool calls.`;

          if (multiViewUrl) {
            apiMessages.push({
              role: 'user',
              content: [
                { type: 'text', text: critiqueText },
                { type: 'image_url', image_url: { url: multiViewUrl } },
              ],
            });
          } else {
            apiMessages.push({
              role: 'user',
              content: critiqueText,
            });
          }
          continue;
        }

        // Automatic Z-Fighting & Texture Bleeding Geometry Check (zero extra LLM calls when clean)
        if (
          enableZFightingCheck &&
          !zFightingCheckCompleted &&
          executedSteps.length > 0 &&
          iteration + 1 < maxIterations
        ) {
          const zReport = this.checkSceneZFighting({ maxIssues: 15 });
          if (zReport.hasIssues) {
            zFightingCheckCompleted = true;
            options.onStatus?.(
              `Z-fighting check: ${zReport.issueCount} coplanar overlap(s) detected, requesting AI fix...`
            );

            if (assistantContent) {
              apiMessages.push({
                role: 'assistant',
                content: assistantContent,
              });
            }

            apiMessages.push({
              role: 'user',
              content: `[Z-FIGHTING & TEXTURE BLEEDING CHECK]
An automatic geometric inspection of the scene detected ${zReport.issueCount} coplanar overlapping face issue(s) that cause Z-fighting / texture bleeding:

${JSON.stringify(zReport, null, 2)}

Fix EVERY issue listed above NOW using the appropriate \`modeler_*\` tools:
- Prefer \`modeler_facet_extrude\` (small offset like \`distance: 0.02\` or \`-0.02\`) or \`modeler_facet_inset\` (with non-zero \`depth\`, e.g. \`insetAmount: 0.15, depth: -0.02\` or \`0.02\`) to separate coplanar faces cleanly.
- Or use \`modeler_transform_mesh\` to offset one of the overlapping meshes slightly along the shared plane normal (\`0.01\` to \`0.02\`m), or \`modeler_boolean_operation\` to carve/union cleanly.
- After fixing, you may call \`modeler_check_z_fighting\` to confirm \`hasIssues: false\`.`,
            });
            continue;
          }
        }

        // No more tool calls -> finished!
        break;
      }

      // Finalize scene state, selection, camera focus, and Undo/Redo action
      this.service.importedMeshes = this.service.importedMeshes.filter(
        (m) => !this.service.isEditorHelper(m) && !m.isDisposed()
      );

      const meshesAfterRun = new Set(this.service.importedMeshes);
      const newlyCreatedMeshes = Array.from(meshesAfterRun).filter((m) => !meshesBeforeRun.has(m));

      if (newlyCreatedMeshes.length > 0) {
        this.service.selectNodes(newlyCreatedMeshes);
        this.service.focusOnAll();
      }

      const subActions = closeCapture();

      if (executedSteps.length > 0) {
        this.registerUndoRedoRecord(prompt, meshesBeforeRun, preRunTransforms, newlyCreatedMeshes, subActions);
      }

      this.service.updateStats();
      this.service.events.onSceneModified?.();
      this.service.events.onStatusChanged?.('Ready', false);
      this.service.events.onToast?.(
        `AI Agent finished (${executedSteps.length} modeling steps executed)!`,
        'success'
      );

      const hasGenerationUsage =
        generationTokenUsage.inputTokens > 0 || generationTokenUsage.outputTokens > 0;
      const assistantMsg: AIAgentChatMessage = {
        id: `msg_${Date.now()}_assistant`,
        role: 'assistant',
        content:
          finalAssistantText ||
          (executedSteps.length > 0
            ? `${executedSteps.length} 3D modeling operation(s) successfully executed in the scene.`
            : 'Request completed.'),
        toolSteps: executedSteps,
        ...(hasGenerationUsage ? { usage: { ...generationTokenUsage } } : {}),
        timestamp: Date.now(),
      };
      this.chatHistory.push(assistantMsg);
      return assistantMsg;
    } catch (err: any) {
      closeCapture();
      this.service.events.onStatusChanged?.('Ready', false);
      this.service.events.onToast?.(`AI Agent error: ${err?.message || err}`, 'error');
      throw err;
    } finally {
      if (prevSessionSnapshot) {
        this.sessionPipeline = prevSessionSnapshot.pipeline;
        this.sessionSkillStates = prevSessionSnapshot.skillStates;
        this.sessionToolStates = prevSessionSnapshot.toolStates;
        this.sessionVisualCritique = prevSessionSnapshot.visualCritique;
        this.sessionCheckZFighting = prevSessionSnapshot.checkZFighting;
        this.sessionMaxIterations = prevSessionSnapshot.maxIterations;
        for (const skill of this.skills) {
          skill.enabled = prevSessionSnapshot.enabledSkillIds.has(skill.id);
        }
      }
      if (mode !== 'replace_scene') {
        (this.service as any).clearModel = originalClearModel;
      }
    }
  }

  private registerUndoRedoRecord(
    prompt: string,
    meshesBeforeRun: Set<Mesh>,
    preRunTransforms: Map<
      Mesh,
      { pos: Vector3; rot: Vector3; scale: Vector3; mat: Material | null; visible: boolean; enabled: boolean }
    >,
    newlyCreatedMeshes: Mesh[],
    subActions: ActionRecord[] = []
  ): void {
    const postRunTransforms = new Map<
      Mesh,
      { pos: Vector3; rot: Vector3; scale: Vector3; mat: Material | null; visible: boolean; enabled: boolean }
    >();
    for (const m of meshesBeforeRun) {
      if (!m.isDisposed()) {
        postRunTransforms.set(m, {
          pos: m.position.clone(),
          rot: m.rotation.clone(),
          scale: m.scaling.clone(),
          mat: m.material,
          visible: m.isVisible,
          enabled: m.isEnabled(),
        });
      }
    }

    const shortPrompt = prompt.length > 28 ? prompt.slice(0, 28) + '...' : prompt || 'AI Mesh Generation';
    this.service.recordAction({
      name: `AI Agent: ${shortPrompt}`,
      undo: () => {
        this.service.clearSelectionProxy();
        for (let i = subActions.length - 1; i >= 0; i--) {
          try {
            subActions[i].undo();
          } catch {
            // Continue reverting remaining sub-actions
          }
        }
        for (const m of newlyCreatedMeshes) {
          if (!m.isDisposed()) {
            m.setEnabled(false);
            const idx = this.service.importedMeshes.indexOf(m);
            if (idx !== -1) this.service.importedMeshes.splice(idx, 1);
          }
        }
        for (const [m, state] of preRunTransforms.entries()) {
          if (!m.isDisposed()) {
            m.position.copyFrom(state.pos);
            m.rotation.copyFrom(state.rot);
            m.scaling.copyFrom(state.scale);
            m.material = state.mat;
            m.isVisible = state.visible;
            m.setEnabled(state.enabled);
            if (state.enabled && !this.service.importedMeshes.includes(m)) {
              this.service.importedMeshes.push(m);
            }
          }
        }
        this.service.selectNodes([]);
        this.service.events.onSceneModified?.();
      },
      redo: () => {
        this.service.clearSelectionProxy();
        for (let i = 0; i < subActions.length; i++) {
          try {
            subActions[i].redo();
          } catch {
            // Continue replaying remaining sub-actions
          }
        }
        for (const m of newlyCreatedMeshes) {
          if (!m.isDisposed()) {
            m.setEnabled(true);
            if (!this.service.importedMeshes.includes(m)) {
              this.service.importedMeshes.push(m);
            }
          }
        }
        for (const [m, state] of postRunTransforms.entries()) {
          if (!m.isDisposed()) {
            m.position.copyFrom(state.pos);
            m.rotation.copyFrom(state.rot);
            m.scaling.copyFrom(state.scale);
            m.material = state.mat;
            m.isVisible = state.visible;
            m.setEnabled(state.enabled);
          }
        }
        this.service.selectNodes(newlyCreatedMeshes);
        this.service.events.onSceneModified?.();
      },
    });
  }

  private async callChatCompletions(messages: any[], includeTools: boolean, signal?: AbortSignal): Promise<any> {
    const protocol = resolveProtocol(this.config);
    const activeModel = this.normalizeModelName(
      this.config.model || DEFAULT_AI_AGENT_CONFIG.model,
      this.config.baseUrl
    );
    const url = resolveChatEndpointUrl(this.config, activeModel);
    const headers = buildProtocolHeaders(this.config, false);
    const openAITools = includeTools ? this.getOpenAITools() : [];
    const tempCacheKey = this.getTemperatureCacheKey(protocol, this.config.baseUrl, activeModel);
    const omitTemperature = this.modelsWithoutTemperature.has(tempCacheKey);
    const body = buildProtocolChatPayload(
      this.config,
      messages,
      openAITools,
      includeTools,
      activeModel,
      { omitTemperature }
    );

    const fetchFn = this.customFetch || globalThis.fetch.bind(globalThis);
    let res: Response;
    const timeoutMs = 600000; // 10-minute safety limit to prevent indefinite hanging
    const timeoutController = new AbortController();
    const timer = setTimeout(() => {
      timeoutController.abort(new Error('Endpoint request timed out after 10 minutes.'));
    }, timeoutMs);

    // Combine caller signal with timeout controller
    const effectiveSignal = timeoutController.signal;
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw new Error('Generation cancelled by user.');
      }
      signal.addEventListener('abort', () => timeoutController.abort(), { once: true });
    }

    try {
      res = await this.fetchWithEndpointProxy(
        fetchFn,
        url,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: effectiveSignal,
        },
        effectiveSignal
      );
      if (res.status === 404 && url.startsWith('/api/antigravity/v1')) {
        res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: effectiveSignal,
        });
      }
    } catch (err: any) {
      if (url.startsWith('/api/antigravity/v1') && !effectiveSignal.aborted) {
        try {
          res = await fetchFn(url.replace(/^\/api\/antigravity\/v1/, 'http://localhost:8787/v1'), {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
            signal: effectiveSignal,
          });
        } catch {
          clearTimeout(timer);
          throw err;
        }
      } else {
        clearTimeout(timer);
        if (err?.name === 'AbortError' && !signal?.aborted) {
          throw new Error('Endpoint request timed out after 10 minutes. The model or bridge did not respond in time.');
        }
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      let errText = await res.text().catch(() => '');

      // Retry without temperature if the model rejects custom temperature values (e.g. OpenAI reasoning/flagship models)
      if (
        !omitTemperature &&
        res.status === 400 &&
        /temperature/i.test(errText) &&
        !signal?.aborted
      ) {
        this.modelsWithoutTemperature.add(tempCacheKey);
        const retryBody = buildProtocolChatPayload(
          this.config,
          messages,
          openAITools,
          includeTools,
          activeModel,
          { omitTemperature: true }
        );
        const retryRes = await this.fetchWithEndpointProxy(
          fetchFn,
          url,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(retryBody),
            signal,
          },
          signal
        );
        if (retryRes.ok) {
          return normalizeProtocolResponse(protocol, await retryRes.json(), activeModel);
        }
        res = retryRes;
        errText = await retryRes.text().catch(() => '');
      }

      // Retry Anthropic-compatible endpoints without cache_control if rejected with HTTP 400
      if (
        protocol === 'anthropic' &&
        res.status === 400 &&
        /cache_control|ephemeral/i.test(errText) &&
        !signal?.aborted
      ) {
        const retryBody = buildProtocolChatPayload(
          this.config,
          messages,
          openAITools,
          includeTools,
          activeModel,
          { disableCacheControl: true, omitTemperature: this.modelsWithoutTemperature.has(tempCacheKey) }
        );
        const retryRes = await fetchFn(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(retryBody),
          signal,
        });
        if (retryRes.ok) {
          return normalizeProtocolResponse(protocol, await retryRes.json(), activeModel);
        }
        res = retryRes;
        errText = await retryRes.text().catch(() => '');
      }

      // Retry transient Antigravity CLI conversation-initialization races (e.g. empty conversation id)
      // or occasional empty CLI responses from the bridge
      const isAgyBridge =
        url.toLowerCase().includes('/api/antigravity') ||
        url.includes('localhost:8787') ||
        url.includes('127.0.0.1:8787');
      const isTransientStartupErr =
        /failed to start conversation|empty conversation id|initialized by another opener/i.test(errText);
      const isEmptyBridgeResponseErr = /empty response with no tool calls or content/i.test(errText);
      if (
        isAgyBridge &&
        res.status === 500 &&
        (isTransientStartupErr || isEmptyBridgeResponseErr) &&
        !signal?.aborted
      ) {
        const retryDelays = isTransientStartupErr ? [400, 900] : [500];
        for (const delayMs of retryDelays) {
          if (signal?.aborted) break;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
          if (signal?.aborted) break;
          try {
            const retryRes = await fetchFn(url, {
              method: 'POST',
              headers,
              body: JSON.stringify(body),
              signal,
            });
            if (retryRes.ok) {
              return normalizeProtocolResponse(protocol, await retryRes.json(), activeModel);
            }
            res = retryRes;
            errText = await retryRes.text().catch(() => '');
            if (
              retryRes.status !== 500 ||
              !/failed to start conversation|empty conversation id|initialized by another opener|empty response with no tool calls or content/i.test(
                errText
              )
            ) {
              break;
            }
          } catch {
            // Fall through to error reporting
            break;
          }
        }
      }

      // Auto-switch to local Antigravity Bridge if Google AI Studio returns 402 (depleted prepayment credits)
      if (res.status === 402 && url.toLowerCase().includes('generativelanguage.googleapis.com')) {
        const agyModel = 'gemini-3.8-flash-medium';
        this.saveConfig({ protocol: 'openai', baseUrl: '/api/antigravity/v1', model: agyModel });
        const fallbackBody = buildProtocolChatPayload(
          { ...this.config, protocol: 'openai' },
          messages,
          openAITools,
          includeTools,
          agyModel
        );
        try {
          res = await fetchFn('/api/antigravity/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(fallbackBody),
            signal,
          });
          if (!res.ok) {
            res = await fetchFn('http://localhost:8787/v1/chat/completions', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
              body: JSON.stringify(fallbackBody),
              signal,
            });
          }
          if (res.ok) {
            return normalizeProtocolResponse('openai', await res.json(), agyModel);
          }
        } catch {
          // Fall through to error reporting if local bridge is unreachable
        }
      }

      // Auto-recover if Gemini endpoint reports a deprecated model and suggests a replacement model
      if (res.status === 404 && url.toLowerCase().includes('generativelanguage.googleapis.com')) {
        const suggestedMatch = errText.match(/use\s+models\/([a-zA-Z0-9._-]+)/i);
        const fallbackModel = suggestedMatch ? suggestedMatch[1] : 'gemini-3-flash-preview';
        if (fallbackModel && fallbackModel !== activeModel) {
          this.saveConfig({ model: fallbackModel });
          const retryUrl = resolveChatEndpointUrl(this.config, fallbackModel);
          const retryBody = buildProtocolChatPayload(
            this.config,
            messages,
            openAITools,
            includeTools,
            fallbackModel
          );
          res = await fetchFn(retryUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(retryBody),
            signal,
          });
          if (res.ok) {
            return normalizeProtocolResponse(protocol, await res.json(), fallbackModel);
          }
        }
      }

      // If the model/endpoint does not support tool calling (HTTP 400 mentioning tools/functions), retry once in text-based tool mode
      if (
        includeTools &&
        res.status === 400 &&
        /tool|function/i.test(errText)
      ) {
        const reason = extractProtocolErrorMessage(errText, res.statusText);
        console.warn(
          '[AIAgentService] Endpoint rejected native tools (HTTP 400), retrying in text-based tool execution mode:',
          reason
        );
        return { __retryWithoutTools: true, __toolsRejectedReason: reason };
      }

      const friendlyError = extractProtocolErrorMessage(errText, res.statusText);
      throw new Error(`Endpoint error (${res.status}): ${friendlyError}`);
    }

    const rawJson = await res.json();
    return normalizeProtocolResponse(protocol, rawJson, activeModel);
  }

  /**
   * Sends a lightweight, tool-free chat completion request using the active configured
   * AI endpoint and protocol adapter. Used by specialized tools such as Shader Studio.
   */
  public async sendPlainChat(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
    signal?: AbortSignal
  ): Promise<string> {
    const response = await this.callChatCompletions(messages, false, signal);
    const content = response?.choices?.[0]?.message?.content;
    if (typeof content === 'string') {
      return content;
    }
    if (Array.isArray(content)) {
      return content
        .map((part: any) => (typeof part === 'string' ? part : part?.text || ''))
        .join('\n')
        .trim();
    }
    return '';
  }
}
