import { AbstractTool } from '../AbstractTool';
import { ToolExecutionContext } from '../ToolExecutionContext';

/**
 * Resolves the reachable Local AI Bridge base URL for `/api/mcp/*` requests.
 * Tries same-origin first (webpack-dev-server), then falls back to `http://localhost:8787`.
 */
async function fetchMcpBridgeJson(
  path: string,
  init: RequestInit = {}
): Promise<any> {
  const candidates: string[] = [];
  if (typeof window !== 'undefined' && window.location?.origin && /^https?:/i.test(window.location.origin)) {
    const isLocalOrigin = /localhost|127\.0\.0\.1/i.test(window.location.hostname);
    if (isLocalOrigin) {
      candidates.push(`${window.location.origin}${path}`);
    }
  }
  candidates.push(`http://localhost:8787${path}`);

  let lastError: Error | null = null;
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          Accept: 'application/json',
          ...(init.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init.headers || {}),
        },
      });
      const text = await res.text();
      let data: any = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { raw: text };
      }
      if (!res.ok) {
        lastError = new Error(data?.error || `HTTP ${res.status} from ${url}`);
        continue;
      }
      return data;
    } catch (err: any) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw new Error(
    `Could not reach the Babylon MCP Bridge (${lastError?.message || 'connection failed'}). Make sure Mesh Editor dev server, Electron app, or "npm run ai:bridge" is running locally.`
  );
}

/**
 * Built-in AI tool that bridges the in-app AI Agent to the official
 * `@babylonjs/mcp-servers` (`nge` for Node Geometry Editor and `nme` for Node Material Editor).
 */
export class BabylonMcpTool extends AbstractTool {
  public readonly name = 'modeler_babylon_mcp';
  public readonly description =
    'Interacts with the official Babylon.js MCP servers (@babylonjs/mcp-servers) for Node Geometry Editor ("nge") and Node Material Editor ("nme") via the local bridge. Use action="list_tools" to discover available Babylon MCP graph authoring/validation tools, then action="call_tool" to build/export a validated NGE or NME JSON graph, and finally pass that JSON into modeler_create_node_geometry or modeler_create_node_material.';

  public readonly parameters = {
    type: 'object',
    properties: {
      action: {
        type: 'string',
        enum: ['status', 'list_tools', 'call_tool'],
        description:
          '"status" checks bridge availability, "list_tools" lists tools on the selected Babylon MCP server(s), "call_tool" invokes a specific Babylon MCP tool.',
      },
      server: {
        type: 'string',
        enum: ['nge', 'nme'],
        description: 'Target Babylon.js MCP server: "nge" (Node Geometry Editor) or "nme" (Node Material Editor).',
      },
      toolName: {
        type: 'string',
        description: 'Exact tool name returned by action="list_tools" (required when action="call_tool").',
      },
      arguments: {
        type: 'object',
        description: 'Arguments object to pass to the Babylon MCP tool when action="call_tool".',
      },
    },
    required: ['action'],
  };

  public async execute(args: any, _context: ToolExecutionContext): Promise<string> {
    const action = String(args?.action || 'status').trim().toLowerCase();

    if (action === 'status') {
      const data = await fetchMcpBridgeJson('/api/mcp/status', { method: 'GET' });
      return JSON.stringify(data);
    }

    if (action === 'list_tools') {
      const serverQuery = args?.server ? `?servers=${encodeURIComponent(String(args.server))}` : '?servers=nge,nme';
      const data = await fetchMcpBridgeJson(`/api/mcp/babylon/tools${serverQuery}`, { method: 'GET' });
      return JSON.stringify(data);
    }

    if (action === 'call_tool') {
      const server = String(args?.server || '').trim().toLowerCase();
      const toolName = String(args?.toolName || '').trim();
      if (!server || (server !== 'nge' && server !== 'nme')) {
        throw new Error('For action="call_tool", "server" must be "nge" or "nme".');
      }
      if (!toolName) {
        throw new Error('For action="call_tool", "toolName" is required.');
      }
      const data = await fetchMcpBridgeJson('/api/mcp/babylon/call', {
        method: 'POST',
        body: JSON.stringify({
          server,
          tool: toolName,
          arguments: args?.arguments || {},
        }),
      });
      return JSON.stringify(data);
    }

    throw new Error(`Unsupported Babylon MCP action "${action}". Expected "status", "list_tools", or "call_tool".`);
  }
}
