import type { Scene } from '@babylonjs/core';
import { HostAppAdapter, HostAppAdapterOptions } from '../adapters';
import { MeshEditorApp, MeshEditorUITheme } from '../MeshEditorApp';
import { MeshEditorService } from '../MeshEditorService';
import { MeshEditorPlugin } from '../plugin';
import { ensureMeshEditorStyles } from '../styles';
import { getMeshEditorTemplate } from '../template';
import { AIAgentEndpointConfig, AIAgentProtocol, ExportOptions, SceneBackgroundMode } from '../types';

export interface MeshEditorElementEvents {
  'editor-ready': CustomEvent<{ app: MeshEditorApp; service: MeshEditorService }>;
  'model-loaded': CustomEvent<{ filename: string }>;
  'scene-modified': CustomEvent<{ meshCount: number; polyCount: number }>;
  'selection-changed': CustomEvent<{
    selectedNodes: any[];
    selectedMesh: any | null;
    subMeshId: number | null;
  }>;
  'model-exported': CustomEvent<{ blob: Blob; filename: string; format: ExportOptions['format'] }>;
  'model-saved': CustomEvent<{ blob: Blob; filename: string }>;
}

/**
 * Custom Web Component `<mesh-editor>` for embedding
 * the 3D Mesh Editor into any web application (Vanilla, React, Vue, Angular, Svelte).
 *
 * Example usage:
 * ```html
 * <mesh-editor
 *   src="/assets/models/robot.glb"
 *   layout="stackpanel"
 *   save-button-label="Save to Project"
 * ></mesh-editor>
 * ```
 */
export class MeshEditorElement extends HTMLElement {
  public static get observedAttributes(): string[] {
    return [
      'src',
      'model-url',
      'layout',
      'grid',
      'clear-color',
      'clear-color-secondary',
      'scene-bg-mode',
      'suppress-download',
      'save-button-label',
      'show-toolbar',
      'show-inspector',
      'show-stats',
      'theme-bg',
      'theme-text',
      'theme-accent',
      'theme-accent-text',
      'ai-config',
      'ai-protocol',
      'ai-base-url',
      'ai-model',
      'ai-api-key',
    ];
  }

  public app: MeshEditorApp | null = null;
  public hostAdapter: HostAppAdapter | null = null;
  public customEngine: any = null;
  private isMounted: boolean = false;
  private pendingAIConfig: Partial<AIAgentEndpointConfig> | null = null;

  /**
   * Property setter/getter for passing host-enforced AI configuration directly to `<mesh-editor>`.
   * Can be assigned before or after the element is connected to the DOM.
   */
  public get aiConfig(): Partial<AIAgentEndpointConfig> | null {
    return this.app ? this.app.getAIConfig() : this.pendingAIConfig;
  }

  public set aiConfig(config: Partial<AIAgentEndpointConfig> | null | undefined) {
    if (!config || typeof config !== 'object') {
      this.pendingAIConfig = null;
      if (this.app) {
        this.app.clearAIConfigOverrides();
      }
      return;
    }
    this.pendingAIConfig = { ...config };
    if (this.app) {
      this.app.setAIConfig(this.resolveMergedHostAIConfig() || {}, { replace: true });
    }
  }

  private parseAIConfigFromAttributes(): Partial<AIAgentEndpointConfig> {
    const out: Partial<AIAgentEndpointConfig> = {};
    const jsonAttr = this.getAttribute('ai-config');
    if (jsonAttr && jsonAttr.trim()) {
      try {
        const parsed = JSON.parse(jsonAttr);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          Object.assign(out, parsed);
        }
      } catch (err) {
        console.warn('[MeshEditorElement] Failed to parse ai-config JSON attribute:', err);
      }
    }
    const protocolAttr = this.getAttribute('ai-protocol')?.trim();
    if (protocolAttr) out.protocol = protocolAttr as AIAgentProtocol;
    const baseUrlAttr = this.getAttribute('ai-base-url')?.trim();
    if (baseUrlAttr) out.baseUrl = baseUrlAttr;
    const modelAttr = this.getAttribute('ai-model')?.trim();
    if (modelAttr) out.model = modelAttr;
    const apiKeyAttr = this.getAttribute('ai-api-key');
    if (apiKeyAttr !== null) out.apiKey = apiKeyAttr;
    return out;
  }

  private resolveMergedHostAIConfig(): Partial<AIAgentEndpointConfig> | undefined {
    const attrConfig = this.parseAIConfigFromAttributes();
    const merged: Partial<AIAgentEndpointConfig> = {
      ...attrConfig,
      ...(this.pendingAIConfig || {}),
    };
    return Object.keys(merged).length > 0 ? merged : undefined;
  }

  public get service(): MeshEditorService | null {
    return this.app ? this.app.service : null;
  }

  public connectedCallback(): void {
    if (this.isMounted) return;
    this.isMounted = true;

    // Ensure styles are injected into the document or root node
    ensureMeshEditorStyles(this.getRootNode() as Document | ShadowRoot);

    // Create container if not present
    let appContainer = this.querySelector('#app-container') as HTMLElement | null;
    if (!appContainer) {
      appContainer = document.createElement('div');
      appContainer.id = 'app-container';
      appContainer.innerHTML = getMeshEditorTemplate();
      this.appendChild(appContainer);
    }

    const suppressDownload =
      this.hasAttribute('suppress-download') && this.getAttribute('suppress-download') !== 'false';
    const saveButtonLabel = this.getAttribute('save-button-label') || undefined;

    const adapterOptions: HostAppAdapterOptions = {
      suppressBrowserDownload: suppressDownload,
      saveButtonLabel,
      onModelLoaded: (filename) => {
        this.emitEvent('model-loaded', { filename });
      },
      onModelExported: (blob, filename, format) => {
        this.emitEvent('model-exported', { blob, filename, format });
      },
      onSaveToHost: saveButtonLabel
        ? (blob, filename) => {
            this.emitEvent('model-saved', { blob, filename });
          }
        : undefined,
    };

    this.hostAdapter = new HostAppAdapter(adapterOptions);

    const layoutAttr = this.getAttribute('layout') as 'floating' | 'stackpanel' | 'dock' | null;
    const initialModelUrl = this.getAttribute('src') || this.getAttribute('model-url') || undefined;
    const themeBgAttr = this.getAttribute('theme-bg') || undefined;
    const themeTextAttr = this.getAttribute('theme-text') || undefined;
    const themeAccentAttr = this.getAttribute('theme-accent') || undefined;
    const themeAccentTextAttr = this.getAttribute('theme-accent-text') || undefined;
    const initialTheme: MeshEditorUITheme | undefined =
      themeBgAttr || themeTextAttr || themeAccentAttr || themeAccentTextAttr
        ? {
            background: themeBgAttr,
            text: themeTextAttr,
            accent: themeAccentAttr,
            accentText: themeAccentTextAttr,
          }
        : undefined;

    const initialAIConfig = this.resolveMergedHostAIConfig();

    this.app = new MeshEditorApp({
      container: appContainer,
      engine: this.customEngine || undefined,
      adapter: this.hostAdapter,
      layoutMode:
        layoutAttr === 'stackpanel' || layoutAttr === 'floating' || layoutAttr === 'dock' ? layoutAttr : undefined,
      autoLoadUrl: initialModelUrl,
      theme: initialTheme,
      aiConfig: initialAIConfig,
      events: {
        onSceneModified: () => {
          const meshCount = this.app?.service.importedMeshes.length || 0;
          let polyCount = 0;
          for (const m of this.app?.service.importedMeshes || []) {
            polyCount += Math.floor((m.getTotalIndices ? m.getTotalIndices() : 0) / 3);
          }
          this.emitEvent('scene-modified', { meshCount, polyCount });
        },
        onSelectionChanged: (selectedNodes, selectedMesh, subMeshId) => {
          this.emitEvent('selection-changed', { selectedNodes, selectedMesh, subMeshId });
        },
      },
    });

    // Apply initial attribute states
    const gridAttr = this.getAttribute('grid');
    if (gridAttr !== null) {
      this.app.service.setGridVisible(gridAttr !== 'false');
    }

    const clearColorAttr = this.getAttribute('clear-color');
    if (clearColorAttr) {
      this.app.service.setClearColor(clearColorAttr);
    }

    const clearColorSecondaryAttr = this.getAttribute('clear-color-secondary');
    if (clearColorSecondaryAttr) {
      this.app.service.setClearColorSecondary(clearColorSecondaryAttr);
    }

    const sceneBgModeAttr = this.getAttribute('scene-bg-mode');
    if (sceneBgModeAttr === 'solid' || sceneBgModeAttr === 'linear' || sceneBgModeAttr === 'radial') {
      this.app.service.setSceneBackgroundMode(sceneBgModeAttr);
    }

    // Apply layout element visibility attributes if specified
    if (this.hasAttribute('show-toolbar')) {
      this.setToolbarVisible(this.getAttribute('show-toolbar') !== 'false');
    }
    if (this.hasAttribute('show-inspector')) {
      this.setInspectorVisible(this.getAttribute('show-inspector') !== 'false');
    }
    if (this.hasAttribute('show-stats')) {
      this.setStatusVisible(this.getAttribute('show-stats') !== 'false');
    }

    this.emitEvent('editor-ready', { app: this.app, service: this.app.service });
  }

  public disconnectedCallback(): void {
    if (this.app) {
      this.app.dispose();
      this.app = null;
    }
    this.isMounted = false;
  }

  public attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
    if (!this.app || oldValue === newValue) return;

    switch (name) {
      case 'src':
      case 'model-url':
        if (newValue) {
          this.app.service.loadFromUrl(newValue);
        }
        break;
      case 'layout':
        if (newValue === 'floating' || newValue === 'stackpanel' || newValue === 'dock') {
          this.app.setLayoutMode(newValue, false);
        }
        break;
      case 'grid':
        this.app.service.setGridVisible(newValue !== 'false');
        this.app.updatePanelButtonStates();
        break;
      case 'clear-color':
        if (newValue) {
          this.app.service.setClearColor(newValue);
        }
        break;
      case 'clear-color-secondary':
        if (newValue) {
          this.app.service.setClearColorSecondary(newValue);
        }
        break;
      case 'scene-bg-mode':
        if (newValue === 'solid' || newValue === 'linear' || newValue === 'radial') {
          this.app.service.setSceneBackgroundMode(newValue as SceneBackgroundMode);
        }
        break;
      case 'suppress-download':
        if (this.hostAdapter) {
          this.hostAdapter.options.suppressBrowserDownload = newValue !== null && newValue !== 'false';
        }
        break;
      case 'show-toolbar':
        this.setToolbarVisible(newValue !== 'false');
        break;
      case 'show-inspector':
        this.setInspectorVisible(newValue !== 'false');
        break;
      case 'show-stats':
        this.setStatusVisible(newValue !== 'false');
        break;
      case 'theme-bg':
        if (newValue) {
          this.app.setUITheme({ background: newValue }, { persist: false });
        } else {
          this.style.removeProperty('--bg-primary');
          this.app.rootContainer?.style.removeProperty('--bg-primary');
        }
        break;
      case 'theme-text':
        if (newValue) {
          this.app.setUITheme({ text: newValue }, { persist: false });
        } else {
          this.style.removeProperty('--text-primary');
          this.app.rootContainer?.style.removeProperty('--text-primary');
        }
        break;
      case 'theme-accent':
        if (newValue) {
          this.app.setUITheme({ accent: newValue }, { persist: false });
        } else {
          this.style.removeProperty('--accent-color');
          this.app.rootContainer?.style.removeProperty('--accent-color');
        }
        break;
      case 'theme-accent-text':
        if (newValue) {
          this.app.setUITheme({ accentText: newValue }, { persist: false });
        } else {
          this.app.setUITheme({ accentText: '' }, { persist: false });
          this.style.removeProperty('--accent-text');
        }
        break;
      case 'ai-config':
      case 'ai-protocol':
      case 'ai-base-url':
      case 'ai-model':
      case 'ai-api-key': {
        const merged = this.resolveMergedHostAIConfig();
        if (merged) {
          this.app.setAIConfig(merged, { replace: true });
        } else {
          this.app.clearAIConfigOverrides();
        }
        break;
      }
    }
  }

  /**
   * Toggles visibility of the top toolbar.
   */
  public setToolbarVisible(visible: boolean): void {
    const el = (this.querySelector('#top-toolbar') || this.querySelector('header')) as HTMLElement | null;
    if (el) {
      if (visible) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    }
  }

  /**
   * Toggles visibility of the right inspector/stackpanel sidebar.
   */
  public setInspectorVisible(visible: boolean): void {
    const hostEl = this.querySelector('#rightSidebarHost') as HTMLElement | null;
    if (hostEl) {
      if (visible) hostEl.style.removeProperty('display');
      else hostEl.style.setProperty('display', 'none', 'important');
    }
    const el = (this.querySelector('#stackpanelRightSidebar') || this.querySelector('.stackpanel-sidebar')) as HTMLElement | null;
    if (el) {
      if (visible) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    }
    const drawerToggle = this.querySelector('#btnStackpanelDrawerToggle') as HTMLElement | null;
    if (drawerToggle) {
      if (visible) drawerToggle.style.removeProperty('display');
      else drawerToggle.style.setProperty('display', 'none', 'important');
    }
  }

  /**
   * Toggles visibility of the bottom status bar.
   */
  public setStatusVisible(visible: boolean): void {
    const el = (this.querySelector('#bottom-bar') || this.querySelector('footer')) as HTMLElement | null;
    if (el) {
      if (visible) el.style.removeProperty('display');
      else el.style.setProperty('display', 'none', 'important');
    }
  }

  /**
   * Applies UI theme colors (background and/or accent) to the embedded editor GUI.
   * Derived surfaces, hover, and active colors update automatically; the 3D canvas is unaffected.
   */
  public setTheme(theme: MeshEditorUITheme): void {
    this.app?.setUITheme(theme, { persist: false });
  }

  /**
   * Returns the active UI theme colors.
   */
  public getTheme(): Required<MeshEditorUITheme> | null {
    return this.app ? this.app.getUITheme() : null;
  }

  /**
   * Resets UI theme overrides back to defaults (or host CSS custom properties).
   */
  public resetTheme(): void {
    this.app?.resetUITheme({ persist: false });
  }

  /**
   * Applies host-enforced AI Agent configuration overrides to the embedded editor.
   * Overridden fields always take precedence over localStorage and Settings resets.
   */
  public setAIConfig(
    config: Partial<AIAgentEndpointConfig>,
    options: { replace?: boolean } = {}
  ): AIAgentEndpointConfig | null {
    if (options.replace) {
      this.pendingAIConfig = { ...config };
    } else {
      this.pendingAIConfig = { ...(this.pendingAIConfig || {}), ...config };
    }
    if (!this.app) return null;
    return this.app.setAIConfig(this.resolveMergedHostAIConfig() || {}, { replace: true });
  }

  /**
   * Returns the active AI Agent configuration (including any host overrides).
   */
  public getAIConfig(): AIAgentEndpointConfig | null {
    return this.app ? this.app.getAIConfig() : null;
  }

  /**
   * Clears host-enforced AI configuration overrides and restores persisted/default settings.
   */
  public clearAIConfigOverrides(): AIAgentEndpointConfig | null {
    this.pendingAIConfig = null;
    return this.app ? this.app.clearAIConfigOverrides() : null;
  }

  /* =========================================================================
     PUBLIC WEB COMPONENT API FOR HOST APPLICATIONS
     ========================================================================= */

  /**
   * Clears the scene and opens a 3D model from a URL, File, Blob, or ArrayBuffer.
   */
  public async openModel(source: File | Blob | ArrayBuffer | string, name?: string): Promise<void> {
    if (!this.app) return;
    if (typeof source === 'string') {
      await this.app.service.loadFromUrl(source, name);
    } else if (source instanceof File) {
      await this.app.service.loadFile(source);
    } else if (source instanceof Blob) {
      await this.app.service.loadFile(new File([source], name || 'model.glb'));
    } else if (source instanceof ArrayBuffer) {
      await this.app.service.loadFile(new File([new Blob([source])], name || 'model.glb'));
    }
  }

  /**
   * Appends a 3D model into the current scene without clearing existing objects.
   */
  public async importModel(source: File | Blob | ArrayBuffer | string, name?: string): Promise<void> {
    if (!this.app) return;
    if (typeof source === 'string') {
      await this.app.service.importFromUrl(source, name);
    } else if (source instanceof File) {
      await this.app.service.importFile(source);
    } else if (source instanceof Blob) {
      await this.app.service.importFile(new File([source], name || 'model.glb'));
    } else if (source instanceof ArrayBuffer) {
      await this.app.service.importFile(new File([new Blob([source])], name || 'model.glb'));
    }
  }

  /**
   * Exports the current scene to a binary GLB Blob.
   */
  public async exportGLB(filename?: string): Promise<Blob> {
    if (!this.app) {
      throw new Error('MeshEditor is not mounted.');
    }
    return await this.app.service.exportToGLBBlob(filename);
  }

  /**
   * Triggers a model export using the specified format ('glb' | 'gltf' | 'obj' | 'stl').
   */
  public async exportModel(options?: Partial<ExportOptions>): Promise<void> {
    if (!this.app) return;
    await this.app.service.exportCurrentModel(options);
  }

  /**
   * Opens the model export dialog.
   */
  public openExportDialog(): void {
    this.app?.openExportDialog();
  }

  /**
   * Clears all meshes and resets the scene.
   */
  public clearScene(): void {
    this.app?.service.clearModel();
  }

  /**
   * Returns the underlying BabylonJS Scene instance for advanced custom rendering.
   */
  public getScene(): Scene | null {
    return this.app?.service.getScene() || null;
  }

  /**
   * Returns the MeshEditorApp coordinator instance.
   */
  public getApp(): MeshEditorApp | null {
    return this.app;
  }

  /**
   * Returns the MeshEditorService core engine instance.
   */
  public getService(): MeshEditorService | null {
    return this.service;
  }

  /**
   * Registers a plugin with the embedded Mesh Editor instance.
   */
  public async usePlugin(plugin: MeshEditorPlugin): Promise<void> {
    if (!this.app) return;
    await this.app.use(plugin);
  }

  private emitEvent<K extends keyof MeshEditorElementEvents>(
    type: K,
    detail: MeshEditorElementEvents[K]['detail']
  ): void {
    this.dispatchEvent(
      new CustomEvent(type, {
        detail,
        bubbles: true,
        composed: true,
      })
    );
  }
}

/**
 * Registers the `<mesh-editor>` custom element in the browser.
 * Safe to call multiple times.
 */
export function registerMeshEditorElement(tagName: string = 'mesh-editor'): void {
  if (typeof window === 'undefined' || typeof customElements === 'undefined') return;

  if (!customElements.get(tagName)) {
    customElements.define(tagName, MeshEditorElement);
  }
}
