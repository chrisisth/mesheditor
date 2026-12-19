import {
  FilesInputStore,
  Mesh,
  Scene,
  SceneLoader,
  Vector3,
  VertexData,
} from '@babylonjs/core';
import { AbstractEditorTool } from './AbstractEditorTool';
import {
  ALL_ASSIGNABLE_PHOTOGRAMMETRY_TAGS,
  applyMultiViewColoringToMesh,
  autoDetectViewTagFromFilename,
  buildLocalPhotogrammetryMesh,
  computeUniformSpriteGridRects,
  computeWalkaroundFrameSchedule,
  extractSilhouetteMask,
  parseHexColorRgb,
  parseTexturePackerJson,
  PHOTOGRAMMETRY_TAG_LABELS,
  PhotogrammetryColorMode,
  PhotogrammetryMaskMode,
  PhotogrammetryMaskOptions,
  PhotogrammetryRawViewInput,
  PhotogrammetryViewTag,
  REQUIRED_PHOTOGRAMMETRY_TAGS,
  SpriteFrameRect,
} from '../../photogrammetry/PhotogrammetryEngine';
import {
  createDefaultNeural3DProviders,
  Neural3DGenerationResult,
  Neural3DGeneratorService,
} from '../../Neural3DGeneratorService';
import { Neural3DProviderConfig } from '../../types';

export interface PhotogrammetryImageItem {
  id: string;
  filename: string;
  dataUrl: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  tag: PhotogrammetryViewTag;
  /** Optional exact 360° horizontal azimuth angle in degrees (auto-populated from walkaround videos) */
  azimuthDeg?: number;
}

/**
 * Multi-View Photogrammetry & 3D Reconstruction Editor Tool.
 *
 * Accepts a batch of at least 4 object photographs tagged as Front (N), Back (S),
 * Left (W), and Right (E) (plus optional diagonal/top/bottom views).
 * - If a Multi-View Neural 3D Generator (TRELLIS 2 or Hunyuan3D) is configured in AI Agent Settings,
 *   delegates reconstruction to that external neural service.
 * - Otherwise, displays a warning banner and runs the built-in local SDF Visual Hull +
 *   Surface Nets + Multi-View Texture Baking / Vertex Color fallback directly in the browser.
 */
export class PhotogrammetryEditorTool extends AbstractEditorTool {
  public readonly name = 'photogrammetry';
  public readonly dialogId = 'dialog-photogrammetry';
  public readonly triggerButtonId = 'btnTogglePhotogrammetryTool';
  public readonly menuId = 'menuTools';
  public readonly menuLabel = 'Photogrammetry (Multi-View)';
  public readonly category = 'Creation';
  public readonly icon = 'camera';
  public readonly order = 21;
  public readonly isExclusive3DTool = false;

  public readonly description =
    'Reconstruct 3D meshes from 4+ multi-view photos (Front, Back, Left, Right). Delegates to a configured Multi-View Neural 3D Generator (TRELLIS 2 / Hunyuan3D) or falls back to local SDF silhouette reconstruction with baked UV textures or vertex colors.';

  public readonly helpText = `
    <h4><i class="app-icon" data-lucide="camera"></i> Photogrammetry (Multi-View 3D Reconstruction)</h4>
    <p>Build a 3D mesh from a set of multi-view photographs of an object.</p>
    <ul>
      <li><strong>Step 1 — Upload Photos, 360° Video, or Spritesheet:</strong> Drop or browse at least <strong>4 images</strong>, upload a <strong>360° walkaround video</strong> (MP4, WebM, MOV), or slice a <strong>game spritesheet</strong> using a uniform cell grid (<em>Cell W × Cell H</em>) or a <strong>TexturePacker JSON (Hash)</strong> atlas definition.</li>
      <li><strong>Step 2 — Tag Views:</strong> Assign <strong>Front (N)</strong>, <strong>Back (S)</strong>, <strong>Left (W)</strong>, and <strong>Right (E)</strong> in the thumbnail list. Filenames like <code>front.png</code> or <code>left.jpg</code> are auto-tagged. You can also tag optional diagonal or top/bottom views for smoother geometry.</li>
      <li><strong>Step 3 — Surface Coloring:</strong> Choose between <strong>Baked UV Texture</strong> (clean 6-tile atlas with projected photo textures), <strong>Vertex Colors</strong> (faster, ideal before sculpting or retopology), or <strong>None</strong> (untextured clay).</li>
      <li><strong>External Neural 3D vs. Local Fallback:</strong> If <strong>TRELLIS 2</strong> or <strong>Hunyuan3D</strong> is enabled in <em>AI Agent Settings</em>, reconstruction is automatically delegated to that Neural 3D Generator. Otherwise, the tool runs locally using an SDF Visual Hull + Surface Nets fallback.</li>
    </ul>
  `.trim();

  private items: PhotogrammetryImageItem[] = [];
  private isRunning = false;
  private showMaskPreview = false;
  private isPickingColor = false;
  private keyColors: Array<[number, number, number]> = [];
  private spriteAtlasFrames: SpriteFrameRect[] | null = null;
  private spriteAtlasFilename = '';
  private lastReconstructedMeshName: string | null = null;
  private busyTimerHandle: ReturnType<typeof setInterval> | null = null;
  private busyStartTimeMs = 0;
  private boundDialogEl: HTMLElement | null = null;

  public onOpen(app: any): void {
    this.ensureBound(app);
    this.onUpdateUI(app);
  }

  public onMaximize(app: any): void {
    this.ensureBound(app);
    this.onUpdateUI(app);
  }

  public onUpdateUI(app: any): void {
    this.ensureBound(app);
    this.updateNeuralProviderBanner(app);
    this.updateMaskModeVisibility(app);
    this.updateSpriteModeVisibility(app);
    this.renderKeyColorSwatches(app);
    this.renderThumbnailList(app);
    this.updateChecklistAndButton(app);
    this.updateTextureSizeVisibility(app);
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

  private getConfiguredNeuralMultiViewProvider(app: any): Neural3DProviderConfig | null {
    const providers =
      app?.service?.aiAgent?.getNeural3DProviders?.() ||
      app?.service?.aiAgent?.config?.neural3DProviders ||
      createDefaultNeural3DProviders();
    return Neural3DGeneratorService.getMultiViewProvider(providers);
  }

  private ensureBound(app: any): void {
    const dialog = this.getEl(app, this.dialogId);
    if (!dialog || this.boundDialogEl === dialog) return;
    this.boundDialogEl = dialog;

    const dropzone = this.getEl(app, 'photogrammetryDropzone');
    const fileInput = this.getEl<HTMLInputElement>(app, 'photogrammetryFileInput');
    const videoBtn = this.getEl(app, 'btnPhotogrammetryUploadVideo');
    const videoInput = this.getEl<HTMLInputElement>(app, 'photogrammetryVideoInput');
    const spriteModeSelect = this.getEl<HTMLSelectElement>(app, 'photogrammetrySpriteMode');
    const spriteJsonBtn = this.getEl(app, 'btnPhotogrammetrySpriteJson');
    const spriteJsonInput = this.getEl<HTMLInputElement>(app, 'photogrammetrySpriteJsonInput');
    const spriteUploadBtn = this.getEl(app, 'btnPhotogrammetryUploadSprite');
    const spriteImageInput = this.getEl<HTMLInputElement>(app, 'photogrammetrySpriteImageInput');
    const clearBtn = this.getEl(app, 'btnPhotogrammetryClear');
    const runBtn = this.getEl(app, 'btnReconstructPhotogrammetry');
    const aiRefineBtn = this.getEl(app, 'btnRefinePhotogrammetryAI');
    const settingsBtn = this.getEl(app, 'btnPhotogrammetryOpenSettings');
    const colorModeSelect = this.getEl<HTMLSelectElement>(app, 'photogrammetryColorMode');
    const toleranceSlider = this.getEl<HTMLInputElement>(app, 'photogrammetryTolerance');
    const toleranceVal = this.getEl(app, 'photogrammetryToleranceVal');
    const roundingSlider = this.getEl<HTMLInputElement>(app, 'photogrammetryRounding');
    const roundingVal = this.getEl(app, 'photogrammetryRoundingVal');
    const showMaskCheckbox = this.getEl<HTMLInputElement>(app, 'photogrammetryShowMask');
    const maskModeSelect = this.getEl<HTMLSelectElement>(app, 'photogrammetryMaskMode');
    const addKeyColorBtn = this.getEl(app, 'btnPhotogrammetryAddKeyColor');
    const pickColorBtn = this.getEl(app, 'btnPhotogrammetryPickColor');
    const edgeConnectedCheckbox = this.getEl<HTMLInputElement>(app, 'photogrammetryEdgeConnected');
    const invertMaskCheckbox = this.getEl<HTMLInputElement>(app, 'photogrammetryInvertMask');

    dropzone?.addEventListener('click', () => fileInput?.click());
    dropzone?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput?.click();
      }
    });
    dropzone?.addEventListener('dragover', (e: DragEvent) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone?.addEventListener('dragleave', () => {
      dropzone.classList.remove('drag-over');
    });
    dropzone?.addEventListener('drop', (e: DragEvent) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer?.files?.length) {
        const droppedFiles = e.dataTransfer.files;
        if (droppedFiles.length === 1 && droppedFiles[0].type.startsWith('video/')) {
          void this.handleVideoUploaded(app, droppedFiles[0]);
        } else {
          void this.handleFilesAdded(app, droppedFiles);
        }
      }
    });

    fileInput?.addEventListener('change', () => {
      if (fileInput.files?.length) {
        void this.handleFilesAdded(app, fileInput.files);
      }
      fileInput.value = '';
    });

    videoBtn?.addEventListener('click', () => videoInput?.click());
    videoInput?.addEventListener('change', () => {
      const file = videoInput.files?.[0];
      if (file) {
        void this.handleVideoUploaded(app, file);
      }
      videoInput.value = '';
    });

    spriteModeSelect?.addEventListener('change', () => {
      this.updateSpriteModeVisibility(app);
    });

    spriteJsonBtn?.addEventListener('click', () => spriteJsonInput?.click());
    spriteJsonInput?.addEventListener('change', () => {
      const file = spriteJsonInput.files?.[0];
      if (file) {
        void this.handleSpriteAtlasJsonUploaded(app, file);
      }
      spriteJsonInput.value = '';
    });

    spriteUploadBtn?.addEventListener('click', () => spriteImageInput?.click());
    spriteImageInput?.addEventListener('change', () => {
      const file = spriteImageInput.files?.[0];
      if (file) {
        void this.handleSpritesheetUploaded(app, file);
      }
      spriteImageInput.value = '';
    });

    clearBtn?.addEventListener('click', () => {
      this.items = [];
      this.renderThumbnailList(app);
      this.updateChecklistAndButton(app);
      this.setStatus(app, 'Cleared image list. Upload at least 4 tagged views.');
    });

    settingsBtn?.addEventListener('click', (e: MouseEvent) => {
      e.stopPropagation();
      if (typeof app?.openSettingsModal === 'function') {
        app.openSettingsModal('ai');
        return;
      }
      if (typeof app?.toggleDialog === 'function') {
        app.toggleDialog('dialog-ai-agent', true);
      }
    });

    colorModeSelect?.addEventListener('change', () => {
      this.updateTextureSizeVisibility(app);
    });

    toleranceSlider?.addEventListener('input', () => {
      if (toleranceVal) toleranceVal.textContent = toleranceSlider.value;
      if (this.showMaskPreview) {
        this.renderThumbnailList(app);
      }
    });

    roundingSlider?.addEventListener('input', () => {
      if (roundingVal) roundingVal.textContent = `${roundingSlider.value}%`;
    });

    showMaskCheckbox?.addEventListener('change', () => {
      this.showMaskPreview = !!showMaskCheckbox.checked;
      this.renderThumbnailList(app);
    });

    maskModeSelect?.addEventListener('change', () => {
      this.updateMaskModeVisibility(app);
      if (this.showMaskPreview) {
        this.renderThumbnailList(app);
      }
    });

    addKeyColorBtn?.addEventListener('click', () => {
      const hex =
        this.getEl<HTMLInputElement>(app, 'photogrammetryKeyColorInput')?.value || '#e8e4dc';
      const rgb = parseHexColorRgb(hex);
      if (rgb) {
        this.addKeyColor(app, rgb);
      }
    });

    pickColorBtn?.addEventListener('click', () => {
      this.isPickingColor = !this.isPickingColor;
      pickColorBtn.classList.toggle('is-active', this.isPickingColor);
      if (this.isPickingColor) {
        this.setStatus(app, 'Eyedropper active: click on any thumbnail to pick a background color.');
      } else {
        this.updateChecklistAndButton(app);
      }
      this.renderThumbnailList(app);
    });

    edgeConnectedCheckbox?.addEventListener('change', () => {
      if (this.showMaskPreview) this.renderThumbnailList(app);
    });

    invertMaskCheckbox?.addEventListener('change', () => {
      if (this.showMaskPreview) this.renderThumbnailList(app);
    });

    runBtn?.addEventListener('click', () => {
      void this.runReconstruction(app);
    });

    aiRefineBtn?.addEventListener('click', () => {
      void this.runAIAgentRefinement(app);
    });
  }

  private isLlmConfigured(app: any): boolean {
    const cfg = app?.service?.aiAgent?.getConfig?.() || app?.service?.aiAgent?.config;
    if (!cfg) return false;
    if (typeof cfg.apiKey === 'string' && cfg.apiKey.trim().length > 0) return true;
    if (cfg.provider === 'local_cli') return true;
    if (
      typeof cfg.endpointUrl === 'string' &&
      /localhost|127\.0\.0\.1|ollama|lmstudio|vllm/i.test(cfg.endpointUrl)
    ) {
      return true;
    }
    return false;
  }

  private async runAIAgentRefinement(app: any): Promise<void> {
    if (this.isRunning) return;
    const missing = this.getMissingRequiredTags();
    if (missing.length > 0) {
      this.updateChecklistAndButton(app);
      return;
    }
    if (!this.isLlmConfigured(app) || !app?.aiAgentUI?.runAIAgentPrompt) {
      const msg = 'Please configure an LLM in AI Agent Settings to use AI refinement.';
      this.setStatus(app, msg);
      app?.service?.events?.onToast?.(msg, 'warning');
      return;
    }

    const orderedTags: PhotogrammetryViewTag[] = ['front', 'back', 'left', 'right'];
    const cardinalItems = orderedTags
      .map((tag) => this.items.find((it) => it.tag === tag))
      .filter((it): it is PhotogrammetryImageItem => !!it);

    const scene: Scene | undefined = app?.service?.getScene?.() || app?.service?.scene;
    const existingMesh =
      this.lastReconstructedMeshName && scene
        ? scene.getMeshByName(this.lastReconstructedMeshName)
        : null;

    const targetHeight = Math.max(
      0.1,
      Number(this.getEl<HTMLInputElement>(app, 'photogrammetryTargetHeight')?.value || 1.5)
    );
    const meshName =
      this.getEl<HTMLInputElement>(app, 'photogrammetryMeshName')?.value.trim() ||
      'PhotogrammetryMesh';

    const prompt = existingMesh
      ? `The 4 attached reference images are orthographic views of the same 3D subject: Reference 1 = Front (N), Reference 2 = Back (S), Reference 3 = Left (W), Reference 4 = Right (E). A rough silhouette mesh "${existingMesh.name}" (height ~${targetHeight}m) already exists in the scene. Please refine its 3D proportions and organic forms (round out any remaining boxy 45° corners on the head/body, sharpen distinct features like ears/limbs/accessories, and preserve the color palette from all 4 views).`
      : `The 4 attached reference images are orthographic views of the same 3D subject: Reference 1 = Front (N), Reference 2 = Back (S), Reference 3 = Left (W), Reference 4 = Right (E). Build a clean, rounded, well-proportioned 3D model named "${meshName}" (target height ${targetHeight}m, grounded at Y = 0) matching all 4 views using organic SDF/procedural modeling and matching PBR colors/materials.`;

    app.aiAgentUI.aiPendingImages = cardinalItems.map((it) => it.dataUrl);
    app.aiAgentUI.renderAIAttachments?.();
    if (typeof app.toggleDialog === 'function') {
      app.toggleDialog('dialog-ai-agent', true);
    }
    this.setStatus(app, 'Handed off 4 tagged views to AI Agent (LLM) for refinement...');
    await app.aiAgentUI.runAIAgentPrompt(prompt);
  }

  private getCurrentMaskOptions(app: any): PhotogrammetryMaskOptions {
    const mode = (this.getEl<HTMLSelectElement>(app, 'photogrammetryMaskMode')?.value ||
      'auto_border') as PhotogrammetryMaskMode;
    const tolerance = Number(
      this.getEl<HTMLInputElement>(app, 'photogrammetryTolerance')?.value || 38
    );
    const organicRounding =
      Number(this.getEl<HTMLInputElement>(app, 'photogrammetryRounding')?.value ?? 65) / 100;
    const edgeConnected =
      this.getEl<HTMLInputElement>(app, 'photogrammetryEdgeConnected')?.checked ?? true;
    const invertMask =
      this.getEl<HTMLInputElement>(app, 'photogrammetryInvertMask')?.checked ?? false;
    return {
      mode,
      tolerance,
      keyColors: this.keyColors,
      edgeConnected,
      invertMask,
    };
  }

  private updateMaskModeVisibility(_app: any): void {
    // Keep Color Key controls visible at all times so users can immediately add colors or use Pick
  }

  private updateSpriteModeVisibility(app: any): void {
    const mode =
      this.getEl<HTMLSelectElement>(app, 'photogrammetrySpriteMode')?.value || 'grid';
    const gridRow = this.getEl(app, 'photogrammetrySpriteGridRow');
    const jsonRow = this.getEl(app, 'photogrammetrySpriteJsonRow');
    if (gridRow) gridRow.style.display = mode === 'grid' ? 'flex' : 'none';
    if (jsonRow) jsonRow.style.display = mode === 'texturepacker' ? 'flex' : 'none';
  }

  private async handleSpriteAtlasJsonUploaded(app: any, file: File): Promise<void> {
    try {
      const text = await file.text();
      const frames = parseTexturePackerJson(text);
      this.spriteAtlasFrames = frames;
      this.spriteAtlasFilename = file.name;
      const nameEl = this.getEl(app, 'photogrammetrySpriteJsonName');
      if (nameEl) {
        nameEl.textContent = `${file.name} (${frames.length} frames)`;
        nameEl.title = `${file.name} (${frames.length} frames)`;
      }
      this.setStatus(
        app,
        `Loaded TexturePacker atlas "${file.name}" (${frames.length} frames). Now upload the matching spritesheet image.`
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.spriteAtlasFrames = null;
      this.setStatus(app, `Atlas JSON error: ${msg}`);
      app?.service?.events?.onToast?.(`Atlas JSON error: ${msg}`, 'error');
    }
  }

  private async handleSpritesheetUploaded(app: any, file: File): Promise<void> {
    if (this.isRunning) return;
    const mode =
      this.getEl<HTMLSelectElement>(app, 'photogrammetrySpriteMode')?.value || 'grid';
    const auto360 =
      this.getEl<HTMLInputElement>(app, 'photogrammetrySpriteAuto360')?.checked ?? false;

    if (mode === 'texturepacker' && (!this.spriteAtlasFrames || this.spriteAtlasFrames.length === 0)) {
      const msg = 'Please upload a TexturePacker JSON (Hash) atlas file first.';
      this.setStatus(app, msg);
      app?.service?.events?.onToast?.(msg, 'error');
      return;
    }

    this.setBusyState(app, true, `Slicing spritesheet "${file.name}"...`);

    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`Could not decode spritesheet "${file.name}".`));
        el.src = objectUrl;
      });

      let rects: SpriteFrameRect[];
      if (mode === 'texturepacker') {
        rects = this.spriteAtlasFrames!;
      } else {
        const cellW = Number(
          this.getEl<HTMLInputElement>(app, 'photogrammetrySpriteCellW')?.value || 64
        );
        const cellH = Number(
          this.getEl<HTMLInputElement>(app, 'photogrammetrySpriteCellH')?.value || 64
        );
        rects = computeUniformSpriteGridRects(img.width, img.height, cellW, cellH);
      }

      const sliced: PhotogrammetryImageItem[] = [];
      const usedTags = new Set<PhotogrammetryViewTag>();

      for (let i = 0; i < rects.length; i++) {
        const r = rects[i];
        const outW = r.trimmed && r.sourceSize ? r.sourceSize.w : r.w;
        const outH = r.trimmed && r.sourceSize ? r.sourceSize.h : r.h;
        const maxDim = 512;
        const scale = Math.min(1, maxDim / Math.max(outW, outH));
        const finalW = Math.max(4, Math.round(outW * scale));
        const finalH = Math.max(4, Math.round(outH * scale));

        // First render at native sprite size (handling rotation & trim accurately)
        const nativeCanvas = document.createElement('canvas');
        nativeCanvas.width = outW;
        nativeCanvas.height = outH;
        const nCtx = nativeCanvas.getContext('2d');
        if (!nCtx) continue;

        const destX = r.trimmed && r.spriteSourceSize ? r.spriteSourceSize.x : 0;
        const destY = r.trimmed && r.spriteSourceSize ? r.spriteSourceSize.y : 0;

        if (r.rotated) {
          // TexturePacker rotates packed frames 90° CW; stored rect has width=r.h, height=r.w
          nCtx.save();
          nCtx.translate(destX, destY + r.h);
          nCtx.rotate(-Math.PI / 2);
          nCtx.drawImage(img, r.x, r.y, r.h, r.w, 0, 0, r.h, r.w);
          nCtx.restore();
        } else {
          nCtx.drawImage(img, r.x, r.y, r.w, r.h, destX, destY, r.w, r.h);
        }

        // Downscale if needed
        let targetCanvas = nativeCanvas;
        if (finalW !== outW || finalH !== outH) {
          const scaledCanvas = document.createElement('canvas');
          scaledCanvas.width = finalW;
          scaledCanvas.height = finalH;
          const sCtx = scaledCanvas.getContext('2d');
          if (sCtx) {
            sCtx.drawImage(nativeCanvas, 0, 0, finalW, finalH);
            targetCanvas = scaledCanvas;
          }
        }

        const tCtx = targetCanvas.getContext('2d');
        if (!tCtx) continue;
        const imageData = tCtx.getImageData(0, 0, targetCanvas.width, targetCanvas.height);

        // Skip completely empty transparent cells in grid mode
        if (mode === 'grid') {
          let hasVisiblePixel = false;
          for (let p = 3; p < imageData.data.length; p += 4) {
            if (imageData.data[p] >= 8) {
              hasVisiblePixel = true;
              break;
            }
          }
          if (!hasVisiblePixel) continue;
        }

        let tag = autoDetectViewTagFromFilename(r.name);
        if (tag !== 'unassigned') {
          if (usedTags.has(tag)) {
            tag = 'unassigned';
          } else {
            usedTags.add(tag);
          }
        }

        sliced.push({
          id: `pg_spr_${Date.now()}_${i}`,
          filename: r.name,
          dataUrl: targetCanvas.toDataURL('image/png'),
          width: targetCanvas.width,
          height: targetCanvas.height,
          rgba: new Uint8ClampedArray(imageData.data),
          tag,
        });
      }

      if (sliced.length === 0) {
        throw new Error('No non-empty sprite frames were extracted from the spritesheet.');
      }

      // Optionally distribute 360° angles across all sliced frames
      if (auto360 && sliced.length >= 4) {
        const schedule = computeWalkaroundFrameSchedule(sliced.length, 'cw');
        for (let i = 0; i < sliced.length; i++) {
          sliced[i].azimuthDeg = schedule[i].azimuthDeg;
          sliced[i].tag = schedule[i].tag;
        }
      }

      this.items = sliced;
      this.renderThumbnailList(app);
      const sourceLabel =
        mode === 'texturepacker'
          ? `TexturePacker atlas (${this.spriteAtlasFilename})`
          : 'grid';
      this.setStatus(
        app,
        `Sliced ${sliced.length} sprite(s) from "${file.name}" via ${sourceLabel}. Select & tag your views!`
      );
      app?.service?.events?.onToast?.(
        `Sliced ${sliced.length} sprites from "${file.name}".`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.setStatus(app, `Spritesheet slicing failed: ${msg}`);
      app?.service?.events?.onToast?.(`Spritesheet slicing failed: ${msg}`, 'error');
    } finally {
      URL.revokeObjectURL(objectUrl);
      this.setBusyState(app, false);
    }
  }

  private rgbToHex(rgb: [number, number, number]): string {
    return (
      '#' +
      rgb
        .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
        .join('')
    );
  }

  private addKeyColor(app: any, rgb: [number, number, number]): void {
    // Avoid near-duplicate colors (within distance 8)
    const exists = this.keyColors.some(
      (c) => Math.hypot(c[0] - rgb[0], c[1] - rgb[1], c[2] - rgb[2]) < 8
    );
    if (!exists) {
      this.keyColors.push(rgb);
    }

    // Automatically switch to Color Key mode and enable mask preview for instant feedback
    const modeSelect = this.getEl<HTMLSelectElement>(app, 'photogrammetryMaskMode');
    if (modeSelect && modeSelect.value !== 'color_key') {
      modeSelect.value = 'color_key';
      this.updateMaskModeVisibility(app);
    }
    const maskToggle = this.getEl<HTMLInputElement>(app, 'photogrammetryShowMask');
    if (maskToggle && !maskToggle.checked) {
      maskToggle.checked = true;
      this.showMaskPreview = true;
    }

    this.renderKeyColorSwatches(app);
    this.renderThumbnailList(app);
  }

  private removeKeyColor(app: any, index: number): void {
    this.keyColors.splice(index, 1);
    this.renderKeyColorSwatches(app);
    if (this.showMaskPreview) {
      this.renderThumbnailList(app);
    }
  }

  private renderKeyColorSwatches(app: any): void {
    const listEl = this.getEl(app, 'photogrammetryKeyColorsList');
    if (!listEl) return;

    if (this.keyColors.length === 0) {
      listEl.innerHTML =
        '<span class="tool-sublabel">Add 1 or more background colors (e.g. paper + table) or click Pick &amp; tap a thumbnail.</span>';
      return;
    }

    listEl.innerHTML = '';
    this.keyColors.forEach((rgb, idx) => {
      const hex = this.rgbToHex(rgb);
      const chip = document.createElement('span');
      chip.className = 'photogrammetry-swatch-chip';

      const dot = document.createElement('span');
      dot.className = 'photogrammetry-swatch-dot';
      dot.style.backgroundColor = hex;

      const label = document.createElement('span');
      label.textContent = hex.toUpperCase();

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'photogrammetry-swatch-remove';
      removeBtn.title = `Remove ${hex}`;
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => this.removeKeyColor(app, idx));

      chip.appendChild(dot);
      chip.appendChild(label);
      chip.appendChild(removeBtn);
      listEl.appendChild(chip);
    });
  }

  private sampleItemColorAtClick(
    item: PhotogrammetryImageItem,
    imgEl: HTMLImageElement,
    event: MouseEvent
  ): [number, number, number] {
    const rect = imgEl.getBoundingClientRect();
    const u = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const v = Math.max(0, Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)));
    const cx = Math.min(item.width - 1, Math.max(0, Math.round(u * (item.width - 1))));
    const cy = Math.min(item.height - 1, Math.max(0, Math.round(v * (item.height - 1))));

    // Average 3x3 neighborhood to reduce JPEG compression noise
    let sr = 0,
      sg = 0,
      sb = 0,
      cnt = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= item.height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= item.width) continue;
        const p = (y * item.width + x) * 4;
        sr += item.rgba[p];
        sg += item.rgba[p + 1];
        sb += item.rgba[p + 2];
        cnt++;
      }
    }
    return cnt > 0 ? [Math.round(sr / cnt), Math.round(sg / cnt), Math.round(sb / cnt)] : [255, 255, 255];
  }

  private updateTextureSizeVisibility(app: any): void {
    const colorMode = (this.getEl<HTMLSelectElement>(app, 'photogrammetryColorMode')?.value ||
      'baked_texture') as PhotogrammetryColorMode;
    const row = this.getEl(app, 'photogrammetryTexSizeRow');
    if (row) {
      row.style.display = colorMode === 'baked_texture' ? 'flex' : 'none';
    }
  }

  private updateNeuralProviderBanner(app: any): void {
    const banner = this.getEl(app, 'photogrammetryModeBanner');
    const textEl = this.getEl(app, 'photogrammetryModeBannerText');
    const localSettings = this.getEl(app, 'photogrammetryLocalSettings');
    if (!banner || !textEl) return;

    const provider = this.getConfiguredNeuralMultiViewProvider(app);
    if (provider) {
      banner.classList.remove('photogrammetry-banner-warn');
      banner.classList.add('photogrammetry-banner-ok');
      textEl.textContent = `External Neural 3D Generator active: ${provider.name} (${provider.protocol}). Multi-view generation will delegate to this service.`;
      if (localSettings) localSettings.style.display = 'none';
    } else {
      banner.classList.remove('photogrammetry-banner-ok');
      banner.classList.add('photogrammetry-banner-warn');
      textEl.textContent =
        'No external Neural 3D Generator configured. Using local SDF Silhouette Reconstruction fallback. Configure TRELLIS 2 or Hunyuan3D in Settings for high-detail AI reconstruction.';
      if (localSettings) localSettings.style.display = 'block';
    }
  }

  private async handleVideoUploaded(app: any, file: File): Promise<void> {
    if (this.isRunning) return;
    const frameCount = Math.max(
      4,
      Math.min(
        48,
        Math.round(
          Number(this.getEl<HTMLInputElement>(app, 'photogrammetryVideoFrames')?.value || 12)
        )
      )
    );
    const direction = (this.getEl<HTMLSelectElement>(app, 'photogrammetryVideoDir')?.value ||
      'cw') as 'cw' | 'ccw';

    this.setBusyState(app, true, `Loading video "${file.name}"...`);

    const objectUrl = URL.createObjectURL(file);
    try {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = objectUrl;

      await new Promise<void>((resolve, reject) => {
        const onLoaded = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error(`Could not decode video "${file.name}". Try MP4 (H.264) or WebM.`));
        };
        const cleanup = () => {
          video.removeEventListener('loadedmetadata', onLoaded);
          video.removeEventListener('error', onError);
        };
        video.addEventListener('loadedmetadata', onLoaded);
        video.addEventListener('error', onError);
      });

      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0.05) {
        throw new Error('Video duration could not be determined or is too short.');
      }

      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth || 512, video.videoHeight || 512));
      const w = Math.max(16, Math.round((video.videoWidth || 512) * scale));
      const h = Math.max(16, Math.round((video.videoHeight || 512) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('2D canvas context unavailable.');

      const schedule = computeWalkaroundFrameSchedule(frameCount, direction);
      const extracted: PhotogrammetryImageItem[] = [];

      const seekTo = (timeSec: number) =>
        new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            video.removeEventListener('seeked', finish);
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(finish, 1500);
          video.addEventListener('seeked', finish);
          video.currentTime = Math.min(Math.max(0, timeSec), Math.max(0, duration - 0.02));
        });

      for (let i = 0; i < schedule.length; i++) {
        const step = schedule[i];
        const targetTime = step.timeFraction * duration;
        this.setStatus(
          app,
          `Extracting frame ${i + 1} / ${schedule.length} (${Math.round(step.azimuthDeg)}°)...`
        );
        await seekTo(targetTime);
        ctx.drawImage(video, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const thumbUrl = canvas.toDataURL('image/jpeg', 0.85);

        extracted.push({
          id: `pg_vid_${Date.now()}_${i}`,
          filename: `frame_${String(i + 1).padStart(2, '0')}.jpg`,
          dataUrl: thumbUrl,
          width: w,
          height: h,
          rgba: new Uint8ClampedArray(imageData.data),
          tag: step.tag,
          azimuthDeg: step.azimuthDeg,
        });
      }

      this.items = extracted;
      this.renderThumbnailList(app);
      this.setStatus(
        app,
        `Extracted ${extracted.length} frames from "${file.name}" across 360°. Ready to reconstruct!`
      );
      app?.service?.events?.onToast?.(
        `Extracted ${extracted.length} frames from 360° video.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.setStatus(app, `Video extraction failed: ${msg}`);
      app?.service?.events?.onToast?.(`Video extraction failed: ${msg}`, 'error');
    } finally {
      URL.revokeObjectURL(objectUrl);
      this.setBusyState(app, false);
    }
  }

  private async handleFilesAdded(app: any, files: FileList): Promise<void> {
    const loaded: PhotogrammetryImageItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (!file.type.startsWith('image/')) continue;
      try {
        const item = await this.decodeImageFile(file);
        // Auto-detect tag if not already assigned to another image
        const detected = autoDetectViewTagFromFilename(file.name);
        if (detected !== 'unassigned') {
          const alreadyUsed =
            this.items.some((it) => it.tag === detected) ||
            loaded.some((it) => it.tag === detected);
          item.tag = alreadyUsed ? 'unassigned' : detected;
        }
        loaded.push(item);
      } catch (err) {
        console.warn('[PhotogrammetryEditorTool] Failed to load image:', file.name, err);
      }
    }

    if (loaded.length > 0) {
      this.items.push(...loaded);
      this.renderThumbnailList(app);
      this.updateChecklistAndButton(app);
      this.setStatus(
        app,
        `Loaded ${loaded.length} image(s) (${this.items.length} total). Assign Front, Back, Left, and Right tags.`
      );
    }
  }

  private decodeImageFile(file: File): Promise<PhotogrammetryImageItem> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const img = new Image();
        img.onerror = () => reject(new Error(`Could not decode ${file.name}`));
        img.onload = () => {
          // Downscale very large photos to max 512px for fast client-side masking & SDF
          const maxDim = 512;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(16, Math.round(img.width * scale));
          const h = Math.max(16, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('2D canvas context unavailable'));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          resolve({
            id: `pg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            filename: file.name,
            dataUrl,
            width: w,
            height: h,
            rgba: imageData.data,
            tag: 'unassigned',
          });
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  private assignTag(app: any, itemId: string, newTag: PhotogrammetryViewTag): void {
    if (newTag !== 'unassigned') {
      // Ensure each directional tag is unique across the batch
      for (const item of this.items) {
        if (item.id !== itemId && item.tag === newTag) {
          item.tag = 'unassigned';
        }
      }
    }
    const target = this.items.find((it) => it.id === itemId);
    if (target) {
      target.tag = newTag;
    }
    this.renderThumbnailList(app);
    this.updateChecklistAndButton(app);
  }

  private removeItem(app: any, itemId: string): void {
    this.items = this.items.filter((it) => it.id !== itemId);
    this.renderThumbnailList(app);
    this.updateChecklistAndButton(app);
  }

  private getMissingRequiredTags(): PhotogrammetryViewTag[] {
    return REQUIRED_PHOTOGRAMMETRY_TAGS.filter(
      (req) => !this.items.some((item) => item.tag === req)
    );
  }

  private updateChecklistAndButton(app: any): void {
    const checklist = this.getEl(app, 'photogrammetryChecklist');
    if (checklist) {
      const pills = checklist.querySelectorAll<HTMLElement>('[data-req-tag]');
      pills.forEach((pill) => {
        const tag = pill.dataset.reqTag as PhotogrammetryViewTag;
        const present = this.items.some((it) => it.tag === tag);
        pill.classList.toggle('assigned', present);
      });
    }

    const missing = this.getMissingRequiredTags();
    const runBtn = this.getEl<HTMLButtonElement>(app, 'btnReconstructPhotogrammetry');
    if (runBtn) {
      runBtn.disabled = this.isRunning || missing.length > 0;
    }

    const aiRefineBtn = this.getEl<HTMLButtonElement>(app, 'btnRefinePhotogrammetryAI');
    if (aiRefineBtn) {
      const llmReady = this.isLlmConfigured(app);
      aiRefineBtn.disabled = this.isRunning || missing.length > 0 || !llmReady;
      aiRefineBtn.title = llmReady
        ? 'Send the 4 tagged views (and current mesh) to the configured AI Agent LLM to refine organic proportions and details'
        : 'Configure an LLM in AI Agent Settings to enable AI Agent refinement';
    }

    if (!this.isRunning) {
      if (missing.length === 0) {
        const activeCount = this.items.filter(
          (it) =>
            it.tag !== 'unassigned' ||
            (typeof it.azimuthDeg === 'number' && Number.isFinite(it.azimuthDeg))
        ).length;
        this.setStatus(
          app,
          `Ready to reconstruct from ${activeCount} view(s).`
        );
      } else {
        const missingLabels = missing.map((t) => PHOTOGRAMMETRY_TAG_LABELS[t]).join(', ');
        this.setStatus(app, `Missing required tags: ${missingLabels}.`);
      }
    }
  }

  private buildMaskOverlayDataUrl(
    item: PhotogrammetryImageItem,
    maskOptions: PhotogrammetryMaskOptions
  ): string {
    const canvas = document.createElement('canvas');
    canvas.width = item.width;
    canvas.height = item.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return item.dataUrl;

    const mask = extractSilhouetteMask(item.rgba, item.width, item.height, maskOptions);
    const out = ctx.createImageData(item.width, item.height);
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      if (mask[i]) {
        out.data[p] = item.rgba[p];
        out.data[p + 1] = item.rgba[p + 1];
        out.data[p + 2] = item.rgba[p + 2];
        out.data[p + 3] = 255;
      } else {
        // Tint background red-dark so foreground silhouette is clearly visible
        out.data[p] = Math.round(item.rgba[p] * 0.25 + 110);
        out.data[p + 1] = Math.round(item.rgba[p + 1] * 0.2);
        out.data[p + 2] = Math.round(item.rgba[p + 2] * 0.2);
        out.data[p + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    return canvas.toDataURL('image/png');
  }

  private renderThumbnailList(app: any): void {
    const listEl = this.getEl(app, 'photogrammetryThumbList');
    if (!listEl) return;

    if (this.items.length === 0) {
      listEl.innerHTML = `
        <div class="photogrammetry-empty-state">
          Upload at least 4 images and assign <strong>Front (N)</strong>, <strong>Back (S)</strong>, <strong>Left (W)</strong>, and <strong>Right (E)</strong> to begin.
        </div>
      `;
      return;
    }

    const maskOptions = this.getCurrentMaskOptions(app);

    listEl.innerHTML = '';
    for (const item of this.items) {
      const hasAngle = typeof item.azimuthDeg === 'number' && Number.isFinite(item.azimuthDeg);
      const row = document.createElement('div');
      row.className = `photogrammetry-thumb-row${item.tag !== 'unassigned' || hasAngle ? ' is-tagged' : ''}`;

      const img = document.createElement('img');
      img.className = `photogrammetry-thumb-img${this.isPickingColor ? ' is-picking' : ''}`;
      img.alt = item.filename;
      img.title = this.isPickingColor
        ? 'Click to sample background color from this image'
        : item.filename;
      img.src = this.showMaskPreview
        ? this.buildMaskOverlayDataUrl(item, maskOptions)
        : item.dataUrl;
      if (this.isPickingColor) {
        img.addEventListener('click', (e: MouseEvent) => {
          const sampled = this.sampleItemColorAtClick(item, img, e);
          const colorInput = this.getEl<HTMLInputElement>(app, 'photogrammetryKeyColorInput');
          if (colorInput) colorInput.value = this.rgbToHex(sampled);
          this.addKeyColor(app, sampled);
          this.setStatus(
            app,
            `Added background color ${this.rgbToHex(sampled).toUpperCase()}. Click again to add more colors or toggle Pick off.`
          );
        });
      }

      const meta = document.createElement('div');
      meta.className = 'photogrammetry-thumb-meta';

      const nameEl = document.createElement('div');
      nameEl.className = 'photogrammetry-thumb-name';
      nameEl.textContent = item.filename;
      nameEl.title = item.filename;
      if (hasAngle) {
        const angleBadge = document.createElement('span');
        angleBadge.className = 'photogrammetry-angle-badge';
        angleBadge.textContent = `${Math.round(item.azimuthDeg!)}°`;
        nameEl.appendChild(angleBadge);
      }

      const select = document.createElement('select');
      select.className = 'tool-select photogrammetry-tag-select';
      const unassignedOpt = document.createElement('option');
      unassignedOpt.value = 'unassigned';
      unassignedOpt.textContent = '-- Select View Tag --';
      select.appendChild(unassignedOpt);

      for (const tag of ALL_ASSIGNABLE_PHOTOGRAMMETRY_TAGS) {
        const opt = document.createElement('option');
        opt.value = tag;
        opt.textContent = PHOTOGRAMMETRY_TAG_LABELS[tag];
        if (item.tag === tag) opt.selected = true;
        select.appendChild(opt);
      }
      select.value = item.tag;
      select.addEventListener('change', () => {
        this.assignTag(app, item.id, select.value as PhotogrammetryViewTag);
      });

      meta.appendChild(nameEl);
      meta.appendChild(select);

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'tool-action-btn photogrammetry-remove-btn';
      removeBtn.title = 'Remove image';
      removeBtn.textContent = '×';
      removeBtn.addEventListener('click', () => this.removeItem(app, item.id));

      row.appendChild(img);
      row.appendChild(meta);
      row.appendChild(removeBtn);
      listEl.appendChild(row);
    }
  }

  private setStatus(app: any, message: string): void {
    const badge = this.getEl(app, 'photogrammetryStatusBadge');
    if (badge) badge.textContent = message;
    if (this.isRunning) {
      const busyLabel = this.getEl(app, 'photogrammetryBusyLabel');
      if (busyLabel) busyLabel.textContent = message;
    }
  }

  private setBusyState(app: any, busy: boolean, label?: string): void {
    this.isRunning = busy;
    const busyBar = this.getEl(app, 'photogrammetryBusyBar');
    const busyLabel = this.getEl(app, 'photogrammetryBusyLabel');
    const busyTimer = this.getEl(app, 'photogrammetryBusyTimer');
    const runLabel = this.getEl(app, 'btnReconstructPhotogrammetryLabel');

    if (this.busyTimerHandle !== null) {
      clearInterval(this.busyTimerHandle);
      this.busyTimerHandle = null;
    }

    if (busy) {
      this.busyStartTimeMs = Date.now();
      if (busyBar) busyBar.style.display = 'flex';
      if (busyLabel) busyLabel.textContent = label || 'Working...';
      if (busyTimer) busyTimer.textContent = '0s';
      if (runLabel) runLabel.textContent = 'Working...';
      if (label) this.setStatus(app, label);
      this.busyTimerHandle = setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.busyStartTimeMs) / 1000);
        const timerEl = this.getEl(app, 'photogrammetryBusyTimer');
        if (timerEl) timerEl.textContent = `${elapsed}s`;
      }, 1000);
    } else {
      if (busyBar) busyBar.style.display = 'none';
      if (runLabel) runLabel.textContent = 'Reconstruct 3D Mesh';
    }

    this.updateChecklistAndButton(app);
  }

  private async runReconstruction(app: any): Promise<void> {
    if (this.isRunning) return;
    const missing = this.getMissingRequiredTags();
    if (missing.length > 0) {
      this.updateChecklistAndButton(app);
      return;
    }

    const scene: Scene | undefined = app?.service?.getScene?.() || app?.service?.scene;
    if (!scene) {
      this.setStatus(app, 'Error: 3D scene is not initialized.');
      return;
    }

    const meshName =
      this.getEl<HTMLInputElement>(app, 'photogrammetryMeshName')?.value.trim() ||
      'PhotogrammetryMesh';
    const colorMode = (this.getEl<HTMLSelectElement>(app, 'photogrammetryColorMode')?.value ||
      'baked_texture') as PhotogrammetryColorMode;
    const textureSize = Number(
      this.getEl<HTMLSelectElement>(app, 'photogrammetryTextureSize')?.value || 512
    );
    const targetHeight = Math.max(
      0.1,
      Number(this.getEl<HTMLInputElement>(app, 'photogrammetryTargetHeight')?.value || 1.5)
    );
    const resolution = Number(
      this.getEl<HTMLSelectElement>(app, 'photogrammetryResolution')?.value || 52
    );
    const tolerance = Number(
      this.getEl<HTMLInputElement>(app, 'photogrammetryTolerance')?.value || 38
    );
    const organicRounding =
      Number(this.getEl<HTMLInputElement>(app, 'photogrammetryRounding')?.value ?? 65) / 100;

    const neuralProvider = this.getConfiguredNeuralMultiViewProvider(app);
    this.setBusyState(
      app,
      true,
      neuralProvider
        ? `Delegating multi-view reconstruction to ${neuralProvider.name}...`
        : 'Running local SDF silhouette reconstruction...'
    );

    try {
      let createdMesh: Mesh;

      if (neuralProvider) {
        createdMesh = await this.runExternalNeuralMultiView(
          app,
          scene,
          neuralProvider,
          meshName,
          colorMode,
          textureSize,
          targetHeight
        );
      } else {
        this.setStatus(app, 'Running local SDF silhouette reconstruction...');
        // Yield a frame so UI status updates before CPU-bound reconstruction
        await new Promise((r) => setTimeout(r, 20));
        const rawViews: PhotogrammetryRawViewInput[] = this.items
          .filter(
            (it) =>
              it.tag !== 'unassigned' ||
              (typeof it.azimuthDeg === 'number' && Number.isFinite(it.azimuthDeg))
          )
          .map((it) => ({
            tag: it.tag,
            width: it.width,
            height: it.height,
            rgba: it.rgba,
            azimuthDeg: it.azimuthDeg,
          }));

        const maskOptions = this.getCurrentMaskOptions(app);
        createdMesh = buildLocalPhotogrammetryMesh(scene, rawViews, {
          meshName,
          resolution,
          backgroundTolerance: tolerance,
          maskOptions,
          organicRounding,
          colorMode,
          textureSize,
          targetHeight,
          smoothingIterations: 4,
        });
      }

      this.lastReconstructedMeshName = createdMesh.name;
      app?.service?.selectNode?.(createdMesh);
      app?.updateOutliner?.();
      app?.updateMeshGUI?.();
      app?.service?.events?.onToast?.(
        `Reconstructed "${createdMesh.name}" (${createdMesh.getTotalVertices()} vertices).`,
        'success'
      );
      this.setStatus(
        app,
        `Reconstructed "${createdMesh.name}" (${createdMesh.getTotalVertices()} vertices).`
      );
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.setStatus(app, `Reconstruction failed: ${msg}`);
      app?.service?.events?.onToast?.(`Photogrammetry failed: ${msg}`, 'error');
    } finally {
      this.setBusyState(app, false);
    }
  }

  /**
   * Prepares a clean 512x512 centered RGBA PNG with transparent background (applying the user's
   * active mask/color-key settings) so Neural 3D Generators like Hunyuan3D-2mv do not mistake
   * tiny 64px sprites or paper backgrounds for flat plates.
   */
  private prepareNeuralViewRgbaPng(
    item: PhotogrammetryImageItem,
    maskOptions: PhotogrammetryMaskOptions
  ): string {
    const mask = extractSilhouetteMask(item.rgba, item.width, item.height, maskOptions);

    let minX = item.width;
    let minY = item.height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < item.height; y++) {
      const row = y * item.width;
      for (let x = 0; x < item.width; x++) {
        if (mask[row + x]) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (maxX < minX || maxY < minY) {
      return item.dataUrl;
    }

    // Build masked source canvas at native resolution
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = item.width;
    srcCanvas.height = item.height;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return item.dataUrl;

    const maskedImg = srcCtx.createImageData(item.width, item.height);
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      if (mask[i]) {
        maskedImg.data[p] = item.rgba[p];
        maskedImg.data[p + 1] = item.rgba[p + 1];
        maskedImg.data[p + 2] = item.rgba[p + 2];
        maskedImg.data[p + 3] = 255;
      } else {
        maskedImg.data[p] = 0;
        maskedImg.data[p + 1] = 0;
        maskedImg.data[p + 2] = 0;
        maskedImg.data[p + 3] = 0;
      }
    }
    srcCtx.putImageData(maskedImg, 0, 0);

    // Center & upscale into 512x512 RGBA PNG with 10% padding
    const outSize = 512;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outSize;
    outCanvas.height = outSize;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return item.dataUrl;

    const cropW = maxX - minX + 1;
    const cropH = maxY - minY + 1;
    const maxCrop = Math.max(cropW, cropH);
    const scale = (outSize * 0.82) / maxCrop;
    const drawW = Math.round(cropW * scale);
    const drawH = Math.round(cropH * scale);
    const drawX = Math.round((outSize - drawW) * 0.5);
    const drawY = Math.round((outSize - drawH) * 0.5);

    // Preserve crisp edges for small pixel-art sprites
    outCtx.imageSmoothingEnabled = maxCrop >= 128;
    outCtx.clearRect(0, 0, outSize, outSize);
    outCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, drawX, drawY, drawW, drawH);

    return outCanvas.toDataURL('image/png');
  }

  private async runExternalNeuralMultiView(
    app: any,
    scene: Scene,
    provider: Neural3DProviderConfig,
    meshName: string,
    colorMode: PhotogrammetryColorMode,
    textureSize: number,
    targetHeight: number
  ): Promise<Mesh> {
    const providers =
      app?.service?.aiAgent?.getNeural3DProviders?.() ||
      app?.service?.aiAgent?.config?.neural3DProviders ||
      createDefaultNeural3DProviders();

    const maskOptions = this.getCurrentMaskOptions(app);
    const assigned = this.items.filter((it) => it.tag !== 'unassigned');
    const multiViewImages: Record<string, string> = {};
    const orderedUrls: string[] = [];
    for (const item of assigned) {
      const preparedPng = this.prepareNeuralViewRgbaPng(item, maskOptions);
      multiViewImages[item.tag] = preparedPng;
      orderedUrls.push(preparedPng);
    }

    const genResult = await Neural3DGeneratorService.generateMesh(providers, {
      backend: provider.id,
      prompt: `Reconstruct an accurate 3D model of the object shown in these multi-view photographs (${assigned
        .map((a) => PHOTOGRAMMETRY_TAG_LABELS[a.tag])
        .join(', ')}).`,
      imageUrl: multiViewImages.front || orderedUrls[0],
      multiViewImages,
      imageUrls: orderedUrls,
      generateTextures: colorMode !== 'none',
      disableRembg: true,
      onStatus: (status) => this.setStatus(app, status),
    });

    const mesh = await this.importNeuralResultToMesh(meshName, genResult, scene);
    this.normalizeImportedMeshScaleAndGround(mesh, targetHeight);

    // If the neural backend returned an untextured mesh (e.g. Hunyuan3D on macOS with --disable_tex)
    // and the user requested Baked UV Texture or Vertex Colors, project our multi-view photos onto it!
    const matAny = mesh.material as any;
    const hasTexture = !!(matAny?.albedoTexture || matAny?.diffuseTexture);
    if (!hasTexture && colorMode !== 'none') {
      this.setStatus(app, `Projecting multi-view ${colorMode === 'baked_texture' ? 'UV texture' : 'vertex colors'} onto neural mesh...`);
      const rawViews: PhotogrammetryRawViewInput[] = this.items
        .filter(
          (it) =>
            it.tag !== 'unassigned' ||
            (typeof it.azimuthDeg === 'number' && Number.isFinite(it.azimuthDeg))
        )
        .map((it) => ({
          tag: it.tag,
          width: it.width,
          height: it.height,
          rgba: it.rgba,
          azimuthDeg: it.azimuthDeg,
        }));
      applyMultiViewColoringToMesh(mesh, rawViews, {
        colorMode,
        textureSize,
        maskOptions,
      });
    }

    return mesh;
  }

  private async importNeuralResultToMesh(
    meshName: string,
    result: Neural3DGenerationResult,
    scene: Scene
  ): Promise<Mesh> {
    if (result.format === 'json_mesh' && result.jsonMesh) {
      const mesh = new Mesh(meshName, scene);
      const vd = new VertexData();
      vd.positions = result.jsonMesh.positions;
      vd.indices = result.jsonMesh.indices;
      const normals =
        result.jsonMesh.normals && result.jsonMesh.normals.length === result.jsonMesh.positions.length
          ? result.jsonMesh.normals
          : [];
      if (normals.length === 0) {
        VertexData.ComputeNormals(result.jsonMesh.positions, result.jsonMesh.indices, normals);
      }
      vd.normals = normals;
      if (result.jsonMesh.uvs) vd.uvs = result.jsonMesh.uvs;
      if (result.jsonMesh.colors) vd.colors = result.jsonMesh.colors;
      vd.applyToMesh(mesh, true);
      return mesh;
    }

    const ext = result.format === 'stl' ? 'stl' : result.format === 'obj' ? 'obj' : 'glb';
    const mimeType =
      ext === 'glb' ? 'model/gltf-binary' : ext === 'stl' ? 'model/stl' : 'text/plain';
    const tempFilename = `${meshName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.${ext}`;
    const file = new File([result.data as any], tempFilename, { type: mimeType });
    FilesInputStore.FilesToLoad[tempFilename.toLowerCase()] = file;

    try {
      const importRes = await SceneLoader.ImportMeshAsync('', 'file:', file, scene);
      const validMeshes: Mesh[] = [];
      for (const m of importRes.meshes) {
        if (m instanceof Mesh && m.name !== '__root__' && m.getTotalVertices() > 0) {
          m.computeWorldMatrix(true);
          m.setParent(null);
          m.bakeCurrentTransformIntoVertices();
          validMeshes.push(m);
        } else if (m && typeof m.dispose === 'function' && !m.isDisposed()) {
          m.dispose(true, false);
        }
      }
      if (validMeshes.length === 0) {
        throw new Error(`Imported ${ext.toUpperCase()} contained no valid vertices.`);
      }
      if (validMeshes.length === 1) {
        validMeshes[0].name = meshName;
        return validMeshes[0];
      }
      const merged = Mesh.MergeMeshes(validMeshes, true, true, undefined, false, true);
      if (!merged) {
        validMeshes[0].name = meshName;
        return validMeshes[0];
      }
      merged.name = meshName;
      return merged;
    } finally {
      delete FilesInputStore.FilesToLoad[tempFilename.toLowerCase()];
    }
  }

  private normalizeImportedMeshScaleAndGround(mesh: Mesh, targetHeight: number): void {
    // Align glTF / Hunyuan3D right-handed +Z front to Babylon.js -Z front (180° around Y)
    // so multi-view texture projection matches the reconstructed geometry orientation.
    mesh.rotationQuaternion = null;
    mesh.rotation = new Vector3(0, Math.PI, 0);
    mesh.bakeCurrentTransformIntoVertices();

    mesh.refreshBoundingInfo();
    const bi = mesh.getBoundingInfo().boundingBox;
    const size = bi.maximumWorld.subtract(bi.minimumWorld);
    const currentHeight = Math.max(1e-4, size.y);
    const scale = targetHeight / currentHeight;
    mesh.scaling = new Vector3(scale, scale, scale);
    mesh.bakeCurrentTransformIntoVertices();
    mesh.refreshBoundingInfo();
    const bi2 = mesh.getBoundingInfo().boundingBox;
    const centerX = (bi2.minimumWorld.x + bi2.maximumWorld.x) * 0.5;
    const centerZ = (bi2.minimumWorld.z + bi2.maximumWorld.z) * 0.5;
    mesh.position = new Vector3(-centerX, -bi2.minimumWorld.y, -centerZ);
    mesh.bakeCurrentTransformIntoVertices();
    mesh.refreshBoundingInfo();
  }
}
