#!/usr/bin/env node
/**
 * MCP Bridge for Mesh Editor
 *
 * Provides two capabilities on top of the Local AI Bridge (`http://localhost:8787`):
 *
 * 1. Babylon.js MCP Server Client (`nge` & `nme`):
 *    Lazily spawns `npx -y @babylonjs/mcp-servers nge` / `nme` over stdio JSON-RPC 2.0
 *    and exposes `/api/mcp/babylon/tools` and `/api/mcp/babylon/call` so the in-app
 *    Mesh Editor AI Agent (and external tools) can author validated Node Geometry and
 *    Node Material graphs.
 *
 * 2. Live MeshEditor Relay Hub:
 *    Maintains an SSE connection from the open Mesh Editor browser / Electron window
 *    (`/api/mcp/relay/events`, `/api/mcp/relay/register`, `/api/mcp/relay/result`) and
 *    accepts remote commands (`/api/mcp/relay/command`, `/api/mcp/relay/tools`) from
 *    `scripts/mesheditor-mcp-server.js` so external MCP clients (Antigravity, Claude
 *    Desktop, Cursor) can drive Mesh Editor live and watch 3D progress in real time.
 */

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Resolves the runnable filesystem path to `scripts/mesheditor-mcp-server.js`.
 * Automatically maps Electron `.asar` paths to `.asar.unpacked` so external MCP
 * clients (Antigravity, Claude Desktop, Cursor, VS Code) can execute it directly.
 */
function resolveMcpServerScriptInfo() {
  let scriptPath = path.resolve(__dirname, 'mesheditor-mcp-server.js');
  if (scriptPath.includes('app.asar') && !scriptPath.includes('app.asar.unpacked')) {
    const unpacked = scriptPath.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(unpacked)) {
      scriptPath = unpacked;
    }
  }
  return {
    scriptPath,
    exists: fs.existsSync(scriptPath),
    nodeCommand: 'node',
    platform: process.platform,
    isElectron: Boolean(process.versions && process.versions.electron),
  };
}

const ALLOWED_BABYLON_SERVERS = new Set(['nge', 'nme']);
const DEFAULT_TOOL_TIMEOUT_MS = 60000;
const DEFAULT_RELAY_TIMEOUT_MS = 120000;

/**
 * Lightweight zero-dependency stdio JSON-RPC 2.0 MCP Client.
 * Supports newline-delimited JSON as well as Content-Length framed messages.
 */
class StdioMcpClient {
  constructor(options) {
    this.name = options.name;
    this.command = options.command;
    this.args = options.args || [];
    this.env = options.env || process.env;
    this.proc = null;
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = '';
    this.initialized = false;
    this.initPromise = null;
    this.cachedTools = null;
    this.lastError = null;
  }

  isRunning() {
    return Boolean(this.proc && !this.proc.killed && this.proc.exitCode === null);
  }

  async ensureConnected() {
    if (this.initialized && this.isRunning()) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        this.spawnProcess();
        await this.request(
          'initialize',
          {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: {
              name: 'mesheditor-mcp-bridge',
              version: '1.8.0',
            },
          },
          DEFAULT_TOOL_TIMEOUT_MS
        );
        this.notify('notifications/initialized', {});
        this.initialized = true;
        this.lastError = null;
      } catch (err) {
        this.lastError = err.message || String(err);
        this.close();
        throw err;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  spawnProcess() {
    if (this.isRunning()) return;
    this.buffer = '';
    const isWin = process.platform === 'win32';
    this.proc = spawn(this.command, this.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: this.env,
      shell: isWin,
    });

    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', (chunk) => this.handleStdoutChunk(chunk));

    this.proc.stderr.setEncoding('utf8');
    this.proc.stderr.on('data', (chunk) => {
      const msg = String(chunk || '').trim();
      if (msg) {
        this.lastError = msg.slice(-400);
      }
    });

    this.proc.on('error', (err) => {
      this.lastError = err.message || String(err);
      this.rejectAllPending(new Error(`MCP server "${this.name}" process error: ${this.lastError}`));
      this.initialized = false;
      this.cachedTools = null;
    });

    this.proc.on('exit', (code, signal) => {
      const reason = `MCP server "${this.name}" exited (code=${code}, signal=${signal})${this.lastError ? `: ${this.lastError}` : ''}`;
      this.rejectAllPending(new Error(reason));
      this.proc = null;
      this.initialized = false;
      this.cachedTools = null;
    });
  }

  handleStdoutChunk(chunk) {
    this.buffer += chunk;

    while (this.buffer.length > 0) {
      // Handle optional Content-Length LSP/MCP framing
      if (this.buffer.startsWith('Content-Length:')) {
        const headerEnd = this.buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = this.buffer.slice(0, headerEnd);
        const match = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          this.buffer = this.buffer.slice(headerEnd + 4);
          continue;
        }
        const length = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (Buffer.byteLength(this.buffer.slice(bodyStart), 'utf8') < length) {
          return;
        }
        const rawBody = this.buffer.slice(bodyStart, bodyStart + length);
        this.buffer = this.buffer.slice(bodyStart + length);
        this.dispatchMessage(rawBody);
        continue;
      }

      // Standard newline-delimited JSON-RPC
      const nlIdx = this.buffer.indexOf('\n');
      if (nlIdx === -1) return;
      const line = this.buffer.slice(0, nlIdx).trim();
      this.buffer = this.buffer.slice(nlIdx + 1);
      if (!line) continue;
      this.dispatchMessage(line);
    }
  }

  dispatchMessage(rawJson) {
    let msg;
    try {
      msg = JSON.parse(rawJson);
    } catch {
      return;
    }

    if (msg && msg.id !== undefined && this.pending.has(msg.id)) {
      const entry = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(entry.timer);
      if (msg.error) {
        const errText =
          typeof msg.error === 'string'
            ? msg.error
            : msg.error.message || JSON.stringify(msg.error);
        entry.reject(new Error(errText));
      } else {
        entry.resolve(msg.result);
      }
    }
  }

  rejectAllPending(err) {
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(err);
    }
    this.pending.clear();
  }

  request(method, params, timeoutMs = DEFAULT_TOOL_TIMEOUT_MS) {
    if (!this.isRunning()) {
      return Promise.reject(new Error(`MCP server "${this.name}" is not running.`));
    }
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params: params || {} }) + '\n';

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP request "${method}" on "${this.name}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.stdin.write(payload);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  notify(method, params) {
    if (!this.isRunning()) return;
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params: params || {} }) + '\n';
    try {
      this.proc.stdin.write(payload);
    } catch {
      // Ignore write errors during shutdown
    }
  }

  async listTools(forceRefresh = false) {
    await this.ensureConnected();
    if (!forceRefresh && Array.isArray(this.cachedTools)) {
      return this.cachedTools;
    }
    const result = await this.request('tools/list', {});
    const tools = Array.isArray(result?.tools) ? result.tools : [];
    this.cachedTools = tools;
    return tools;
  }

  async callTool(toolName, args) {
    await this.ensureConnected();
    return await this.request('tools/call', {
      name: toolName,
      arguments: args || {},
    });
  }

  close() {
    this.rejectAllPending(new Error(`MCP server "${this.name}" closed.`));
    if (this.proc) {
      try {
        this.proc.kill();
      } catch {
        // ignore
      }
      this.proc = null;
    }
    this.initialized = false;
    this.cachedTools = null;
  }
}

/**
 * Manages lazy connections to official `@babylonjs/mcp-servers` (`nge` & `nme`).
 */
class BabylonMcpManager {
  constructor(options = {}) {
    this.env = options.env || process.env;
    this.clients = new Map();
    this.clientFactory =
      options.clientFactory ||
      ((serverName) =>
        new StdioMcpClient({
          name: `babylon-${serverName}`,
          command: 'npx',
          args: ['-y', '@babylonjs/mcp-servers', serverName],
          env: this.env,
        }));
  }

  getClient(serverName) {
    const normalized = String(serverName || '').toLowerCase();
    if (!ALLOWED_BABYLON_SERVERS.has(normalized)) {
      throw new Error(
        `Unsupported Babylon MCP server "${serverName}". Allowed servers: ${Array.from(ALLOWED_BABYLON_SERVERS).join(', ')}.`
      );
    }
    if (!this.clients.has(normalized)) {
      this.clients.set(normalized, this.clientFactory(normalized));
    }
    return this.clients.get(normalized);
  }

  getStatus() {
    const status = {};
    for (const serverName of ALLOWED_BABYLON_SERVERS) {
      const client = this.clients.get(serverName);
      status[serverName] = {
        running: Boolean(client && client.isRunning()),
        initialized: Boolean(client && client.initialized),
        cachedToolCount: Array.isArray(client?.cachedTools) ? client.cachedTools.length : 0,
        lastError: client?.lastError || null,
      };
    }
    return status;
  }

  async listTools(serverNames = ['nge', 'nme'], forceRefresh = false) {
    const targets = Array.isArray(serverNames)
      ? serverNames.filter((s) => ALLOWED_BABYLON_SERVERS.has(String(s).toLowerCase()))
      : ['nge', 'nme'];
    const aggregated = [];
    const errors = {};

    for (const serverName of targets) {
      try {
        const client = this.getClient(serverName);
        const tools = await client.listTools(forceRefresh);
        for (const t of tools) {
          aggregated.push({
            server: serverName,
            originalName: t.name,
            prefixedName: `babylon_${serverName}_${t.name}`,
            description: t.description || `Babylon ${serverName.toUpperCase()} MCP tool "${t.name}"`,
            inputSchema: t.inputSchema || { type: 'object', properties: {} },
          });
        }
      } catch (err) {
        errors[serverName] = err.message || String(err);
      }
    }

    return { tools: aggregated, errors };
  }

  async callTool(serverName, toolName, args) {
    const client = this.getClient(serverName);
    return await client.callTool(toolName, args);
  }

  closeAll() {
    for (const client of this.clients.values()) {
      client.close();
    }
    this.clients.clear();
  }
}

/**
 * Live Relay Hub connecting open Mesh Editor browser / Electron sessions to
 * external MCP clients (`scripts/mesheditor-mcp-server.js`).
 */
class MeshEditorRelayHub {
  constructor() {
    /** @type {Map<string, { id: string, res: any, connectedAt: number, lastSeen: number, tools: any[], title?: string }>} */
    this.clients = new Map();
    /** @type {Map<string, { resolve: Function, reject: Function, timer: any, clientId: string }>} */
    this.pendingCommands = new Map();
    this.activeClientId = null;

    // Periodic SSE keep-alive ping
    this.pingTimer = setInterval(() => {
      for (const [id, client] of this.clients.entries()) {
        try {
          client.res.write(': ping\n\n');
        } catch {
          this.removeClient(id);
        }
      }
    }, 20000);
    if (this.pingTimer.unref) this.pingTimer.unref();
  }

  addSseClient(req, res, clientId) {
    const id = clientId || `editor-${crypto.randomBytes(4).toString('hex')}`;
    if (this.clients.has(id)) {
      this.removeClient(id);
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const entry = {
      id,
      res,
      connectedAt: Date.now(),
      lastSeen: Date.now(),
      tools: [],
      title: 'Mesh Editor',
    };
    this.clients.set(id, entry);
    this.activeClientId = id;

    this.sendEvent(res, 'connected', { clientId: id });

    req.on('close', () => {
      this.removeClient(id);
    });
  }

  removeClient(id) {
    const existing = this.clients.get(id);
    if (existing) {
      try {
        existing.res.end();
      } catch {
        // ignore
      }
      this.clients.delete(id);
    }

    // Fail any pending commands targeted at this disconnected client
    for (const [reqId, pending] of this.pendingCommands.entries()) {
      if (pending.clientId === id) {
        clearTimeout(pending.timer);
        this.pendingCommands.delete(reqId);
        pending.reject(new Error(`Mesh Editor client "${id}" disconnected while executing command.`));
      }
    }

    if (this.activeClientId === id) {
      const remaining = Array.from(this.clients.keys());
      this.activeClientId = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    }
  }

  registerClientTools(clientId, tools, meta = {}) {
    const targetId = clientId || this.activeClientId;
    const entry = targetId ? this.clients.get(targetId) : null;
    if (!entry) {
      return false;
    }
    entry.tools = Array.isArray(tools) ? tools : [];
    entry.lastSeen = Date.now();
    if (meta.title) entry.title = String(meta.title);
    this.activeClientId = entry.id;
    return true;
  }

  getActiveClient() {
    if (this.activeClientId && this.clients.has(this.activeClientId)) {
      return this.clients.get(this.activeClientId);
    }
    const all = Array.from(this.clients.values());
    return all.length > 0 ? all[all.length - 1] : null;
  }

  getStatus() {
    const active = this.getActiveClient();
    return {
      connected: Boolean(active),
      clientCount: this.clients.size,
      activeClientId: active ? active.id : null,
      registeredToolCount: active ? active.tools.length : 0,
      clients: Array.from(this.clients.values()).map((c) => ({
        id: c.id,
        title: c.title,
        connectedAt: c.connectedAt,
        toolCount: c.tools.length,
      })),
    };
  }

  getRegisteredTools() {
    const active = this.getActiveClient();
    return active ? active.tools : [];
  }

  sendEvent(res, eventName, data) {
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  }

  sendCommand(command, args = {}, timeoutMs = DEFAULT_RELAY_TIMEOUT_MS) {
    const client = this.getActiveClient();
    if (!client) {
      return Promise.reject(
        new Error(
          'No active Mesh Editor browser/Electron session is connected to the MCP Relay. Open Mesh Editor (e.g. npm run dev or the Electron app) first.'
        )
      );
    }

    const requestId = `cmd-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingCommands.delete(requestId);
        reject(new Error(`Mesh Editor command "${command}" timed out after ${timeoutMs}ms.`));
      }, timeoutMs);

      this.pendingCommands.set(requestId, {
        resolve,
        reject,
        timer,
        clientId: client.id,
      });

      try {
        this.sendEvent(client.res, 'command', {
          requestId,
          command,
          args,
        });
      } catch (err) {
        clearTimeout(timer);
        this.pendingCommands.delete(requestId);
        this.removeClient(client.id);
        reject(err);
      }
    });
  }

  resolveCommandResult(requestId, payload) {
    const pending = this.pendingCommands.get(requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pendingCommands.delete(requestId);
    if (payload && payload.ok === false) {
      pending.reject(new Error(payload.error || 'Mesh Editor command failed.'));
    } else {
      pending.resolve(payload ? payload.result : null);
    }
    return true;
  }

  dispose() {
    clearInterval(this.pingTimer);
    for (const id of Array.from(this.clients.keys())) {
      this.removeClient(id);
    }
  }
}

// Singleton bridge state shared across webpack dev middleware & standalone bridge
let sharedBabylonManager = null;
let sharedRelayHub = null;

function getSharedMcpBridgeState(options = {}) {
  if (!sharedBabylonManager) {
    sharedBabylonManager = new BabylonMcpManager({ env: options.env || process.env });
    process.on('exit', () => sharedBabylonManager && sharedBabylonManager.closeAll());
  }
  if (!sharedRelayHub) {
    sharedRelayHub = new MeshEditorRelayHub();
    process.on('exit', () => sharedRelayHub && sharedRelayHub.dispose());
  }
  return { babylonManager: sharedBabylonManager, relayHub: sharedRelayHub };
}

/**
 * Handles `/api/mcp/*` routes for both Node `http.Server` and Express/webpack-dev-server.
 * Returns `true` if the request was handled, `false` otherwise.
 */
async function handleMcpHttpRequest(req, res, urlPath, parsedUrl, readBodyFn, options = {}) {
  if (!urlPath.startsWith('/api/mcp')) {
    return false;
  }

  const { babylonManager, relayHub } =
    options.state || getSharedMcpBridgeState({ env: options.env || process.env });

  // 1. Overall MCP status
  if (req.method === 'GET' && urlPath === '/api/mcp/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        serverConfig: resolveMcpServerScriptInfo(),
        babylonServers: babylonManager.getStatus(),
        relay: relayHub.getStatus(),
      })
    );
    return true;
  }

  // 2. Babylon MCP: list tools (nge / nme)
  if (req.method === 'GET' && urlPath === '/api/mcp/babylon/tools') {
    try {
      const serverParam = parsedUrl?.searchParams?.get('servers') || 'nge,nme';
      const force = parsedUrl?.searchParams?.get('refresh') === '1';
      const servers = serverParam
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const data = await babylonManager.listTools(servers, force);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, ...data }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
    }
    return true;
  }

  // 3. Babylon MCP: call a tool on nge or nme
  if (req.method === 'POST' && urlPath === '/api/mcp/babylon/call') {
    try {
      const body = await readBodyFn(req);
      const server = String(body?.server || '').trim().toLowerCase();
      const toolName = String(body?.tool || body?.name || '').trim();
      const args = body?.arguments || body?.args || {};
      if (!server || !toolName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Missing required "server" ("nge" | "nme") or "tool" field.' }));
        return true;
      }
      const result = await babylonManager.callTool(server, toolName, args);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, server, tool: toolName, result }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
    }
    return true;
  }

  // 4. MeshEditor Relay: SSE stream from open browser/Electron editor
  if (req.method === 'GET' && urlPath === '/api/mcp/relay/events') {
    const clientId = parsedUrl?.searchParams?.get('clientId') || undefined;
    relayHub.addSseClient(req, res, clientId);
    return true;
  }

  // 5. MeshEditor Relay: register available tools from browser/Electron editor
  if (req.method === 'POST' && urlPath === '/api/mcp/relay/register') {
    try {
      const body = await readBodyFn(req);
      const registered = relayHub.registerClientTools(body?.clientId, body?.tools || [], {
        title: body?.title,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: registered, relay: relayHub.getStatus() }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
    }
    return true;
  }

  // 6. MeshEditor Relay: receive command execution result from browser/Electron editor
  if (req.method === 'POST' && urlPath === '/api/mcp/relay/result') {
    try {
      const body = await readBodyFn(req);
      const matched = relayHub.resolveCommandResult(body?.requestId, body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: matched }));
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
    }
    return true;
  }

  // 7. MeshEditor Relay: list tools registered by active editor session
  if (req.method === 'GET' && urlPath === '/api/mcp/relay/tools') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        relay: relayHub.getStatus(),
        tools: relayHub.getRegisteredTools(),
      })
    );
    return true;
  }

  // 8. MeshEditor Relay: dispatch a live command to the active editor session
  if (req.method === 'POST' && urlPath === '/api/mcp/relay/command') {
    try {
      const body = await readBodyFn(req);
      const command = String(body?.command || '').trim();
      const args = body?.args || body?.arguments || {};
      const timeoutMs = Number(body?.timeoutMs) || DEFAULT_RELAY_TIMEOUT_MS;
      if (!command) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Missing required "command" field.' }));
        return true;
      }
      const result = await relayHub.sendCommand(command, args, timeoutMs);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, result }));
    } catch (err) {
      const status = /No active Mesh Editor/.test(err.message || '') ? 503 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: err.message || String(err) }));
    }
    return true;
  }

  return false;
}

module.exports = {
  ALLOWED_BABYLON_SERVERS,
  resolveMcpServerScriptInfo,
  StdioMcpClient,
  BabylonMcpManager,
  MeshEditorRelayHub,
  getSharedMcpBridgeState,
  handleMcpHttpRequest,
};
