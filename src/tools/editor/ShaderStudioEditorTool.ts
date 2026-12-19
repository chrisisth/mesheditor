import { Color3, Mesh, MeshBuilder, PBRMaterial, Scene, Texture } from '@babylonjs/core';
import { AbstractEditorTool } from './AbstractEditorTool';
import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  normalizeUniformValue,
  sanitizeShaderSlug,
  ShaderChatMessage,
  ShaderDefinition,
  ShaderExportBundle,
  ShaderExportPlatform,
  ShaderMode,
  ShaderSceneContext,
  ShaderSceneMeshInfo,
  ShaderStudioProjectState,
} from '../../shaderStudio/ShaderStudioTypes';
import { getPresetById, getPresetsByMode } from '../../shaderStudio/ShaderPresets';
import { ShaderStudioRuntime } from '../../shaderStudio/ShaderRuntime';
import { isShadertoyCode, wrapShadertoyCode } from '../../shaderStudio/ShadertoyAdapter';
import {
  buildShaderStudioSystemPrompt,
  parseAIShaderResponse,
  SHADER_STUDIO_QUICK_PROMPTS,
} from '../../shaderStudio/ShaderAIChat';
import {
  buildShaderExportZipBlob,
  generatePlatformExportBundle,
  SHADER_EXPORT_PLATFORMS,
} from '../../shaderStudio/ShaderExporter';

/**
 * AI Shader Studio Editor Tool.
 * Author 3D Material Shaders (multi-mesh) and Fullscreen Post-Processing Shaders (with 3D depth & world-space
 * camera matrices). Create shaders from Built-in Presets (+) or start a Chat session (each chat session
 * creates a new shader and follow-up prompts refine that same shader), bake Material Shaders to GLB-ready
 * PBR textures, import Shadertoy snippets, and export ready-to-use ZIP packages for Babylon.js, Three.js,
 * Godot 4, Unity URP, WebGPU WGSL, and Shadertoy.
 */
export class ShaderStudioEditorTool extends AbstractEditorTool {
  public readonly name = 'shader_studio';
  public readonly dialogId = 'dialog-shader-studio';
  public readonly triggerButtonId = 'btnToggleShaderStudioTool';
  public readonly menuId = 'menuTools';
  public readonly menuLabel = 'AI Shader Studio';
  public readonly category = 'Materials';
  public readonly icon = 'sparkles';
  public readonly order = 12;
  public readonly isExclusive3DTool = false;

  public readonly description =
    'Build 3D Material and Post-Processing shaders (with depth & camera matrices) via AI chat or presets, Shadertoy import, PBR texture baking for GLB, and multi-platform ZIP export.';

  public readonly helpText = `
    <h4><i class="app-icon" data-lucide="sparkles"></i> AI Shader Studio</h4>
    <p>Create, remix, and export real-time GLSL shaders directly inside the 3D viewport.</p>
    <ul>
      <li><strong>Create Shaders:</strong> Click <strong>+</strong> to create a shader from a Built-in Preset, or start a new <strong>Chat</strong> session. Each chat session creates a new shader, and follow-up prompts refine that same shader.</li>
      <li><strong>Material Shader vs. Post-Process FX:</strong> Switch between 3D surface shaders (applicable to multiple meshes via the paintbrush button) and fullscreen camera effects (with <code>depthSampler</code>, <code>uCameraPosition</code>, and <code>uInvViewProjection</code> for true 3D volumetric smoke/fog and occlusion).</li>
      <li><strong>Bake to PBR Texture (GLB-Ready):</strong> In the <em>Export</em> tab, render static procedural Material Shaders into a PNG albedo texture applied as a standard PBR material so it exports cleanly in GLB/glTF.</li>
      <li><strong>Multi-Platform Export (.zip):</strong> Export ready-to-use packages for <strong>Babylon.js</strong>, <strong>Three.js</strong>, <strong>Godot 4 (.gdshader)</strong>, <strong>Unity URP (.shader)</strong>, <strong>WebGPU (.wgsl)</strong>, or <strong>Shadertoy</strong>.</li>
    </ul>
  `.trim();

  private runtime = new ShaderStudioRuntime();
  private currentMode: ShaderMode = 'material';
  private sessionShaders: ShaderDefinition[] = [];
  private currentShader: ShaderDefinition | null = null;
  /** Tracks the shader created/owned by the active chat session; null means the next prompt creates a new shader. */
  private chatSessionShaderId: string | null = null;
  private chatHistory: ShaderChatMessage[] = [];
  private currentAbortController: AbortController | null = null;
  private activityTimerId: ReturnType<typeof setInterval> | null = null;
  private activityStartMs = 0;
  private thinkingBubbleEl: HTMLElement | null = null;
  private lastBakedDataUrl: string = '';
  private lastExportBundle: ShaderExportBundle | null = null;
  private activeExportFileIndex = 0;

  private cloneDef(def: ShaderDefinition): ShaderDefinition {
    return {
      ...def,
      uniforms: def.uniforms.map((u) => ({
        ...u,
        value: Array.isArray(u.value) ? [...u.value] : u.value,
      })),
    };
  }

  private makeUniqueName(baseName: string, mode: ShaderMode): string {
    const clean = (baseName || 'Custom Shader').trim();
    const existingNames = new Set(
      this.sessionShaders.filter((s) => s.mode === mode).map((s) => s.name.toLowerCase())
    );
    if (!existingNames.has(clean.toLowerCase())) return clean;
    let i = 2;
    while (existingNames.has(`${clean} ${i}`.toLowerCase())) {
      i += 1;
    }
    return `${clean} ${i}`;
  }

  public attachToHost(app: any): void {
    if (!app?.service) return;
    app.service.shaderStudioStateProvider = {
      exportState: () => this.exportProjectState(),
      restoreState: (state: ShaderStudioProjectState) => this.restoreProjectState(app, state),
    };
  }

  public exportProjectState(): ShaderStudioProjectState | undefined {
    if (this.sessionShaders.length === 0) return undefined;
    return {
      version: 1,
      currentMode: this.currentMode,
      selectedShaderId: this.currentShader?.id || null,
      shaders: this.sessionShaders.map((s) => this.cloneDef(s)),
      meshAssignments: this.runtime.getMeshAssignmentsByShaderId(),
      activePostProcessIds: this.runtime.getActivePostProcessIds(),
    };
  }

  public async restoreProjectState(
    app: any,
    state: ShaderStudioProjectState | any
  ): Promise<void> {
    if (!state || !Array.isArray(state.shaders) || state.shaders.length === 0) return;

    const scene = this.getScene(app);
    this.runtime.removeMaterialShader();
    this.runtime.removeAllPostProcesses();

    this.sessionShaders = state.shaders
      .filter((s: any) => s && typeof s.id === 'string' && typeof s.fragmentShader === 'string')
      .map((s: ShaderDefinition) => this.cloneDef(s));

    this.currentMode = state.currentMode === 'postprocess' ? 'postprocess' : 'material';
    this.currentShader =
      this.sessionShaders.find((s) => s.id === state.selectedShaderId) ||
      this.sessionShaders.find((s) => s.mode === this.currentMode) ||
      this.sessionShaders[0] ||
      null;
    this.chatSessionShaderId = null;

    if (scene) {
      // Restore Material Shader assignments by mesh name
      const assignments: Record<string, string[]> =
        state.meshAssignments && typeof state.meshAssignments === 'object'
          ? state.meshAssignments
          : {};
      for (const [shaderId, meshNames] of Object.entries(assignments)) {
        const def = this.sessionShaders.find((s) => s.id === shaderId && s.mode === 'material');
        if (!def || !Array.isArray(meshNames) || meshNames.length === 0) continue;
        const matchedMeshes = (scene.meshes || []).filter(
          (m: any) => m instanceof Mesh && !m.isDisposed?.() && meshNames.includes(m.name)
        ) as Mesh[];
        if (matchedMeshes.length > 0) {
          await this.runtime.applyShader(scene, def, matchedMeshes);
        }
      }

      // Restore active Post-Process shader(s)
      const activePostIds: string[] = Array.isArray(state.activePostProcessIds)
        ? state.activePostProcessIds
        : [];
      for (const postId of activePostIds) {
        const def = this.sessionShaders.find((s) => s.id === postId && s.mode === 'postprocess');
        if (def) {
          await this.runtime.applyShader(scene, def, null);
        }
      }
    }

    this.clearExportPreview(app);
    this.updateModeButtons(app);
    this.syncCodeEditorsFromCurrent(app);
    this.renderUniformControls(app);
    this.renderPresetMenu(app);
    this.renderQuickPromptMenu(app);
    this.renderSessionShaders(app);
    app.showToast?.(
      `Restored ${this.sessionShaders.length} shader(s) from .babylon project.`,
      'info'
    );
  }

  public onOpen(app: any): void {
    this.attachToHost(app);
    this.ensureBound(app);
    this.syncExportPlatformDropdown(app);
    this.syncCodeEditorsFromCurrent(app);
    this.renderUniformControls(app);
    this.renderQuickPromptMenu(app);
    this.renderPresetMenu(app);
    this.renderSessionShaders(app);
    this.updateModeButtons(app);
  }

  public onMaximize(app: any): void {
    this.ensureBound(app);
    this.renderUniformControls(app);
    this.renderSessionShaders(app);
  }

  public onUpdateUI(app: any): void {
    this.ensureBound(app);
    this.updateModeButtons(app);
  }

  private getEl<T extends HTMLElement = HTMLElement>(app: any, id: string): T | null {
    if (typeof app?.getElement === 'function') {
      const found = app.getElement(id) as T | null;
      if (found) return found;
    }
    if (typeof document !== 'undefined') {
      return document.getElementById(id) as T | null;
    }
    return null;
  }

  private getScene(app: any): Scene | null {
    return (app?.service?.scene as Scene) || null;
  }

  private getSelectedMeshes(app: any): Mesh[] {
    const svc = app?.service;
    if (!svc) return [];
    const result: Mesh[] = [];
    if (Array.isArray(svc.selectedNodes)) {
      for (const n of svc.selectedNodes) {
        if (n instanceof Mesh && !n.isDisposed?.() && !result.includes(n)) {
          result.push(n);
        }
      }
    }
    if (
      svc.selectedMesh instanceof Mesh &&
      !svc.selectedMesh.isDisposed?.() &&
      !result.includes(svc.selectedMesh)
    ) {
      result.push(svc.selectedMesh);
    }
    return result;
  }

  private getSelectedMesh(app: any): Mesh | null {
    const meshes = this.getSelectedMeshes(app);
    return meshes.length > 0 ? meshes[0] : null;
  }

  private roundVec3(x: number, y: number, z: number): [number, number, number] {
    const r = (n: number) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : 0);
    return [r(x), r(y), r(z)];
  }

  private extractMeshInfo(mesh: Mesh, selected: boolean): ShaderSceneMeshInfo | null {
    try {
      mesh.computeWorldMatrix(true);
      const bi = mesh.getBoundingInfo();
      const bb = bi?.boundingBox;
      if (!bb) return null;
      const min = bb.minimumWorld;
      const max = bb.maximumWorld;
      const center = bb.centerWorld;
      return {
        name: mesh.name || 'UnnamedMesh',
        selected,
        worldCenter: this.roundVec3(center.x, center.y, center.z),
        worldMin: this.roundVec3(min.x, min.y, min.z),
        worldMax: this.roundVec3(max.x, max.y, max.z),
        topCenter: this.roundVec3(center.x, max.y, center.z),
        size: this.roundVec3(max.x - min.x, max.y - min.y, max.z - min.z),
      };
    } catch {
      return null;
    }
  }

  /**
   * Collects live 3D world-space bounds and selection metadata from the active Babylon scene
   * so Shader Studio AI can anchor volumetric/spatial effects directly to scene meshes.
   */
  public collectSceneContext(app: any): ShaderSceneContext | null {
    const scene = this.getScene(app);
    if (!scene) return null;

    const svc = app?.service;
    const selectedSet = new Set<Mesh>(this.getSelectedMeshes(app));

    // Also include child meshes if a TransformNode / parent group is selected
    if (Array.isArray(svc?.selectedNodes)) {
      for (const node of svc.selectedNodes) {
        if (node && !(node instanceof Mesh) && typeof node.getChildMeshes === 'function') {
          const children = node.getChildMeshes(false) || [];
          for (const child of children) {
            if (child instanceof Mesh && !child.isDisposed?.() && child.getTotalVertices() > 0) {
              selectedSet.add(child);
            }
          }
        }
      }
    }

    const visibleMeshes = (scene.meshes || []).filter(
      (m: any) =>
        m instanceof Mesh &&
        !m.isDisposed?.() &&
        m.isVisible &&
        m.getTotalVertices() > 0 &&
        !m.name.startsWith('__') &&
        !m.name.toLowerCase().includes('grid') &&
        !m.name.toLowerCase().includes('gizmo')
    ) as Mesh[];

    const allInfos: ShaderSceneMeshInfo[] = [];
    const selectedInfos: ShaderSceneMeshInfo[] = [];

    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (const m of visibleMeshes) {
      const isSel = selectedSet.has(m);
      const info = this.extractMeshInfo(m, isSel);
      if (!info) continue;
      allInfos.push(info);
      if (isSel) selectedInfos.push(info);
      minX = Math.min(minX, info.worldMin[0]);
      minY = Math.min(minY, info.worldMin[1]);
      minZ = Math.min(minZ, info.worldMin[2]);
      maxX = Math.max(maxX, info.worldMax[0]);
      maxY = Math.max(maxY, info.worldMax[1]);
      maxZ = Math.max(maxZ, info.worldMax[2]);
    }

    // Prioritize selected meshes first, cap at 40 meshes to keep prompt compact
    const maxListedMeshes = 40;
    const prioritizedMeshes = [
      ...selectedInfos,
      ...allInfos.filter((m) => !m.selected),
    ].slice(0, maxListedMeshes);

    const context: ShaderSceneContext = {
      selectedMeshes: selectedInfos,
      meshes: prioritizedMeshes,
      totalMeshCount: allInfos.length,
    };

    if (allInfos.length > 0 && Number.isFinite(minX)) {
      context.sceneBounds = {
        min: this.roundVec3(minX, minY, minZ),
        max: this.roundVec3(maxX, maxY, maxZ),
        center: this.roundVec3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5),
        size: this.roundVec3(maxX - minX, maxY - minY, maxZ - minZ),
      };
    }

    const cam: any = scene.activeCamera;
    if (cam) {
      const pos = cam.globalPosition || cam.position;
      if (pos) {
        const camInfo: { position: [number, number, number]; target?: [number, number, number] } = {
          position: this.roundVec3(pos.x, pos.y, pos.z),
        };
        if (typeof cam.getTarget === 'function') {
          const tgt = cam.getTarget();
          if (tgt) {
            camInfo.target = this.roundVec3(tgt.x, tgt.y, tgt.z);
          }
        }
        context.camera = camInfo;
      }
    }

    return context;
  }

  private ensureBound(app: any): void {
    const dialog = this.getEl(app, this.dialogId);
    if (!dialog || dialog.dataset.shaderStudioBound === '1') return;
    dialog.dataset.shaderStudioBound = '1';

    // Mode toggle
    this.getEl(app, 'shaderStudioModeMaterial')?.addEventListener('click', () => {
      this.switchMode(app, 'material');
    });
    this.getEl(app, 'shaderStudioModePost')?.addEventListener('click', () => {
      this.switchMode(app, 'postprocess');
    });

    // Primary tabs
    const tabIds = ['shaderTabChat', 'shaderTabParams', 'shaderTabCode', 'shaderTabExport'];
    for (const btnId of tabIds) {
      this.getEl(app, btnId)?.addEventListener('click', () => {
        this.activateTab(app, btnId);
      });
    }

    // Mode-filtered Session Shader <select>
    this.getEl<HTMLSelectElement>(app, 'shaderStudioSessionSelect')?.addEventListener('change', (ev) => {
      const selectedId = (ev.target as HTMLSelectElement).value;
      const found = this.sessionShaders.find((s) => s.id === selectedId) || null;
      this.currentShader = found;
      this.clearExportPreview(app);
      this.syncCodeEditorsFromCurrent(app);
      this.renderUniformControls(app);
      this.renderSessionShaders(app);
      if (found) {
        void this.compileAndApplyCurrent(app);
      }
    });

    // (+) Button -> opens Built-in Preset popup menu
    const presetBtn = this.getEl(app, 'btnShaderStudioNewSession');
    const presetMenu = this.getEl(app, 'shaderStudioPresetMenu');
    presetBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!presetMenu) return;
      const isOpen = presetMenu.style.display !== 'none';
      if (!isOpen) {
        this.renderPresetMenu(app);
      }
      presetMenu.style.display = isOpen ? 'none' : 'flex';
      presetBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    });

    // Apply Material Shader to currently selected mesh(es)
    this.getEl(app, 'btnShaderStudioApplyToMesh')?.addEventListener('click', () => {
      if (!this.currentShader) return;
      this.pullCodeEditorsIntoCurrent(app);
      void this.compileAndApplyCurrent(app);
    });

    // Toggle active / deactivate current shader in scene
    this.getEl(app, 'btnShaderStudioToggleLive')?.addEventListener('click', () => {
      if (!this.currentShader) return;
      const isActive =
        this.currentMode === 'postprocess'
          ? this.runtime.isPostProcessActive(this.currentShader.id)
          : this.runtime.isMaterialShaderActive(this.currentShader.id);

      if (isActive) {
        if (this.currentMode === 'postprocess') {
          this.runtime.removeAllPostProcesses();
          this.logSystemChat(app, `Deactivated Post-Process "${this.currentShader.name}".`);
        } else {
          this.runtime.removeMaterialShader(this.currentShader.id);
          this.logSystemChat(
            app,
            `Removed "${this.currentShader.name}" and restored previous mesh material(s).`
          );
        }
        this.renderSessionShaders(app);
      } else {
        this.pullCodeEditorsIntoCurrent(app);
        void this.compileAndApplyCurrent(app);
      }
    });

    // Delete current shader from session
    this.getEl(app, 'btnShaderStudioDeleteSession')?.addEventListener('click', () => {
      if (!this.currentShader) return;
      const targetId = this.currentShader.id;
      const targetName = this.currentShader.name;
      if (this.currentMode === 'postprocess') {
        this.runtime.removePostProcessById(targetId);
      } else if (this.runtime.isMaterialShaderActive(targetId)) {
        this.runtime.removeMaterialShader(targetId);
      }
      this.sessionShaders = this.sessionShaders.filter((s) => s.id !== targetId);
      if (this.chatSessionShaderId === targetId) {
        this.chatSessionShaderId = null;
      }
      const remaining = this.sessionShaders.filter((s) => s.mode === this.currentMode);
      this.currentShader = remaining.length > 0 ? remaining[0] : null;
      this.clearExportPreview(app);
      this.syncCodeEditorsFromCurrent(app);
      this.renderUniformControls(app);
      this.renderSessionShaders(app);
      this.logSystemChat(app, `Deleted "${targetName}" from session.`);
    });

    // Quick Prompts popover (bottom-left button, same UX as Mesh AI Agent)
    const quickBtn = this.getEl(app, 'btnShaderStudioQuickPrompt');
    const quickMenu = this.getEl(app, 'shaderStudioQuickPromptMenu');
    quickBtn?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (!quickMenu) return;
      const isOpen = quickMenu.style.display !== 'none';
      if (!isOpen) {
        this.renderQuickPromptMenu(app);
      }
      quickMenu.style.display = isOpen ? 'none' : 'flex';
      quickBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    });

    // Close popups on outside click
    document.addEventListener('click', (ev) => {
      if (quickMenu && quickMenu.style.display !== 'none') {
        const wrapper = this.getEl(app, 'shaderQuickSelectWrapper');
        if (wrapper && !wrapper.contains(ev.target as Node)) {
          quickMenu.style.display = 'none';
          quickBtn?.setAttribute('aria-expanded', 'false');
        }
      }
      if (presetMenu && presetMenu.style.display !== 'none') {
        const pWrap = this.getEl(app, 'shaderPresetMenuWrapper');
        if (pWrap && !pWrap.contains(ev.target as Node)) {
          presetMenu.style.display = 'none';
          presetBtn?.setAttribute('aria-expanded', 'false');
        }
      }
    });

    // Chat actions
    this.getEl(app, 'btnShaderStudioSendAI')?.addEventListener('click', () => {
      void this.handleSendChat(app);
    });
    this.getEl(app, 'btnShaderStudioStopAI')?.addEventListener('click', () => {
      this.currentAbortController?.abort();
    });
    this.getEl(app, 'btnShaderStudioClearChat')?.addEventListener('click', () => {
      this.chatHistory = [];
      this.chatSessionShaderId = null;
      const log = this.getEl(app, 'shaderStudioChatLog');
      if (log) {
        log.innerHTML =
          '<div class="shader-chat-msg assistant">New chat session started. Your next prompt will create a new shader.</div>';
      }
    });
    this.getEl<HTMLTextAreaElement>(app, 'shaderStudioChatInput')?.addEventListener('keydown', (ev) => {
      if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
        ev.preventDefault();
        void this.handleSendChat(app);
      }
    });

    // AI auto-fix button
    this.getEl(app, 'btnShaderStudioFixError')?.addEventListener('click', () => {
      const err = this.runtime.getLastCompileError();
      if (err) {
        void this.handleSendChat(
          app,
          `Fix this WebGL GLSL compilation error in the current shader:\n${err}`
        );
      }
    });

    // Bake to Texture (GLB-Ready)
    this.getEl(app, 'btnShaderStudioBakeApply')?.addEventListener('click', () => {
      this.handleBakeShader(app, true);
    });
    this.getEl(app, 'btnShaderStudioBakeDownload')?.addEventListener('click', () => {
      this.handleDownloadBakedPng(app);
    });

    // Code tab actions
    this.getEl(app, 'btnShaderStudioWrapShadertoy')?.addEventListener('click', () => {
      const fragEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioFragmentInput');
      const raw = fragEl?.value.trim() || '';
      if (!raw) {
        app.showToast?.('Paste Shadertoy GLSL code into the Fragment Shader box first.', 'warning');
        return;
      }
      const requestedName =
        this.getEl<HTMLInputElement>(app, 'shaderStudioNameInput')?.value.trim() ||
        'Shadertoy Import';
      const wrapped = wrapShadertoyCode(
        raw,
        this.currentMode,
        this.makeUniqueName(requestedName, this.currentMode)
      );
      this.sessionShaders.push(wrapped);
      this.currentShader = wrapped;
      this.syncCodeEditorsFromCurrent(app);
      this.renderUniformControls(app);
      this.renderSessionShaders(app);
      void this.compileAndApplyCurrent(app);
      app.showToast?.('Wrapped Shadertoy code and compiled live.', 'success');
    });

    this.getEl(app, 'btnShaderStudioCompile')?.addEventListener('click', () => {
      if (!this.currentShader) {
        app.showToast?.('Create a shader from a preset (+) or via Chat first.', 'warning');
        return;
      }
      this.pullCodeEditorsIntoCurrent(app);
      this.renderSessionShaders(app);
      void this.compileAndApplyCurrent(app);
    });

    // Export tab actions
    this.getEl<HTMLSelectElement>(app, 'shaderStudioExportPlatform')?.addEventListener('change', () => {
      this.clearExportPreview(app);
    });
    this.getEl(app, 'btnShaderStudioGenerateExport')?.addEventListener('click', () => {
      void this.handleGenerateExport(app);
    });
    this.getEl(app, 'btnShaderStudioCopyExport')?.addEventListener('click', () => {
      void this.handleCopyExportFile(app);
    });
    this.getEl(app, 'btnShaderStudioDownloadZip')?.addEventListener('click', () => {
      this.handleDownloadExportZip(app);
    });
  }

  private renderPresetMenu(app: any): void {
    const menu = this.getEl(app, 'shaderStudioPresetMenu');
    if (!menu) return;
    const presets = getPresetsByMode(this.currentMode);
    menu.innerHTML = '';

    for (const preset of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-quick-menu-item';
      btn.style.flexDirection = 'column';
      btn.style.alignItems = 'flex-start';
      btn.style.gap = '2px';
      btn.innerHTML = `<span style="font-weight: 600; font-size: 11px;">${preset.name}</span><span style="font-size: 10px; color: #8b949e;">${preset.description || ''}</span>`;
      btn.addEventListener('click', () => {
        menu.style.display = 'none';
        this.getEl(app, 'btnShaderStudioNewSession')?.setAttribute('aria-expanded', 'false');
        const freshPreset = getPresetById(preset.id);
        if (!freshPreset) return;
        const created: ShaderDefinition = {
          ...this.cloneDef(freshPreset),
          id: `preset_${preset.id}_${Date.now()}`,
          name: this.makeUniqueName(freshPreset.name, this.currentMode),
        };
        this.sessionShaders.push(created);
        this.currentShader = created;
        this.clearExportPreview(app);
        this.syncCodeEditorsFromCurrent(app);
        this.renderUniformControls(app);
        this.renderSessionShaders(app);
        void this.compileAndApplyCurrent(app);
      });
      menu.appendChild(btn);
    }
  }

  private activateTab(app: any, activeBtnId: string): void {
    const map: Record<string, string> = {
      shaderTabChat: 'shaderPaneChat',
      shaderTabParams: 'shaderPaneParams',
      shaderTabCode: 'shaderPaneCode',
      shaderTabExport: 'shaderPaneExport',
    };
    for (const [btnId, paneId] of Object.entries(map)) {
      const btn = this.getEl(app, btnId);
      const pane = this.getEl(app, paneId);
      const isActive = btnId === activeBtnId;
      btn?.classList.toggle('active', isActive);
      if (pane) pane.style.display = isActive ? 'flex' : 'none';
    }
  }

  private switchMode(app: any, mode: ShaderMode): void {
    if (this.currentMode === mode) return;
    this.currentMode = mode;

    // Select an existing shader in this mode if one exists, otherwise null (no auto-creation!)
    const existingInMode = this.sessionShaders.find((s) => s.mode === mode) || null;
    this.currentShader = existingInMode;
    this.chatSessionShaderId = null;

    this.clearExportPreview(app);
    this.updateModeButtons(app);
    this.syncCodeEditorsFromCurrent(app);
    this.renderUniformControls(app);
    this.renderQuickPromptMenu(app);
    this.renderPresetMenu(app);
    this.renderSessionShaders(app);
    this.logSystemChat(
      app,
      mode === 'material'
        ? 'Switched to Material Shader mode. Add a preset (+) or start a chat.'
        : 'Switched to Post-Process FX mode (3D depth & camera matrices enabled). Add a preset (+) or start a chat.'
    );
  }

  private updateModeButtons(app: any): void {
    const isMat = this.currentMode === 'material';
    this.getEl(app, 'shaderStudioModeMaterial')?.classList.toggle('tool-btn-primary', isMat);
    this.getEl(app, 'shaderStudioModePost')?.classList.toggle('tool-btn-primary', !isMat);

    const applyToMeshBtn = this.getEl(app, 'btnShaderStudioApplyToMesh');
    if (applyToMeshBtn) {
      applyToMeshBtn.style.display = isMat ? 'inline-flex' : 'none';
    }
    const vertGroup = this.getEl(app, 'shaderStudioVertexGroup');
    if (vertGroup) {
      vertGroup.style.display = isMat ? 'block' : 'none';
    }
    const bakeSection = this.getEl(app, 'shaderStudioBakeSection');
    if (bakeSection) {
      bakeSection.style.display = isMat ? 'block' : 'none';
    }
  }

  private syncExportPlatformDropdown(app: any): void {
    const select = this.getEl<HTMLSelectElement>(app, 'shaderStudioExportPlatform');
    if (!select || select.options.length > 0) return;
    select.innerHTML = SHADER_EXPORT_PLATFORMS.map(
      (p) => `<option value="${p.id}">${p.label}</option>`
    ).join('');
  }

  private renderSessionShaders(app: any): void {
    const select = this.getEl<HTMLSelectElement>(app, 'shaderStudioSessionSelect');
    const label = this.getEl(app, 'shaderStudioSessionLabel');
    const applyBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioApplyToMesh');
    const toggleBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioToggleLive');
    const delBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioDeleteSession');
    const genExportBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioGenerateExport');
    const bakeBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioBakeApply');

    const modeShaders = this.sessionShaders.filter((s) => s.mode === this.currentMode);
    const hasCurrent = Boolean(this.currentShader && this.currentShader.mode === this.currentMode);

    if (label) {
      label.textContent =
        this.currentMode === 'material' ? 'Material Shader' : 'Post-Process Shader';
    }

    if (select) {
      if (modeShaders.length === 0) {
        select.innerHTML = `<option value="">-- Click + for preset or start chat --</option>`;
        select.value = '';
      } else {
        select.innerHTML = modeShaders
          .map((s) => {
            const isLive =
              s.mode === 'postprocess'
                ? this.runtime.isPostProcessActive(s.id)
                : this.runtime.isMaterialShaderActive(s.id);
            const meshCount = s.mode === 'material' ? this.runtime.getAssignedMeshCount(s.id) : 0;
            const suffix = meshCount > 0 ? ` (${meshCount})` : '';
            return `<option value="${s.id}">${isLive ? '● ' : ''}${s.name}${suffix}</option>`;
          })
          .join('');
        if (this.currentShader && modeShaders.some((s) => s.id === this.currentShader!.id)) {
          select.value = this.currentShader.id;
        }
      }
    }

    if (applyBtn) applyBtn.disabled = !hasCurrent;
    if (delBtn) delBtn.disabled = !hasCurrent;
    if (genExportBtn) genExportBtn.disabled = !hasCurrent;
    if (bakeBtn) bakeBtn.disabled = !hasCurrent;

    if (toggleBtn) {
      toggleBtn.disabled = !hasCurrent;
      const isLive =
        hasCurrent && this.currentShader
          ? this.currentMode === 'postprocess'
            ? this.runtime.isPostProcessActive(this.currentShader.id)
            : this.runtime.isMaterialShaderActive(this.currentShader.id)
          : false;
      toggleBtn.classList.toggle('is-live-btn', isLive);
      toggleBtn.title = !hasCurrent
        ? 'No shader selected'
        : isLive
        ? `Deactivate "${this.currentShader!.name}" in scene`
        : `Activate "${this.currentShader!.name}" in scene`;
      toggleBtn.innerHTML = `<i class="app-icon" data-lucide="${isLive ? 'eye' : 'eye-off'}"></i>`;
      app.refreshIcons?.(toggleBtn);
    }
  }

  private syncCodeEditorsFromCurrent(app: any): void {
    const nameEl = this.getEl<HTMLInputElement>(app, 'shaderStudioNameInput');
    const vertEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioVertexInput');
    const fragEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioFragmentInput');
    if (!this.currentShader) {
      if (nameEl) nameEl.value = '';
      if (vertEl) vertEl.value = DEFAULT_MATERIAL_VERTEX_SHADER;
      if (fragEl) fragEl.value = '';
      return;
    }
    if (nameEl) nameEl.value = this.currentShader.name;
    if (vertEl) vertEl.value = this.currentShader.vertexShader || DEFAULT_MATERIAL_VERTEX_SHADER;
    if (fragEl) fragEl.value = this.currentShader.fragmentShader || '';
  }

  private pullCodeEditorsIntoCurrent(app: any): void {
    if (!this.currentShader) return;
    const nameEl = this.getEl<HTMLInputElement>(app, 'shaderStudioNameInput');
    const vertEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioVertexInput');
    const fragEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioFragmentInput');
    if (nameEl && nameEl.value.trim()) {
      this.currentShader.name = nameEl.value.trim();
    }
    if (this.currentMode === 'material' && vertEl) {
      this.currentShader.vertexShader = vertEl.value;
    }
    if (fragEl) {
      this.currentShader.fragmentShader = fragEl.value;
    }
    this.currentShader.mode = this.currentMode;
  }

  private renderQuickPromptMenu(app: any): void {
    const menu = this.getEl(app, 'shaderStudioQuickPromptMenu');
    if (!menu) return;
    const matching = SHADER_STUDIO_QUICK_PROMPTS.filter((q) => q.mode === this.currentMode);
    menu.innerHTML = '';
    for (const item of matching) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-quick-menu-item';
      btn.innerHTML = `<span style="font-weight: 600; font-size: 11px;">${item.label}</span>`;
      btn.title = item.prompt;
      btn.addEventListener('click', () => {
        menu.style.display = 'none';
        this.getEl(app, 'btnShaderStudioQuickPrompt')?.setAttribute('aria-expanded', 'false');
        const input = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioChatInput');
        if (input) {
          input.value = item.prompt;
          input.focus();
        }
      });
      menu.appendChild(btn);
    }
  }

  private renderUniformControls(app: any): void {
    const container = this.getEl(app, 'shaderStudioUniformsContainer');
    if (!container) return;
    if (!this.currentShader) {
      container.innerHTML =
        '<div class="tool-sublabel">Create a shader from a preset (+) or start a chat to edit live uniforms.</div>';
      return;
    }
    const uniforms = this.currentShader.uniforms || [];
    if (uniforms.length === 0) {
      container.innerHTML = '<div class="tool-sublabel">No custom uniforms exposed in this shader.</div>';
      return;
    }

    const scene = this.getScene(app);
    const shaderId = this.currentShader.id;
    container.innerHTML = '';

    for (const u of uniforms) {
      const row = document.createElement('div');
      row.className = 'shader-uniform-row';

      const labelWrap = document.createElement('div');
      labelWrap.className = 'tool-row';
      labelWrap.style.marginBottom = '3px';

      const lbl = document.createElement('span');
      lbl.className = 'tool-sublabel';
      lbl.style.color = '#c9d1d9';
      lbl.textContent = u.label || u.name;

      const valBadge = document.createElement('span');
      valBadge.className = 'tool-sublabel';
      valBadge.style.fontFamily = 'monospace';

      labelWrap.appendChild(lbl);
      labelWrap.appendChild(valBadge);
      row.appendChild(labelWrap);

      if (u.type === 'color') {
        const normalizedHex = String(normalizeUniformValue('color', u.value));
        u.value = normalizedHex;
        const picker = document.createElement('input');
        picker.type = 'color';
        picker.value = normalizedHex;
        picker.style.width = '100%';
        picker.style.height = '26px';
        picker.style.cursor = 'pointer';
        valBadge.textContent = picker.value;
        picker.addEventListener('input', () => {
          u.value = picker.value;
          valBadge.textContent = picker.value;
          if (scene) this.runtime.updateUniformValue(scene, shaderId, u.name, picker.value);
        });
        row.appendChild(picker);
      } else if (u.type === 'bool') {
        const boolNum = Number(normalizeUniformValue('bool', u.value)) ? 1 : 0;
        u.value = boolNum;
        valBadge.textContent = boolNum ? 'ON' : 'OFF';

        const toggleLabel = document.createElement('label');
        toggleLabel.className = 'shader-uniform-bool-row';

        const toggleText = document.createElement('span');
        toggleText.className = 'tool-sublabel';
        toggleText.textContent = boolNum ? 'Enabled' : 'Disabled';

        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = Boolean(boolNum);
        chk.addEventListener('change', () => {
          u.value = chk.checked ? 1 : 0;
          valBadge.textContent = chk.checked ? 'ON' : 'OFF';
          toggleText.textContent = chk.checked ? 'Enabled' : 'Disabled';
          if (scene) this.runtime.updateUniformValue(scene, shaderId, u.name, u.value);
        });

        toggleLabel.appendChild(toggleText);
        toggleLabel.appendChild(chk);
        row.appendChild(toggleLabel);
      } else if (u.type === 'vec2' || u.type === 'vec3' || u.type === 'vec4') {
        const dim = u.type === 'vec2' ? 2 : u.type === 'vec3' ? 3 : 4;
        const vecVal = normalizeUniformValue(u.type, u.value) as number[];
        u.value = vecVal;
        const step = typeof u.step === 'number' && u.step > 0 ? u.step : 0.1;
        const axes = ['X', 'Y', 'Z', 'W'];
        const axisClasses = ['axis-x', 'axis-y', 'axis-z', 'axis-w'];

        const formatVecBadge = (arr: number[]) =>
          `(${arr.map((v) => Number(v.toFixed(2))).join(', ')})`;
        valBadge.textContent = formatVecBadge(vecVal);

        const inputs: HTMLInputElement[] = [];
        const grid = document.createElement('div');
        grid.className = `shader-uniform-vec-grid cols-${dim}`;

        for (let i = 0; i < dim; i++) {
          const cell = document.createElement('div');
          cell.className = 'shader-uniform-vec-cell';

          const axisLbl = document.createElement('span');
          axisLbl.className = `shader-uniform-axis ${axisClasses[i]}`;
          axisLbl.textContent = axes[i];

          const numInput = document.createElement('input');
          numInput.type = 'number';
          numInput.className = 'shader-uniform-vec-input';
          numInput.step = String(step);
          if (typeof u.min === 'number') numInput.min = String(u.min);
          if (typeof u.max === 'number') numInput.max = String(u.max);
          numInput.value = String(Number(vecVal[i].toFixed(3)));
          numInput.ariaLabel = `${u.label || u.name} ${axes[i]}`;

          numInput.addEventListener('input', () => {
            const parsed = parseFloat(numInput.value);
            if (!Number.isFinite(parsed)) return;
            const nextVec = [...(u.value as number[])];
            nextVec[i] = parsed;
            u.value = nextVec;
            valBadge.textContent = formatVecBadge(nextVec);
            if (scene) this.runtime.updateUniformValue(scene, shaderId, u.name, nextVec);
          });

          inputs.push(numInput);
          cell.appendChild(axisLbl);
          cell.appendChild(numInput);
          grid.appendChild(cell);
        }

        // For vec3 uniforms, offer a compact button to snap coordinates to the selected mesh's top-center
        if (u.type === 'vec3') {
          const snapBtn = document.createElement('button');
          snapBtn.type = 'button';
          snapBtn.className = 'shader-uniform-snap-btn';
          snapBtn.textContent = 'Use Top';
          snapBtn.title = "Snap this vec3 to the currently selected mesh's top-center world position";
          snapBtn.addEventListener('click', () => {
            const selMesh = this.getSelectedMesh(app);
            if (!selMesh) {
              app.showToast?.('Select a mesh in the 3D scene first to snap coordinates.', 'warning');
              return;
            }
            const info = this.extractMeshInfo(selMesh, true);
            if (!info) return;
            const nextVec = [...info.topCenter];
            u.value = nextVec;
            nextVec.forEach((v, idx) => {
              if (inputs[idx]) inputs[idx].value = String(Number(v.toFixed(3)));
            });
            valBadge.textContent = formatVecBadge(nextVec);
            if (scene) this.runtime.updateUniformValue(scene, shaderId, u.name, nextVec);
          });
          labelWrap.appendChild(snapBtn);
        }

        row.appendChild(grid);
      } else {
        const isInt = u.type === 'int';
        const numVal = Number(normalizeUniformValue(isInt ? 'int' : 'float', u.value)) || 0;
        u.value = numVal;
        const step = typeof u.step === 'number' && u.step > 0 ? u.step : isInt ? 1 : 0.05;
        let min = typeof u.min === 'number' ? u.min : Math.min(0, numVal);
        let max = typeof u.max === 'number' ? u.max : Math.max(10, numVal * 2);
        if (numVal < min) min = numVal;
        if (numVal > max) max = numVal;
        if (max <= min) max = min + (isInt ? 10 : 1);

        const formatScalar = (v: number) => (isInt ? String(Math.round(v)) : v.toFixed(step < 0.1 ? 2 : 1));
        valBadge.textContent = formatScalar(numVal);

        const scalarWrap = document.createElement('div');
        scalarWrap.className = 'shader-uniform-scalar-wrap';

        const range = document.createElement('input');
        range.type = 'range';
        range.min = String(min);
        range.max = String(max);
        range.step = String(step);
        range.value = String(numVal);

        const numInput = document.createElement('input');
        numInput.type = 'number';
        numInput.className = 'shader-uniform-num-input';
        numInput.step = String(step);
        numInput.value = isInt ? String(Math.round(numVal)) : String(Number(numVal.toFixed(3)));
        numInput.ariaLabel = u.label || u.name;

        const commitScalar = (rawVal: number, syncRange: boolean, syncNumber: boolean) => {
          const finalVal = isInt ? Math.round(rawVal) : rawVal;
          u.value = finalVal;
          valBadge.textContent = formatScalar(finalVal);
          if (syncRange) {
            if (finalVal < parseFloat(range.min)) range.min = String(finalVal);
            if (finalVal > parseFloat(range.max)) range.max = String(finalVal);
            range.value = String(finalVal);
          }
          if (syncNumber) {
            numInput.value = isInt ? String(finalVal) : String(Number(finalVal.toFixed(3)));
          }
          if (scene) this.runtime.updateUniformValue(scene, shaderId, u.name, finalVal);
        };

        range.addEventListener('input', () => {
          const parsed = parseFloat(range.value);
          if (!Number.isFinite(parsed)) return;
          commitScalar(parsed, false, true);
        });

        numInput.addEventListener('input', () => {
          const parsed = parseFloat(numInput.value);
          if (!Number.isFinite(parsed)) return;
          commitScalar(parsed, true, false);
        });

        scalarWrap.appendChild(range);
        scalarWrap.appendChild(numInput);
        row.appendChild(scalarWrap);
      }

      container.appendChild(row);
    }
  }

  private logSystemChat(app: any, text: string, isError: boolean = false): void {
    this.appendChatMessage(app, {
      role: 'system',
      content: text,
      timestamp: Date.now(),
      isError,
    });
    const fixBtn = this.getEl(app, 'btnShaderStudioFixError');
    if (fixBtn) {
      fixBtn.style.display =
        isError && Boolean(this.runtime.getLastCompileError()) ? 'inline-flex' : 'none';
    }
  }

  private setAIWorking(app: any, working: boolean, phaseText?: string): void {
    const progressTrack = this.getEl(app, 'shaderStudioProgressTrack');
    const sendBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioSendAI');
    const stopBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioStopAI');

    if (progressTrack) progressTrack.style.display = working ? 'block' : 'none';
    if (sendBtn) {
      sendBtn.disabled = working;
      sendBtn.innerHTML = working
        ? '<span class="shader-studio-spinner" style="width:12px;height:12px;"></span>'
        : '<i class="app-icon" data-lucide="send"></i>';
      if (!working) app.refreshIcons?.(sendBtn);
    }
    if (stopBtn) {
      stopBtn.style.display = working ? 'inline-flex' : 'none';
    }

    if (working) {
      if (!this.activityTimerId) {
        this.activityStartMs = Date.now();
        this.activityTimerId = setInterval(() => {
          const secs = ((Date.now() - this.activityStartMs) / 1000).toFixed(1);
          if (this.thinkingBubbleEl) {
            const t = this.thinkingBubbleEl.querySelector('.shader-thinking-time');
            if (t) t.textContent = `${secs}s`;
          }
        }, 100);
      }
      if (phaseText && this.thinkingBubbleEl) {
        const label = this.thinkingBubbleEl.querySelector('.shader-thinking-label');
        if (label) label.textContent = phaseText;
      }
    } else {
      if (this.activityTimerId) {
        clearInterval(this.activityTimerId);
        this.activityTimerId = null;
      }
      this.removeThinkingBubble();
    }
  }

  private showThinkingBubble(app: any, phaseText: string): void {
    const log = this.getEl(app, 'shaderStudioChatLog');
    if (!log) return;
    if (!this.thinkingBubbleEl) {
      const div = document.createElement('div');
      div.className = 'shader-chat-msg assistant is-thinking';
      div.innerHTML = `<span class="shader-studio-spinner"></span><span class="shader-thinking-label"></span><span class="shader-thinking-time">0.0s</span>`;
      log.appendChild(div);
      this.thinkingBubbleEl = div;
    }
    const label = this.thinkingBubbleEl.querySelector('.shader-thinking-label');
    if (label) label.textContent = phaseText;
    log.scrollTop = log.scrollHeight;
  }

  private removeThinkingBubble(): void {
    if (this.thinkingBubbleEl) {
      this.thinkingBubbleEl.remove();
      this.thinkingBubbleEl = null;
    }
  }

  private appendChatMessage(app: any, msg: ShaderChatMessage): void {
    const log = this.getEl(app, 'shaderStudioChatLog');
    if (!log) return;
    const div = document.createElement('div');
    div.className = `shader-chat-msg ${msg.role}${msg.isError ? ' is-error' : ''}`;
    div.textContent = msg.content;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
  }

  private ensureTargetMeshForMaterial(app: any): Mesh | null {
    const scene = this.getScene(app);
    if (!scene) return null;

    let mesh = this.getSelectedMesh(app);
    if (mesh) return mesh;

    const candidates = (scene.meshes || []).filter(
      (m: any) =>
        m instanceof Mesh &&
        !m.isDisposed?.() &&
        m.isVisible &&
        m.getTotalVertices() > 0 &&
        !m.name.startsWith('__') &&
        !m.name.toLowerCase().includes('grid') &&
        !m.name.toLowerCase().includes('gizmo')
    ) as Mesh[];

    if (candidates.length > 0) {
      mesh = candidates[0];
      app.service?.selectMesh?.(mesh);
      return mesh;
    }

    try {
      if (typeof app.service?.createPrimitive === 'function') {
        mesh = app.service.createPrimitive({
          shape: 'Box',
          name: 'ShaderPreviewBox',
          size: 2,
          width: 2,
          height: 2,
          depth: 2,
        });
      } else {
        mesh = MeshBuilder.CreateBox('ShaderPreviewBox', { size: 2 }, scene);
        mesh.position.y = 1;
      }
      if (mesh) {
        app.service?.selectMesh?.(mesh);
        app.updateOutliner?.();
        this.logSystemChat(app, 'No mesh selected — created preview Box automatically.');
      }
      return mesh;
    } catch (err: any) {
      console.warn('[ShaderStudio] Failed to auto-create preview box:', err?.message || err);
      return null;
    }
  }

  private async compileAndApplyCurrent(app: any): Promise<{ success: boolean; error?: string }> {
    const scene = this.getScene(app);
    if (!scene) {
      this.logSystemChat(app, '3D Scene is not initialized yet.', true);
      return { success: false, error: 'Scene not initialized.' };
    }
    if (!this.currentShader) {
      return { success: false, error: 'No shader selected.' };
    }

    let targetMeshes: Mesh[] = [];
    if (this.currentShader.mode === 'material') {
      targetMeshes = this.getSelectedMeshes(app);
      if (targetMeshes.length === 0) {
        const ensured = this.ensureTargetMeshForMaterial(app);
        if (ensured) targetMeshes = [ensured];
      }
    }

    if (this.currentShader.mode === 'postprocess') {
      this.runtime.removeAllPostProcesses();
    }

    const result = await this.runtime.applyShader(scene, this.currentShader, targetMeshes);
    this.renderSessionShaders(app);

    if (result.success) {
      const meshSummary =
        targetMeshes.length > 1
          ? `${targetMeshes.length} meshes`
          : targetMeshes[0]?.name || 'mesh';
      this.logSystemChat(
        app,
        this.currentShader.mode === 'material'
          ? `Compiled & applied "${this.currentShader.name}" to ${meshSummary}.`
          : `Compiled & active Post-Process FX: "${this.currentShader.name}".`
      );
    } else {
      this.logSystemChat(app, `Compile Error: ${result.error || 'Unknown GLSL error'}`, true);
    }
    return result;
  }

  /**
   * Saves a shader generated during the active chat session:
   * - First shader in a chat session (`chatSessionShaderId === null`) creates a brand-new shader.
   * - Follow-up prompts in the same chat session update that exact same shader in place.
   */
  private saveChatGeneratedShader(generated: ShaderDefinition): ShaderDefinition {
    const existingChatShader = this.chatSessionShaderId
      ? this.sessionShaders.find(
          (s) => s.id === this.chatSessionShaderId && s.mode === generated.mode
        )
      : undefined;

    if (existingChatShader) {
      const preservedId = existingChatShader.id;
      Object.assign(existingChatShader, this.cloneDef(generated), { id: preservedId });
      this.currentShader = existingChatShader;
      return existingChatShader;
    }

    const created: ShaderDefinition = {
      ...this.cloneDef(generated),
      id: `chat_${generated.mode}_${Date.now()}`,
      name: this.makeUniqueName(generated.name, generated.mode),
    };
    this.sessionShaders.push(created);
    this.chatSessionShaderId = created.id;
    this.currentShader = created;
    return created;
  }

  private async handleSendChat(app: any, overridePrompt?: string): Promise<void> {
    const input = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioChatInput');
    const promptText = (overridePrompt ?? input?.value ?? '').trim();
    if (!promptText) return;

    const aiAgent = app?.service?.aiAgent;
    if (!aiAgent || typeof aiAgent.sendPlainChat !== 'function') {
      app.showToast?.('AI Agent service is not available. Check AI Settings.', 'error');
      return;
    }

    if (this.currentMode === 'material') {
      const targetMesh = this.ensureTargetMeshForMaterial(app);
      if (!targetMesh) {
        this.logSystemChat(app, 'Could not find or create a mesh in the 3D scene.', true);
        return;
      }
    }

    if (!overridePrompt && isShadertoyCode(promptText) && promptText.split('\n').length > 4) {
      const wrapped = wrapShadertoyCode(promptText, this.currentMode, 'Shadertoy Paste');
      this.saveChatGeneratedShader(wrapped);
      this.syncCodeEditorsFromCurrent(app);
      this.renderUniformControls(app);
      this.renderSessionShaders(app);
      await this.compileAndApplyCurrent(app);
      this.appendChatMessage(app, {
        role: 'assistant',
        content:
          'Detected Shadertoy code, wrapped it, and applied it live! Tell me how you would like to modify it.',
        timestamp: Date.now(),
      });
      if (input) input.value = '';
      return;
    }

    if (!overridePrompt && input) {
      input.value = '';
    }

    const userMsg: ShaderChatMessage = {
      role: 'user',
      content: promptText,
      timestamp: Date.now(),
    };
    this.chatHistory.push(userMsg);
    this.appendChatMessage(app, userMsg);

    this.currentAbortController = new AbortController();
    const signal = this.currentAbortController.signal;
    this.showThinkingBubble(app, 'Contacting AI model...');
    this.setAIWorking(app, true, 'Contacting AI model...');

    try {
      const maxAutoFixRetries = 2;
      let attempt = 0;
      let pendingPrompt = promptText;

      while (attempt <= maxAutoFixRetries) {
        const phase =
          attempt === 0
            ? 'AI is writing GLSL shader math...'
            : `Auto-fixing GLSL compile error (attempt ${attempt}/${maxAutoFixRetries})...`;
        this.showThinkingBubble(app, phase);
        this.setAIWorking(app, true, phase);

        // Pass the active chat session's shader and live 3D scene/selection context
        const chatContextShader = this.chatSessionShaderId
          ? this.sessionShaders.find((s) => s.id === this.chatSessionShaderId) || null
          : null;
        const sceneContext = this.collectSceneContext(app);
        const systemPrompt = buildShaderStudioSystemPrompt(
          this.currentMode,
          chatContextShader,
          sceneContext
        );
        const recentHistory = this.chatHistory.slice(-6).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          { role: 'system', content: systemPrompt },
          ...recentHistory,
        ];
        if (attempt > 0) {
          messages.push({ role: 'user', content: pendingPrompt });
        }

        const rawReply: string = await aiAgent.sendPlainChat(messages, signal);
        const parsed = parseAIShaderResponse(rawReply, this.currentMode);

        if (!parsed.shader) {
          this.removeThinkingBubble();
          const replyMsg: ShaderChatMessage = {
            role: 'assistant',
            content: parsed.explanation,
            timestamp: Date.now(),
          };
          this.chatHistory.push(replyMsg);
          this.appendChatMessage(app, replyMsg);
          break;
        }

        this.saveChatGeneratedShader(parsed.shader);
        this.clearExportPreview(app);
        this.syncCodeEditorsFromCurrent(app);
        this.renderUniformControls(app);
        this.renderSessionShaders(app);
        this.showThinkingBubble(app, `Compiling "${this.currentShader!.name}" in WebGL...`);
        this.setAIWorking(app, true, `Compiling "${this.currentShader!.name}" in WebGL...`);

        const compileRes = await this.compileAndApplyCurrent(app);
        if (compileRes.success) {
          this.removeThinkingBubble();
          const okMsg: ShaderChatMessage = {
            role: 'assistant',
            content:
              attempt > 0
                ? `${parsed.explanation}\n(Auto-fixed WebGL compile error on retry ${attempt}.)`
                : parsed.explanation,
            timestamp: Date.now(),
          };
          this.chatHistory.push(okMsg);
          this.appendChatMessage(app, okMsg);
          break;
        }

        if (/no mesh selected|scene not initialized/i.test(compileRes.error || '')) {
          this.removeThinkingBubble();
          const setupErrMsg: ShaderChatMessage = {
            role: 'assistant',
            content: `${parsed.explanation}\n\n(Note: ${compileRes.error})`,
            timestamp: Date.now(),
            isError: true,
          };
          this.chatHistory.push(setupErrMsg);
          this.appendChatMessage(app, setupErrMsg);
          break;
        }

        attempt += 1;
        if (attempt > maxAutoFixRetries) {
          this.removeThinkingBubble();
          const failMsg: ShaderChatMessage = {
            role: 'assistant',
            content: `Shader compiled with an error after ${maxAutoFixRetries} auto-fix attempts:\n${compileRes.error}`,
            timestamp: Date.now(),
            isError: true,
          };
          this.chatHistory.push(failMsg);
          this.appendChatMessage(app, failMsg);
          break;
        }

        pendingPrompt = `The shader you just generated failed to compile in WebGL with this exact error:\n${compileRes.error}\n\nPlease fix the GLSL code and return the corrected JSON block.`;
      }
    } catch (err: any) {
      this.removeThinkingBubble();
      const msg = err?.message || String(err);
      this.appendChatMessage(app, {
        role: 'assistant',
        content: `AI request failed: ${msg}`,
        timestamp: Date.now(),
        isError: true,
      });
    } finally {
      this.currentAbortController = null;
      this.setAIWorking(app, false);
    }
  }

  private handleBakeShader(app: any, applyToMesh: boolean): void {
    if (!this.currentShader || this.currentShader.mode !== 'material') {
      app.showToast?.('Create or select a Material Shader first to bake a texture.', 'warning');
      return;
    }

    this.pullCodeEditorsIntoCurrent(app);
    const resSelect = this.getEl<HTMLSelectElement>(app, 'shaderStudioBakeResolution');
    const resolution = parseInt(resSelect?.value || '1024', 10) || 1024;

    const bakeRes = this.runtime.bakeMaterialShaderToDataUrl(this.currentShader, resolution);
    if (!bakeRes.dataUrl) {
      this.logSystemChat(app, `Bake failed: ${bakeRes.error || 'Unknown error'}`, true);
      app.showToast?.(`Bake failed: ${bakeRes.error || 'Unknown error'}`, 'error');
      return;
    }

    this.lastBakedDataUrl = bakeRes.dataUrl;
    const previewWrap = this.getEl(app, 'shaderStudioBakePreviewWrap');
    const previewImg = this.getEl<HTMLImageElement>(app, 'shaderStudioBakePreviewImg');
    const dlBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioBakeDownload');
    if (previewImg) previewImg.src = bakeRes.dataUrl;
    if (previewWrap) previewWrap.style.display = 'block';
    if (dlBtn) dlBtn.disabled = false;

    if (applyToMesh) {
      const mesh = this.ensureTargetMeshForMaterial(app);
      if (!mesh) {
        app.showToast?.('Texture baked! Select a mesh to apply it as a PBR material.', 'warning');
        return;
      }

      this.runtime.removeMaterialShaderFromMesh(mesh);
      const texName = `${sanitizeShaderSlug(this.currentShader.name)}_baked_${resolution}.png`;
      const applied = app.service?.applyTextureToSelectedMaterial?.(bakeRes.dataUrl, texName);
      if (applied) {
        const unlitChecked = Boolean(
          this.getEl<HTMLInputElement>(app, 'shaderStudioBakeUnlit')?.checked
        );
        if (mesh.material instanceof PBRMaterial) {
          mesh.material.albedoColor = Color3.White();
          mesh.material.metallic = 0.0;
          mesh.material.roughness = 0.85;
          mesh.material.unlit = unlitChecked;
          if (mesh.material.albedoTexture instanceof Texture) {
            mesh.material.albedoTexture.gammaSpace = true;
            mesh.material.albedoTexture.updateSamplingMode(Texture.TRILINEAR_SAMPLINGMODE);
          }
        }
        this.renderSessionShaders(app);
        app.updateMaterialGUI?.();
        app.renderActiveMaterialTextures?.();
        this.logSystemChat(
          app,
          `Baked ${resolution}px texture & applied as GLB-ready ${unlitChecked ? 'Unlit ' : ''}PBR material on "${mesh.name}".`
        );
        app.showToast?.('Baked shader to PBR texture! Ready for GLB/glTF export.', 'success');
      } else {
        app.showToast?.('Baked PNG ready (downloadable), but could not apply to mesh material.', 'warning');
      }
    }
  }

  private handleDownloadBakedPng(app: any): void {
    if (!this.lastBakedDataUrl) return;
    const slug = sanitizeShaderSlug(this.currentShader?.name || 'shader');
    const a = document.createElement('a');
    a.href = this.lastBakedDataUrl;
    a.download = `${slug}_baked.png`;
    a.click();
    app.showToast?.(`Downloaded ${slug}_baked.png`, 'success');
  }

  private async handleGenerateExport(app: any): Promise<void> {
    if (!this.currentShader) {
      app.showToast?.('Create a shader from a preset (+) or via Chat first.', 'warning');
      return;
    }
    this.pullCodeEditorsIntoCurrent(app);
    const targetShader = this.currentShader;

    const platformSelect = this.getEl<HTMLSelectElement>(app, 'shaderStudioExportPlatform');
    const platform = (platformSelect?.value || 'babylon') as ShaderExportPlatform;

    const genBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioGenerateExport');
    const noteEl = this.getEl(app, 'shaderStudioExportNote');
    const platformLabel =
      SHADER_EXPORT_PLATFORMS.find((p) => p.id === platform)?.label || platform;

    if (genBtn) {
      genBtn.disabled = true;
      genBtn.innerHTML = '<span class="shader-studio-spinner" style="width:12px;height:12px;"></span>';
    }
    if (noteEl) noteEl.textContent = `Generating ${platformLabel} export for "${targetShader.name}"...`;
    this.setAIWorking(app, true, `Exporting "${targetShader.name}" for ${platformLabel}...`);

    try {
      const aiAgent = app?.service?.aiAgent;
      const sender =
        aiAgent && typeof aiAgent.sendPlainChat === 'function'
          ? (msgs: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>) =>
              aiAgent.sendPlainChat(msgs)
          : undefined;

      const bundle = await generatePlatformExportBundle(targetShader, platform, sender);
      this.lastExportBundle = bundle;
      this.activeExportFileIndex = 0;
      this.renderExportPreview(app);
      this.logSystemChat(
        app,
        `Export ready: "${targetShader.name}" -> ${bundle.platformLabel} (${bundle.files.length} files).`
      );
      app.showToast?.(`Generated ${bundle.platformLabel} export (${bundle.files.length} files).`, 'success');
    } catch (err: any) {
      const msg = err?.message || String(err);
      if (noteEl) noteEl.textContent = `Export failed: ${msg}`;
      this.logSystemChat(app, `Export failed: ${msg}`, true);
      app.showToast?.(`Export failed: ${msg}`, 'error');
    } finally {
      this.setAIWorking(app, false);
      if (genBtn) {
        genBtn.disabled = !this.currentShader;
        genBtn.innerHTML = '<i class="app-icon" data-lucide="wand-2"></i>';
        app.refreshIcons?.(genBtn);
      }
    }
  }

  private clearExportPreview(app: any): void {
    this.lastExportBundle = null;
    this.activeExportFileIndex = 0;
    const noteEl = this.getEl(app, 'shaderStudioExportNote');
    const tabsEl = this.getEl(app, 'shaderStudioExportFileTabs');
    const previewEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioExportPreview');
    const copyBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioCopyExport');
    const zipBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioDownloadZip');

    if (noteEl) {
      noteEl.textContent =
        'Exports the currently selected shader above. Pick a target engine and click the wand icon.';
    }
    if (tabsEl) tabsEl.innerHTML = '';
    if (previewEl) previewEl.value = '';
    if (copyBtn) copyBtn.disabled = true;
    if (zipBtn) zipBtn.disabled = true;
  }

  private renderExportPreview(app: any): void {
    const bundle = this.lastExportBundle;
    const noteEl = this.getEl(app, 'shaderStudioExportNote');
    const tabsEl = this.getEl(app, 'shaderStudioExportFileTabs');
    const previewEl = this.getEl<HTMLTextAreaElement>(app, 'shaderStudioExportPreview');
    const copyBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioCopyExport');
    const zipBtn = this.getEl<HTMLButtonElement>(app, 'btnShaderStudioDownloadZip');

    if (!bundle || bundle.files.length === 0) return;

    if (noteEl) {
      noteEl.textContent = bundle.note || `${bundle.platformLabel} export ready.`;
    }
    if (tabsEl) {
      tabsEl.innerHTML = '';
      bundle.files.forEach((file, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `shader-file-tab${idx === this.activeExportFileIndex ? ' active' : ''}`;
        btn.textContent = file.filename;
        btn.addEventListener('click', () => {
          this.activeExportFileIndex = idx;
          this.renderExportPreview(app);
        });
        tabsEl.appendChild(btn);
      });
    }
    if (previewEl) {
      const file = bundle.files[this.activeExportFileIndex] || bundle.files[0];
      previewEl.value = file?.content || '';
    }
    if (copyBtn) copyBtn.disabled = false;
    if (zipBtn) zipBtn.disabled = false;
  }

  private async handleCopyExportFile(app: any): Promise<void> {
    const bundle = this.lastExportBundle;
    const file = bundle?.files[this.activeExportFileIndex];
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.content);
      app.showToast?.(`Copied ${file.filename} to clipboard.`, 'success');
    } catch {
      app.showToast?.(
        'Clipboard copy failed. Select and copy manually from the preview box.',
        'warning'
      );
    }
  }

  private handleDownloadExportZip(app: any): void {
    const bundle = this.lastExportBundle;
    if (!bundle) return;
    const blob = buildShaderExportZipBlob(bundle);
    const filename = `${sanitizeShaderSlug(this.currentShader?.name || 'shader')}_${bundle.platform}.zip`;
    if (typeof app?.triggerDownloadBlob === 'function') {
      app.triggerDownloadBlob(blob, filename);
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    app.showToast?.(`Downloaded ${filename}`, 'success');
  }
}
