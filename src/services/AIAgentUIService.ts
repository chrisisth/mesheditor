import { marked } from 'marked';
import { AI_PROTOCOL_INFO, resolveProtocol } from '../AIAgentService';
import { AI_CHAT_EMPTY_HTML } from '../template';
import {
  AI_QUICK_PROMPTS,
  AIQuickPrompt,
  getAllQuickPrompts,
  getQuickPromptById,
  normalizePromptImageUrl,
} from '../tools/editor/aiQuickPrompts';
import type { AI3DPipelineId, AIAgentProtocol, AIAgentTokenUsage, AIAgentToolExecutionStep } from '../types';
import type { MeshEditorAppHost } from './MeshEditorAppHost';
import { PromptHistoryStore } from './PromptHistoryStore';

export class AIAgentUIService {
  public aiPendingImages: string[] = [];
  public aiAbortController: AbortController | null = null;
  public isAIGenerating: boolean = false;
  public initialChatEmptyHtml: string = '';
  private speechRecognition: any = null;
  private isRecordingSpeech: boolean = false;
  private speechInitialPrompt: string = '';
  private hasInitializedImagePreviewModal: boolean = false;
  private supportsDisplayTransitionCache: boolean | undefined;
  private stepErrorPopoverEl: HTMLElement | null = null;
  private tokenCostPopoverEl: HTMLElement | null = null;
  public syncAIAgentImageGenUI: (() => void) | null = null;
  public readonly promptHistoryStore = new PromptHistoryStore();
  private promptHistoryCursor: number = -1;
  private promptHistoryDraft: { prompt: string; images: string[] } | null = null;

  constructor(private readonly app: MeshEditorAppHost) {}

  public dispose(): void {
    this.stopSpeechRecognition();
    this.hideStepErrorPopover();
    this.stepErrorPopoverEl?.remove();
    this.stepErrorPopoverEl = null;
    this.hideTokenCostPopover();
    this.tokenCostPopoverEl?.remove();
    this.tokenCostPopoverEl = null;
    void this.closeAIImagePreview(true);
  }

  public renderAISkills(): void {
    const skillsList = this.app.getElement<HTMLElement>('aiSkillsList');
    if (!skillsList) return;
    const skills = this.app.service.aiAgent.getSkills();
    skillsList.innerHTML = '';
    for (const skill of skills) {
      const checked = skill.enabled;
      const label = document.createElement('label');
      label.className = 'ai-skill-item';
      label.title = skill.description;
      label.innerHTML = `
        <input type="checkbox" data-skill-id="${skill.id}" ${checked ? 'checked' : ''} />
        <span class="ai-skill-info">
          <span class="ai-skill-name">${skill.name}</span>
          <span class="ai-skill-desc">${skill.description}</span>
        </span>
      `;
      const checkbox = label.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
      checkbox?.addEventListener('change', () => {
        this.app.service.aiAgent.setSkillEnabled(skill.id, !!checkbox.checked);
        this.syncPipelineCardsToCustom();
      });
      skillsList.appendChild(label);
    }
  }

  public renderAIToolSet(): void {
    const toolList = this.app.getElement<HTMLElement>('aiToolSetList');
    const countEl = this.app.getElement<HTMLElement>('aiToolSetCount');
    const tools = this.app.service.aiAgent.getToolDefinitions();
    const enabledCount = tools.filter((t) => t.enabled).length;
    if (countEl) {
      countEl.textContent = `(${enabledCount} / ${tools.length} enabled)`;
    }
    if (!toolList) return;
    toolList.innerHTML = '';
    for (const tool of tools) {
      const label = document.createElement('label');
      label.className = 'ai-skill-item';
      label.title = tool.description;
      const coreBadge = tool.isCore
        ? ' <span style="font-size: 10px; opacity: 0.75; font-weight: 500;">(Core)</span>'
        : '';
      label.innerHTML = `
        <input type="checkbox" data-tool-name="${tool.name}" ${tool.enabled ? 'checked' : ''} />
        <span class="ai-skill-info">
          <span class="ai-skill-name">${tool.name}${coreBadge}</span>
          <span class="ai-skill-desc">${tool.description}</span>
        </span>
      `;
      const checkbox = label.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
      checkbox?.addEventListener('change', () => {
        this.app.service.aiAgent.setToolEnabled(tool.name, !!checkbox.checked);
        this.syncPipelineCardsToCustom();
        if (countEl) {
          const updated = this.app.service.aiAgent.getToolDefinitions();
          countEl.textContent = `(${updated.filter((t) => t.enabled).length} / ${updated.length} enabled)`;
        }
      });
      toolList.appendChild(label);
    }
  }

  private syncPipelineCardsToCustom(): void {
    for (const pid of ['fast', 'standard', 'neural', 'full']) {
      const card = this.app.getElement<HTMLButtonElement>(`btnAIPipeline_${pid}`);
      card?.classList.remove('active');
      card?.setAttribute('aria-pressed', 'false');
    }
    const customBadge = this.app.getElement<HTMLElement>('aiPipelineCustomBadge');
    if (customBadge) customBadge.style.display = 'inline-flex';
    const pipelineSelect = this.app.getElement<HTMLSelectElement>('aiPipelineSelect');
    if (pipelineSelect) pipelineSelect.value = 'custom';
  }

  public refreshAIEndpointBadge(): void {
    const endpointBadge =
      this.app.getElement<HTMLElement>('aiEndpointSummaryText') || this.app.getElement<HTMLElement>('aiEndpointBadge');
    const endpointDot = this.app.getElement<HTMLElement>('aiEndpointStatusDot');
    const cfg = this.app.service.aiAgent.getConfig();
    const protocol = resolveProtocol(cfg);
    const isAgy =
      cfg.baseUrl.includes('/api/antigravity') ||
      cfg.baseUrl.includes('localhost:8787') ||
      cfg.baseUrl.includes('127.0.0.1:8787');
    const isCopilotCli = cfg.baseUrl.includes('/api/copilot');
    const isCliBridge =
      cfg.baseUrl.includes('/api/cli') ||
      cfg.baseUrl.includes('localhost:8788') ||
      cfg.baseUrl.includes('127.0.0.1:8788');
    let host = isCopilotCli ? 'Copilot CLI' : isAgy ? 'Antigravity' : isCliBridge ? 'CLI Bridge' : cfg.baseUrl;
    if (!isAgy && !isCopilotCli && !isCliBridge) {
      try {
        const u = new URL(cfg.baseUrl);
        host = u.host;
      } catch {
        // Keep raw string if not a valid URL
      }
    }
    const isLocal = isAgy || isCopilotCli || isCliBridge || host.includes('localhost') || host.includes('127.0.0.1');
    const hasKey = !!cfg.apiKey || isLocal;
    const accessLabel = isCopilotCli
      ? 'Copilot CLI'
      : isAgy
        ? 'Antigravity'
        : isCliBridge
          ? 'CLI Bridge'
          : protocol !== 'openai'
            ? AI_PROTOCOL_INFO[protocol]?.shortBadge || host
            : host;
    if (endpointBadge) {
      const summaryText = `${accessLabel} - ${cfg.model}`;
      endpointBadge.textContent = summaryText;
      endpointBadge.title = summaryText;
    }
    if (endpointDot) {
      endpointDot.classList.toggle('is-ready', hasKey);
    }
  }

  public copyToClipboard(text: string, button?: HTMLElement): void {
    if (!text) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).catch(() => {
        this.fallbackCopyToClipboard(text);
      });
    } else {
      this.fallbackCopyToClipboard(text);
    }
    if (button) {
      button.classList.add('is-copied');
      const icon = button.querySelector('i');
      if (icon) {
        icon.setAttribute('data-lucide', 'check');
        if (typeof (window as any).lucide?.createIcons === 'function') {
          (window as any).lucide.createIcons();
        }
      }
      setTimeout(() => {
        button.classList.remove('is-copied');
        if (icon) {
          icon.setAttribute('data-lucide', 'copy');
          if (typeof (window as any).lucide?.createIcons === 'function') {
            (window as any).lucide.createIcons();
          }
        }
      }, 1500);
    }
    this.app.showToast('Copied to clipboard!', 'info');
  }

  private fallbackCopyToClipboard(text: string): void {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      // ignore
    }
  }

  public initAIAgentUI(): void {
    const promptInput = this.app.getElement<HTMLTextAreaElement>('aiPromptInput');
    const imageFileInput = this.app.getElement<HTMLInputElement>('aiImageFileInput');
    const chatLog = this.app.getElement<HTMLElement>('aiChatLog');
    const createTexturesCheckQuick = this.app.getElement<HTMLInputElement>('aiCreateTexturesCheckQuick');
    const createNormalMapsCheckQuick = this.app.getElement<HTMLInputElement>('aiCreateNormalMapsCheckQuick');
    const visualCritiqueCheckQuick = this.app.getElement<HTMLInputElement>('aiVisualCritiqueCheckQuick');
    const checkZFightingCheckQuick = this.app.getElement<HTMLInputElement>('aiCheckZFightingCheckQuick');
    const pipelineSelect = this.app.getElement<HTMLSelectElement>('aiPipelineSelect');

    if (chatLog) {
      if (!chatLog.innerHTML.trim()) {
        chatLog.innerHTML = AI_CHAT_EMPTY_HTML;
      }
      this.initialChatEmptyHtml = chatLog.innerHTML;
    }

    const initialConfig = this.app.service.aiAgent.getConfig();
    if (createTexturesCheckQuick) createTexturesCheckQuick.checked = initialConfig.createTextures !== false;
    if (createNormalMapsCheckQuick) createNormalMapsCheckQuick.checked = initialConfig.createNormalMaps !== false;
    if (visualCritiqueCheckQuick) visualCritiqueCheckQuick.checked = !!initialConfig.visualCritique;
    if (checkZFightingCheckQuick) checkZFightingCheckQuick.checked = !!initialConfig.checkZFighting;
    if (pipelineSelect) {
      pipelineSelect.value = this.app.service.aiAgent.getActivePipeline();
      pipelineSelect.addEventListener('change', () => {
        const selected = (pipelineSelect.value || 'fast') as AI3DPipelineId;
        this.app.service.aiAgent.setSessionPipeline(selected);
        if (visualCritiqueCheckQuick) {
          visualCritiqueCheckQuick.checked = this.app.service.aiAgent.getEffectiveVisualCritique();
        }
        if (checkZFightingCheckQuick) {
          checkZFightingCheckQuick.checked = this.app.service.aiAgent.getEffectiveCheckZFighting();
        }
        this.renderAISkills();
        this.renderAIToolSet();
      });
    }

    // Inform users when Script-First was automatically selected as the default pipeline
    const NOTICE_DISMISSED_KEY = 'mesheditor_script_first_notice_dismissed';
    const pipelineNotice = this.app.getElement<HTMLElement>('aiPipelineDefaultNotice');
    const btnNoticeSettings = this.app.getElement<HTMLButtonElement>('btnAIPipelineNoticeSettings');
    const btnDismissNotice = this.app.getElement<HTMLButtonElement>('btnDismissAIPipelineNotice');
    const dismissPipelineNotice = () => {
      if (pipelineNotice) pipelineNotice.style.display = 'none';
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(NOTICE_DISMISSED_KEY, '1');
        } catch {
          // ignore
        }
      }
    };
    const isNoticeDismissed =
      typeof localStorage !== 'undefined' && localStorage.getItem(NOTICE_DISMISSED_KEY) === '1';
    if (pipelineNotice && this.app.service.aiAgent.pipelineWasUnsetOnLoad && !isNoticeDismissed) {
      pipelineNotice.style.display = 'flex';
    }
    btnDismissNotice?.addEventListener('click', dismissPipelineNotice);
    btnNoticeSettings?.addEventListener('click', () => {
      dismissPipelineNotice();
      this.app.openSettingsModal('ai');
    });

    createTexturesCheckQuick?.addEventListener('change', () => {
      this.app.service.aiAgent.saveConfig({ createTextures: !!createTexturesCheckQuick.checked });
      this.app.syncAISettingsControlsUI?.();
      this.refreshAIEndpointBadge();
    });

    createNormalMapsCheckQuick?.addEventListener('change', () => {
      this.app.service.aiAgent.saveConfig({ createNormalMaps: !!createNormalMapsCheckQuick.checked });
      this.app.syncAISettingsControlsUI?.();
      this.refreshAIEndpointBadge();
    });

    visualCritiqueCheckQuick?.addEventListener('change', () => {
      this.app.service.aiAgent.saveConfig({ visualCritique: !!visualCritiqueCheckQuick.checked });
      this.app.syncAISettingsControlsUI?.();
      this.refreshAIEndpointBadge();
    });

    checkZFightingCheckQuick?.addEventListener('change', () => {
      this.app.service.aiAgent.saveConfig({ checkZFighting: !!checkZFightingCheckQuick.checked });
      this.app.syncAISettingsControlsUI?.();
      this.refreshAIEndpointBadge();
    });

    this.refreshAIEndpointBadge();
    this.initTokenUsageUI();
    this.refreshTokenUsageUI();

    this.app.getElement('btnOpenAISettingsInline')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.openSettingsModal('ai');
    });

    // Initialize AI Quick Prompts select-like dropdown from JS array
    this.initAIQuickPrompts();

    // Initialize AI Image Preview Lightbox modal
    this.ensureAIImagePreviewModal();

    // Load persisted prompt history (text + images) from IndexedDB
    void this.promptHistoryStore.init();

    // Image attachments (Upload File, Capture 3D Viewport, Paste)
    this.app.getElement('btnAIAttachImage')?.addEventListener('click', () => {
      imageFileInput?.click();
    });

    imageFileInput?.addEventListener('change', (e) => {
      const files = (e.target as HTMLInputElement).files;
      if (!files || files.length === 0) return;
      Array.from(files).forEach((file) => {
        if (!file.type.startsWith('image/')) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            this.aiPendingImages.push(reader.result);
            this.renderAIAttachments();
          }
        };
        reader.readAsDataURL(file);
      });
      imageFileInput.value = '';
    });

    this.app.getElement('btnAICaptureView')?.addEventListener('click', () => {
      const dataUrl = this.app.service.aiAgent.captureViewportDataUrl();
      if (dataUrl) {
        this.aiPendingImages.push(dataUrl);
        this.renderAIAttachments();
        this.app.showToast('Captured 3D viewport snapshot for AI Agent.', 'info');
      } else {
        this.app.showToast('Could not capture viewport image.', 'warning');
      }
    });

    promptInput?.addEventListener('paste', (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                this.aiPendingImages.push(reader.result);
                this.renderAIAttachments();
              }
            };
            reader.readAsDataURL(file);
          }
        }
      }
    });

    // Prompting Guide & Tools Directory buttons
    this.app.getElement('btnAIPromptHelp')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.showPromptHelp('guide');
    });

    this.app.getElement('btnAIPromptHelpHeader')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.showPromptHelp('guide');
    });

    // Speech-to-Text Voice Recording
    this.app.getElement('btnAIRecordSpeech')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleSpeechRecognition();
    });

    // Clear chat history
    this.app.getElement('btnAIClearChat')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.app.service.aiAgent.clearChatHistory();
      this.refreshTokenUsageUI();
      this.hideTokenCostPopover();
      const chatLog = this.app.getElement('aiChatLog');
      if (chatLog) {
        chatLog.innerHTML = this.initialChatEmptyHtml || AI_CHAT_EMPTY_HTML;
      }
      this.app.showToast('AI Agent chat history cleared.', 'info');
    });

    // Generate & Stop buttons
    this.app.getElement('btnAIGenerate')?.addEventListener('click', () => {
      this.runAIAgentPrompt();
    });

    this.app.getElement('btnAIStop')?.addEventListener('click', () => {
      this.stopAIGeneration();
    });

    promptInput?.addEventListener('input', () => {
      this.promptHistoryCursor = -1;
      this.promptHistoryDraft = null;
    });

    promptInput?.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Enter' && (!e.shiftKey || e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        this.runAIAgentPrompt();
        return;
      }

      if (e.key === 'ArrowUp' && promptInput) {
        const entries = this.promptHistoryStore.getEntries();
        const canStartPaging = this.promptHistoryCursor === -1 && promptInput.value === '';
        if (entries.length > 0 && (this.promptHistoryCursor !== -1 || canStartPaging)) {
          e.preventDefault();
          if (this.promptHistoryCursor === -1) {
            this.promptHistoryDraft = {
              prompt: promptInput.value,
              images: [...this.aiPendingImages],
            };
            this.promptHistoryCursor = entries.length - 1;
          } else if (this.promptHistoryCursor > 0) {
            this.promptHistoryCursor -= 1;
          }
          const entry = entries[this.promptHistoryCursor];
          promptInput.value = entry.prompt;
          this.aiPendingImages = [...entry.images];
          this.renderAIAttachments();
        }
        return;
      }

      if (e.key === 'ArrowDown' && promptInput && this.promptHistoryCursor !== -1) {
        e.preventDefault();
        const entries = this.promptHistoryStore.getEntries();
        if (this.promptHistoryCursor < entries.length - 1) {
          this.promptHistoryCursor += 1;
          const entry = entries[this.promptHistoryCursor];
          promptInput.value = entry.prompt;
          this.aiPendingImages = [...entry.images];
          this.renderAIAttachments();
        } else {
          const draft = this.promptHistoryDraft || { prompt: '', images: [] };
          promptInput.value = draft.prompt;
          this.aiPendingImages = [...draft.images];
          this.renderAIAttachments();
          this.promptHistoryCursor = -1;
          this.promptHistoryDraft = null;
        }
      }
    });
  }

  private canTransitionDisplay(): boolean {
    if (this.supportsDisplayTransitionCache !== undefined) {
      return this.supportsDisplayTransitionCache;
    }
    if (
      typeof window === 'undefined' ||
      !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
      !document.body
    ) {
      return false;
    }
    const probe = document.createElement('div');
    probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = 'none';
    this.supportsDisplayTransitionCache = getComputedStyle(probe).display === 'block';
    probe.remove();
    return this.supportsDisplayTransitionCache;
  }

  private supportsTopLayerExit(): boolean {
    return Boolean(
      typeof window !== 'undefined' &&
        window.CSS?.supports?.('overlay', 'auto') &&
        this.canTransitionDisplay()
    );
  }

  private ensureAIImagePreviewModal(): HTMLDialogElement | null {
    let modal = this.app.getElement<HTMLDialogElement>('aiImagePreviewModal');
    if (!modal && typeof document !== 'undefined') {
      modal = document.createElement('dialog');
      modal.id = 'aiImagePreviewModal';
      modal.className = 'ai-image-preview-dialog';
      modal.setAttribute('closedby', 'any');
      modal.setAttribute('aria-labelledby', 'aiImagePreviewTitle');
      modal.innerHTML = `
        <div class="modal-header ai-image-preview-header">
          <div class="ai-image-preview-title-group">
            <h3 id="aiImagePreviewTitle">
              <i class="app-icon" data-lucide="image"></i>
              <span id="aiImagePreviewTitleText">Image Preview</span>
            </h3>
            <span id="aiImagePreviewMeta" class="ai-image-preview-meta"></span>
          </div>
          <button
            type="button"
            class="dialog-btn btn-close"
            id="btnCloseAIImagePreview"
            title="Close Preview"
            aria-label="Close Preview"
            autofocus
          >
            <i class="app-icon" data-lucide="x"></i>
          </button>
        </div>
        <div class="ai-image-preview-body">
          <img id="aiImagePreviewImg" class="ai-image-preview-img" src="" alt="Attached image preview" />
        </div>
      `;
      (this.app.rootContainer || document.body).appendChild(modal);
    }

    if (modal && !this.hasInitializedImagePreviewModal) {
      this.hasInitializedImagePreviewModal = true;
      const closeBtn = modal.querySelector<HTMLButtonElement>('#btnCloseAIImagePreview');
      closeBtn?.addEventListener('click', () => {
        void this.closeAIImagePreview();
      });

      modal.addEventListener('close', () => {
        modal!.returnValue = '';
        modal!.removeAttribute('data-closing');
      });

      modal.addEventListener('cancel', (event) => {
        if (!this.supportsTopLayerExit()) {
          event.preventDefault();
          void this.closeAIImagePreview();
        }
      });

      // Fallback light-dismiss for browsers without native closedby support
      if (typeof HTMLDialogElement !== 'undefined' && !('closedBy' in HTMLDialogElement.prototype)) {
        const isOutside = (e: PointerEvent) => {
          const rect = modal!.getBoundingClientRect();
          return (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          );
        };
        let pressedOutside = false;
        modal.addEventListener('pointerdown', (e) => {
          pressedOutside = isOutside(e);
        });
        modal.addEventListener('pointerup', (e) => {
          if (pressedOutside && isOutside(e)) {
            void this.closeAIImagePreview();
          }
        });
      }
    }

    return modal;
  }

  public openAIImagePreview(src: string, title?: string): void {
    if (!src) return;
    const modal = this.ensureAIImagePreviewModal();
    if (!modal) return;

    modal.removeAttribute('data-closing');

    const titleTextEl = modal.querySelector<HTMLElement>('#aiImagePreviewTitleText');
    const metaEl = modal.querySelector<HTMLElement>('#aiImagePreviewMeta');
    const imgEl = modal.querySelector<HTMLImageElement>('#aiImagePreviewImg');

    const resolvedTitle = title?.trim() || 'Image Preview';
    if (titleTextEl) {
      titleTextEl.textContent = resolvedTitle;
    }
    if (metaEl) {
      metaEl.textContent = '';
    }
    if (imgEl) {
      const updateDimensions = () => {
        if (metaEl && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
          metaEl.textContent = `${imgEl.naturalWidth} × ${imgEl.naturalHeight}`;
        }
      };
      imgEl.onload = updateDimensions;
      imgEl.alt = resolvedTitle;
      imgEl.src = src;
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        updateDimensions();
      }
    }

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

    this.app.refreshIcons(modal);
  }

  public async closeAIImagePreview(immediate = false): Promise<void> {
    const modal = this.app.getElement<HTMLDialogElement>('aiImagePreviewModal');
    if (!modal) return;
    const isOpen = Boolean(modal.open || modal.hasAttribute('open'));
    if (!isOpen) return;

    if (!immediate && !this.supportsTopLayerExit()) {
      modal.setAttribute('data-closing', '');
      const animations = typeof modal.getAnimations === 'function' ? modal.getAnimations({ subtree: true }) : [];
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 2000)),
        ]);
      }
      if (!modal.hasAttribute('data-closing')) return;
      modal.removeAttribute('data-closing');
    } else {
      modal.removeAttribute('data-closing');
    }

    if (typeof modal.close === 'function') {
      try {
        if (modal.open) {
          modal.close();
        } else {
          modal.removeAttribute('open');
        }
      } catch {
        modal.removeAttribute('open');
      }
    } else {
      modal.removeAttribute('open');
    }
  }

  public renderAIAttachments(): void {
    const bar = this.app.getElement('aiImageAttachmentsBar');
    if (!bar) return;

    if (this.aiPendingImages.length === 0) {
      bar.style.display = 'none';
      bar.innerHTML = '';
      return;
    }

    bar.style.display = 'flex';
    bar.innerHTML = '';
    this.aiPendingImages.forEach((dataUrl, idx) => {
      const label = `Reference ${idx + 1}`;
      const thumb = document.createElement('div');
      thumb.className = 'ai-attachment-thumb';

      const previewBtn = document.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'ai-attachment-preview-btn';
      previewBtn.title = `Preview ${label}`;
      previewBtn.setAttribute('aria-label', `Preview ${label}`);

      const img = document.createElement('img');
      img.src = dataUrl;
      img.alt = label;
      previewBtn.appendChild(img);
      previewBtn.addEventListener('click', () => {
        this.openAIImagePreview(dataUrl, label);
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'ai-attachment-remove';
      removeBtn.title = 'Remove image';
      removeBtn.setAttribute('aria-label', `Remove ${label}`);
      removeBtn.innerHTML = '&times;';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.aiPendingImages.splice(idx, 1);
        this.renderAIAttachments();
      });

      thumb.appendChild(previewBtn);
      thumb.appendChild(removeBtn);
      bar.appendChild(thumb);
    });
  }

  public getQuickPrompts(): AIQuickPrompt[] {
    return getAllQuickPrompts();
  }

  public initAIQuickPrompts(): void {
    const container = this.app.getElement('aiQuickPrompts');
    if (!container) return;

    const wrapper = this.app.getElement('aiQuickSelectWrapper');
    const selectBtn = this.app.getElement<HTMLButtonElement>('btnAIQuickSelect');
    const menu = this.app.getElement('aiQuickPromptMenu');
    const nativeSelect = this.app.getElement<HTMLSelectElement>('aiQuickPromptSelect');
    const textEl = this.app.getElement('aiQuickSelectText');
    const thumbWrap = this.app.getElement('aiQuickSelectThumb');
    const thumbImg = this.app.getElement<HTMLImageElement>('aiQuickSelectThumbImg');
    const iconEl = this.app.getElement('aiQuickSelectIcon');
    const promptInput = this.app.getElement<HTMLTextAreaElement>('aiPromptInput');

    if (!menu) return;

    // Render quick prompt items from the central JS array
    const prompts = getAllQuickPrompts();
    menu.innerHTML = '';
    if (nativeSelect) {
      nativeSelect.innerHTML = '<option value="">Quick Prompts (Examples)...</option>';
    }

    // Top clear/reset option in menu
    const resetItem = document.createElement('button');
    resetItem.type = 'button';
    resetItem.className = 'ai-quick-menu-item';
    resetItem.style.borderBottom = '1px solid rgba(255, 255, 255, 0.08)';
    resetItem.style.marginBottom = '2px';
    resetItem.innerHTML = `
      <div class="ai-quick-item-thumb" style="width: 28px; height: 28px;">
        <span class="ai-quick-item-thumb-placeholder" style="color: var(--text-secondary); font-size: 14px;">&times;</span>
      </div>
      <div class="ai-quick-item-info">
        <div class="ai-quick-item-title" style="color: var(--text-secondary);">Clear / Reset Selection</div>
      </div>
    `;
    resetItem.addEventListener('click', (e) => {
      e.stopPropagation();
      if (promptInput) promptInput.value = '';
      this.aiPendingImages = [];
      this.renderAIAttachments();
      if (textEl) textEl.textContent = 'Quick Prompts (Examples)...';
      if (thumbWrap) thumbWrap.style.display = 'none';
      if (iconEl) iconEl.style.display = '';
      if (nativeSelect) nativeSelect.value = '';
      menu.querySelectorAll('.ai-quick-menu-item').forEach((i) => i.classList.remove('active'));
      wrapper?.classList.remove('open');
      menu.style.display = 'none';
      selectBtn?.setAttribute('aria-expanded', 'false');
    });
    menu.appendChild(resetItem);

    const applyPrompt = (prompt: AIQuickPrompt, itemEl?: HTMLElement) => {
      if (promptInput) {
        promptInput.value = prompt.prompt;
        promptInput.focus();
      }

      // Handle image attachment with normalized URL
      const primaryImage = normalizePromptImageUrl(prompt.image);
      const rawImages = prompt.images && prompt.images.length > 0 ? prompt.images : (primaryImage ? [primaryImage] : []);
      if (rawImages.length > 0) {
        const toAttach = rawImages.map((u) => normalizePromptImageUrl(u) || u);
        this.aiPendingImages = [...toAttach];
        this.renderAIAttachments();
      }

      // Update select trigger button UI
      if (textEl) {
        textEl.textContent = `[${prompt.tag}] ${prompt.title}`;
      }
      if (primaryImage && thumbWrap && thumbImg) {
        thumbImg.src = primaryImage;
        thumbWrap.style.display = 'flex';
        if (iconEl) iconEl.style.display = 'none';
      } else {
        if (thumbWrap) thumbWrap.style.display = 'none';
        if (iconEl) iconEl.style.display = '';
      }

      if (nativeSelect) {
        nativeSelect.value = prompt.id;
      }

      // Update active highlight in menu
      menu.querySelectorAll('.ai-quick-menu-item').forEach((i) => i.classList.remove('active'));
      if (itemEl) {
        itemEl.classList.add('active');
      }

      // Close dropdown
      wrapper?.classList.remove('open');
      menu.style.display = 'none';
      selectBtn?.setAttribute('aria-expanded', 'false');
    };

    prompts.forEach((prompt) => {
      // 1. Add to native select for accessibility & syncing
      if (nativeSelect) {
        const opt = document.createElement('option');
        opt.value = prompt.id;
        opt.textContent = `[${prompt.tag}] ${prompt.title}`;
        nativeSelect.appendChild(opt);
      }

      // 2. Add to custom dropdown menu
      const resolvedImg = normalizePromptImageUrl(prompt.image);
      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.className = 'ai-quick-menu-item ai-prompt-chip';
      itemBtn.setAttribute('data-id', prompt.id);
      itemBtn.setAttribute('data-technique', prompt.technique);
      itemBtn.setAttribute('data-prompt', prompt.prompt);
      if (resolvedImg) itemBtn.setAttribute('data-image', resolvedImg);
      itemBtn.title = `${prompt.title}: ${prompt.description}`;
      itemBtn.setAttribute('role', 'option');

      const thumbHtml = resolvedImg
        ? `<img src="${resolvedImg}" alt="${prompt.title}" onerror="this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.style.display='flex';" /><span class="ai-quick-item-thumb-placeholder" style="display: none;">${prompt.tag}</span>`
        : `<span class="ai-quick-item-thumb-placeholder">${prompt.tag}</span>`;

      itemBtn.innerHTML = `
        <div class="ai-quick-item-thumb">
          ${thumbHtml}
        </div>
        <div class="ai-quick-item-info">
          <div class="ai-quick-item-header">
            <span class="ai-quick-item-badge">${prompt.tag}</span>
            <span class="ai-quick-item-title">${prompt.title}</span>
            ${resolvedImg ? '<span class="ai-quick-item-img-tag" title="Includes reference image">IMG</span>' : ''}
          </div>
          <div class="ai-quick-item-desc">${prompt.description}</div>
        </div>
      `;

      itemBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        applyPrompt(prompt, itemBtn);
      });

      menu.appendChild(itemBtn);
    });

    // Toggle dropdown open/close on trigger button click
    selectBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = wrapper?.classList.contains('open') || menu.style.display === 'flex';
      if (isOpen) {
        wrapper?.classList.remove('open');
        menu.style.display = 'none';
        selectBtn.setAttribute('aria-expanded', 'false');
      } else {
        wrapper?.classList.add('open');
        menu.style.display = 'flex';
        selectBtn.setAttribute('aria-expanded', 'true');
      }
    });

    // Close on click outside
    this.app.addGlobalListener(document, 'click', (e) => {
      if (wrapper && !wrapper.contains(e.target as unknown as HTMLElement)) {
        wrapper.classList.remove('open');
        menu.style.display = 'none';
        selectBtn?.setAttribute('aria-expanded', 'false');
      }
    });

    // Native select change sync
    nativeSelect?.addEventListener('change', () => {
      const selected = getQuickPromptById(nativeSelect.value);
      if (selected) {
        const itemEl = menu.querySelector<HTMLElement>(`[data-id="${selected.id}"]`) || undefined;
        applyPrompt(selected, itemEl);
      }
    });
  }

  public escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  public toggleSpeechRecognition(): void {
    if (this.isRecordingSpeech) {
      this.stopSpeechRecognition();
      return;
    }
    this.startSpeechRecognition();
  }

  private startSpeechRecognition(): void {
    const SpeechRecognitionClass =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    if (!SpeechRecognitionClass) {
      this.app.showToast('Speech recognition is not supported in this browser.', 'warning');
      return;
    }

    const promptInput = this.app.getElement<HTMLTextAreaElement>('aiPromptInput');
    const btnRecord = this.app.getElement<HTMLButtonElement>('btnAIRecordSpeech');

    try {
      const recognition = new SpeechRecognitionClass();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang =
        typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

      this.speechInitialPrompt = promptInput?.value || '';

      recognition.onstart = () => {
        this.isRecordingSpeech = true;
        if (btnRecord) {
          btnRecord.classList.add('btn-recording');
          btnRecord.title = 'Listening... Speak into your microphone (click to stop)';
          const label = btnRecord.querySelector('.btn-label');
          if (label) label.textContent = 'Listening...';
        }
        this.app.showToast('Listening... Speak into your microphone.', 'info');
      };

      recognition.onresult = (event: any) => {
        let interimTranscript = '';
        let finalTranscript = '';

        if (event && event.results) {
          for (let i = 0; i < event.results.length; ++i) {
            const res = event.results[i];
            if (res && res[0]) {
              if (res.isFinal) {
                finalTranscript += res[0].transcript;
              } else {
                interimTranscript += res[0].transcript;
              }
            }
          }
        }

        const spoken = (finalTranscript + ' ' + interimTranscript).trim();
        if (promptInput) {
          const base = this.speechInitialPrompt.trim();
          promptInput.value = base ? `${base} ${spoken}` : spoken;
          promptInput.scrollTop = promptInput.scrollHeight;
        }
      };

      recognition.onerror = (event: any) => {
        const errType = event?.error;
        console.warn('[AI Speech Recognition] Error:', errType);
        if (errType === 'not-allowed') {
          this.app.showToast('Microphone access was denied.', 'error');
        } else if (errType !== 'no-speech' && errType !== 'aborted') {
          this.app.showToast(`Speech recognition error: ${errType || 'unknown'}`, 'warning');
        }
        this.stopSpeechRecognition();
      };

      recognition.onend = () => {
        this.cleanupSpeechRecognitionUI();
      };

      this.speechRecognition = recognition;
      recognition.start();
    } catch (err: any) {
      console.error('[AI Speech Recognition] Failed to start:', err);
      this.app.showToast('Failed to start speech recognition.', 'error');
      this.cleanupSpeechRecognitionUI();
    }
  }

  public stopSpeechRecognition(): void {
    if (this.speechRecognition) {
      try {
        this.speechRecognition.stop();
      } catch {
        // ignore
      }
    }
    this.cleanupSpeechRecognitionUI();
  }

  private cleanupSpeechRecognitionUI(): void {
    this.isRecordingSpeech = false;
    this.speechRecognition = null;
    const btnRecord = this.app.getElement<HTMLButtonElement>('btnAIRecordSpeech');
    if (btnRecord) {
      btnRecord.classList.remove('btn-recording');
      btnRecord.title = 'Voice: Record prompt using Speech-to-Text';
      const label = btnRecord.querySelector('.btn-label');
      if (label) label.textContent = 'Voice';
    }
  }

  public async runAIAgentPrompt(promptOverride?: string): Promise<void> {
    if (this.isAIGenerating) {
      return;
    }
    if (this.isRecordingSpeech) {
      this.stopSpeechRecognition();
    }
    const promptInput = this.app.getElement<HTMLTextAreaElement>('aiPromptInput');
    const endpointInput = this.app.getElement<HTMLInputElement>('aiEndpointUrlInput');
    const apiKeyInput = this.app.getElement<HTMLInputElement>('aiApiKeyInput');
    const modelInput = this.app.getElement<HTMLInputElement>('aiModelInput');
    const chatLog = this.app.getElement<HTMLElement>('aiChatLog');
    const btnGenerate = this.app.getElement<HTMLButtonElement>('btnAIGenerate');
    const btnStop = this.app.getElement<HTMLButtonElement>('btnAIStop');
    const actionModeSelect = this.app.getElement<HTMLSelectElement>('aiActionModeSelect');
    const pipelineSelect = this.app.getElement<HTMLSelectElement>('aiPipelineSelect');
    const includeViewportCheck = this.app.getElement<HTMLInputElement>('aiIncludeViewportCheck');
    const visualCritiqueCheckQuick = this.app.getElement<HTMLInputElement>('aiVisualCritiqueCheckQuick');
    const checkZFightingCheckQuick = this.app.getElement<HTMLInputElement>('aiCheckZFightingCheckQuick');

    const promptText = (promptOverride !== undefined ? promptOverride : promptInput?.value || '').trim();
    const images = [...this.aiPendingImages];

    if (!promptText && images.length === 0) {
      this.app.showToast('Please enter a prompt or attach a reference image.', 'warning');
      return;
    }

    // Save prompt + attached images to IndexedDB history and reset paging cursor
    void this.promptHistoryStore.addEntry(promptText, images);
    this.promptHistoryCursor = -1;
    this.promptHistoryDraft = null;

    // Sync any edits in the settings inputs before calling the endpoint
    const protocolSelect = this.app.getElement<HTMLSelectElement>('aiProtocolSelect');
    if (endpointInput?.value.trim() || modelInput?.value.trim() || apiKeyInput?.value !== undefined) {
      const updatedCfg = this.app.service.aiAgent.saveConfig({
        protocol: (protocolSelect?.value || this.app.service.aiAgent.getConfig().protocol) as AIAgentProtocol,
        baseUrl: endpointInput?.value.trim() || this.app.service.aiAgent.getConfig().baseUrl,
        apiKey: apiKeyInput ? apiKeyInput.value.trim() : this.app.service.aiAgent.getConfig().apiKey,
        model: modelInput?.value.trim() || this.app.service.aiAgent.getConfig().model,
      });
      if (endpointInput) endpointInput.value = updatedCfg.baseUrl;
      if (modelInput) modelInput.value = updatedCfg.model;
      this.refreshAIEndpointBadge();
    }

    if (promptInput && promptOverride === undefined) {
      promptInput.value = '';
    }
    this.aiPendingImages = [];
    this.renderAIAttachments();

    // Remove empty state or welcome banner if present
    chatLog?.querySelector('.ai-chat-empty, .ai-chat-welcome')?.remove();

    // Append user bubble
    if (chatLog) {
      const userEl = document.createElement('div');
      userEl.className = 'ai-msg ai-msg-user';
      const userHeader = document.createElement('div');
      userHeader.className = 'ai-msg-header';
      userHeader.innerHTML = `
        <span class="ai-msg-role"><i class="app-icon" data-lucide="user"></i> You</span>
        <div class="ai-msg-header-right">
          <span class="ai-msg-time">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
          <button type="button" class="ai-msg-copy-btn" title="Copy prompt" aria-label="Copy prompt">
            <i class="app-icon" data-lucide="copy"></i>
          </button>
        </div>
      `;
      const copyUserBtn = userHeader.querySelector<HTMLButtonElement>('.ai-msg-copy-btn');
      copyUserBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.copyToClipboard(promptText, copyUserBtn);
      });
      userEl.appendChild(userHeader);

      if (images.length > 0) {
        const imgsDiv = document.createElement('div');
        imgsDiv.className = 'ai-msg-images';
        images.forEach((u, idx) => {
          const label = `Reference ${idx + 1}`;
          const previewBtn = document.createElement('button');
          previewBtn.type = 'button';
          previewBtn.className = 'ai-msg-image-btn';
          previewBtn.title = `Preview ${label}`;
          previewBtn.setAttribute('aria-label', `Preview ${label}`);

          const img = document.createElement('img');
          img.src = u;
          img.alt = label;
          previewBtn.appendChild(img);
          previewBtn.addEventListener('click', () => {
            this.openAIImagePreview(u, label);
          });

          imgsDiv.appendChild(previewBtn);
        });
        userEl.appendChild(imgsDiv);
      }

      const userTextDiv = document.createElement('div');
      userTextDiv.className = 'ai-msg-text';
      userTextDiv.innerHTML = marked.parse(promptText || '(Image-to-Mesh Reference)', {
        async: false,
        breaks: true,
        gfm: true,
      }) as string;
      userEl.appendChild(userTextDiv);
      chatLog.appendChild(userEl);
      chatLog.scrollTop = chatLog.scrollHeight;
    }

    // Create assistant progress bubble
    const assistantEl = document.createElement('div');
    assistantEl.className = 'ai-msg ai-msg-assistant';

    const assistantHeader = document.createElement('div');
    assistantHeader.className = 'ai-msg-header';
    assistantHeader.innerHTML = `
      <span class="ai-msg-role"><i class="app-icon" data-lucide="bot"></i> AI Mesh Agent</span>
      <div class="ai-msg-header-right">
        <span class="ai-msg-timer" id="aiMsgTimer">Thinking (0s)...</span>
        <button type="button" class="ai-msg-copy-btn" title="Copy response" aria-label="Copy response">
          <i class="app-icon" data-lucide="copy"></i>
        </button>
      </div>
    `;
    const copyAssistantBtn = assistantHeader.querySelector<HTMLButtonElement>('.ai-msg-copy-btn');
    assistantEl.appendChild(assistantHeader);

    // Active Skills Bar - instant feedback of loaded capabilities
    const activeSkills = this.app.service.aiAgent.getSkills().filter((s) => s.enabled);
    if (activeSkills.length > 0) {
      const skillsBar = document.createElement('div');
      skillsBar.className = 'ai-active-skills-bar';
      skillsBar.innerHTML = `
        <span class="ai-skills-pill-label"><i class="app-icon" data-lucide="sparkles"></i> Active Skills:</span>
        <div class="ai-skills-pills" style="display: inline-flex; flex-wrap: wrap; gap: 3px;">
          ${activeSkills.map((s) => `<span class="ai-skill-pill">${this.escapeHtml(s.name)}</span>`).join('')}
        </div>
      `;
      assistantEl.appendChild(skillsBar);
    }

    // Live Thinking & Reasoning Box
    const thinkingBox = document.createElement('div');
    thinkingBox.className = 'ai-thinking-box';
    thinkingBox.innerHTML = `
      <span class="ai-thinking-spinner"></span>
      <span class="ai-thinking-text">Connecting to endpoint & planning 3D operations...</span>
    `;
    assistantEl.appendChild(thinkingBox);

    const stepsContainer = document.createElement('div');
    stepsContainer.className = 'ai-msg-steps';
    const textContainer = document.createElement('div');
    textContainer.className = 'ai-msg-text';
    textContainer.style.display = 'none';

    assistantEl.appendChild(stepsContainer);
    assistantEl.appendChild(textContainer);
    chatLog?.appendChild(assistantEl);
    if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;

    // Refresh icons inside new bubbles
    if (typeof (window as any).lucide?.createIcons === 'function') {
      (window as any).lucide.createIcons();
    }

    copyAssistantBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      const rawText = assistantEl.getAttribute('data-raw-response') || textContainer.textContent || '';
      this.copyToClipboard(rawText, copyAssistantBtn);
    });

    const startTime = Date.now();
    const timerEl = assistantHeader.querySelector<HTMLElement>('#aiMsgTimer');
    const thinkingTextEl = thinkingBox.querySelector<HTMLElement>('.ai-thinking-text');
    const timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      if (timerEl) timerEl.textContent = `Thinking (${elapsed}s)...`;
      if (elapsed >= 12 && thinkingTextEl && thinkingTextEl.textContent?.includes('Connecting')) {
        thinkingTextEl.textContent = `Model reasoning & building 3D mesh operations (${elapsed}s)...`;
      }
    }, 1000);

    const stepElements = new Map<string, HTMLElement>();

    if (btnGenerate) btnGenerate.disabled = true;
    if (btnStop) btnStop.style.display = 'inline-flex';
    this.aiAbortController = new AbortController();
    this.setAIGeneratingState(true);

    try {
      const modeVal =
        actionModeSelect?.value === 'replace_scene' ? 'replace_scene' : 'create_or_update';
      const pipelineVal =
        (pipelineSelect?.value as AI3DPipelineId | undefined) || this.app.service.aiAgent.getActivePipeline();
      const result = await this.app.service.aiAgent.runPrompt({
        prompt: promptText || 'Build a 3D mesh matching the attached reference image.',
        images,
        mode: modeVal,
        pipeline: pipelineVal,
        includeViewportSnapshot: !!includeViewportCheck?.checked,
        visualCritique: visualCritiqueCheckQuick
          ? !!visualCritiqueCheckQuick.checked
          : this.app.service.aiAgent.getConfig().visualCritique,
        checkZFighting: checkZFightingCheckQuick
          ? !!checkZFightingCheckQuick.checked
          : this.app.service.aiAgent.getConfig().checkZFighting,
        signal: this.aiAbortController.signal,
        onStep: (step: AIAgentToolExecutionStep) => {
          const stepLabel = `Executing tool: ${step.toolName.replace(/^modeler_/, '')}...`;
          if (thinkingTextEl) {
            thinkingTextEl.textContent = stepLabel;
          }
          if (this.isAIGenerating) {
            this.app.showSceneLoader(stepLabel, 'AI MESH AGENT • LIVE SCENE GENERATION', {
              topHud: true,
              showStop: true,
            });
          }
          const isErr = !!step.isError;
          const statusClass = isErr ? 'error' : 'success';
          let stepEl = stepElements.get(step.id);
          if (!stepEl) {
            stepEl = document.createElement('div');
            stepEl.className = `ai-tool-step is-${statusClass}`;
            stepElements.set(step.id, stepEl);
            stepsContainer.appendChild(stepEl);
          } else {
            stepEl.className = `ai-tool-step is-${statusClass}`;
          }

          const iconSymbol = isErr ? '⚠' : '✓';
          const argSummary =
            step.args?.name ||
            step.args?.meshName ||
            step.args?.targetMeshName ||
            step.args?.materialName ||
            step.args?.shape ||
            '';
          stepEl.innerHTML = `
            <span class="ai-step-icon">${iconSymbol}</span>
            <span class="ai-step-name">${this.escapeHtml(step.toolName.replace(/^modeler_/, ''))}</span>
            <span class="ai-step-summary">${this.escapeHtml(String(argSummary))}</span>
            <span class="ai-step-duration">${step.durationMs ? `${step.durationMs}ms` : ''}</span>
          `;
          if (isErr) {
            const errDetail = this.extractStepErrorMessage(step.result);
            stepEl.dataset.errorDetail = errDetail;
            stepEl.setAttribute('tabindex', '0');
            stepEl.onmouseenter = () => this.showStepErrorPopover(stepEl!, step.toolName, errDetail);
            stepEl.onmouseleave = () => this.hideStepErrorPopover();
            stepEl.onfocus = () => this.showStepErrorPopover(stepEl!, step.toolName, errDetail);
            stepEl.onblur = () => this.hideStepErrorPopover();
          } else {
            delete stepEl.dataset.errorDetail;
            stepEl.removeAttribute('tabindex');
            stepEl.onmouseenter = null;
            stepEl.onmouseleave = null;
            stepEl.onfocus = null;
            stepEl.onblur = null;
          }
          if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
        },
        onStatus: (statusText: string) => {
          if (thinkingTextEl) {
            thinkingTextEl.textContent = statusText;
          }
          if (this.isAIGenerating) {
            this.app.showSceneLoader(statusText, 'AI MESH AGENT • LIVE SCENE GENERATION', {
              topHud: true,
              showStop: true,
            });
          }
          if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
        },
        onUsage: () => {
          this.refreshTokenUsageUI();
        },
      });

      clearInterval(timerInterval);
      const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      if (timerEl) timerEl.textContent = `Done in ${totalElapsed}s`;
      thinkingBox.remove();

      const responseMarkdown = result.content || 'Completed 3D mesh operations.';
      assistantEl.setAttribute('data-raw-response', responseMarkdown);
      textContainer.style.display = 'block';
      textContainer.innerHTML = marked.parse(responseMarkdown, {
        async: false,
        breaks: true,
        gfm: true,
      }) as string;

      if (result.usage && (result.usage.inputTokens > 0 || result.usage.outputTokens > 0)) {
        const tokenFooter = document.createElement('div');
        tokenFooter.className = 'ai-msg-token-footer';
        const tokenBadge = document.createElement('span');
        tokenBadge.className = 'ai-msg-token-badge';
        tokenBadge.dataset.inputTokens = String(result.usage.inputTokens);
        tokenBadge.dataset.outputTokens = String(result.usage.outputTokens);
        tokenBadge.innerHTML = `In: <strong>${result.usage.inputTokens.toLocaleString()}</strong> &middot; Out: <strong>${result.usage.outputTokens.toLocaleString()}</strong>`;
        const genUsage = { ...result.usage };
        tokenBadge.addEventListener('mouseenter', () => {
          this.showTokenCostPopover(tokenBadge, genUsage, 'Generation');
        });
        tokenBadge.addEventListener('mouseleave', () => this.hideTokenCostPopover());
        tokenBadge.addEventListener('focus', () => {
          this.showTokenCostPopover(tokenBadge, genUsage, 'Generation');
        });
        tokenBadge.addEventListener('blur', () => this.hideTokenCostPopover());
        tokenFooter.appendChild(tokenBadge);
        assistantEl.appendChild(tokenFooter);
      }
      this.refreshTokenUsageUI();

      if (modelInput) {
        modelInput.value = this.app.service.aiAgent.getConfig().model;
      }
      this.app.updateOutliner();
      this.app.updateMeshGUI();
      this.app.updateMaterialGUI();
      this.app.updateCSGGUI();
    } catch (err: any) {
      clearInterval(timerInterval);
      const totalElapsed = ((Date.now() - startTime) / 1000).toFixed(1);
      if (timerEl) timerEl.textContent = `Failed after ${totalElapsed}s`;
      thinkingBox.remove();

      assistantEl.classList.add('ai-msg-error');
      textContainer.style.display = 'block';
      const errMsg = err?.message || String(err);
      textContainer.textContent = `Error: ${errMsg}`;
      this.app.showToast(errMsg, 'error');

      // Automatically open endpoint settings if API key or connection failed
      // and surface the error inline inside the modal so it isn't hidden behind the backdrop.
      if (
        errMsg.includes('401') ||
        errMsg.includes('API key') ||
        errMsg.includes('Endpoint') ||
        /failed to fetch|networkerror|econnrefused|load failed/i.test(errMsg)
      ) {
        this.app.openSettingsModal('ai', {
          endpointFeedback: {
            message: errMsg,
            type: 'error',
          },
        });
      }
    } finally {
      this.aiAbortController = null;
      this.setAIGeneratingState(false);
      if (btnGenerate) btnGenerate.disabled = false;
      if (btnStop) btnStop.style.display = 'none';
      if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;
    }
  }

  public stopAIGeneration(): void {
    if (this.aiAbortController) {
      this.aiAbortController.abort();
      this.aiAbortController = null;
    }
  }

  public setAIGeneratingState(active: boolean): void {
    this.isAIGenerating = active;
    this.app.rootContainer?.classList.toggle('is-ai-scene-locked', active);

    if (active) {
      if (this.app.service.isPlaceModeActive) {
        this.app.service.cancelPlacementMode();
      }
      this.app.deactivateOtherExclusiveTools(null);
      this.app.service.setSceneInteractionLocked(true);
      this.app.updatePanelButtonStates();
      this.app.showSceneLoader('AI Agent working...', 'AI MESH AGENT • LIVE SCENE GENERATION', {
        topHud: true,
        showStop: true,
      });
      this.app.refreshIcons();
    } else {
      this.app.service.setSceneInteractionLocked(false);
      this.app.hideSceneLoader(true);
      this.app.sceneLoaderElement?.classList.remove('is-top-hud');
      if (this.app.statusIndicator) this.app.statusIndicator.classList.remove('busy');
      this.app.updateOutliner();
      this.app.updatePanelButtonStates();
    }
  }

  private extractStepErrorMessage(rawResult: string): string {
    const text = String(rawResult || '').trim();
    if (!text) return 'Tool execution failed.';
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed?.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
      if (typeof parsed?.message === 'string' && parsed.message.trim()) {
        return parsed.message.trim();
      }
    } catch {
      // Plain text error
    }
    return text;
  }

  private showStepErrorPopover(anchorEl: HTMLElement, toolName: string, errorMessage: string): void {
    if (!this.stepErrorPopoverEl) {
      const el = document.createElement('div');
      el.id = 'aiStepErrorPopover';
      el.className = 'ai-step-error-popover';
      el.setAttribute('role', 'tooltip');
      el.style.display = 'none';
      const host = this.app.rootContainer || document.body;
      host.appendChild(el);
      this.stepErrorPopoverEl = el;
    }

    const popover = this.stepErrorPopoverEl;
    const cleanName = toolName.replace(/^modeler_/, '');
    popover.innerHTML = `
      <div class="ai-step-error-popover-header">⚠ ${this.escapeHtml(cleanName)} failed</div>
      <pre class="ai-step-error-popover-body">${this.escapeHtml(errorMessage)}</pre>
    `;
    popover.style.display = 'block';

    // Position cleanly to the left or above the hovered step without leaving the viewport
    const rect = anchorEl.getBoundingClientRect();
    const popW = Math.min(360, popover.offsetWidth || 340);
    const popH = Math.min(260, popover.offsetHeight || 120);
    const margin = 8;

    let left = rect.left - popW - margin;
    if (left < margin) {
      left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.left));
    }
    let top = rect.top;
    if (left >= rect.left - 10) {
      // Placed above instead of to the left
      top = rect.top - popH - margin;
    }
    if (top < margin) {
      top = Math.min(window.innerHeight - popH - margin, rect.bottom + margin);
    }
    if (top + popH > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - popH - margin);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  private hideStepErrorPopover(): void {
    if (this.stepErrorPopoverEl) {
      this.stepErrorPopoverEl.style.display = 'none';
    }
  }

  private initTokenUsageUI(): void {
    const tokenValuesEl = this.app.getElement<HTMLElement>('aiTokenUsageValues');
    if (!tokenValuesEl) return;

    tokenValuesEl.addEventListener('mouseenter', () => {
      this.showTokenCostPopover(
        tokenValuesEl,
        this.app.service.aiAgent.getSessionTokenUsage(),
        'Session'
      );
    });
    tokenValuesEl.addEventListener('mouseleave', () => this.hideTokenCostPopover());
    tokenValuesEl.addEventListener('focus', () => {
      this.showTokenCostPopover(
        tokenValuesEl,
        this.app.service.aiAgent.getSessionTokenUsage(),
        'Session'
      );
    });
    tokenValuesEl.addEventListener('blur', () => this.hideTokenCostPopover());
  }

  private getConfiguredTokenPrices(): {
    inputPerMillion: number;
    outputPerMillion: number;
    hasAnyPrice: boolean;
  } {
    const cfg = this.app.service.aiAgent.getConfig();
    const input =
      typeof cfg.inputTokenPricePerMillion === 'number' &&
      Number.isFinite(cfg.inputTokenPricePerMillion) &&
      cfg.inputTokenPricePerMillion > 0
        ? cfg.inputTokenPricePerMillion
        : 0;
    const output =
      typeof cfg.outputTokenPricePerMillion === 'number' &&
      Number.isFinite(cfg.outputTokenPricePerMillion) &&
      cfg.outputTokenPricePerMillion > 0
        ? cfg.outputTokenPricePerMillion
        : 0;
    return {
      inputPerMillion: input,
      outputPerMillion: output,
      hasAnyPrice: input > 0 || output > 0,
    };
  }

  public refreshTokenUsageUI(): void {
    const sessionUsage = this.app.service.aiAgent.getSessionTokenUsage();
    const inEl = this.app.getElement<HTMLElement>('aiSessionInputTokens');
    const outEl = this.app.getElement<HTMLElement>('aiSessionOutputTokens');
    const valuesEl = this.app.getElement<HTMLElement>('aiTokenUsageValues');
    const { hasAnyPrice } = this.getConfiguredTokenPrices();

    if (inEl) inEl.textContent = sessionUsage.inputTokens.toLocaleString();
    if (outEl) outEl.textContent = sessionUsage.outputTokens.toLocaleString();

    if (valuesEl) {
      valuesEl.classList.toggle('has-price-estimate', hasAnyPrice);
      if (hasAnyPrice) {
        valuesEl.setAttribute('tabindex', '0');
      } else {
        valuesEl.removeAttribute('tabindex');
      }
    }

    const chatLog = this.app.getElement<HTMLElement>('aiChatLog');
    if (chatLog) {
      chatLog.querySelectorAll<HTMLElement>('.ai-msg-token-badge').forEach((badge) => {
        badge.classList.toggle('has-price-estimate', hasAnyPrice);
        if (hasAnyPrice) {
          badge.setAttribute('tabindex', '0');
        } else {
          badge.removeAttribute('tabindex');
        }
      });
    }

    if (!hasAnyPrice) {
      this.hideTokenCostPopover();
    }
  }

  private formatUsdCost(usd: number): string {
    if (!Number.isFinite(usd) || usd <= 0) return '$0.00';
    if (usd < 0.0001) return '< $0.0001';
    if (usd < 0.1) return `$${usd.toFixed(4)}`;
    if (usd < 1) return `$${usd.toFixed(3)}`;
    return `$${usd.toFixed(2)}`;
  }

  private showTokenCostPopover(
    anchorEl: HTMLElement,
    usage: AIAgentTokenUsage,
    scopeLabel: string
  ): void {
    const prices = this.getConfiguredTokenPrices();
    if (!prices.hasAnyPrice) {
      this.hideTokenCostPopover();
      return;
    }

    if (!this.tokenCostPopoverEl) {
      const el = document.createElement('div');
      el.id = 'aiTokenCostPopover';
      el.className = 'ai-token-cost-popover';
      el.setAttribute('role', 'tooltip');
      el.style.display = 'none';
      const host = this.app.rootContainer || document.body;
      host.appendChild(el);
      this.tokenCostPopoverEl = el;
    }

    const inputCost = (usage.inputTokens / 1_000_000) * prices.inputPerMillion;
    const outputCost = (usage.outputTokens / 1_000_000) * prices.outputPerMillion;
    const totalCost = inputCost + outputCost;

    const popover = this.tokenCostPopoverEl;
    popover.innerHTML = `
      <div class="ai-token-cost-popover-header">Estimated Cost (${this.escapeHtml(scopeLabel)})</div>
      <div class="ai-token-cost-row">
        <span>Input (${usage.inputTokens.toLocaleString()} &times; $${prices.inputPerMillion}/1M)</span>
        <strong>${this.formatUsdCost(inputCost)}</strong>
      </div>
      <div class="ai-token-cost-row">
        <span>Output (${usage.outputTokens.toLocaleString()} &times; $${prices.outputPerMillion}/1M)</span>
        <strong>${this.formatUsdCost(outputCost)}</strong>
      </div>
      <div class="ai-token-cost-total">
        <span>Total</span>
        <strong>~${this.formatUsdCost(totalCost)}</strong>
      </div>
      <div class="ai-token-cost-note">
        Simple estimate from your configured prices. Token caching and provider discounts are not included.
      </div>
    `;
    popover.style.display = 'block';

    const rect = anchorEl.getBoundingClientRect();
    const popW = Math.min(300, popover.offsetWidth || 270);
    const popH = Math.min(220, popover.offsetHeight || 130);
    const margin = 8;

    let left = Math.max(margin, Math.min(window.innerWidth - popW - margin, rect.right - popW));
    let top = rect.top - popH - margin;
    if (top < margin) {
      top = Math.min(window.innerHeight - popH - margin, rect.bottom + margin);
    }

    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  private hideTokenCostPopover(): void {
    if (this.tokenCostPopoverEl) {
      this.tokenCostPopoverEl.style.display = 'none';
    }
  }
}
