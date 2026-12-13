import * as BABYLON_CORE from '@babylonjs/core';
import {
  Angle,
  Axis,
  Color3,
  Color4,
  CSG,
  CSG2,
  Curve3,
  DynamicTexture,
  GlowLayer,
  Matrix,
  Mesh,
  MeshBuilder,
  MultiMaterial,
  Path3D,
  PBRMaterial,
  PolygonMeshBuilder,
  Quaternion,
  Space,
  StandardMaterial,
  Texture,
  Tools,
  TransformNode,
  Vector2,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import * as earcutModule from 'earcut';
const earcut: any = (earcutModule as any).default || earcutModule;
import { AbstractTool } from '../AbstractTool';
import { ToolExecutionContext } from '../ToolExecutionContext';
import { createScriptPbrHelpers } from './babylonScriptPbrHelpers';
import { createScriptGeometryHelpers } from './babylonScriptGeometryHelpers';

function createFallback2DContext(): Record<string, any> {
  const noop = () => {};
  const gradStub = () => ({ addColorStop: noop });
  return {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    font: '10px sans-serif',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: noop,
    clearRect: noop,
    strokeRect: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    arc: noop,
    arcTo: noop,
    ellipse: noop,
    rect: noop,
    quadraticCurveTo: noop,
    bezierCurveTo: noop,
    fill: noop,
    stroke: noop,
    clip: noop,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    transform: noop,
    setTransform: noop,
    resetTransform: noop,
    setLineDash: noop,
    getLineDash: () => [],
    fillText: noop,
    strokeText: noop,
    measureText: (text: string) => ({ width: String(text || '').length * 6 }),
    createLinearGradient: gradStub,
    createRadialGradient: gradStub,
    createConicGradient: gradStub,
    createPattern: () => null,
    drawImage: noop,
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
    }),
    getImageData: (_x: number, _y: number, w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(Math.max(1, w * h * 4)),
    }),
    putImageData: noop,
  };
}

/**
 * DynamicTexture wrapper that preserves native CanvasRenderingContext2D in browsers
 * while providing a safe no-op 2D context fallback in headless jsdom/NullEngine runs.
 */
class SafeDynamicTexture extends DynamicTexture {
  private _fallbackCtx: any = null;

  public override getContext(): any {
    const ctx = super.getContext();
    if (ctx) return ctx;
    if (!this._fallbackCtx) {
      this._fallbackCtx = createFallback2DContext();
      (this as any)._context = this._fallbackCtx;
    }
    return this._fallbackCtx;
  }

  public override update(invertY?: boolean, premulAlpha?: boolean, allowGPUOptimization?: boolean): void {
    if (this._fallbackCtx) return;
    super.update(invertY, premulAlpha, allowGPUOptimization);
  }
}

export class ExecuteBabylonCodeTool extends AbstractTool {
  public readonly name = 'modeler_execute_babylon_code';
  public readonly description =
    'Executes custom procedural Babylon.js JavaScript code directly against the live scene with full PBR material and high-level geometry helpers. Ideal for building complete 3D models in a single call.';

  public readonly parameters = {
    type: 'object',
    properties: {
      description: { type: 'string', description: 'Short summary of what this script builds or updates.' },
      code: {
        type: 'string',
        description:
          'JavaScript function body (supports async/await; PBR-only). Scope includes Babylon classes (scene, service, BABYLON, MeshBuilder, Mesh, TransformNode, Vector2, Vector3, Color3, Color4, Quaternion, Matrix, Curve3, Path3D, Axis, Space, Angle, Tools, PolygonMeshBuilder, GlowLayer, PBRMaterial, MultiMaterial, Texture, DynamicTexture, VertexData, VertexBuffer, CSG, CSG2, earcut), PBR helpers (createPBRMaterial, createMaterial, createPBRFromCanvas, createFacadeMaterial, createWaterMaterial, await generatePBRTexture, paintVertexGradient, applyWorldUV, autoUV), Geometry/Architecture helpers (createBeveledBox, extrudeShape2D, createWallWithOpenings, createSweptProfile, await createArch, await createStairs, await createColumn, await createRoof, await createMolding, createLathe, createTube, createLoft, solidifyMesh, facetExtrude, facetInset, facetArc, facetCutThrough, subdivideMesh, await createTextMesh, await placeDecal, await createHeightmap), Organic/Nature/Post helpers (await createSDFMesh, subdSmooth, deformMesh, createTree, createFoliageCluster, createTerrainPatch, await retopologizeMesh, await uvUnwrap, await bakeTextures, await rigMesh, separateMesh), Layout/Scene/Boolean helpers (mergeMeshes, mirrorMesh, arrayAlongPath, radialArray, gridArray, scatterOnMesh, groundMesh, placeOnTop, getMesh, getBounds, await booleanOp, registerMesh, getPolyCount). Return a summary string or object.',
      },
    },
    required: ['code'],
  };

  public async execute(args: any, context: ToolExecutionContext): Promise<string> {
    const code = String(args.code || '');
    if (!code.trim()) {
      throw new Error('Empty code passed to modeler_execute_babylon_code.');
    }

    const meshesBefore = new Set(context.service.scene.meshes);
    const materialsBefore = new Set(context.service.scene.materials);
    const transformNodesBefore = new Set(context.service.scene.transformNodes);
    const explicitlyRegistered: Mesh[] = [];

    const registerMesh = (m: Mesh) => {
      if (m && m instanceof Mesh && !m.isDisposed()) {
        context.registerCreatedMesh(m);
        explicitlyRegistered.push(m);
      }
      return m;
    };

    const pbrHelpers = createScriptPbrHelpers(context);
    const geomHelpers = createScriptGeometryHelpers(context, registerMesh);

    const resolveMeshArg = async (arg: any): Promise<Mesh | null> => {
      const resolved = await Promise.resolve(arg);
      if (!resolved) return null;
      if (typeof resolved === 'string') {
        return (
          context.findMeshByNameOrId(resolved) ||
          (context.scene.getMeshByName(resolved) as Mesh | null) ||
          null
        );
      }
      return resolved as Mesh;
    };

    const booleanOp = async (
      baseMesh: Mesh | string | Promise<Mesh | null>,
      toolMesh: Mesh | string | Promise<Mesh | null>,
      op: 'union' | 'subtract' | 'intersect' = 'subtract',
      newName?: string,
      keepTool: boolean = false
    ) => {
      const resolvedBase = await resolveMeshArg(baseMesh);
      const resolvedTool = await resolveMeshArg(toolMesh);
      if (!resolvedBase || !resolvedTool) {
        throw new Error(
          `booleanOp requires two valid meshes (received base=${typeof baseMesh === 'string' ? baseMesh : resolvedBase?.name || String(baseMesh)}, tool=${typeof toolMesh === 'string' ? toolMesh : resolvedTool?.name || String(toolMesh)}). Note: booleanOp is async, use await booleanOp(...).`
        );
      }
      const res = await context.service.performCSGOperation(resolvedBase, resolvedTool, op, keepTool);
      if (res && newName) res.name = newName;
      return res;
    };

    const BABYLON_NS = {
      ...BABYLON_CORE,
      DynamicTexture: SafeDynamicTexture,
    };

    const formatScriptError = (err: any, source: string): Error => {
      const msg = err?.message || String(err);
      const stack = String(err?.stack || '');
      const lines = source.split('\n');
      let lineNum: number | null = null;
      const match =
        stack.match(/<anonymous>:(\d+):(\d+)/) ||
        stack.match(/Function:(\d+):(\d+)/) ||
        stack.match(/eval:(\d+):(\d+)/);
      if (match) {
        const candidate = Math.max(1, parseInt(match[1], 10) - 2);
        if (candidate <= lines.length) {
          lineNum = candidate;
        }
      }
      let snippet = '';
      if (lineNum !== null) {
        const start = Math.max(1, lineNum - 3);
        const end = Math.min(lines.length, lineNum + 3);
        const excerpt: string[] = [];
        for (let l = start; l <= end; l++) {
          const marker = l === lineNum ? '>>>' : '   ';
          excerpt.push(`${marker} ${String(l).padStart(3, ' ')} | ${lines[l - 1]}`);
        }
        snippet = `\nNear line ${lineNum}:\n${excerpt.join('\n')}`;
      }
      return new Error(`Babylon script failed (scene rolled back cleanly): ${msg}${snippet}`);
    };

    const scopeEntries: Array<[string, any]> = [
      ['scene', context.scene],
      ['service', context.service],
      ['BABYLON', BABYLON_NS],
      ['MeshBuilder', MeshBuilder],
      ['Mesh', Mesh],
      ['TransformNode', TransformNode],
      ['Vector2', Vector2],
      ['Vector3', Vector3],
      ['Color3', Color3],
      ['Color4', Color4],
      ['Quaternion', Quaternion],
      ['Matrix', Matrix],
      ['Curve3', Curve3],
      ['Path3D', Path3D],
      ['Axis', Axis],
      ['Space', Space],
      ['Angle', Angle],
      ['Tools', Tools],
      ['PolygonMeshBuilder', PolygonMeshBuilder],
      ['GlowLayer', GlowLayer],
      ['PBRMaterial', PBRMaterial],
      ['StandardMaterial', StandardMaterial],
      ['MultiMaterial', MultiMaterial],
      ['Texture', Texture],
      ['DynamicTexture', SafeDynamicTexture],
      ['VertexData', VertexData],
      ['VertexBuffer', VertexBuffer],
      ['CSG', CSG],
      ['CSG2', CSG2],
      ['earcut', earcut],
      ['registerMesh', registerMesh],
      // PBR material & surface helpers
      ['createMaterial', pbrHelpers.createMaterial],
      ['createPBRMaterial', pbrHelpers.createPBRMaterial],
      ['createPBRFromCanvas', pbrHelpers.createPBRFromCanvas],
      ['createFacadeMaterial', pbrHelpers.createFacadeMaterial],
      ['createWaterMaterial', pbrHelpers.createWaterMaterial],
      ['generatePBRTexture', pbrHelpers.generatePBRTexture],
      ['paintVertexGradient', pbrHelpers.paintVertexGradient],
      ['applyWorldUV', pbrHelpers.applyWorldUV],
      // Geometry, architecture, organic, nature & array helpers
      ['createBeveledBox', geomHelpers.createBeveledBox],
      ['createRoundedBox', geomHelpers.createBeveledBox],
      ['extrudeShape2D', geomHelpers.extrudeShape2D],
      ['createWallWithOpenings', geomHelpers.createWallWithOpenings],
      ['createSweptProfile', geomHelpers.createSweptProfile],
      ['createArch', geomHelpers.createArch],
      ['createStairs', geomHelpers.createStairs],
      ['createColumn', geomHelpers.createColumn],
      ['createRoof', geomHelpers.createRoof],
      ['createMolding', geomHelpers.createMolding],
      ['facetExtrude', geomHelpers.facetExtrude],
      ['facetInset', geomHelpers.facetInset],
      ['facetArc', geomHelpers.facetArc],
      ['facetCutThrough', geomHelpers.facetCutThrough],
      ['subdivideMesh', geomHelpers.subdivideMesh],
      ['bakeTextures', geomHelpers.bakeTextures],
      ['separateMesh', geomHelpers.separateMesh],
      ['getMesh', geomHelpers.getMesh],
      ['getBounds', geomHelpers.getBounds],
      ['createLathe', geomHelpers.createLathe],
      ['createTube', geomHelpers.createTube],
      ['createLoft', geomHelpers.createLoft],
      ['createSDFMesh', geomHelpers.createSDFMesh],
      ['subdSmooth', geomHelpers.subdSmooth],
      ['solidifyMesh', geomHelpers.solidifyMesh],
      ['createTextMesh', geomHelpers.createTextMesh],
      ['placeDecal', geomHelpers.placeDecal],
      ['createHeightmap', geomHelpers.createHeightmap],
      ['retopologizeMesh', geomHelpers.retopologizeMesh],
      ['uvUnwrap', geomHelpers.uvUnwrap],
      ['rigMesh', geomHelpers.rigMesh],
      ['deformMesh', geomHelpers.deformMesh],
      ['createTree', geomHelpers.createTree],
      ['createFoliageCluster', geomHelpers.createFoliageCluster],
      ['createTerrainPatch', geomHelpers.createTerrainPatch],
      ['mergeMeshes', geomHelpers.mergeMeshes],
      ['mirrorMesh', geomHelpers.mirrorMesh],
      ['arrayAlongPath', geomHelpers.arrayAlongPath],
      ['radialArray', geomHelpers.radialArray],
      ['gridArray', geomHelpers.gridArray],
      ['scatterOnMesh', geomHelpers.scatterOnMesh],
      ['groundMesh', geomHelpers.groundMesh],
      ['placeOnTop', geomHelpers.placeOnTop],
      ['autoUV', geomHelpers.autoUV],
      ['getPolyCount', geomHelpers.getPolyCount],
      ['booleanOp', booleanOp],
    ];

    let returnVal: any;
    try {
      const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
      const fn = new AsyncFunction(...scopeEntries.map(([k]) => k), code);
      returnVal = await fn(...scopeEntries.map(([, v]) => v));
    } catch (err: any) {
      for (const m of [...context.service.scene.meshes]) {
        if (!meshesBefore.has(m) && !m.isDisposed() && !context.service.isEditorHelper(m)) {
          m.dispose(false, false);
        }
      }
      for (const tn of [...context.service.scene.transformNodes]) {
        if (!transformNodesBefore.has(tn) && !tn.isDisposed()) {
          tn.dispose();
        }
      }
      for (const mat of [...context.service.scene.materials]) {
        if (!materialsBefore.has(mat)) {
          mat.dispose(false, false);
        }
      }
      context.service.importedMeshes = context.service.importedMeshes.filter((m) => !m.isDisposed());
      throw formatScriptError(err, code);
    }

    // Automatically register any new non-disposed meshes added to the scene during script execution
    const newlyAdded: string[] = [];
    for (const m of context.service.scene.meshes) {
      if (
        !meshesBefore.has(m) &&
        m instanceof Mesh &&
        !m.isDisposed() &&
        !context.service.isEditorHelper(m) &&
        m.getTotalVertices() > 0
      ) {
        context.registerCreatedMesh(m);
        newlyAdded.push(m.name);
      }
    }

    // Remove any disposed meshes from importedMeshes
    context.service.importedMeshes = context.service.importedMeshes.filter((m) => !m.isDisposed());

    // Compute scene polygon telemetry for budget awareness
    const meshPolyStats = context.service.importedMeshes
      .filter((m) => !m.isDisposed() && !context.service.isEditorHelper(m))
      .map((m) => ({
        name: m.name,
        triangles: Math.floor(m.getTotalIndices() / 3),
      }))
      .sort((a, b) => b.triangles - a.triangles);
    const totalTriangles = meshPolyStats.reduce((sum, item) => sum + item.triangles, 0);
    const maxPolygons = context.aiAgent?.config?.maxPolygons ?? 25000;
    const budgetStatus = totalTriangles > maxPolygons ? 'exceeds_maximum' : 'within_budget';

    return JSON.stringify({
      status: 'ok',
      createdMeshes: Array.from(new Set([...explicitlyRegistered.map((m) => m.name), ...newlyAdded])),
      totalTriangles,
      maxPolygons,
      budgetStatus,
      heaviestMeshes: meshPolyStats.slice(0, 3),
      result: returnVal !== undefined ? returnVal : undefined,
    });
  }
}
