import type { MeshEditorAppHost } from './MeshEditorAppHost';

/**
 * Live MCP Relay client that connects an open Mesh Editor session (browser or Electron)
 * to the Local AI Bridge (`/api/mcp/relay/*`) via Server-Sent Events (SSE).
 *
 * When connected, external MCP clients (Antigravity, Claude Desktop, Cursor) running
 * `scripts/mesheditor-mcp-server.js` can inspect the scene, execute any registered
 * Mesh Editor tool live in the viewport, and capture viewport screenshots in real time.
 */
export class MCPRelayService {
  private readonly app: MeshEditorAppHost;
  private eventSource: EventSource | null = null;
  private bridgeBaseUrl: string | null = null;
  private clientId: string;
  private connected = false;
  private disposed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 4000;

  constructor(app: MeshEditorAppHost) {
    this.app = app;
    this.clientId = `mesheditor-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getBridgeBaseUrl(): string | null {
    return this.bridgeBaseUrl;
  }

  /**
   * Starts probing for the local MCP Bridge and opens an SSE session once reachable.
   * Safe to call in all environments (silently stays dormant if no local bridge exists).
   */
  public start(): void {
    if (this.disposed) return;
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;
    void this.tryConnect();
  }

  public dispose(): void {
    this.disposed = true;
    this.connected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      try {
        this.eventSource.close();
      } catch {
        // ignore
      }
      this.eventSource = null;
    }
  }

  private getCandidateBaseUrls(): string[] {
    const urls: string[] = [];
    if (typeof window !== 'undefined' && window.location?.origin && /^https?:/i.test(window.location.origin)) {
      const isLocal = /localhost|127\.0\.0\.1/i.test(window.location.hostname);
      if (isLocal) {
        urls.push(window.location.origin);
      }
    }
    const standalone = 'http://localhost:8787';
    if (!urls.includes(standalone)) {
      urls.push(standalone);
    }
    return urls;
  }

  private async probeBridge(): Promise<string | null> {
    for (const base of this.getCandidateBaseUrls()) {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 1500) : null;
        const res = await fetch(`${base}/api/mcp/status`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller?.signal,
        });
        if (timer) clearTimeout(timer);
        if (res.ok) {
          return base;
        }
      } catch {
        // Bridge not listening at this base URL
      }
    }
    return null;
  }

  private scheduleReconnect(): void {
    if (this.disposed || this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.tryConnect();
    }, this.reconnectDelayMs);
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 1.5, 30000);
  }

  private async tryConnect(): Promise<void> {
    if (this.disposed || this.eventSource) return;

    const base = await this.probeBridge();
    if (!base || this.disposed) {
      this.scheduleReconnect();
      return;
    }

    this.bridgeBaseUrl = base;
    this.reconnectDelayMs = 4000;

    const url = `${base}/api/mcp/relay/events?clientId=${encodeURIComponent(this.clientId)}`;
    const es = new EventSource(url);
    this.eventSource = es;

    es.addEventListener('connected', () => {
      this.connected = true;
      void this.registerTools();
    });

    es.addEventListener('command', (ev: MessageEvent) => {
      void this.handleCommandEvent(ev);
    });

    es.onerror = () => {
      this.connected = false;
      try {
        es.close();
      } catch {
        // ignore
      }
      if (this.eventSource === es) {
        this.eventSource = null;
      }
      this.scheduleReconnect();
    };
  }

  private async registerTools(): Promise<void> {
    if (!this.bridgeBaseUrl || this.disposed) return;
    try {
      const aiAgent = this.app.service?.aiAgent;
      const openAiTools = aiAgent?.toolRegistry?.getOpenAITools?.() || [];
      const tools = openAiTools.map((t: any) => ({
        name: t?.function?.name || '',
        description: t?.function?.description || '',
        inputSchema: t?.function?.parameters || { type: 'object', properties: {} },
      })).filter((t: any) => Boolean(t.name));

      await fetch(`${this.bridgeBaseUrl}/api/mcp/relay/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: this.clientId,
          title: typeof document !== 'undefined' ? document.title || 'Mesh Editor' : 'Mesh Editor',
          tools,
        }),
      });
    } catch {
      // Non-fatal; will re-register on reconnect
    }
  }

  private async handleCommandEvent(ev: MessageEvent): Promise<void> {
    let payload: { requestId?: string; command?: string; args?: any };
    try {
      payload = JSON.parse(ev.data || '{}');
    } catch {
      return;
    }

    const requestId = payload?.requestId;
    const command = String(payload?.command || '').trim();
    const args = payload?.args || {};
    if (!requestId || !command) return;

    try {
      const result = await this.executeRelayCommand(command, args);
      await this.postCommandResult(requestId, { ok: true, result });
    } catch (err: any) {
      await this.postCommandResult(requestId, {
        ok: false,
        error: err?.message || String(err),
      });
    }
  }

  private async executeRelayCommand(command: string, args: any): Promise<any> {
    const service = this.app.service;
    const aiAgent = service?.aiAgent;
    if (!service || !aiAgent) {
      throw new Error('Mesh Editor service is not initialized.');
    }

    if (command === 'get_scene_info') {
      return aiAgent.buildSceneSummary();
    }

    if (command === 'capture_viewport_screenshot') {
      const scene = service.getScene?.();
      scene?.render();
      const dataUrl = aiAgent.captureViewportDataUrl?.();
      if (!dataUrl) {
        throw new Error('Failed to capture viewport screenshot.');
      }
      return {
        mimeType: 'image/png',
        dataUrl,
      };
    }

    if (command === 'undo') {
      service.undo?.();
      this.refreshEditorUI();
      return { status: 'ok', action: 'undo' };
    }

    if (command === 'redo') {
      service.redo?.();
      this.refreshEditorUI();
      return { status: 'ok', action: 'redo' };
    }

    if (command === 'execute_tool') {
      const toolName = String(args?.toolName || args?.name || '').trim();
      const toolArgs = args?.arguments ?? args?.args ?? {};
      if (!toolName) {
        throw new Error('Missing "toolName" for execute_tool.');
      }
      const rawOutput = await aiAgent.executeToolCall(toolName, toolArgs);
      this.refreshEditorUI();
      return { toolName, output: rawOutput };
    }

    // Direct tool execution if command matches a registered Mesh Editor tool
    if (aiAgent.toolRegistry?.has(command)) {
      const rawOutput = await aiAgent.executeToolCall(command, args);
      this.refreshEditorUI();
      return { toolName: command, output: rawOutput };
    }

    throw new Error(`Unknown Mesh Editor relay command: "${command}"`);
  }

  private refreshEditorUI(): void {
    try {
      const anyApp = this.app as any;
      anyApp.updateOutliner?.();
      anyApp.updatePropertiesUI?.();
      anyApp.service?.getScene?.()?.render();
    } catch {
      // ignore UI refresh issues
    }
  }

  private async postCommandResult(
    requestId: string,
    payload: { ok: boolean; result?: any; error?: string }
  ): Promise<void> {
    if (!this.bridgeBaseUrl) return;
    try {
      await fetch(`${this.bridgeBaseUrl}/api/mcp/relay/result`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId,
          ...payload,
        }),
      });
    } catch {
      // ignore post errors
    }
  }
}
