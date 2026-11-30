import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NullEngine, Scene, Mesh, NodeMaterial } from '@babylonjs/core';
import { createDefaultToolRegistry } from '../../src/tools/ToolRegistry';
import {
  buildNodeGeometryMesh,
  buildNodeMaterial,
  extractNodeGeometryParameters,
  extractNodeMaterialParameters,
} from '../../src/nodeGraph/NodeGraphUtils';
import { createBuiltinEditorTools } from '../../src/tools/editor';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const mcpBridge = require('../../scripts/mcp-bridge');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const mcpServer = require('../../scripts/mesheditor-mcp-server');

describe('Node Geometry (NGE) & Node Material (NME) Integration', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  it('registers NGE, NME, and Babylon MCP tools in default ToolRegistry', () => {
    const registry = createDefaultToolRegistry();
    expect(registry.has('modeler_create_node_geometry')).toBe(true);
    expect(registry.has('modeler_create_node_material')).toBe(true);
    expect(registry.has('modeler_babylon_mcp')).toBe(true);
  });

  it('registers NodeGraphEditorTool in builtin editor tools', () => {
    const editorTools = createBuiltinEditorTools();
    const ngTool = editorTools.find((t) => t.name === 'node_graph_studio');
    expect(ngTool).toBeDefined();
    expect(ngTool?.dialogId).toBe('dialog-node-graph');
    expect(ngTool?.menuLabel).toBe('Node Graph (NGE / NME)');
  });

  it('builds a parametric NodeGeometry mesh, overrides parameters, and round-trips JSON', async () => {
    const first = await buildNodeGeometryMesh({
      scene,
      name: 'ParametricTorus',
      preset: 'procedural_torus',
      parameters: { Diameter: 3.0, Thickness: 0.75, Tessellation: 16 },
    });

    expect(first.mesh).toBeInstanceOf(Mesh);
    expect(first.mesh.name).toBe('ParametricTorus');
    expect(first.mesh.getTotalVertices()).toBeGreaterThan(20);
    expect(first.parameters.map((p) => p.name)).toEqual(
      expect.arrayContaining(['Diameter', 'Thickness', 'Tessellation'])
    );

    const extracted = extractNodeGeometryParameters(first.nodeGeometry);
    const diameterParam = extracted.find((p) => p.name === 'Diameter');
    expect(diameterParam?.value).toBeCloseTo(3.0, 2);

    // Round-trip from serialized JSON into an in-place update
    const updated = await buildNodeGeometryMesh({
      scene,
      name: 'ParametricTorus',
      graphJson: JSON.stringify(first.serialized),
      parameters: { Diameter: 4.5 },
      targetMesh: first.mesh,
    });
    expect(updated.mesh).toBe(first.mesh);
    const updatedDiameter = updated.parameters.find((p) => p.name === 'Diameter');
    expect(updatedDiameter?.value).toBeCloseTo(4.5, 2);
  });

  it('builds a NodeMaterial from preset and round-trips serialized JSON', async () => {
    const built = await buildNodeMaterial({
      scene,
      name: 'CyanGlowNodeMat',
      preset: 'fresnel_glow',
    });

    expect(built.nodeMaterial).toBeInstanceOf(NodeMaterial);
    expect(built.nodeMaterial.name).toBe('CyanGlowNodeMat');
    expect(built.serialized).toBeDefined();
    expect(Array.isArray(extractNodeMaterialParameters(built.nodeMaterial))).toBe(true);

    const reparsed = await buildNodeMaterial({
      scene,
      name: 'CyanGlowClone',
      graphJson: JSON.stringify(built.serialized),
    });
    expect(reparsed.nodeMaterial).toBeInstanceOf(NodeMaterial);
    expect(reparsed.nodeMaterial.name).toBe('CyanGlowClone');
  });
});

describe('MCP Bridge Relay Hub & Outbound MCP Server', () => {
  it('relays commands to a connected SSE client and resolves the returned result', async () => {
    const hub = new mcpBridge.MeshEditorRelayHub();
    const writtenEvents: string[] = [];
    let closeHandler: (() => void) | null = null;

    const fakeReq = {
      on: (event: string, cb: () => void) => {
        if (event === 'close') closeHandler = cb;
      },
    };
    const fakeRes = {
      writeHead: () => {},
      write: (chunk: string) => {
        writtenEvents.push(String(chunk));
      },
      end: () => {},
    };

    hub.addSseClient(fakeReq, fakeRes, 'editor-test-1');
    hub.registerClientTools('editor-test-1', [
      { name: 'modeler_create_primitive', description: 'Creates a primitive', inputSchema: { type: 'object' } },
    ]);

    const status = hub.getStatus();
    expect(status.connected).toBe(true);
    expect(status.registeredToolCount).toBe(1);

    const cmdPromise = hub.sendCommand('get_scene_info', {}, 5000);

    // Parse the emitted SSE command event and resolve it as the browser would
    const dataLine = writtenEvents.find((line) => line.includes('"requestId"'));
    expect(dataLine).toBeDefined();
    const payload = JSON.parse(dataLine!.replace(/^data:\s*/, '').trim());
    expect(payload.command).toBe('get_scene_info');

    const matched = hub.resolveCommandResult(payload.requestId, {
      ok: true,
      result: { meshCount: 2 },
    });
    expect(matched).toBe(true);

    const resolved = await cmdPromise;
    expect(resolved).toEqual({ meshCount: 2 });

    if (closeHandler) closeHandler();
    expect(hub.getStatus().connected).toBe(false);
    hub.dispose();
  });

  it('handles standard MCP JSON-RPC initialize, ping, and tools/list requests', async () => {
    const initResp = await mcpServer.handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2024-11-05', clientInfo: { name: 'test', version: '1.0' } },
    });
    expect(initResp.result.serverInfo.name).toBe('mesheditor');

    const pingResp = await mcpServer.handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 2,
      method: 'ping',
    });
    expect(pingResp.result).toEqual({});

    const listResp = await mcpServer.handleJsonRpcMessage({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/list',
    });
    const toolNames = listResp.result.tools.map((t: any) => t.name);
    expect(toolNames).toContain('mesheditor_get_scene_info');
    expect(toolNames).toContain('mesheditor_capture_screenshot');
    expect(toolNames).toContain('mesheditor_call_tool');
    expect(toolNames).toContain('mesheditor_create_node_geometry');
    expect(toolNames).toContain('mesheditor_create_node_material');
    expect(toolNames).toContain('babylon_mcp_list_tools');
    expect(toolNames).toContain('babylon_mcp_call_tool');
  });

  it('resolves runnable MCP server script path and builds editor-specific configs', () => {
    const info = mcpBridge.resolveMcpServerScriptInfo();
    expect(info.exists).toBe(true);
    expect(info.scriptPath).toContain('mesheditor-mcp-server.js');
    expect(info.nodeCommand).toBe('node');
  });
});
