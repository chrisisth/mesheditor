import type {
  ExportCompressionOptions,
  ExportCompressionPreset,
  ExportOptions,
  ExportTextureOptimizationOptions,
  ScreenshotMode,
} from '../types';
import type { MeshEditorAppHost } from './MeshEditorAppHost';
import { ModelCompressor } from '../compression/ModelCompressor';

export class ExportAndScreenshotService {
  public selectedScreenshotMode: ScreenshotMode = 'current';

  constructor(private readonly app: MeshEditorAppHost) {}

  public initExportDialog(): void {
    const modal = this.app.getElement('exportModal');
    if (!modal) return;

    const btnClose = this.app.getElement('btnCloseExport');
    const btnCancel = this.app.getElement('btnCancelExport');
    const btnConfirm = this.app.getElement('btnConfirmExport');
    const filenameInput = this.app.getElement<HTMLInputElement>('exportFilenameInput');
    const selectedOnlyCheckbox = this.app.getElement<HTMLInputElement>('exportSelectedOnlyCheckbox');
    const formatCards = modal.querySelectorAll<HTMLElement>('.export-format-option');

    const presetSelect = this.app.getElement<HTMLSelectElement>('exportCompressionPreset');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderExportDecimate');
    const decimateVal = this.app.getElement('exportDecimateValue');
    const chkOptimizeTex = this.app.getElement<HTMLInputElement>('chkExportOptimizeTextures');
    const texControls = this.app.getElement('exportTextureOptControls');
    const texQualitySlider = this.app.getElement<HTMLInputElement>('exportTextureQuality');
    const texQualityVal = this.app.getElement('exportTextureQualityVal');

    btnClose?.addEventListener('click', () => this.closeExportDialog());
    btnCancel?.addEventListener('click', () => this.closeExportDialog());

    formatCards.forEach((card) => {
      card.addEventListener('click', () => {
        const format = card.getAttribute('data-format') as ExportOptions['format'] | null;
        if (!format) return;

        formatCards.forEach((c) => c.classList.remove('active'));
        card.classList.add('active');

        const radio = card.querySelector<HTMLInputElement>('input[type="radio"]');
        if (radio) radio.checked = true;

        this.app.service.exportParams.format = format;
        const badge = this.app.getElement('exportExtensionBadge');
        if (badge) badge.textContent = '.' + format;
        this.updateExportFormatOptimizationVisibility(format);
      });
    });

    selectedOnlyCheckbox?.addEventListener('change', () => {
      this.app.service.exportParams.selectedOnly = selectedOnlyCheckbox.checked;
      this.updateExportScopeDetails();
    });

    presetSelect?.addEventListener('change', () => {
      this.applyExportCompressionPresetUI(presetSelect.value as ExportCompressionPreset);
    });

    sliderDecimate?.addEventListener('input', () => {
      const v = parseInt(sliderDecimate.value, 10) || 0;
      if (decimateVal) decimateVal.textContent = v === 0 ? '0% (Lossless)' : `${v}% (Decimation)`;
    });

    chkOptimizeTex?.addEventListener('change', () => {
      if (texControls) texControls.style.display = chkOptimizeTex.checked ? 'block' : 'none';
    });

    texQualitySlider?.addEventListener('input', () => {
      if (texQualityVal) texQualityVal.textContent = `${texQualitySlider.value}%`;
    });

    btnConfirm?.addEventListener('click', () => {
      this.confirmExport();
    });

    filenameInput?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmExport();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeExportDialog();
      }
    });

    this.initOptimizeActionDialog();
  }

  private applyExportCompressionPresetUI(preset: ExportCompressionPreset): void {
    const presetDesc = this.app.getElement('exportCompressionDesc');
    const advancedBox = this.app.getElement('exportCompressionAdvanced');
    const chkWeld = this.app.getElement<HTMLInputElement>('chkExportWeld');
    const chkDegenerate = this.app.getElement<HTMLInputElement>('chkExportDegenerate');
    const chkUnused = this.app.getElement<HTMLInputElement>('chkExportUnused');
    const chkDraco = this.app.getElement<HTMLInputElement>('chkExportDraco');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderExportDecimate');
    const decimateVal = this.app.getElement('exportDecimateValue');

    if (advancedBox) advancedBox.style.display = preset === 'custom' ? 'flex' : 'none';

    switch (preset) {
      case 'none':
        if (presetDesc) presetDesc.textContent = 'Exports original scene geometry without modification.';
        if (chkDraco) chkDraco.checked = false;
        if (sliderDecimate) sliderDecimate.value = '0';
        if (decimateVal) decimateVal.textContent = '0% (Lossless)';
        break;
      case 'lossless':
        if (presetDesc) {
          presetDesc.textContent = 'Welds duplicate vertices and strips zero-area faces without altering silhouettes.';
        }
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (chkDraco) chkDraco.checked = false;
        if (sliderDecimate) sliderDecimate.value = '0';
        if (decimateVal) decimateVal.textContent = '0% (Lossless)';
        break;
      case 'draco_balanced':
        if (presetDesc) {
          presetDesc.textContent = 'Cleaned geometry + Khronos Draco compression (GLB/glTF) for up to 75% size reduction.';
        }
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (chkDraco) chkDraco.checked = true;
        if (sliderDecimate) sliderDecimate.value = '0';
        if (decimateVal) decimateVal.textContent = '0% (Lossless)';
        break;
      case 'draco_ultra':
        if (presetDesc) {
          presetDesc.textContent = 'Aggressive Draco quantization for ultra-compact web streaming and mobile delivery.';
        }
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (chkDraco) chkDraco.checked = true;
        if (sliderDecimate) sliderDecimate.value = '0';
        if (decimateVal) decimateVal.textContent = '0% (Lossless)';
        break;
      case 'decimate_50':
        if (presetDesc) {
          presetDesc.textContent = 'Reduces polygon count by 50% using Quadric Error Metrics (plus Draco for GLB/glTF).';
        }
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (chkDraco) chkDraco.checked = true;
        if (sliderDecimate) sliderDecimate.value = '50';
        if (decimateVal) decimateVal.textContent = '50% (Decimation)';
        break;
      case 'custom':
        if (presetDesc) {
          presetDesc.textContent = 'Fine-tune vertex welding, degenerate face culling, Draco encoding, and decimation.';
        }
        break;
    }
  }

  private updateExportFormatOptimizationVisibility(format: string): void {
    const isGltf = format === 'glb' || format === 'gltf';
    const texSection = this.app.getElement('exportTextureOptSection');
    const dracoRow = this.app.getElement('exportDracoRow');
    if (texSection) texSection.style.display = isGltf ? 'flex' : 'none';
    if (dracoRow) dracoRow.style.display = isGltf ? 'flex' : 'none';
  }

  public openExportDialog(): void {
    const modal = this.app.getElement('exportModal');
    if (!modal) return;

    const filenameInput = this.app.getElement<HTMLInputElement>('exportFilenameInput');
    if (filenameInput) {
      filenameInput.value = (this.app.service.exportParams.filename || 'model_edited').trim();
    }

    const currentFormat = (this.app.service.exportParams.format || 'glb').toLowerCase();
    const formatCards = modal.querySelectorAll<HTMLElement>('.export-format-option');
    formatCards.forEach((card) => {
      const format = card.getAttribute('data-format');
      const isSelected = format === currentFormat;
      card.classList.toggle('active', isSelected);
      const radio = card.querySelector<HTMLInputElement>('input[type="radio"]');
      if (radio) radio.checked = isSelected;
    });

    const badge = this.app.getElement('exportExtensionBadge');
    if (badge) {
      badge.textContent = '.' + currentFormat;
    }

    const selectedOnlyCheckbox = this.app.getElement<HTMLInputElement>('exportSelectedOnlyCheckbox');
    if (selectedOnlyCheckbox) {
      selectedOnlyCheckbox.checked = !!this.app.service.exportParams.selectedOnly;
    }

    // Restore compression & texture optimization controls
    const savedComp = this.app.service.exportParams.compression;
    const presetSelect = this.app.getElement<HTMLSelectElement>('exportCompressionPreset');
    if (presetSelect) {
      const preset = (savedComp?.preset || 'none') as ExportCompressionPreset;
      presetSelect.value = preset;
      this.applyExportCompressionPresetUI(preset);
    }

    const savedTex = this.app.service.exportParams.textureOptimization;
    const chkOptimizeTex = this.app.getElement<HTMLInputElement>('chkExportOptimizeTextures');
    const texControls = this.app.getElement('exportTextureOptControls');
    const texMaxRes = this.app.getElement<HTMLSelectElement>('exportTextureMaxRes');
    const texQuality = this.app.getElement<HTMLInputElement>('exportTextureQuality');
    const texQualityVal = this.app.getElement('exportTextureQualityVal');
    if (chkOptimizeTex) {
      chkOptimizeTex.checked = !!savedTex?.enabled;
      if (texControls) texControls.style.display = chkOptimizeTex.checked ? 'block' : 'none';
    }
    if (texMaxRes && savedTex?.maxResolution !== undefined) {
      texMaxRes.value = String(savedTex.maxResolution);
    }
    if (texQuality && savedTex?.quality !== undefined) {
      texQuality.value = String(savedTex.quality);
      if (texQualityVal) texQualityVal.textContent = `${savedTex.quality}%`;
    }

    this.updateExportFormatOptimizationVisibility(currentFormat);
    this.updateExportScopeDetails();

    modal.classList.add('active');
    this.app.refreshIcons();

    setTimeout(() => {
      if (filenameInput) {
        filenameInput.focus();
        filenameInput.select();
      }
    }, 50);
  }

  public closeExportDialog(): void {
    const modal = this.app.getElement('exportModal');
    modal?.classList.remove('active');
    try {
      this.app.canvas?.focus();
    } catch {
      // Ignore
    }
  }

  private updateExportScopeDetails(): void {
    const selectedOnlyCheckbox = this.app.getElement<HTMLInputElement>('exportSelectedOnlyCheckbox');
    const details = this.app.getElement('exportSelectionDetails');
    if (!details) return;

    const selectedCount = this.app.service.selectedNodes.length;
    const totalMeshes = this.app.service.importedMeshes.length;

    if (selectedOnlyCheckbox?.checked) {
      if (selectedCount > 0) {
        details.textContent = `${selectedCount} selected mesh${selectedCount === 1 ? '' : 'es'} will be exported.`;
        details.className = 'export-selection-details';
      } else {
        details.textContent = 'Warning: No meshes are currently selected.';
        details.className = 'export-selection-details warning';
      }
    } else {
      details.textContent = `All scene meshes will be exported (${totalMeshes} mesh${totalMeshes === 1 ? '' : 'es'} in scene).`;
      details.className = 'export-selection-details';
    }
  }

  private async confirmExport(): Promise<void> {
    const filenameInput = this.app.getElement<HTMLInputElement>('exportFilenameInput');
    const rawFilename = (filenameInput?.value || '').trim();
    const filename = rawFilename || this.app.service.exportParams.filename || 'model_edited';

    const modal = this.app.getElement('exportModal');
    const activeCard = modal?.querySelector<HTMLElement>('.export-format-option.active');
    const format = (activeCard?.getAttribute('data-format') || this.app.service.exportParams.format || 'glb') as ExportOptions['format'];

    const selectedOnlyCheckbox = this.app.getElement<HTMLInputElement>('exportSelectedOnlyCheckbox');
    const selectedOnly = !!selectedOnlyCheckbox?.checked;

    if (selectedOnly && this.app.service.selectedNodes.length === 0) {
      this.app.showToast('Please select at least one mesh or uncheck "Export selected objects only".', 'warning');
      return;
    }

    const presetSelect = this.app.getElement<HTMLSelectElement>('exportCompressionPreset');
    const preset = (presetSelect?.value || 'none') as ExportCompressionPreset;
    const chkWeld = this.app.getElement<HTMLInputElement>('chkExportWeld');
    const chkDegenerate = this.app.getElement<HTMLInputElement>('chkExportDegenerate');
    const chkUnused = this.app.getElement<HTMLInputElement>('chkExportUnused');
    const chkDraco = this.app.getElement<HTMLInputElement>('chkExportDraco');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderExportDecimate');

    const compression: ExportCompressionOptions | undefined =
      preset === 'none'
        ? undefined
        : {
            preset,
            weldVertices: chkWeld ? chkWeld.checked : true,
            removeDegenerateFaces: chkDegenerate ? chkDegenerate.checked : true,
            removeUnusedVertices: chkUnused ? chkUnused.checked : true,
            dracoCompression: chkDraco ? chkDraco.checked : preset.includes('draco') || preset === 'decimate_50',
            decimatePercent: sliderDecimate ? parseInt(sliderDecimate.value, 10) || 0 : preset === 'decimate_50' ? 50 : 0,
          };

    const chkOptimizeTex = this.app.getElement<HTMLInputElement>('chkExportOptimizeTextures');
    const texMaxRes = this.app.getElement<HTMLSelectElement>('exportTextureMaxRes');
    const texQuality = this.app.getElement<HTMLInputElement>('exportTextureQuality');

    const textureOptimization: ExportTextureOptimizationOptions | undefined =
      chkOptimizeTex?.checked && (format === 'glb' || format === 'gltf')
        ? {
            enabled: true,
            quality: texQuality ? parseInt(texQuality.value, 10) || 80 : 80,
            maxResolution: texMaxRes ? parseInt(texMaxRes.value, 10) || 0 : 1024,
          }
        : undefined;

    this.app.service.exportParams.filename = filename;
    this.app.service.exportParams.format = format;
    this.app.service.exportParams.selectedOnly = selectedOnly;
    this.app.service.exportParams.compression = compression;
    this.app.service.exportParams.textureOptimization = textureOptimization;

    this.closeExportDialog();
    const exportPayload: Partial<ExportOptions> = { filename, format, selectedOnly };
    if (compression) exportPayload.compression = compression;
    if (textureOptimization) exportPayload.textureOptimization = textureOptimization;
    await this.app.service.exportCurrentModel(exportPayload);
  }

  public initOptimizeActionDialog(): void {
    const modal = this.app.getElement('optimizeActionModal');
    if (!modal) return;

    const btnClose = this.app.getElement('btnCloseOptimizeAction');
    const btnCancel = this.app.getElement('btnCancelOptimizeAction');
    const btnConfirm = this.app.getElement('btnConfirmOptimizeAction');
    const presetSelect = this.app.getElement<HTMLSelectElement>('optimizeActionPreset');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderOptimizeActionDecimate');
    const decimateVal = this.app.getElement('optimizeActionDecimateVal');
    const chkTextures = this.app.getElement<HTMLInputElement>('chkOptimizeActionTextures');
    const texControls = this.app.getElement('optimizeActionTextureControls');
    const texQuality = this.app.getElement<HTMLInputElement>('optimizeActionTexQuality');
    const texQualityVal = this.app.getElement('optimizeActionTexQualityVal');

    btnClose?.addEventListener('click', () => this.closeOptimizeActionDialog());
    btnCancel?.addEventListener('click', () => this.closeOptimizeActionDialog());

    presetSelect?.addEventListener('change', () => {
      this.applyOptimizeActionPresetUI(presetSelect.value);
    });

    sliderDecimate?.addEventListener('input', () => {
      const v = parseInt(sliderDecimate.value, 10) || 0;
      if (decimateVal) decimateVal.textContent = v === 0 ? '0% (Lossless)' : `${v}% (Decimation)`;
    });

    chkTextures?.addEventListener('change', () => {
      if (texControls) texControls.style.display = chkTextures.checked ? 'block' : 'none';
    });

    texQuality?.addEventListener('input', () => {
      if (texQualityVal) texQualityVal.textContent = `${texQuality.value}%`;
    });

    btnConfirm?.addEventListener('click', () => {
      this.confirmOptimizeAction();
    });
  }

  private applyOptimizeActionPresetUI(preset: string): void {
    const desc = this.app.getElement('optimizeActionPresetDesc');
    const advancedBox = this.app.getElement('optimizeActionAdvanced');
    const chkWeld = this.app.getElement<HTMLInputElement>('chkOptimizeActionWeld');
    const chkDegenerate = this.app.getElement<HTMLInputElement>('chkOptimizeActionDegenerate');
    const chkUnused = this.app.getElement<HTMLInputElement>('chkOptimizeActionUnused');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderOptimizeActionDecimate');
    const decimateVal = this.app.getElement('optimizeActionDecimateVal');

    if (advancedBox) advancedBox.style.display = preset === 'custom' ? 'flex' : 'none';

    switch (preset) {
      case 'lossless':
        if (desc) desc.textContent = 'Welds duplicate vertices and strips zero-area faces without changing silhouettes.';
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (sliderDecimate) sliderDecimate.value = '0';
        if (decimateVal) decimateVal.textContent = '0% (Lossless)';
        break;
      case 'decimate_25':
        if (desc) desc.textContent = 'Reduces polygon count by 25% while preserving overall silhouette and UVs.';
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (sliderDecimate) sliderDecimate.value = '25';
        if (decimateVal) decimateVal.textContent = '25% (Decimation)';
        break;
      case 'decimate_50':
        if (desc) desc.textContent = 'Reduces polygon count by 50% using Quadric Error Metrics.';
        if (chkWeld) chkWeld.checked = true;
        if (chkDegenerate) chkDegenerate.checked = true;
        if (chkUnused) chkUnused.checked = true;
        if (sliderDecimate) sliderDecimate.value = '50';
        if (decimateVal) decimateVal.textContent = '50% (Decimation)';
        break;
      case 'custom':
        if (desc) desc.textContent = 'Configure welding, degenerate face removal, and custom polygon decimation.';
        break;
      case 'none':
        if (desc) desc.textContent = 'Leaves mesh geometry untouched (useful when optimizing textures only).';
        break;
    }
  }

  public openOptimizeActionDialog(): void {
    const modal = this.app.getElement('optimizeActionModal');
    if (!modal) return;

    const targetMeshes = this.app.service.selectedMesh
      ? [this.app.service.selectedMesh]
      : this.app.service.importedMeshes.filter((m) => !m.isDisposed() && m.isEnabled());

    const badge = this.app.getElement('optimizeActionTargetBadge');
    const vertsEl = this.app.getElement('optimizeActionVerts');
    const facesEl = this.app.getElement('optimizeActionFaces');
    const texEl = this.app.getElement('optimizeActionTextures');

    if (badge) {
      badge.textContent = this.app.service.selectedMesh
        ? `Selected: ${this.app.service.selectedMesh.name || 'Mesh'}`
        : `All Scene (${targetMeshes.length})`;
    }

    let totalVerts = 0;
    let totalFaces = 0;
    for (const m of targetMeshes) {
      totalVerts += m.getTotalVertices();
      totalFaces += m.getTotalIndices() > 0 ? Math.floor(m.getTotalIndices() / 3) : 0;
    }
    const textures = this.app.service.scanSceneTextures();

    if (vertsEl) vertsEl.textContent = totalVerts.toLocaleString();
    if (facesEl) facesEl.textContent = totalFaces.toLocaleString();
    if (texEl) texEl.textContent = String(textures.length);

    modal.classList.add('active');
    this.app.refreshIcons();
  }

  public closeOptimizeActionDialog(): void {
    const modal = this.app.getElement('optimizeActionModal');
    modal?.classList.remove('active');
    try {
      this.app.canvas?.focus();
    } catch {
      // Ignore
    }
  }

  private async confirmOptimizeAction(): Promise<void> {
    const presetSelect = this.app.getElement<HTMLSelectElement>('optimizeActionPreset');
    const preset = presetSelect?.value || 'lossless';
    const chkWeld = this.app.getElement<HTMLInputElement>('chkOptimizeActionWeld');
    const chkDegenerate = this.app.getElement<HTMLInputElement>('chkOptimizeActionDegenerate');
    const chkUnused = this.app.getElement<HTMLInputElement>('chkOptimizeActionUnused');
    const sliderDecimate = this.app.getElement<HTMLInputElement>('sliderOptimizeActionDecimate');
    const chkTextures = this.app.getElement<HTMLInputElement>('chkOptimizeActionTextures');
    const texMaxRes = this.app.getElement<HTMLSelectElement>('optimizeActionTexMaxRes');
    const texQuality = this.app.getElement<HTMLInputElement>('optimizeActionTexQuality');

    const runGeometry = preset !== 'none';
    const runTextures = !!chkTextures?.checked;

    if (!runGeometry && !runTextures) {
      this.app.showToast('Enable geometry cleanup or texture optimization to apply.', 'warning');
      return;
    }

    this.closeOptimizeActionDialog();
    this.app.service.events.onStatusChanged?.('Optimizing scene...', true);

    try {
      const messages: string[] = [];

      if (runGeometry) {
        const decimatePercent =
          preset === 'decimate_25'
            ? 25
            : preset === 'decimate_50'
              ? 50
              : preset === 'custom' && sliderDecimate
                ? parseInt(sliderDecimate.value, 10) || 0
                : 0;
        const simplifyRatio = (100 - decimatePercent) / 100;
        const resolved = ModelCompressor.resolveOptions({
          preset: preset === 'decimate_25' || preset === 'custom' ? 'custom' : (preset as any),
          weldVertices: chkWeld ? chkWeld.checked : true,
          removeDegenerateFaces: chkDegenerate ? chkDegenerate.checked : true,
          removeUnusedVertices: chkUnused ? chkUnused.checked : true,
          dracoCompression: false,
          simplifyMesh: simplifyRatio < 1.0,
          simplifyRatio,
        });
        const stats = await this.app.service.compressActiveModel(resolved);
        messages.push(
          `Geometry optimized (${stats.duplicateVerticesRemoved.toLocaleString()} verts welded, ${stats.originalFaces.toLocaleString()} → ${stats.compressedFaces.toLocaleString()} faces)`
        );
      }

      if (runTextures) {
        const quality = (texQuality ? parseInt(texQuality.value, 10) || 85 : 85) / 100;
        const maxRes = texMaxRes ? parseInt(texMaxRes.value, 10) || 0 : 1024;
        const count = await this.app.service.optimizeAllTexturesToWebP(quality, maxRes);
        if (count > 0) {
          messages.push(`${count} texture(s) converted to WebP`);
        }
      }

      if (messages.length > 0) {
        this.app.showToast(`${messages.join(' • ')}. Undo with Cmd+Z.`, 'success');
      }
      this.app.service.events.onStatusChanged?.('Ready');
    } catch (err: any) {
      console.error('Scene optimization failed:', err);
      this.app.showToast(`Optimization failed: ${err?.message || err}`, 'error');
      this.app.service.events.onStatusChanged?.('Optimization error');
    }
  }

  public async saveBabylonScene(): Promise<void> {
    const filename = (this.app.service.exportParams.filename || 'scene').trim() || 'scene';
    await this.app.service.exportCurrentModel({
      filename,
      format: 'babylon',
      selectedOnly: false,
    });
  }

  public initScreenshotDialog(): void {
    const modal = this.app.getElement<HTMLDialogElement>('screenshotModal');
    if (!modal) return;

    const btnClose = this.app.getElement('btnCloseScreenshot');
    const btnCancel = this.app.getElement('btnCancelScreenshot');
    const btnConfirm = this.app.getElement('btnConfirmScreenshot');
    const filenameInput = this.app.getElement<HTMLInputElement>('screenshotFilenameInput');
    const modeCards = modal.querySelectorAll<HTMLElement>('.screenshot-mode-option');

    btnClose?.addEventListener('click', () => this.closeScreenshotDialog());
    btnCancel?.addEventListener('click', () => this.closeScreenshotDialog());

    modal.addEventListener('close', () => {
      modal.returnValue = '';
      try {
        this.app.canvas?.focus();
      } catch {
        // Ignore
      }
    });

    // Fallback light-dismiss for browsers without native closedby support
    if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
      const isOutside = (e: PointerEvent) => {
        const rect = modal.getBoundingClientRect();
        return e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
      };
      let pressedOutside = false;
      modal.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e);
      });
      modal.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e)) {
          this.closeScreenshotDialog();
        }
      });
    }

    modeCards.forEach((card) => {
      card.addEventListener('click', () => {
        const mode = card.getAttribute('data-mode') as ScreenshotMode | null;
        if (!mode) return;
        this.setScreenshotMode(mode);
      });
    });

    btnConfirm?.addEventListener('click', () => {
      this.confirmScreenshot();
    });

    filenameInput?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this.confirmScreenshot();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeScreenshotDialog();
      }
    });
  }

  public setScreenshotMode(mode: ScreenshotMode): void {
    this.selectedScreenshotMode = mode;
    const modal = this.app.getElement<HTMLDialogElement>('screenshotModal');
    if (!modal) return;

    const modeCards = modal.querySelectorAll<HTMLElement>('.screenshot-mode-option');
    modeCards.forEach((card) => {
      const cardMode = card.getAttribute('data-mode');
      const isSelected = cardMode === mode;
      card.classList.toggle('active', isSelected);
      const radio = card.querySelector<HTMLInputElement>('input[type="radio"]');
      if (radio) radio.checked = isSelected;
    });

    const badge = this.app.getElement('screenshotExtensionBadge');
    if (badge) {
      badge.textContent = mode === 'current' ? '.jpg' : '.zip';
    }
  }

  public openScreenshotDialog(): void {
    const modal = this.app.getElement<HTMLDialogElement>('screenshotModal');
    if (!modal) return;

    const filenameInput = this.app.getElement<HTMLInputElement>('screenshotFilenameInput');
    if (filenameInput) {
      filenameInput.value = this.app.service.getSuggestedScreenshotName();
    }

    this.setScreenshotMode(this.selectedScreenshotMode || 'current');

    if (typeof modal.showModal === 'function') {
      try {
        if (!modal.open) {
          modal.showModal();
        }
      } catch {
        modal.setAttribute('open', '');
      }
    } else {
      modal.setAttribute('open', '');
    }

    this.app.refreshIcons();

    setTimeout(() => {
      if (filenameInput) {
        filenameInput.focus();
        filenameInput.select();
      }
    }, 50);
  }

  public closeScreenshotDialog(): void {
    const modal = this.app.getElement<HTMLDialogElement>('screenshotModal');
    if (!modal) return;

    if (typeof modal.close === 'function') {
      try {
        if (modal.open) {
          modal.close();
        }
      } catch {
        modal.removeAttribute('open');
      }
    } else {
      modal.removeAttribute('open');
    }

    try {
      this.app.canvas?.focus();
    } catch {
      // Ignore
    }
  }

  private confirmScreenshot(): void {
    const filenameInput = this.app.getElement<HTMLInputElement>('screenshotFilenameInput');
    const rawFilename = (filenameInput?.value || '').trim();
    const modal = this.app.getElement<HTMLDialogElement>('screenshotModal');
    const activeCard = modal?.querySelector<HTMLElement>('.screenshot-mode-option.active');
    const mode = (activeCard?.getAttribute('data-mode') || this.selectedScreenshotMode || 'current') as ScreenshotMode;

    try {
      const result = this.app.service.captureScreenshots(mode, rawFilename);
      this.closeScreenshotDialog();
      this.app.triggerDownloadBlob(result.blob, result.filename);

      if (result.count === 1) {
        this.app.showToast(`Screenshot "${result.filename}" downloaded.`, 'success');
      } else {
        this.app.showToast(`${result.count}-direction screenshots downloaded as "${result.filename}".`, 'success');
      }
    } catch (err: any) {
      console.error('[MeshEditorApp] Screenshot capture failed:', err);
      this.closeScreenshotDialog();
      this.app.showToast(`Screenshot failed: ${err?.message || err}`, 'error');
    }
  }
}
