#!/usr/bin/env node
/**
 * Mesh Editor MCP Server (stdio JSON-RPC 2.0)
 *
 * Exposes a live, open Mesh Editor session (browser or Electron) as a standard
 * Model Context Protocol (MCP) server for Antigravity, Claude Desktop, Cursor,
 * and any other MCP-compatible AI client.
 *
 * Every tool call executes live in the connected Mesh Editor 3D viewport so you
 * can prompt from your IDE/chat and watch 3D modeling progress in real time.
 *
 * Environment variables:
 *   MESHEDITOR_BRIDGE_URL  Base URL of the running Mesh Editor Local AI Bridge
 *                          (default: auto-probes http://localhost:8787 and http://localhost:8080)
 */

const http = require('http');
const https = require('https');

const SERVER_INFO = {
  name: 'mesheditor',
  version: '1.8.0',
};

const PROTOCOL_VERSION = '2024-11-05';

function getCandidateBridgeUrls() {
  const configured = String(process.env.MESHEDITOR_BRIDGE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    return [configured];
  }
  return ['http://localhost:8787', 'http://localhost:8080'];
}

function httpJsonRequest(urlString, method = 'GET', bodyObj = null, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlString);
    const lib = parsed.protocol === 'https:' ? https : http;
    const payload = bodyObj !== null ? JSON.stringify(bodyObj) : null;

    const req = lib.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        timeout: timeoutMs,
        headers: {
          Accept: 'application/json',
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload, 'utf8'),
              }
            : {}),
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let data = {};
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            data = { raw };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(data);
          } else {
            reject(new Error(data?.error || `HTTP ${res.statusCode} from ${urlString}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms: ${urlString}`));
    });
    req.on('error', reject);

    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

async function callBridge(path, method = 'GET', bodyObj = null, timeoutMs = 120000) {
  const candidates = getCandidateBridgeUrls();
  let lastError = null;

  for (const base of candidates) {
    try {
      return await httpJsonRequest(`${base}${path}`, method, bodyObj, timeoutMs);
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `Could not connect to Mesh Editor MCP Bridge (${candidates.join(', ')}): ${lastError?.message || 'unreachable'}. Start Mesh Editor via "npm run dev", "npm run ai:bridge", or the Electron app.`
  );
}

/**
 * Curated MCP tool catalog exposed to external AI clients.
 */
const MCP_TOOLS = [
  {
    name: 'mesheditor_status',
    description:
      'Checks whether the Mesh Editor MCP Bridge and a live Mesh Editor viewport session are connected, along with Babylon NGE/NME MCP server status.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'mesheditor_get_scene_info',
    description:
      'Returns a structured summary of the live 3D scene in the open Mesh Editor window (meshes, transforms, bounds, vertex counts, materials, active selection).',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'mesheditor_capture_screenshot',
    description:
      'Captures a live PNG screenshot of the open Mesh Editor 3D viewport so you can visually inspect the model and iterate.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'mesheditor_list_tools',
    description:
      'Lists all 50+ built-in 3D modeling, sculpting, CAD, UV, baking, voxel, SDF, architecture, and material tools registered in the live Mesh Editor session along with their JSON parameter schemas.',
    inputSchema: {
      type: 'object',
      properties: {
        filter: {
          type: 'string',
          description: 'Optional substring filter on tool name or description (e.g. "sdf", "cad", "material", "facet").',
        },
      },
    },
  },
  {
    name: 'mesheditor_call_tool',
    description:
      'Executes ANY registered Mesh Editor modeling tool live in the open 3D viewport (discover tool names & schemas via mesheditor_list_tools). Examples: modeler_create_primitive, modeler_create_sdf_mesh, modeler_boolean_operation, modeler_create_material, modeler_transform_mesh, modeler_create_stairs, cad_create_part.',
    inputSchema: {
      type: 'object',
      properties: {
        toolName: {
          type: 'string',
          description: 'Exact name of the Mesh Editor tool to execute.',
        },
        arguments: {
          type: 'object',
          description: 'Arguments object matching the tool parameter schema.',
        },
      },
      required: ['toolName'],
    },
  },
  {
    name: 'mesheditor_execute_babylon_code',
    description:
      'Executes custom Babylon.js scene JavaScript code directly inside the live Mesh Editor viewport (has access to scene, BABYLON, MeshBuilder, CSG2, PBRMaterial, etc.).',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'JavaScript code snippet to run against the live Babylon.js scene.',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'mesheditor_create_node_geometry',
    description:
      'Creates or updates a procedural 3D mesh in the live Mesh Editor viewport from a Babylon.js Node Geometry (NGE) JSON graph, Babylon snippet ID, or built-in parametric preset.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name for the generated mesh.' },
        graphJson: { description: 'Serialized NodeGeometry JSON (string or object).' },
        snippetId: { type: 'string', description: 'Babylon.js NGE snippet ID (e.g. "#ABC123").' },
        preset: {
          type: 'string',
          enum: ['default_box', 'procedural_sphere', 'procedural_icosphere', 'procedural_torus'],
        },
        parameters: { type: 'object', description: 'Optional InputBlock parameter overrides.' },
        updateMeshName: { type: 'string', description: 'Optional existing mesh name to update in-place.' },
        position: { type: 'array', items: { type: 'number' } },
        scaling: { type: 'array', items: { type: 'number' } },
        color: { type: 'string' },
      },
    },
  },
  {
    name: 'mesheditor_create_node_material',
    description:
      'Compiles a Babylon.js Node Material (NME) procedural shader from JSON, snippet ID, or preset and optionally assigns it to one or more meshes in the live viewport.',
    inputSchema: {
      type: 'object',
      properties: {
        materialName: { type: 'string', description: 'Name for the NodeMaterial.' },
        graphJson: { description: 'Serialized NodeMaterial JSON (string or object).' },
        snippetId: { type: 'string', description: 'Babylon.js NME snippet ID (e.g. "#XYZ789").' },
        preset: {
          type: 'string',
          enum: ['default_lit', 'fresnel_glow', 'two_tone_gradient'],
        },
        parameters: { type: 'object', description: 'Optional InputBlock uniform overrides.' },
        meshName: { type: 'string', description: 'Optional target mesh name.' },
        meshNames: { type: 'array', items: { type: 'string' } },
      },
    },
  },
  {
    name: 'mesheditor_undo',
    description: 'Undoes the last action in the live Mesh Editor viewport.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'mesheditor_redo',
    description: 'Redoes the last undone action in the live Mesh Editor viewport.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'babylon_mcp_list_tools',
    description:
      'Lists tools exposed by the official Babylon.js MCP servers (@babylonjs/mcp-servers) for Node Geometry Editor ("nge") and Node Material Editor ("nme").',
    inputSchema: {
      type: 'object',
      properties: {
        server: {
          type: 'string',
          enum: ['nge', 'nme'],
          description: 'Optional filter for a single Babylon MCP server ("nge" or "nme").',
        },
      },
    },
  },
  {
    name: 'babylon_mcp_call_tool',
    description:
      'Calls a tool on the official Babylon.js NGE or NME MCP server (e.g. to construct and validate a NodeGeometry or NodeMaterial graph before passing its JSON into mesheditor_create_node_geometry / mesheditor_create_node_material).',
    inputSchema: {
      type: 'object',
      properties: {
        server: { type: 'string', enum: ['nge', 'nme'] },
        toolName: { type: 'string', description: 'Exact Babylon MCP tool name.' },
        arguments: { type: 'object', description: 'Tool arguments object.' },
      },
      required: ['server', 'toolName'],
    },
  },
];

async function executeMcpTool(name, args = {}) {
  if (name === 'mesheditor_status') {
    const status = await callBridge('/api/mcp/status', 'GET');
    return {
      content: [{ type: 'text', text: JSON.stringify(status, null, 2) }],
    };
  }

  if (name === 'mesheditor_get_scene_info') {
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'get_scene_info',
      args: {},
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(res.result, null, 2) }],
    };
  }

  if (name === 'mesheditor_capture_screenshot') {
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'capture_viewport_screenshot',
      args: {},
    });
    const dataUrl = String(res?.result?.dataUrl || '');
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      throw new Error('Viewport screenshot did not return a valid base64 data URL.');
    }
    return {
      content: [
        {
          type: 'image',
          mimeType: match[1],
          data: match[2],
        },
      ],
    };
  }

  if (name === 'mesheditor_list_tools') {
    const res = await callBridge('/api/mcp/relay/tools', 'GET');
    let tools = Array.isArray(res?.tools) ? res.tools : [];
    const filter = String(args?.filter || '').trim().toLowerCase();
    if (filter) {
      tools = tools.filter(
        (t) =>
          String(t.name || '').toLowerCase().includes(filter) ||
          String(t.description || '').toLowerCase().includes(filter)
      );
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ relay: res.relay, count: tools.length, tools }, null, 2),
        },
      ],
    };
  }

  if (name === 'mesheditor_call_tool') {
    const toolName = String(args?.toolName || '').trim();
    if (!toolName) {
      throw new Error('Missing required "toolName" argument.');
    }
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'execute_tool',
      args: { toolName, arguments: args?.arguments || {} },
    });
    const out = res?.result?.output ?? res?.result;
    return {
      content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }],
    };
  }

  if (name === 'mesheditor_execute_babylon_code') {
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'execute_tool',
      args: {
        toolName: 'modeler_execute_babylon_code',
        arguments: { code: String(args?.code || '') },
      },
    });
    const out = res?.result?.output ?? res?.result;
    return {
      content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }],
    };
  }

  if (name === 'mesheditor_create_node_geometry') {
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'execute_tool',
      args: {
        toolName: 'modeler_create_node_geometry',
        arguments: args || {},
      },
    });
    const out = res?.result?.output ?? res?.result;
    return {
      content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }],
    };
  }

  if (name === 'mesheditor_create_node_material') {
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: 'execute_tool',
      args: {
        toolName: 'modeler_create_node_material',
        arguments: args || {},
      },
    });
    const out = res?.result?.output ?? res?.result;
    return {
      content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }],
    };
  }

  if (name === 'mesheditor_undo' || name === 'mesheditor_redo') {
    const cmd = name === 'mesheditor_undo' ? 'undo' : 'redo';
    const res = await callBridge('/api/mcp/relay/command', 'POST', {
      command: cmd,
      args: {},
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(res.result, null, 2) }],
    };
  }

  if (name === 'babylon_mcp_list_tools') {
    const query = args?.server ? `?servers=${encodeURIComponent(String(args.server))}` : '?servers=nge,nme';
    const res = await callBridge(`/api/mcp/babylon/tools${query}`, 'GET');
    return {
      content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
    };
  }

  if (name === 'babylon_mcp_call_tool') {
    const res = await callBridge('/api/mcp/babylon/call', 'POST', {
      server: args?.server,
      tool: args?.toolName,
      arguments: args?.arguments || {},
    });
    return {
      content: [{ type: 'text', text: JSON.stringify(res.result ?? res, null, 2) }],
    };
  }

  throw new Error(`Unknown MCP tool: "${name}"`);
}

/**
 * Handles a single JSON-RPC 2.0 MCP message and returns a response object (or null for notifications).
 */
async function handleJsonRpcMessage(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return null;
  }

  try {
    if (method === 'initialize') {
      const requestedVersion =
        typeof params?.protocolVersion === 'string' && params.protocolVersion.trim()
          ? params.protocolVersion.trim()
          : PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requestedVersion,
          capabilities: {
            tools: {},
            resources: {},
            prompts: {},
          },
          serverInfo: SERVER_INFO,
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'resources/list') {
      return { jsonrpc: '2.0', id, result: { resources: [] } };
    }

    if (method === 'resources/templates/list') {
      return { jsonrpc: '2.0', id, result: { resourceTemplates: [] } };
    }

    if (method === 'prompts/list') {
      return { jsonrpc: '2.0', id, result: { prompts: [] } };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const result = await executeMcpTool(toolName, toolArgs);
        return { jsonrpc: '2.0', id, result };
      } catch (err) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: err?.message || String(err) }],
          },
        };
      }
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    };
  } catch (err) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: err?.message || String(err),
      },
    };
  }
}

function startStdioServer() {
  let buffer = '';

  const writeResponse = (resp) => {
    if (!resp) return;
    process.stdout.write(JSON.stringify(resp) + '\n');
  };

  const processLine = (rawJson) => {
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }
    handleJsonRpcMessage(parsed)
      .then(writeResponse)
      .catch((err) => {
        if (parsed && parsed.id !== undefined) {
          writeResponse({
            jsonrpc: '2.0',
            id: parsed.id,
            error: { code: -32603, message: err?.message || String(err) },
          });
        }
      });
  };

  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;

    while (buffer.length > 0) {
      if (buffer.startsWith('Content-Length:')) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const headerText = buffer.slice(0, headerEnd);
        const match = /Content-Length:\s*(\d+)/i.exec(headerText);
        if (!match) {
          buffer = buffer.slice(headerEnd + 4);
          continue;
        }
        const length = Number(match[1]);
        const bodyStart = headerEnd + 4;
        if (Buffer.byteLength(buffer.slice(bodyStart), 'utf8') < length) {
          return;
        }
        const body = buffer.slice(bodyStart, bodyStart + length);
        buffer = buffer.slice(bodyStart + length);
        processLine(body);
        continue;
      }

      const nlIdx = buffer.indexOf('\n');
      if (nlIdx === -1) return;
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;
      processLine(line);
    }
  });

  process.stdin.resume();
}

if (require.main === module) {
  startStdioServer();
}

module.exports = {
  MCP_TOOLS,
  handleJsonRpcMessage,
  executeMcpTool,
  startStdioServer,
};
