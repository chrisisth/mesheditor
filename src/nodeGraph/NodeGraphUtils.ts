import {
  BoxBlock,
  Color3,
  Color4,
  GeometryInputBlock,
  GeometryOutputBlock,
  IcoSphereBlock,
  InputBlock,
  Mesh,
  NodeGeometry,
  NodeGeometryBlockConnectionPointTypes,
  NodeMaterial,
  NodeMaterialBlockConnectionPointTypes,
  Scene,
  SphereBlock,
  TorusBlock,
  Vector2,
  Vector3,
  Vector4,
} from '@babylonjs/core';

export type NodeGraphKind = 'nge' | 'nme';

export interface NodeGraphParameterInfo {
  name: string;
  type: 'float' | 'int' | 'color3' | 'color4' | 'vector2' | 'vector3' | 'vector4' | 'unknown';
  value: any;
  min?: number;
  max?: number;
  step?: number;
}

export interface NodeGeometryBuildResult {
  nodeGeometry: NodeGeometry;
  mesh: Mesh;
  serialized: Record<string, any>;
  parameters: NodeGraphParameterInfo[];
}

export interface NodeMaterialBuildResult {
  nodeMaterial: NodeMaterial;
  serialized: Record<string, any>;
  parameters: NodeGraphParameterInfo[];
}

export const NGE_PRESETS = ['default_box', 'procedural_sphere', 'procedural_icosphere', 'procedural_torus'] as const;
export type NgePresetId = (typeof NGE_PRESETS)[number];

export const NME_PRESETS = ['default_lit', 'fresnel_glow', 'two_tone_gradient'] as const;
export type NmePresetId = (typeof NME_PRESETS)[number];

/**
 * Parses a hex color string (e.g. "#ff8800" or "ff8800") into a Babylon Color3.
 */
export function parseHexToColor3(value: any): Color3 {
  if (value instanceof Color3) return value.clone();
  if (typeof value === 'string') {
    const clean = value.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return Color3.FromHexString(`#${clean}`);
    }
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      const expanded = clean
        .split('')
        .map((c) => c + c)
        .join('');
      return Color3.FromHexString(`#${expanded}`);
    }
  }
  if (Array.isArray(value) && value.length >= 3) {
    return new Color3(Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0);
  }
  if (value && typeof value === 'object' && 'r' in value && 'g' in value && 'b' in value) {
    return new Color3(Number(value.r) || 0, Number(value.g) || 0, Number(value.b) || 0);
  }
  return new Color3(1, 1, 1);
}

/**
 * Safely parses a JSON graph from either a raw JSON string or a plain object.
 */
export function parseGraphJson(graphJson: string | Record<string, any>): Record<string, any> {
  if (typeof graphJson === 'string') {
    const trimmed = graphJson.trim();
    if (!trimmed) {
      throw new Error('Node graph JSON is empty.');
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Parsed node graph JSON must be an object.');
      }
      return parsed;
    } catch (err: any) {
      throw new Error(`Invalid node graph JSON: ${err?.message || String(err)}`);
    }
  }
  if (!graphJson || typeof graphJson !== 'object') {
    throw new Error('Node graph JSON must be a valid JSON string or object.');
  }
  return graphJson;
}

/**
 * Creates a built-in NodeGeometry starter preset so users and agents can work offline.
 */
export function createNodeGeometryPreset(preset: string, name: string): NodeGeometry {
  const normalized = String(preset || 'default_box').toLowerCase();
  const ng = new NodeGeometry(name || 'ProceduralGeometry');
  const output = new GeometryOutputBlock('Output');

  if (normalized === 'procedural_sphere') {
    const sphere = new SphereBlock('Sphere');
    const diameter = new GeometryInputBlock('Diameter', NodeGeometryBlockConnectionPointTypes.Float);
    diameter.value = 2.0;
    diameter.min = 0.2;
    diameter.max = 10.0;
    const segments = new GeometryInputBlock('Segments', NodeGeometryBlockConnectionPointTypes.Int);
    segments.value = 24;
    segments.min = 4;
    segments.max = 64;
    diameter.output.connectTo(sphere.diameter);
    segments.output.connectTo(sphere.segments);
    sphere.geometry.connectTo(output.geometry);
    ng.outputBlock = output;
    return ng;
  }

  if (normalized === 'procedural_icosphere') {
    const ico = new IcoSphereBlock('IcoSphere');
    const radius = new GeometryInputBlock('Radius', NodeGeometryBlockConnectionPointTypes.Float);
    radius.value = 1.0;
    radius.min = 0.1;
    radius.max = 10.0;
    const subdivisions = new GeometryInputBlock('Subdivisions', NodeGeometryBlockConnectionPointTypes.Int);
    subdivisions.value = 3;
    subdivisions.min = 1;
    subdivisions.max = 6;
    radius.output.connectTo(ico.radius);
    subdivisions.output.connectTo(ico.subdivisions);
    ico.geometry.connectTo(output.geometry);
    ng.outputBlock = output;
    return ng;
  }

  if (normalized === 'procedural_torus') {
    const torus = new TorusBlock('Torus');
    const diameter = new GeometryInputBlock('Diameter', NodeGeometryBlockConnectionPointTypes.Float);
    diameter.value = 2.0;
    diameter.min = 0.2;
    diameter.max = 10.0;
    const thickness = new GeometryInputBlock('Thickness', NodeGeometryBlockConnectionPointTypes.Float);
    thickness.value = 0.5;
    thickness.min = 0.05;
    thickness.max = 4.0;
    const tessellation = new GeometryInputBlock('Tessellation', NodeGeometryBlockConnectionPointTypes.Int);
    tessellation.value = 24;
    tessellation.min = 6;
    tessellation.max = 64;
    diameter.output.connectTo(torus.diameter);
    thickness.output.connectTo(torus.thickness);
    tessellation.output.connectTo(torus.tessellation);
    torus.geometry.connectTo(output.geometry);
    ng.outputBlock = output;
    return ng;
  }

  // Default: parametric box
  const box = new BoxBlock('Box');
  const width = new GeometryInputBlock('Width', NodeGeometryBlockConnectionPointTypes.Float);
  width.value = 1.5;
  width.min = 0.1;
  width.max = 10.0;
  const height = new GeometryInputBlock('Height', NodeGeometryBlockConnectionPointTypes.Float);
  height.value = 1.5;
  height.min = 0.1;
  height.max = 10.0;
  const depth = new GeometryInputBlock('Depth', NodeGeometryBlockConnectionPointTypes.Float);
  depth.value = 1.5;
  depth.min = 0.1;
  depth.max = 10.0;
  width.output.connectTo(box.width);
  height.output.connectTo(box.height);
  depth.output.connectTo(box.depth);
  box.geometry.connectTo(output.geometry);
  ng.outputBlock = output;
  return ng;
}

/**
 * Extracts user-editable InputBlock parameters from a NodeGeometry graph.
 */
export function extractNodeGeometryParameters(ng: NodeGeometry): NodeGraphParameterInfo[] {
  const blocks = ng.getInputBlocks();
  const params: NodeGraphParameterInfo[] = [];

  for (const block of blocks) {
    if (!block || (block as any).isContextual || (block as any).isSystemValue) continue;
    const t = block.type;
    if (t === NodeGeometryBlockConnectionPointTypes.Float) {
      params.push({
        name: block.name,
        type: 'float',
        value: Number(block.value ?? 0),
        min: Number.isFinite(block.min) ? block.min : undefined,
        max: Number.isFinite(block.max) ? block.max : undefined,
        step: 0.05,
      });
    } else if (t === NodeGeometryBlockConnectionPointTypes.Int) {
      params.push({
        name: block.name,
        type: 'int',
        value: Math.round(Number(block.value ?? 0)),
        min: Number.isFinite(block.min) ? block.min : undefined,
        max: Number.isFinite(block.max) ? block.max : undefined,
        step: 1,
      });
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector2) {
      const v = block.value as Vector2;
      params.push({
        name: block.name,
        type: 'vector2',
        value: v ? [v.x, v.y] : [0, 0],
      });
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector3) {
      const v = block.value as Vector3;
      params.push({
        name: block.name,
        type: 'vector3',
        value: v ? [v.x, v.y, v.z] : [0, 0, 0],
      });
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector4) {
      const v = block.value as Vector4;
      params.push({
        name: block.name,
        type: 'vector4',
        value: v ? [v.x, v.y, v.z, v.w] : [0, 0, 0, 1],
      });
    }
  }
  return params;
}

/**
 * Applies named parameter overrides to a NodeGeometry graph's InputBlocks.
 */
export function applyNodeGeometryParameters(
  ng: NodeGeometry,
  overrides?: Record<string, any>
): string[] {
  if (!overrides || typeof overrides !== 'object') return [];
  const applied: string[] = [];
  const blocks = ng.getInputBlocks();

  for (const [key, rawVal] of Object.entries(overrides)) {
    const block = blocks.find(
      (b) => b.name === key || b.name.toLowerCase() === key.toLowerCase()
    );
    if (!block) continue;

    const t = block.type;
    if (t === NodeGeometryBlockConnectionPointTypes.Float) {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        block.value = num;
        applied.push(block.name);
      }
    } else if (t === NodeGeometryBlockConnectionPointTypes.Int) {
      const num = Math.round(Number(rawVal));
      if (Number.isFinite(num)) {
        block.value = num;
        applied.push(block.name);
      }
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector2) {
      if (Array.isArray(rawVal) && rawVal.length >= 2) {
        block.value = new Vector2(Number(rawVal[0]) || 0, Number(rawVal[1]) || 0);
        applied.push(block.name);
      } else if (rawVal && typeof rawVal === 'object') {
        block.value = new Vector2(Number(rawVal.x) || 0, Number(rawVal.y) || 0);
        applied.push(block.name);
      }
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector3) {
      if (Array.isArray(rawVal) && rawVal.length >= 3) {
        block.value = new Vector3(
          Number(rawVal[0]) || 0,
          Number(rawVal[1]) || 0,
          Number(rawVal[2]) || 0
        );
        applied.push(block.name);
      } else if (rawVal && typeof rawVal === 'object') {
        block.value = new Vector3(
          Number(rawVal.x) || 0,
          Number(rawVal.y) || 0,
          Number(rawVal.z) || 0
        );
        applied.push(block.name);
      }
    } else if (t === NodeGeometryBlockConnectionPointTypes.Vector4) {
      if (Array.isArray(rawVal) && rawVal.length >= 4) {
        block.value = new Vector4(
          Number(rawVal[0]) || 0,
          Number(rawVal[1]) || 0,
          Number(rawVal[2]) || 0,
          Number(rawVal[3]) || 1
        );
        applied.push(block.name);
      } else if (rawVal && typeof rawVal === 'object') {
        block.value = new Vector4(
          Number(rawVal.x) || 0,
          Number(rawVal.y) || 0,
          Number(rawVal.z) || 0,
          Number(rawVal.w ?? 1) || 1
        );
        applied.push(block.name);
      }
    }
  }
  return applied;
}

/**
 * Loads a NodeGeometry from JSON, Snippet ID, or preset, applies parameter overrides, and builds a Babylon Mesh.
 */
export async function buildNodeGeometryMesh(options: {
  scene: Scene;
  name: string;
  graphJson?: string | Record<string, any>;
  snippetId?: string;
  preset?: string;
  parameters?: Record<string, any>;
  targetMesh?: Mesh;
}): Promise<NodeGeometryBuildResult> {
  let ng: NodeGeometry;
  if (options.graphJson) {
    const parsed = parseGraphJson(options.graphJson);
    ng = NodeGeometry.Parse(parsed);
    if (options.name) ng.name = options.name;
  } else if (options.snippetId && options.snippetId.trim()) {
    ng = await NodeGeometry.ParseFromSnippetAsync(options.snippetId.trim());
    if (options.name) ng.name = options.name;
  } else {
    ng = createNodeGeometryPreset(options.preset || 'default_box', options.name || 'NodeGeometryMesh');
  }

  // First build populates attachedBlocks so getInputBlocks() discovers all connected InputBlocks.
  ng.build();
  const applied = applyNodeGeometryParameters(ng, options.parameters);
  if (applied.length > 0) {
    ng.build();
  }

  let mesh: Mesh;
  if (options.targetMesh && !options.targetMesh.isDisposed()) {
    ng.updateMesh(options.targetMesh);
    mesh = options.targetMesh;
  } else {
    const created = ng.createMesh(options.name || ng.name || 'NodeGeometryMesh', options.scene);
    if (!created) {
      throw new Error('NodeGeometry did not produce a valid mesh. Ensure the graph connects to a GeometryOutputBlock.');
    }
    mesh = created;
  }

  const serialized = ng.serialize();
  const parameters = extractNodeGeometryParameters(ng);

  mesh.metadata = {
    ...(mesh.metadata || {}),
    nodeGeometry: {
      snippetId: options.snippetId || undefined,
      preset: options.preset || undefined,
      serialized,
      parameters,
    },
  };

  return { nodeGeometry: ng, mesh, serialized, parameters };
}

/**
 * Extracts user-editable InputBlock parameters from a NodeMaterial graph.
 */
export function extractNodeMaterialParameters(nm: NodeMaterial): NodeGraphParameterInfo[] {
  const blocks = nm.getInputBlocks();
  const params: NodeGraphParameterInfo[] = [];

  for (const block of blocks) {
    if (
      !block ||
      block.isAttribute ||
      block.isSystemValue ||
      block.isUniform === false ||
      block.visibleInInspector === false
    ) {
      continue;
    }

    const t = block.type;
    if (t === NodeMaterialBlockConnectionPointTypes.Float) {
      params.push({
        name: block.name,
        type: 'float',
        value: Number(block.value ?? 0),
        min: Number.isFinite(block.min) ? block.min : undefined,
        max: Number.isFinite(block.max) ? block.max : undefined,
        step: 0.02,
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Int) {
      params.push({
        name: block.name,
        type: 'int',
        value: Math.round(Number(block.value ?? 0)),
        min: Number.isFinite(block.min) ? block.min : undefined,
        max: Number.isFinite(block.max) ? block.max : undefined,
        step: 1,
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Color3) {
      const c = block.value instanceof Color3 ? block.value : new Color3(1, 1, 1);
      params.push({
        name: block.name,
        type: 'color3',
        value: c.toHexString(),
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Color4) {
      const c = block.value instanceof Color4 ? block.value : new Color4(1, 1, 1, 1);
      params.push({
        name: block.name,
        type: 'color4',
        value: [c.r, c.g, c.b, c.a],
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector2) {
      const v = block.value as Vector2;
      params.push({
        name: block.name,
        type: 'vector2',
        value: v ? [v.x, v.y] : [0, 0],
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector3) {
      const v = block.value as Vector3;
      params.push({
        name: block.name,
        type: 'vector3',
        value: v ? [v.x, v.y, v.z] : [0, 0, 0],
      });
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector4) {
      const v = block.value as Vector4;
      params.push({
        name: block.name,
        type: 'vector4',
        value: v ? [v.x, v.y, v.z, v.w] : [0, 0, 0, 1],
      });
    }
  }
  return params;
}

/**
 * Applies named parameter overrides to a NodeMaterial's InputBlocks.
 */
export function applyNodeMaterialParameters(
  nm: NodeMaterial,
  overrides?: Record<string, any>
): string[] {
  if (!overrides || typeof overrides !== 'object') return [];
  const applied: string[] = [];
  const blocks = nm.getInputBlocks();

  for (const [key, rawVal] of Object.entries(overrides)) {
    const block: InputBlock | undefined = blocks.find(
      (b) => b.name === key || b.name.toLowerCase() === key.toLowerCase()
    );
    if (!block || block.isAttribute || block.isSystemValue) continue;

    const t = block.type;
    if (t === NodeMaterialBlockConnectionPointTypes.Float) {
      const num = Number(rawVal);
      if (Number.isFinite(num)) {
        block.value = num;
        applied.push(block.name);
      }
    } else if (t === NodeMaterialBlockConnectionPointTypes.Int) {
      const num = Math.round(Number(rawVal));
      if (Number.isFinite(num)) {
        block.value = num;
        applied.push(block.name);
      }
    } else if (t === NodeMaterialBlockConnectionPointTypes.Color3) {
      block.value = parseHexToColor3(rawVal);
      applied.push(block.name);
    } else if (t === NodeMaterialBlockConnectionPointTypes.Color4) {
      if (Array.isArray(rawVal) && rawVal.length >= 4) {
        block.value = new Color4(
          Number(rawVal[0]) || 0,
          Number(rawVal[1]) || 0,
          Number(rawVal[2]) || 0,
          Number(rawVal[3]) || 1
        );
        applied.push(block.name);
      } else {
        const c3 = parseHexToColor3(rawVal);
        block.value = new Color4(c3.r, c3.g, c3.b, 1);
        applied.push(block.name);
      }
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector2) {
      if (Array.isArray(rawVal) && rawVal.length >= 2) {
        block.value = new Vector2(Number(rawVal[0]) || 0, Number(rawVal[1]) || 0);
        applied.push(block.name);
      }
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector3) {
      if (Array.isArray(rawVal) && rawVal.length >= 3) {
        block.value = new Vector3(
          Number(rawVal[0]) || 0,
          Number(rawVal[1]) || 0,
          Number(rawVal[2]) || 0
        );
        applied.push(block.name);
      }
    } else if (t === NodeMaterialBlockConnectionPointTypes.Vector4) {
      if (Array.isArray(rawVal) && rawVal.length >= 4) {
        block.value = new Vector4(
          Number(rawVal[0]) || 0,
          Number(rawVal[1]) || 0,
          Number(rawVal[2]) || 0,
          Number(rawVal[3]) || 1
        );
        applied.push(block.name);
      }
    }
  }
  return applied;
}

/**
 * Creates a starter NodeMaterial preset when no external JSON or snippet ID is provided.
 */
export function createNodeMaterialPreset(
  preset: string,
  name: string,
  scene: Scene
): NodeMaterial {
  const nm = NodeMaterial.CreateDefault(name || 'ProceduralNodeMaterial', scene);
  const colorBlock = nm.getInputBlocks().find((b) => b.type === NodeMaterialBlockConnectionPointTypes.Color4 || b.type === NodeMaterialBlockConnectionPointTypes.Color3);
  if (colorBlock) {
    const normalized = String(preset || 'default_lit').toLowerCase();
    if (normalized === 'fresnel_glow') {
      colorBlock.value =
        colorBlock.type === NodeMaterialBlockConnectionPointTypes.Color4
          ? new Color4(0.15, 0.85, 1.0, 1.0)
          : new Color3(0.15, 0.85, 1.0);
    } else if (normalized === 'two_tone_gradient') {
      colorBlock.value =
        colorBlock.type === NodeMaterialBlockConnectionPointTypes.Color4
          ? new Color4(0.95, 0.55, 0.2, 1.0)
          : new Color3(0.95, 0.55, 0.2);
    }
  }
  return nm;
}

/**
 * Loads a NodeMaterial from JSON, Snippet ID, or preset, applies parameter overrides, and compiles it.
 */
export async function buildNodeMaterial(options: {
  scene: Scene;
  name: string;
  graphJson?: string | Record<string, any>;
  snippetId?: string;
  preset?: string;
  parameters?: Record<string, any>;
}): Promise<NodeMaterialBuildResult> {
  let nm: NodeMaterial;
  if (options.graphJson) {
    const parsed = parseGraphJson(options.graphJson);
    nm = NodeMaterial.Parse(parsed, options.scene);
    if (options.name) nm.name = options.name;
  } else if (options.snippetId && options.snippetId.trim()) {
    nm = await NodeMaterial.ParseFromSnippetAsync(options.snippetId.trim(), options.scene);
    if (options.name) nm.name = options.name;
  } else {
    nm = createNodeMaterialPreset(options.preset || 'default_lit', options.name || 'NodeMaterial', options.scene);
  }

  applyNodeMaterialParameters(nm, options.parameters);
  nm.build(false);

  const serialized = nm.serialize();
  const parameters = extractNodeMaterialParameters(nm);

  nm.metadata = {
    ...(nm.metadata || {}),
    nodeMaterial: {
      snippetId: options.snippetId || undefined,
      preset: options.preset || undefined,
      serialized,
      parameters,
    },
  };

  return { nodeMaterial: nm, serialized, parameters };
}
