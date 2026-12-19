import {
  Curve3,
  Material,
  Mesh,
  MeshBuilder,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import * as earcutModule from 'earcut';
const earcut: any = (earcutModule as any).default || earcutModule;
import { createRoundedBoxMesh } from '../../geometry/roundedBox';
import { ToolExecutionContext } from '../ToolExecutionContext';

function seededRand(seed: number): () => number {
  let s = (Math.floor(seed) || 1337) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function applyPosition(
  mesh: Mesh,
  pos?: [number, number, number] | { x: number; y: number; z: number } | Vector3,
  yOffset: number = 0
): void {
  if (!pos) return;
  if (pos instanceof Vector3) {
    mesh.position.set(pos.x, pos.y + yOffset, pos.z);
  } else if (Array.isArray(pos)) {
    mesh.position.set(Number(pos[0]) || 0, (Number(pos[1]) || 0) + yOffset, Number(pos[2]) || 0);
  } else {
    mesh.position.set(Number(pos.x) || 0, (Number(pos.y) || 0) + yOffset, Number(pos.z) || 0);
  }
}

function toVec3(pt: any): Vector3 {
  if (pt instanceof Vector3) return pt.clone();
  if (Array.isArray(pt)) return new Vector3(Number(pt[0]) || 0, Number(pt[1]) || 0, Number(pt[2]) || 0);
  return new Vector3(Number(pt?.x) || 0, Number(pt?.y) || 0, Number(pt?.z) || 0);
}

function toXZVec3(pt: any): Vector3 {
  if (pt instanceof Vector3) return new Vector3(pt.x, 0, pt.z);
  if (Array.isArray(pt)) return new Vector3(Number(pt[0]) || 0, 0, Number(pt[1]) || 0);
  return new Vector3(Number(pt?.x) || 0, 0, Number(pt?.z ?? pt?.y) || 0);
}

export function createScriptGeometryHelpers(
  context: ToolExecutionContext,
  registerMesh: (m: Mesh) => Mesh
) {
  const createBeveledBox = (
    name: string,
    opts: {
      width?: number;
      height?: number;
      depth?: number;
      size?: number;
      radius?: number;
      segments?: number;
      material?: Material;
      position?: [number, number, number] | Vector3 | { x: number; y: number; z: number };
    } = {}
  ): Mesh => {
    const m = createRoundedBoxMesh(
      name || 'beveled_box',
      {
        width: opts.width,
        height: opts.height,
        depth: opts.depth,
        size: opts.size,
        radius: opts.radius ?? 0.04,
        segments: opts.segments ?? 3,
      },
      context.scene
    );
    if (opts.material) m.material = opts.material;
    applyPosition(m, opts.position);
    return registerMesh(m);
  };

  const groundMesh = (m: Mesh, targetY: number = 0): Mesh => {
    if (!m || m.isDisposed()) return m;
    m.refreshBoundingInfo({});
    m.computeWorldMatrix(true);
    m.getBoundingInfo()?.update(m.getWorldMatrix());
    const minY = m.getBoundingInfo()?.boundingBox?.minimumWorld?.y;
    if (typeof minY === 'number' && Number.isFinite(minY)) {
      m.position.y += targetY - minY;
      m.computeWorldMatrix(true);
      m.getBoundingInfo()?.update(m.getWorldMatrix());
    }
    return m;
  };

  const placeOnTop = (mesh: Mesh, targetMesh: Mesh, gap: number = 0): Mesh => {
    if (!mesh || mesh.isDisposed() || !targetMesh || targetMesh.isDisposed()) return mesh;
    targetMesh.computeWorldMatrix(true);
    targetMesh.refreshBoundingInfo({});
    const targetMaxY = targetMesh.getBoundingInfo().boundingBox.maximumWorld.y;
    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo({});
    const meshMinY = mesh.getBoundingInfo().boundingBox.minimumWorld.y;
    if (Number.isFinite(targetMaxY) && Number.isFinite(meshMinY)) {
      mesh.position.y += targetMaxY + gap - meshMinY;
      mesh.computeWorldMatrix(true);
    }
    return mesh;
  };

  const mergeMeshes = (
    meshes: Array<Mesh | null | undefined>,
    name: string = 'MergedMesh',
    opts: { multiMaterial?: boolean; disposeSource?: boolean } = {}
  ): Mesh | null => {
    const valid = (Array.isArray(meshes) ? meshes : []).filter(
      (m): m is Mesh => !!m && m instanceof Mesh && !m.isDisposed() && m.getTotalVertices() > 0
    );
    if (valid.length === 0) return null;
    if (valid.length === 1) {
      if (name) valid[0].name = name;
      return registerMesh(valid[0]);
    }

    const anyHasUV = valid.some((m) => !!m.getVerticesData(VertexBuffer.UVKind));
    const anyHasColors = valid.some((m) => !!m.getVerticesData(VertexBuffer.ColorKind));
    const uniqueMats = new Set(valid.map((m) => m.material || null));
    const useMultiMat = opts.multiMaterial !== undefined ? opts.multiMaterial : uniqueMats.size > 1;
    const disposeSource = opts.disposeSource !== false;

    for (const m of valid) {
      m.computeWorldMatrix(true);
      const vertCount = m.getTotalVertices();
      if (!m.getVerticesData(VertexBuffer.NormalKind)) {
        const pos = m.getVerticesData(VertexBuffer.PositionKind);
        const idx = m.getIndices();
        if (pos && idx) {
          const normals: number[] = [];
          VertexData.ComputeNormals(pos, idx, normals);
          m.setVerticesData(VertexBuffer.NormalKind, normals);
        }
      }
      if (anyHasUV && !m.getVerticesData(VertexBuffer.UVKind)) {
        m.setVerticesData(VertexBuffer.UVKind, new Float32Array(vertCount * 2));
      }
      if (anyHasColors && !m.getVerticesData(VertexBuffer.ColorKind)) {
        const white = new Float32Array(vertCount * 4);
        white.fill(1);
        m.setVerticesData(VertexBuffer.ColorKind, white);
      }
    }

    const merged = Mesh.MergeMeshes(valid, disposeSource, true, undefined, false, useMultiMat);
    if (!merged) return null;
    merged.name = name || merged.name;
    return registerMesh(merged);
  };

  const mirrorMesh = (m: Mesh, axis: 'x' | 'y' | 'z' = 'x', newName?: string): Mesh | null => {
    if (!m || m.isDisposed()) return null;
    const cloned = m.clone(newName || `${m.name}_mirror_${axis}`, null, true) as Mesh;
    if (!cloned) return null;
    cloned.makeGeometryUnique();
    cloned.computeWorldMatrix(true);
    const ax = axis.toLowerCase();
    if (ax === 'x') {
      cloned.position.x = -cloned.position.x;
      cloned.scaling.x = -cloned.scaling.x;
    } else if (ax === 'y') {
      cloned.position.y = -cloned.position.y;
      cloned.scaling.y = -cloned.scaling.y;
    } else {
      cloned.position.z = -cloned.position.z;
      cloned.scaling.z = -cloned.scaling.z;
    }
    cloned.bakeCurrentTransformIntoVertices();
    const indices = cloned.getIndices();
    if (indices && indices.length >= 3) {
      const flipped = Array.from(indices);
      for (let i = 0; i + 2 < flipped.length; i += 3) {
        const tmp = flipped[i + 1];
        flipped[i + 1] = flipped[i + 2];
        flipped[i + 2] = tmp;
      }
      cloned.setIndices(flipped);
    }
    const pos = cloned.getVerticesData(VertexBuffer.PositionKind);
    const idx = cloned.getIndices();
    if (pos && idx) {
      const norms: number[] = [];
      VertexData.ComputeNormals(pos, idx, norms);
      cloned.setVerticesData(VertexBuffer.NormalKind, norms, true);
    }
    return registerMesh(cloned);
  };

  const arrayAlongPath = (
    m: Mesh,
    points: Array<{ x: number; y: number; z: number } | [number, number, number] | Vector3>,
    opts: { alignToTangent?: boolean; keepOriginal?: boolean; merge?: boolean; name?: string } = {}
  ): Mesh[] => {
    if (!m || m.isDisposed() || !Array.isArray(points) || points.length === 0) return [];
    const vecs = points.map(toVec3);
    const clones: Mesh[] = [];
    for (let i = 0; i < vecs.length; i++) {
      const c = m.clone(`${opts.name || m.name}_${i}`, null, true) as Mesh;
      if (!c) continue;
      c.position.copyFrom(vecs[i]);
      if (opts.alignToTangent && vecs.length > 1) {
        const prev = vecs[Math.max(0, i - 1)];
        const next = vecs[Math.min(vecs.length - 1, i + 1)];
        const dir = next.subtract(prev);
        if (dir.lengthSquared() > 1e-6) {
          c.rotation.y = Math.atan2(dir.x, dir.z);
        }
      }
      clones.push(c);
    }
    if (opts.keepOriginal === false && !m.isDisposed()) {
      m.dispose();
    }
    if (opts.merge && clones.length > 1) {
      const merged = mergeMeshes(clones, opts.name || `${m.name}_array`, { disposeSource: true });
      if (merged) return [merged];
    }
    return clones.map((c) => registerMesh(c));
  };

  const radialArray = (
    m: Mesh,
    count: number,
    radius: number = 1,
    opts: {
      center?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
      startAngle?: number;
      endAngle?: number;
      faceOutward?: boolean;
      keepOriginal?: boolean;
      merge?: boolean;
      name?: string;
    } = {}
  ): Mesh[] => {
    if (!m || m.isDisposed() || count <= 0) return [];
    const n = Math.max(1, Math.round(count));
    const center = opts.center ? toVec3(opts.center) : new Vector3(0, m.position.y, 0);
    const start = opts.startAngle ?? 0;
    const end = opts.endAngle ?? start + Math.PI * 2;
    const fullCircle = Math.abs(end - start - Math.PI * 2) < 1e-4;
    const clones: Mesh[] = [];

    for (let i = 0; i < n; i++) {
      const t = fullCircle ? i / n : n > 1 ? i / (n - 1) : 0;
      const angle = start + (end - start) * t;
      const c = m.clone(`${opts.name || m.name}_r${i}`, null, true) as Mesh;
      if (!c) continue;
      c.position.set(
        center.x + Math.cos(angle) * radius,
        center.y,
        center.z + Math.sin(angle) * radius
      );
      if (opts.faceOutward !== false) {
        c.rotation.y = -angle + Math.PI * 0.5;
      }
      clones.push(c);
    }

    if (opts.keepOriginal === false && !m.isDisposed()) {
      m.dispose();
    }
    if (opts.merge && clones.length > 1) {
      const merged = mergeMeshes(clones, opts.name || `${m.name}_radial`, { disposeSource: true });
      if (merged) return [merged];
    }
    return clones.map((c) => registerMesh(c));
  };

  const gridArray = (
    m: Mesh,
    opts: {
      cols?: number;
      rows?: number;
      layers?: number;
      spacingX?: number;
      spacingZ?: number;
      spacingY?: number;
      center?: boolean;
      keepOriginal?: boolean;
      merge?: boolean;
      name?: string;
    } = {}
  ): Mesh[] => {
    if (!m || m.isDisposed()) return [];
    const cols = Math.max(1, Math.round(opts.cols ?? 2));
    const rows = Math.max(1, Math.round(opts.rows ?? 2));
    const layers = Math.max(1, Math.round(opts.layers ?? 1));
    const sx = opts.spacingX ?? 1;
    const sz = opts.spacingZ ?? 1;
    const sy = opts.spacingY ?? 1;
    const ox = opts.center !== false ? -((cols - 1) * sx) * 0.5 : 0;
    const oz = opts.center !== false ? -((rows - 1) * sz) * 0.5 : 0;
    const basePos = m.position.clone();
    const clones: Mesh[] = [];

    for (let ly = 0; ly < layers; ly++) {
      for (let r = 0; r < rows; r++) {
        for (let cIdx = 0; cIdx < cols; cIdx++) {
          const clone = m.clone(`${opts.name || m.name}_${cIdx}_${r}_${ly}`, null, true) as Mesh;
          if (!clone) continue;
          clone.position.set(
            basePos.x + ox + cIdx * sx,
            basePos.y + ly * sy,
            basePos.z + oz + r * sz
          );
          clones.push(clone);
        }
      }
    }

    if (opts.keepOriginal === false && !m.isDisposed()) {
      m.dispose();
    }
    if (opts.merge && clones.length > 1) {
      const merged = mergeMeshes(clones, opts.name || `${m.name}_grid`, { disposeSource: true });
      if (merged) return [merged];
    }
    return clones.map((c) => registerMesh(c));
  };

  const scatterOnMesh = (
    proto: Mesh,
    target: Mesh,
    count: number = 10,
    opts: {
      seed?: number;
      minScale?: number;
      maxScale?: number;
      randomYaw?: boolean;
      yOffset?: number;
      margin?: number;
      keepOriginal?: boolean;
      merge?: boolean;
      name?: string;
    } = {}
  ): Mesh[] => {
    if (!proto || proto.isDisposed() || !target || target.isDisposed() || count <= 0) return [];
    target.computeWorldMatrix(true);
    target.refreshBoundingInfo({});
    const bb = target.getBoundingInfo().boundingBox;
    const margin = opts.margin ?? 0.05;
    const minX = bb.minimumWorld.x + margin;
    const maxX = bb.maximumWorld.x - margin;
    const minZ = bb.minimumWorld.z + margin;
    const maxZ = bb.maximumWorld.z - margin;
    const topY = bb.maximumWorld.y + (opts.yOffset ?? 0);

    const rng = seededRand(opts.seed ?? 77);
    const minS = opts.minScale ?? 0.8;
    const maxS = opts.maxScale ?? 1.2;
    const clones: Mesh[] = [];

    for (let i = 0; i < Math.round(count); i++) {
      const c = proto.clone(`${opts.name || proto.name}_s${i}`, null, true) as Mesh;
      if (!c) continue;
      const x = minX + rng() * Math.max(0.01, maxX - minX);
      const z = minZ + rng() * Math.max(0.01, maxZ - minZ);
      const s = minS + rng() * Math.max(0, maxS - minS);
      c.scaling.scaleInPlace(s);
      if (opts.randomYaw !== false) {
        c.rotation.y = rng() * Math.PI * 2;
      }
      c.position.set(x, topY, z);
      groundMesh(c, topY);
      clones.push(c);
    }

    if (opts.keepOriginal === false && !proto.isDisposed()) {
      proto.dispose();
    }
    if (opts.merge && clones.length > 1) {
      const merged = mergeMeshes(clones, opts.name || `${proto.name}_scattered`, { disposeSource: true });
      if (merged) return [merged];
    }
    return clones.map((c) => registerMesh(c));
  };

  const extrudeShape2D = (
    name: string,
    points2D: Array<[number, number] | { x: number; z?: number; y?: number } | Vector3>,
    height: number = 1,
    opts: {
      holes?: Array<Array<[number, number] | { x: number; z?: number; y?: number } | Vector3>>;
      y?: number;
      bevel?: number;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const shape = (Array.isArray(points2D) ? points2D : []).map(toXZVec3);
    const holes = Array.isArray(opts.holes) ? opts.holes.map((h) => h.map(toXZVec3)) : undefined;
    const depth = Math.max(0.001, Number(height) || 1);
    const bevel = Math.max(0, Math.min(depth * 0.25, Number(opts.bevel) || 0));

    let mesh: Mesh;
    if (bevel > 1e-4 && shape.length >= 3 && !holes) {
      // Build 3-tier chamfered extrusion: bottom bevel, main body, top bevel
      let cx = 0;
      let cz = 0;
      for (const p of shape) {
        cx += p.x;
        cz += p.z;
      }
      cx /= shape.length;
      cz /= shape.length;

      const insetShape = shape.map((p) => {
        const dx = p.x - cx;
        const dz = p.z - cz;
        const dist = Math.hypot(dx, dz);
        const factor = dist > bevel * 1.5 ? (dist - bevel) / dist : 0.85;
        return new Vector3(cx + dx * factor, 0, cz + dz * factor);
      });

      const parts: Mesh[] = [];
      const bodyH = Math.max(0.001, depth - bevel * 2);
      const body = MeshBuilder.ExtrudePolygon(`${name}_body`, { shape, depth: bodyH, wrap: true }, context.scene, earcut);
      body.position.y = bevel + bodyH;
      parts.push(body);

      const topCap = MeshBuilder.ExtrudePolygon(`${name}_top`, { shape: insetShape, depth: bevel, wrap: true }, context.scene, earcut);
      topCap.position.y = depth;
      parts.push(topCap);

      const botCap = MeshBuilder.ExtrudePolygon(`${name}_bot`, { shape: insetShape, depth: bevel, wrap: true }, context.scene, earcut);
      botCap.position.y = bevel;
      parts.push(botCap);

      if (opts.material) {
        for (const p of parts) p.material = opts.material;
      }
      mesh = mergeMeshes(parts, name || 'ExtrudedShape', { disposeSource: true }) || body;
      const baseY = typeof opts.y === 'number' ? opts.y : 0;
      mesh.position.y += baseY;
      applyPosition(mesh, opts.position);
      if (opts.material) mesh.material = opts.material;
      return registerMesh(mesh);
    }

    mesh = MeshBuilder.ExtrudePolygon(
      name || 'ExtrudedShape',
      { shape, depth, holes, wrap: true },
      context.scene,
      earcut
    );
    const baseY = typeof opts.y === 'number' ? opts.y : 0;
    mesh.position.y = baseY + depth;
    applyPosition(mesh, opts.position, depth);
    if (opts.material) mesh.material = opts.material;
    return registerMesh(mesh);
  };

  const createWallWithOpenings = (
    name: string,
    opts: {
      width?: number;
      height?: number;
      thickness?: number;
      openings?: Array<{ x: number; y: number; width?: number; w?: number; height?: number; h?: number }>;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const W = Math.max(0.1, opts.width ?? 4);
    const H = Math.max(0.1, opts.height ?? 3);
    const T = Math.max(0.02, opts.thickness ?? 0.25);
    const halfW = W * 0.5;
    const rawOpenings = Array.isArray(opts.openings) ? opts.openings : [];

    // Partition wall into non-overlapping horizontal slices around sorted openings (no CSG required!)
    const sorted = rawOpenings
      .map((o) => {
        const ow = Math.max(0.05, o.width ?? o.w ?? 1);
        const oh = Math.max(0.05, o.height ?? o.h ?? 1.2);
        const x0 = Math.max(-halfW, Math.min(halfW, o.x - ow * 0.5));
        const x1 = Math.max(-halfW, Math.min(halfW, o.x + ow * 0.5));
        const y0 = Math.max(0, Math.min(H, o.y));
        const y1 = Math.max(0, Math.min(H, o.y + oh));
        return { x0, x1, y0, y1 };
      })
      .filter((o) => o.x1 > o.x0 + 1e-3 && o.y1 > o.y0 + 1e-3)
      .sort((a, b) => a.x0 - b.x0);

    const parts: Mesh[] = [];
    const addBox = (x0: number, x1: number, y0: number, y1: number, idx: number) => {
      const bw = x1 - x0;
      const bh = y1 - y0;
      if (bw <= 1e-3 || bh <= 1e-3) return;
      const b = MeshBuilder.CreateBox(`${name}_seg_${idx}`, { width: bw, height: bh, depth: T }, context.scene);
      b.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0);
      if (opts.material) b.material = opts.material;
      parts.push(b);
    };

    let cursorX = -halfW;
    let segIdx = 0;
    for (const op of sorted) {
      if (op.x0 > cursorX + 1e-3) {
        addBox(cursorX, op.x0, 0, H, segIdx++);
      }
      const spanStart = Math.max(cursorX, op.x0);
      if (op.x1 > spanStart + 1e-3) {
        // Below opening (sill)
        if (op.y0 > 1e-3) addBox(spanStart, op.x1, 0, op.y0, segIdx++);
        // Above opening (lintel)
        if (op.y1 < H - 1e-3) addBox(spanStart, op.x1, op.y1, H, segIdx++);
        cursorX = op.x1;
      }
    }
    if (cursorX < halfW - 1e-3) {
      addBox(cursorX, halfW, 0, H, segIdx++);
    }
    if (parts.length === 0) {
      addBox(-halfW, halfW, 0, H, 0);
    }

    const wall = mergeMeshes(parts, name || 'Wall', { disposeSource: true })!;
    if (opts.material) wall.material = opts.material;
    applyPosition(wall, opts.position);
    return registerMesh(wall);
  };

  const createSweptProfile = (
    name: string,
    profile2D: Array<[number, number] | { x: number; y: number } | Vector3>,
    path3D: Array<[number, number, number] | { x: number; y: number; z: number } | Vector3>,
    opts: {
      smooth?: boolean;
      cap?: number;
      scale?: number;
      material?: Material;
    } = {}
  ): Mesh => {
    const shape = (Array.isArray(profile2D) ? profile2D : []).map((pt: any) => {
      if (pt instanceof Vector3) return pt;
      if (Array.isArray(pt)) return new Vector3(Number(pt[0]) || 0, Number(pt[1]) || 0, 0);
      return new Vector3(Number(pt?.x) || 0, Number(pt?.y) || 0, 0);
    });
    let path = (Array.isArray(path3D) ? path3D : []).map(toVec3);
    if (opts.smooth && path.length >= 3) {
      path = Curve3.CreateCatmullRomSpline(path, Math.max(8, path.length * 4), false).getPoints();
    }
    const mesh = MeshBuilder.ExtrudeShape(
      name || 'SweptProfile',
      {
        shape,
        path,
        scale: opts.scale ?? 1,
        cap: opts.cap ?? Mesh.CAP_ALL,
      },
      context.scene
    );
    if (opts.material) mesh.material = opts.material;
    return registerMesh(mesh);
  };

  const createArch = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute('modeler_create_arch', { name, ...opts }, context);
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        return registerMesh(found);
      }
    }
    return null;
  };

  const createStairs = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute('modeler_create_stairs', { name, ...opts }, context);
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        return registerMesh(found);
      }
    }
    return null;
  };

  const createColumn = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute('modeler_create_column', { name, ...opts }, context);
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        return registerMesh(found);
      }
    }
    return null;
  };

  const createRoof = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute('modeler_create_roof', { name, ...opts }, context);
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        return registerMesh(found);
      }
    }
    return null;
  };

  const createMolding = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute('modeler_create_molding', { name, ...opts }, context);
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        return registerMesh(found);
      }
    }
    return null;
  };

  const facetExtrude = (
    mesh: Mesh,
    direction: 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' = 'top',
    distance: number = 0.25,
    faceId?: number
  ): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    context.service.extrudeFacet(mesh, { direction, faceId }, distance);
    return mesh;
  };

  const facetInset = (
    mesh: Mesh,
    direction: 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' = 'front',
    insetAmount: number = 0.2,
    depth: number = -0.05,
    faceId?: number
  ): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    context.service.insetFacet(mesh, { direction, faceId }, insetAmount, depth);
    return mesh;
  };

  const facetArc = (
    mesh: Mesh,
    direction: 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' = 'top',
    segments: number = 6,
    height: number = 0.5,
    faceId?: number
  ): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    context.service.arcFacet(mesh, { direction, faceId }, segments, height);
    return mesh;
  };

  const facetCutThrough = (
    mesh: Mesh,
    direction: 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right' = 'front',
    depth: number = 1.0,
    faceId?: number
  ): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    context.service.cutThroughFacet(mesh, { direction, faceId }, depth);
    return mesh;
  };

  const subdivideMesh = (mesh: Mesh, iterations: number = 1): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    const iters = Math.max(1, Math.min(3, Math.round(iterations) || 1));
    for (let i = 0; i < iters; i++) {
      context.service.subdivideMesh(mesh);
    }
    return mesh;
  };

  const bakeTextures = async (
    lowPolyMesh: Mesh | string,
    highPolyMesh: Mesh | string,
    opts: Record<string, any> = {}
  ): Promise<any> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const lowName = typeof lowPolyMesh === 'string' ? lowPolyMesh : lowPolyMesh?.name;
    const highName = typeof highPolyMesh === 'string' ? highPolyMesh : highPolyMesh?.name;
    const resStr = await registry.execute(
      'modeler_bake_textures',
      { lowPolyMeshName: lowName, highPolyMeshName: highName, ...opts },
      context
    );
    return JSON.parse(resStr);
  };

  const separateMesh = (mesh: Mesh, mode: 'loose_parts' | 'submeshes' = 'loose_parts'): Mesh[] => {
    if (!mesh || mesh.isDisposed()) return [];
    const before = new Set(context.service.importedMeshes);
    context.service.selectMesh(mesh);
    if (mode === 'submeshes') {
      context.service.separateSelectedSubMeshes();
    } else {
      context.service.separateSelectedLooseParts();
    }
    return context.service.importedMeshes.filter((m) => !before.has(m) && !m.isDisposed());
  };

  const getMesh = (nameOrId: string): Mesh | null => {
    if (!nameOrId) return null;
    return (
      context.findMeshByNameOrId(nameOrId) ||
      (context.scene.getMeshByName(nameOrId) as Mesh | null) ||
      null
    );
  };

  const getBounds = (mesh: Mesh | string): {
    min: { x: number; y: number; z: number };
    max: { x: number; y: number; z: number };
    size: { x: number; y: number; z: number };
    center: { x: number; y: number; z: number };
  } | null => {
    const target = typeof mesh === 'string' ? getMesh(mesh) : mesh;
    if (!target || target.isDisposed()) return null;
    target.computeWorldMatrix(true);
    target.refreshBoundingInfo({});
    const bb = target.getBoundingInfo().boundingBox;
    const min = bb.minimumWorld;
    const max = bb.maximumWorld;
    return {
      min: { x: min.x, y: min.y, z: min.z },
      max: { x: max.x, y: max.y, z: max.z },
      size: { x: max.x - min.x, y: max.y - min.y, z: max.z - min.z },
      center: { x: (min.x + max.x) * 0.5, y: (min.y + max.y) * 0.5, z: (min.z + max.z) * 0.5 },
    };
  };

  const createSDFMesh = async (
    name: string,
    primitives: any[],
    opts: { resolution?: number; smoothK?: number; material?: Material; position?: any } = {}
  ): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute(
        'modeler_create_sdf_mesh',
        {
          name,
          primitives,
          resolution: opts.resolution ?? 36,
          smoothK: opts.smoothK ?? 0.12,
        },
        context
      );
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.name || name) as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        applyPosition(found, opts.position);
        return registerMesh(found);
      }
    }
    return null;
  };

  const subdSmooth = (mesh: Mesh, iterations: number = 1): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    const iters = Math.max(1, Math.min(3, Math.round(iterations) || 1));
    context.service.subDSmoothMeshOrFacet(iters, mesh);
    return mesh;
  };

  const solidifyMesh = (mesh: Mesh, thickness: number = 0.08, flip: boolean = false): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    context.service.solidifyMeshOrFacet(thickness, flip, mesh);
    return mesh;
  };

  const createTextMesh = async (
    text: string,
    opts: {
      name?: string;
      font?: string;
      size?: number;
      depth?: number;
      resolution?: number;
      color?: string;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      const resStr = await registry.execute(
        'modeler_create_text_mesh',
        {
          text,
          name: opts.name,
          font: opts.font,
          size: opts.size,
          depth: opts.depth,
          resolution: opts.resolution,
          color: opts.color,
        },
        context
      );
      const parsed = JSON.parse(resStr);
      const found = context.scene.getMeshByName(parsed?.meshName || parsed?.name || opts.name || '') as Mesh | null;
      if (found) {
        if (opts.material) found.material = opts.material;
        applyPosition(found, opts.position);
        return registerMesh(found);
      }
    }
    return null;
  };

  const placeDecal = async (targetMesh: Mesh | string, opts: Record<string, any> = {}): Promise<any> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const meshName = typeof targetMesh === 'string' ? targetMesh : targetMesh?.name;
    const resStr = await registry.execute(
      'modeler_decal',
      { action: 'place', meshName, ...opts },
      context
    );
    return JSON.parse(resStr);
  };

  const createHeightmap = async (name: string, opts: Record<string, any> = {}): Promise<Mesh | null> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const resStr = await registry.execute(
      'modeler_create_heightmap',
      { name, ...opts },
      context
    );
    const parsed = JSON.parse(resStr);
    const found = context.scene.getMeshByName(parsed?.meshName || parsed?.name || name) as Mesh | null;
    if (found) {
      if (opts.material) found.material = opts.material;
      return registerMesh(found);
    }
    return null;
  };

  const retopologizeMesh = async (
    targetMesh: Mesh | string,
    opts: { mode?: string; targetTriangles?: number; ratio?: number } = {}
  ): Promise<any> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const meshName = typeof targetMesh === 'string' ? targetMesh : targetMesh?.name;
    const resStr = await registry.execute(
      'modeler_retopologize_mesh',
      { meshName, mode: opts.mode || 'decimate', ...opts },
      context
    );
    return JSON.parse(resStr);
  };

  const uvUnwrap = async (targetMesh: Mesh | string, opts: Record<string, any> = {}): Promise<any> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const meshName = typeof targetMesh === 'string' ? targetMesh : targetMesh?.name;
    const resStr = await registry.execute(
      'modeler_uv_unwrap',
      { meshName, ...opts },
      context
    );
    return JSON.parse(resStr);
  };

  const rigMesh = async (
    targetMesh: Mesh | string,
    opts: { rigType?: 'humanoid' | 'quadruped' | 'spine'; [key: string]: any } = {}
  ): Promise<any> => {
    const registry = context.aiAgent?.toolRegistry;
    if (!registry) return null;
    const meshName = typeof targetMesh === 'string' ? targetMesh : targetMesh?.name;
    const resStr = await registry.execute(
      'modeler_rig_and_weight',
      { meshName, rigType: opts.rigType || 'humanoid', ...opts },
      context
    );
    return JSON.parse(resStr);
  };

  const deformMesh = (
    mesh: Mesh,
    fn: (pos: Vector3, normal: Vector3, uv: { u: number; v: number }, index: number) => Vector3 | void
  ): Mesh => {
    if (!mesh || mesh.isDisposed() || typeof fn !== 'function') return mesh;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!positions) return mesh;
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
    const nextPos = new Float32Array(positions.length);
    const vertCount = positions.length / 3;
    const p = new Vector3();
    const n = new Vector3();

    for (let i = 0; i < vertCount; i++) {
      p.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      if (normals) {
        n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
      } else {
        n.set(0, 1, 0);
      }
      const uv = uvs ? { u: uvs[i * 2], v: uvs[i * 2 + 1] } : { u: 0, v: 0 };
      const res = fn(p, n, uv, i);
      const out = res instanceof Vector3 ? res : p;
      nextPos[i * 3] = out.x;
      nextPos[i * 3 + 1] = out.y;
      nextPos[i * 3 + 2] = out.z;
    }

    mesh.setVerticesData(VertexBuffer.PositionKind, nextPos, false);
    const indices = mesh.getIndices();
    if (indices) {
      const recomputedNormals: number[] = [];
      VertexData.ComputeNormals(nextPos, indices, recomputedNormals);
      mesh.setVerticesData(VertexBuffer.NormalKind, recomputedNormals, false);
    }
    mesh.refreshBoundingInfo({});
    return mesh;
  };

  const createLathe = (
    name: string,
    profile2D: Array<[number, number] | { x?: number; r?: number; y: number } | Vector3>,
    opts: {
      tessellation?: number;
      cap?: number;
      closed?: boolean;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const shape = (Array.isArray(profile2D) ? profile2D : []).map((pt: any) => {
      if (pt instanceof Vector3) return pt;
      if (Array.isArray(pt)) return new Vector3(Math.max(0, Number(pt[0]) || 0), Number(pt[1]) || 0, 0);
      return new Vector3(Math.max(0, Number(pt?.r ?? pt?.x) || 0), Number(pt?.y) || 0, 0);
    });
    const mesh = MeshBuilder.CreateLathe(
      name || 'LatheMesh',
      {
        shape,
        tessellation: Math.max(6, Math.min(64, Math.round(opts.tessellation ?? 20))),
        cap: opts.cap ?? Mesh.CAP_ALL,
        closed: opts.closed !== false,
      },
      context.scene
    );
    applyPosition(mesh, opts.position);
    if (opts.material) mesh.material = opts.material;
    return registerMesh(mesh);
  };

  const createTube = (
    name: string,
    pathPoints: Array<[number, number, number] | { x: number; y: number; z: number } | Vector3>,
    opts: {
      radius?: number;
      radiusStart?: number;
      radiusEnd?: number;
      tessellation?: number;
      cap?: number;
      smooth?: boolean;
      material?: Material;
    } = {}
  ): Mesh => {
    let pts = (Array.isArray(pathPoints) ? pathPoints : []).map(toVec3);
    if (opts.smooth && pts.length >= 3) {
      pts = Curve3.CreateCatmullRomSpline(pts, Math.max(6, Math.min(24, pts.length * 3)), false).getPoints();
    }
    const rStart = opts.radiusStart ?? opts.radius ?? 0.1;
    const rEnd = opts.radiusEnd ?? opts.radius ?? rStart;
    const hasTaper = Math.abs(rStart - rEnd) > 1e-6;
    const maxIdx = Math.max(1, pts.length - 1);
    const mesh = MeshBuilder.CreateTube(
      name || 'TubeMesh',
      {
        path: pts,
        radius: hasTaper ? undefined : rStart,
        radiusFunction: hasTaper ? (i) => rStart + (rEnd - rStart) * (i / maxIdx) : undefined,
        tessellation: Math.max(5, Math.min(48, Math.round(opts.tessellation ?? 12))),
        cap: opts.cap ?? Mesh.CAP_ALL,
      },
      context.scene
    );
    if (opts.material) mesh.material = opts.material;
    return registerMesh(mesh);
  };

  const createLoft = (
    name: string,
    rings: Array<{
      y: number;
      rx: number;
      rz?: number;
      offsetX?: number;
      offsetZ?: number;
      twist?: number;
    }>,
    opts: {
      sides?: number;
      cap?: boolean;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const sides = Math.max(5, Math.min(64, Math.round(opts.sides ?? 16)));
    const validRings = Array.isArray(rings) ? rings : [];
    const pathArray: Vector3[][] = [];

    for (const r of validRings) {
      const rx = Math.max(0.001, r.rx);
      const rz = Math.max(0.001, r.rz ?? r.rx);
      const ox = r.offsetX ?? 0;
      const oz = r.offsetZ ?? 0;
      const twist = r.twist ?? 0;
      const ringPts: Vector3[] = [];
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2 + twist;
        ringPts.push(new Vector3(ox + Math.cos(a) * rx, r.y, oz + Math.sin(a) * rz));
      }
      pathArray.push(ringPts);
    }

    const parts: Mesh[] = [];
    const ribbon = MeshBuilder.CreateRibbon(
      `${name}_shell`,
      { pathArray, closeArray: false, closePath: false },
      context.scene
    );
    if (opts.material) ribbon.material = opts.material;
    parts.push(ribbon);

    if (opts.cap !== false && validRings.length >= 2) {
      const first = validRings[0];
      const last = validRings[validRings.length - 1];
      if (first.rx > 0.005) {
        const bot = MeshBuilder.CreateDisc(`${name}_bot`, { radius: 1, tessellation: sides }, context.scene);
        bot.rotation.x = -Math.PI * 0.5;
        bot.scaling.set(first.rx, first.rz ?? first.rx, 1);
        bot.position.set(first.offsetX ?? 0, first.y, first.offsetZ ?? 0);
        if (opts.material) bot.material = opts.material;
        parts.push(bot);
      }
      if (last.rx > 0.005) {
        const top = MeshBuilder.CreateDisc(`${name}_top`, { radius: 1, tessellation: sides }, context.scene);
        top.rotation.x = Math.PI * 0.5;
        top.scaling.set(last.rx, last.rz ?? last.rx, 1);
        top.position.set(last.offsetX ?? 0, last.y, last.offsetZ ?? 0);
        if (opts.material) top.material = opts.material;
        parts.push(top);
      }
    }

    const mesh = mergeMeshes(parts, name || 'LoftMesh', { disposeSource: true }) || ribbon;
    if (opts.material) mesh.material = opts.material;
    applyPosition(mesh, opts.position);
    return registerMesh(mesh);
  };

  const createFoliageCluster = (
    name: string,
    opts: {
      radius?: number;
      lobes?: number;
      detail?: 'low' | 'medium';
      seed?: number;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const radius = Math.max(0.08, opts.radius ?? 0.5);
    const lobes = Math.max(1, Math.min(8, Math.round(opts.lobes ?? 4)));
    const subs = opts.detail === 'medium' ? 2 : 1;
    const rng = seededRand(opts.seed ?? 31);
    const parts: Mesh[] = [];

    for (let i = 0; i < lobes; i++) {
      const r = radius * (i === 0 ? 0.72 : 0.42 + rng() * 0.28);
      const lobe = MeshBuilder.CreateIcoSphere(
        `${name}_lobe_${i}`,
        { radius: r, subdivisions: subs },
        context.scene
      );
      if (i > 0) {
        const angle = ((i - 1) / Math.max(1, lobes - 1)) * Math.PI * 2 + rng() * 0.5;
        const dist = radius * (0.35 + rng() * 0.25);
        lobe.position.set(Math.cos(angle) * dist, (rng() - 0.35) * radius * 0.4, Math.sin(angle) * dist);
      }
      lobe.scaling.set(0.9 + rng() * 0.25, 0.75 + rng() * 0.3, 0.9 + rng() * 0.25);
      if (opts.material) lobe.material = opts.material;
      parts.push(lobe);
    }

    const cluster = mergeMeshes(parts, name || 'FoliageCluster', { disposeSource: true })!;
    if (opts.material) cluster.material = opts.material;
    groundMesh(cluster, 0);
    applyPosition(cluster, opts.position);
    return registerMesh(cluster);
  };

  const createTree = (
    name: string,
    opts: {
      style?: 'palm' | 'pine' | 'oak' | 'cypress';
      height?: number;
      bend?: number;
      fronds?: number;
      seed?: number;
      trunkMat?: Material;
      foliageMat?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const style = opts.style || 'oak';
    const H = Math.max(0.5, opts.height ?? 3.5);
    const rng = seededRand(opts.seed ?? 19);
    const parts: Mesh[] = [];

    if (style === 'palm') {
      const bend = opts.bend ?? H * 0.14;
      const trunkPts = [
        new Vector3(0, 0, 0),
        new Vector3(bend * 0.3, H * 0.35, 0),
        new Vector3(bend * 0.85, H * 0.72, bend * 0.15),
        new Vector3(bend, H * 0.96, bend * 0.25),
      ];
      const trunk = createTube(`${name}_trunk`, trunkPts, {
        radiusStart: H * 0.045,
        radiusEnd: H * 0.024,
        tessellation: 7,
        smooth: false,
        material: opts.trunkMat,
      });
      parts.push(trunk);

      // Low-poly arched ribbon fronds (~24 tris each -> ~200 tris total per palm!)
      const frondCount = Math.max(5, Math.min(12, Math.round(opts.fronds ?? 8)));
      const crown = trunkPts[trunkPts.length - 1];
      const frondLen = H * 0.42;
      const frondW = H * 0.095;

      for (let f = 0; f < frondCount; f++) {
        const yaw = (f / frondCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
        const pitch = 0.25 + (f % 2) * 0.28;
        const segs = 5;
        const leftEdge: Vector3[] = [];
        const rightEdge: Vector3[] = [];
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);

        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const dist = t * frondLen;
          const archY = Math.sin(t * Math.PI * 0.82) * frondLen * pitch - t * t * frondLen * 0.38;
          const halfW = Math.sin(t * Math.PI) * frondW * (1 - t * 0.25);
          const cx = crown.x + cosY * dist;
          const cy = crown.y + archY;
          const cz = crown.z + sinY * dist;
          const px = -sinY * halfW;
          const pz = cosY * halfW;
          leftEdge.push(new Vector3(cx + px, cy - halfW * 0.18, cz + pz));
          rightEdge.push(new Vector3(cx - px, cy - halfW * 0.18, cz - pz));
        }

        const blade = MeshBuilder.CreateRibbon(
          `${name}_frond_${f}`,
          { pathArray: [leftEdge, rightEdge] },
          context.scene
        );
        if (opts.foliageMat) blade.material = opts.foliageMat;
        parts.push(blade);
      }
    } else if (style === 'pine') {
      const trunk = MeshBuilder.CreateCylinder(
        `${name}_trunk`,
        { height: H * 0.35, diameterBottom: H * 0.12, diameterTop: H * 0.07, tessellation: 7 },
        context.scene
      );
      trunk.position.y = H * 0.175;
      if (opts.trunkMat) trunk.material = opts.trunkMat;
      parts.push(trunk);

      const tiers = 3;
      for (let t = 0; t < tiers; t++) {
        const frac = t / tiers;
        const coneH = H * (0.42 - frac * 0.07);
        const coneD = H * (0.56 - frac * 0.14);
        const cone = MeshBuilder.CreateCylinder(
          `${name}_tier_${t}`,
          { height: coneH, diameterTop: 0.02, diameterBottom: coneD, tessellation: 8 },
          context.scene
        );
        cone.position.y = H * (0.38 + frac * 0.24);
        if (opts.foliageMat) cone.material = opts.foliageMat;
        parts.push(cone);
      }
    } else if (style === 'cypress') {
      const trunk = MeshBuilder.CreateCylinder(
        `${name}_trunk`,
        { height: H * 0.22, diameterBottom: H * 0.1, diameterTop: H * 0.07, tessellation: 7 },
        context.scene
      );
      trunk.position.y = H * 0.11;
      if (opts.trunkMat) trunk.material = opts.trunkMat;
      parts.push(trunk);

      const body = createLoft(
        `${name}_body`,
        [
          { y: H * 0.16, rx: H * 0.12 },
          { y: H * 0.45, rx: H * 0.18 },
          { y: H * 0.78, rx: H * 0.12 },
          { y: H, rx: 0.015 },
        ],
        { sides: 8, material: opts.foliageMat }
      );
      parts.push(body);
    } else {
      // Oak / deciduous
      const trunk = MeshBuilder.CreateCylinder(
        `${name}_trunk`,
        { height: H * 0.48, diameterBottom: H * 0.15, diameterTop: H * 0.09, tessellation: 8 },
        context.scene
      );
      trunk.position.y = H * 0.24;
      if (opts.trunkMat) trunk.material = opts.trunkMat;
      parts.push(trunk);

      const canopy = createFoliageCluster(`${name}_canopy`, {
        radius: H * 0.36,
        lobes: 5,
        detail: 'low',
        seed: opts.seed ?? 19,
        material: opts.foliageMat,
      });
      canopy.position.y = H * 0.44;
      parts.push(canopy);
    }

    const tree = mergeMeshes(parts, name || `Tree_${style}`, { disposeSource: true })!;
    groundMesh(tree, 0);
    applyPosition(tree, opts.position);
    return registerMesh(tree);
  };

  const createTerrainPatch = (
    name: string,
    opts: {
      width?: number;
      depth?: number;
      subdivisions?: number;
      heightFn?: (x: number, z: number) => number;
      material?: Material;
      position?: [number, number, number] | { x: number; y: number; z: number } | Vector3;
    } = {}
  ): Mesh => {
    const W = Math.max(0.5, opts.width ?? 10);
    const D = Math.max(0.5, opts.depth ?? 10);
    const subs = Math.max(4, Math.min(64, Math.round(opts.subdivisions ?? 24)));
    const mesh = MeshBuilder.CreateGround(
      name || 'TerrainPatch',
      { width: W, height: D, subdivisions: subs, updatable: true },
      context.scene
    );
    if (typeof opts.heightFn === 'function') {
      const fn = opts.heightFn;
      deformMesh(mesh, (pos) => {
        pos.y = Number(fn(pos.x, pos.z)) || 0;
      });
    }
    if (opts.material) mesh.material = opts.material;
    applyPosition(mesh, opts.position);
    return registerMesh(mesh);
  };

  const autoUV = (m: Mesh, scale: number = 1.0): Mesh => {
    if (m && m instanceof Mesh && !m.isDisposed()) {
      const existingUvs = m.getVerticesData(VertexBuffer.UVKind);
      const normals = m.getVerticesData(VertexBuffer.NormalKind);
      const indices = m.getIndices();
      let hasCurvedSeam = false;
      if (existingUvs && normals && indices && indices.length >= 3) {
        const dominantAxis = (idx: number): number => {
          const nx = Math.abs(normals[idx * 3]);
          const ny = Math.abs(normals[idx * 3 + 1]);
          const nz = Math.abs(normals[idx * 3 + 2]);
          if (ny >= nx && ny >= nz) return 1;
          return nx >= nz ? 0 : 2;
        };
        for (let t = 0; t + 2 < indices.length; t += 3) {
          const a = dominantAxis(indices[t]);
          const b = dominantAxis(indices[t + 1]);
          const c = dominantAxis(indices[t + 2]);
          if (a !== b || b !== c) {
            hasCurvedSeam = true;
            break;
          }
        }
      }
      if (hasCurvedSeam && existingUvs) {
        const scaled = new Float32Array(existingUvs.length);
        for (let i = 0; i < existingUvs.length; i++) {
          scaled[i] = existingUvs[i] * scale;
        }
        m.setVerticesData(VertexBuffer.UVKind, scaled);
      } else {
        const prev = context.service.selectedMesh;
        context.service.selectedMesh = m;
        context.service.applyTriplanarUVs(scale);
        context.service.selectedMesh = prev;
      }
    }
    return m;
  };

  const getPolyCount = (mesh?: Mesh): number => {
    if (mesh && mesh instanceof Mesh && !mesh.isDisposed()) {
      return Math.floor(mesh.getTotalIndices() / 3);
    }
    let total = 0;
    for (const m of context.service.scene.meshes) {
      if (m instanceof Mesh && !m.isDisposed() && !context.service.isEditorHelper(m)) {
        total += Math.floor(m.getTotalIndices() / 3);
      }
    }
    return total;
  };

  return {
    createBeveledBox,
    groundMesh,
    placeOnTop,
    mergeMeshes,
    mirrorMesh,
    arrayAlongPath,
    radialArray,
    gridArray,
    scatterOnMesh,
    extrudeShape2D,
    createWallWithOpenings,
    createSweptProfile,
    createArch,
    createStairs,
    createColumn,
    createRoof,
    createMolding,
    facetExtrude,
    facetInset,
    facetArc,
    facetCutThrough,
    subdivideMesh,
    bakeTextures,
    separateMesh,
    getMesh,
    getBounds,
    createSDFMesh,
    subdSmooth,
    solidifyMesh,
    createTextMesh,
    placeDecal,
    createHeightmap,
    retopologizeMesh,
    uvUnwrap,
    rigMesh,
    deformMesh,
    createLathe,
    createTube,
    createLoft,
    createFoliageCluster,
    createTree,
    createTerrainPatch,
    autoUV,
    getPolyCount,
  };
}
