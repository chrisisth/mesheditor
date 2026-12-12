import {
  Color3,
  FilesInputStore,
  Mesh,
  PBRMaterial,
  Scene,
  SceneLoader,
  StandardMaterial,
  Texture,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { AbstractTool } from '../AbstractTool';
import { ToolExecutionContext } from '../ToolExecutionContext';
import {
  createDefaultNeural3DProviders,
  Neural3DGenerationResult,
  Neural3DGeneratorService,
} from '../../Neural3DGeneratorService';
import { Neural3DBackendId } from '../../types';

export class GenerateNeuralMeshTool extends AbstractTool {
  public readonly name = 'modeler_generate_neural_mesh';
  public readonly description =
    'Delegates full or partial 3D asset generation of complex organic shapes, statues, characters, creatures, or detailed props to a configured Neural 3D Generator (TRELLIS 2, Hunyuan3D, or Hi3D), imports the resulting mesh into the Babylon.js scene, normalizes its scale and bottom-alignment (Y = 0), and optionally retopologizes it to the polygon budget.';

  public readonly parameters = {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description:
          'Descriptive name for the imported 3D mesh (e.g. "dragon_statue", "ornate_gargoyle_head").',
      },
      backend: {
        type: 'string',
        enum: ['auto', 'trellis', 'hunyuan3d', 'hi3d'],
        description:
          'Which Neural 3D Generator backend to use: "trellis" (TRELLIS 2: best image-to-3D & clean mesh structure), "hunyuan3d" (Hunyuan3D: fast textured 3D objects), "hi3d" (Hi3D V1-V3: high-resolution 2K watertight meshes for 3D printing), or "auto" (automatically selects the best enabled generator).',
      },
      prompt: {
        type: 'string',
        description:
          'Detailed English visual description of the isolated 3D object or sub-part to generate (e.g. "A detailed weathered stone gargoyle statue sitting with folded wings, neutral front-facing pose").',
      },
      imageIndex: {
        type: 'integer',
        minimum: 0,
        description:
          'Optional 0-based index of a user-attached reference image to condition Image-to-3D generation.',
      },
      useAttachedImage: {
        type: 'boolean',
        description:
          'Whether to automatically use the first attached reference image (if present) for Image-to-3D conditioning (default: true).',
      },
      useViewportSnapshot: {
        type: 'boolean',
        description:
          'Optional: Set true to capture a snapshot of the current 3D viewport and pass it as the input reference image to Image-to-3D generators (such as TRELLIS Gradio image_to_3d) when no image was attached.',
      },
      targetHeight: {
        type: 'number',
        description:
          'Target height (Y dimension in meters) of the imported mesh in the scene (default: 1.5). The mesh is uniformly scaled to match this height.',
      },
      targetSize: {
        type: 'object',
        description:
          'Optional explicit bounding-box dimensions { x, y, z } in meters (overrides targetHeight if provided).',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          z: { type: 'number' },
        },
      },
      position: {
        type: 'object',
        description:
          'World position { x, y, z } in meters. The mesh is automatically bottom-aligned (min.y = 0) before positioning, so position.y places the base directly on that height (e.g. on a pedestal).',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          z: { type: 'number' },
        },
      },
      rotationDegrees: {
        type: 'object',
        description: 'Rotation { x, y, z } in degrees.',
        properties: {
          x: { type: 'number' },
          y: { type: 'number' },
          z: { type: 'number' },
        },
      },
      generateTextures: {
        type: 'boolean',
        description:
          'Whether to request baked PBR textures from the generator (default: true for TRELLIS/Hunyuan3D, false for Hi3D 3D-print mode).',
      },
      highResPrint: {
        type: 'boolean',
        description:
          'Set true when generating high-resolution 2K watertight geometry intended for 3D printing (routes to Hi3D if enabled and preserves full triangle density).',
      },
      targetTriangles: {
        type: 'integer',
        minimum: 0,
        description:
          'Optional triangle budget to decimate/retopologize the imported mesh to via Quadric Error Metrics. Set 0 or omit when highResPrint is true.',
      },
      color: {
        type: 'string',
        description:
          'Fallback PBR hex color (e.g. "#c2b280") applied if the imported mesh is untextured.',
      },
      roughness: {
        type: 'number',
        description: 'Fallback PBR roughness (0.0 to 1.0, default: 0.55).',
      },
      metallic: {
        type: 'number',
        description: 'Fallback PBR metallic (0.0 to 1.0, default: 0.05).',
      },
      materialName: {
        type: 'string',
        description: 'Optional material name if assigning a custom PBR material.',
      },
    },
    required: ['name', 'prompt'],
  };

  public async execute(args: any, context: ToolExecutionContext): Promise<string> {
    const meshName = String(args.name || 'neural_mesh').trim() || 'neural_mesh';
    const prompt = String(args.prompt || '').trim();
    if (!prompt) {
      throw new Error('Parameter "prompt" is required for modeler_generate_neural_mesh.');
    }

    const backendArg = String(args.backend || 'auto').toLowerCase();
    const backend: Neural3DBackendId | 'auto' = ['trellis', 'hunyuan3d', 'hi3d'].includes(backendArg)
      ? (backendArg as Neural3DBackendId)
      : 'auto';

    const providers =
      context.aiAgent?.config?.neural3DProviders || createDefaultNeural3DProviders();

    // Resolve optional reference image from context.attachedImages or explicit args.imageUrl
    let imageUrl: string | undefined =
      typeof args.imageUrl === 'string' && args.imageUrl.trim() ? args.imageUrl.trim() : undefined;

    if (!imageUrl && args.useAttachedImage !== false && Array.isArray(context.attachedImages) && context.attachedImages.length > 0) {
      const idx =
        typeof args.imageIndex === 'number' && args.imageIndex >= 0 && args.imageIndex < context.attachedImages.length
          ? Math.floor(args.imageIndex)
          : 0;
      imageUrl = context.attachedImages[idx];
    }

    if (!imageUrl && args.useViewportSnapshot && typeof context.aiAgent?.captureViewportDataUrl === 'function') {
      const snap = context.aiAgent.captureViewportDataUrl();
      if (snap) {
        imageUrl = snap;
      }
    }

    const highResPrint = Boolean(args.highResPrint) || backend === 'hi3d';
    const generateTextures =
      typeof args.generateTextures === 'boolean'
        ? args.generateTextures
        : !highResPrint && context.aiAgent?.config?.createTextures !== false;

    const runGeneration = (imgUrl?: string) =>
      Neural3DGeneratorService.generateMesh(
        providers,
        {
          backend,
          prompt,
          imageUrl: imgUrl,
          generateTextures,
          highResPrint,
          seed: typeof args.seed === 'number' ? args.seed : undefined,
          signal: context.signal,
          onStatus: context.onStatus,
        },
        context.aiAgent?.customFetch
      );

    let genResult: Neural3DGenerationResult;
    try {
      genResult = await runGeneration(imageUrl);
    } catch (err: any) {
      const errMsg = String(err?.message || err || '');
      const needsReferenceImage =
        !imageUrl &&
        err?.name !== 'AbortError' &&
        /requires at least one reference image|requires an input image|please provide at least one view image|text to 3d is disable/i.test(
          errMsg
        );

      if (needsReferenceImage) {
        // Auto-fallback 1: 2-Step Text -> Image -> 3D if an External Image Generator is configured
        const extImgGen = context.service?.externalImageGenerator;
        const activeImgBackend = extImgGen?.getActiveBackend();
        if (extImgGen && activeImgBackend && activeImgBackend !== 'procedural') {
          context.onStatus?.(
            'Neural 3D server requires a reference image — generating a front-view concept image first (2-Step Text-to-Image-to-3D)...'
          );
          const conceptRes = await extImgGen.generateImage({
            backend: activeImgBackend,
            prompt: `Single isolated 3D character or object, front view, centered, neutral pose, plain solid neutral background, studio lighting: ${prompt}`,
            size: 1024,
            seamless: false,
            enhancePrompt: false,
            signal: context.signal,
          });
          if (conceptRes?.dataUrl) {
            imageUrl = conceptRes.dataUrl;
            genResult = await runGeneration(imageUrl);
          } else {
            throw err;
          }
        } else if (
          context.service?.importedMeshes?.length > 0 &&
          typeof context.aiAgent?.captureViewportDataUrl === 'function'
        ) {
          // Auto-fallback 2: Capture current 3D viewport snapshot if scene already has meshes
          const snap = context.aiAgent.captureViewportDataUrl();
          if (snap) {
            context.onStatus?.(
              'Neural 3D server requires a reference image — automatically capturing current 3D viewport snapshot...'
            );
            imageUrl = snap;
            genResult = await runGeneration(imageUrl);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const mesh = await this.buildMeshFromGenerationResult(meshName, genResult, context.scene);

    // Normalize scale, auto-orient Hunyuan3D to face +Z, and bottom-align to Y = 0
    const autoOrientedFront = genResult.providerId === 'hunyuan3d' && args.autoOrientFront !== false;
    this.normalizeAndGroundMeshGeometry(mesh, args, autoOrientedFront);

    const originalTriangles = Math.floor(mesh.getTotalIndices() / 3);
    let finalTriangles = originalTriangles;
    let retopologized = false;

    // Optional QEM retopology BEFORE reference-image UV projection so decimation never distorts projected UVs!
    const targetTriangles =
      typeof args.targetTriangles === 'number' && args.targetTriangles > 0
        ? Math.floor(args.targetTriangles)
        : 0;

    if (targetTriangles >= 100 && originalTriangles > targetTriangles && !highResPrint) {
      try {
        context.onStatus?.(
          `Retopologizing ${mesh.name} (${originalTriangles.toLocaleString()} -> ${targetTriangles.toLocaleString()} tris)...`
        );
        const analysis = await context.service.sculptController.retopologizeMesh(
          mesh,
          targetTriangles
        );
        finalTriangles = analysis.triangleCount;
        retopologized = true;
      } catch (err) {
        console.warn('[GenerateNeuralMeshTool] Retopology skipped:', err);
      }
    }

    // If the neural generator returned an untextured mesh (e.g. Hunyuan3D on macOS with --disable_tex)
    // and we have a reference image, locally project the reference image onto the final mesh UVs!
    let projectedReferenceTexture = false;
    if (
      generateTextures &&
      imageUrl &&
      args.projectReferenceImage !== false &&
      !this.meshHasEmbeddedTexture(mesh)
    ) {
      try {
        context.onStatus?.(`Projecting reference image onto ${mesh.name} UVs...`);
        projectedReferenceTexture = await this.applyReferenceImageProjectionTexture(
          mesh,
          imageUrl,
          context.scene,
          meshName
        );
      } catch (err) {
        console.warn('[GenerateNeuralMeshTool] Reference image projection skipped:', err);
      }
    }

    // Apply fallback or requested PBR material if mesh has no material or explicit color/materialName was given
    if (!projectedReferenceTexture && (!mesh.material || args.color || args.materialName)) {
      mesh.material = this.getOrCreateMaterial(
        context,
        args.materialName,
        args.color || '#b8b2a6',
        args.roughness !== undefined ? Number(args.roughness) : 0.55,
        args.metallic !== undefined ? Number(args.metallic) : 0.05,
        meshName
      );
    }

    // Apply world position and rotation
    this.applyTransform(mesh, args, context);
    this.registerMesh(mesh, context);

    mesh.computeWorldMatrix(true);
    mesh.refreshBoundingInfo();
    const bb = mesh.getBoundingInfo()?.boundingBox;

    return JSON.stringify({
      status: 'ok',
      meshName: mesh.name,
      provider: genResult.providerId,
      providerName: genResult.providerName,
      modelId: genResult.modelId,
      format: genResult.format,
      autoOrientedFront,
      projectedReferenceTexture,
      vertices: mesh.getTotalVertices(),
      originalTriangles,
      triangles: finalTriangles,
      retopologized,
      bounds: bb
        ? {
            min: {
              x: Number(bb.minimumWorld.x.toFixed(3)),
              y: Number(bb.minimumWorld.y.toFixed(3)),
              z: Number(bb.minimumWorld.z.toFixed(3)),
            },
            max: {
              x: Number(bb.maximumWorld.x.toFixed(3)),
              y: Number(bb.maximumWorld.y.toFixed(3)),
              z: Number(bb.maximumWorld.z.toFixed(3)),
            },
            size: {
              x: Number((bb.maximumWorld.x - bb.minimumWorld.x).toFixed(3)),
              y: Number((bb.maximumWorld.y - bb.minimumWorld.y).toFixed(3)),
              z: Number((bb.maximumWorld.z - bb.minimumWorld.z).toFixed(3)),
            },
          }
        : undefined,
    });
  }

  /**
   * Builds a Babylon.js Mesh from a Neural3DGenerationResult (supporting json_mesh, obj, glb, and stl).
   */
  private async buildMeshFromGenerationResult(
    meshName: string,
    result: Neural3DGenerationResult,
    scene: Scene
  ): Promise<Mesh> {
    // 1. Direct JSON mesh payload
    if (result.format === 'json_mesh' && result.jsonMesh) {
      const mesh = new Mesh(meshName, scene);
      const vd = new VertexData();
      const positions = result.jsonMesh.positions;
      const indices = result.jsonMesh.indices;
      const normals =
        result.jsonMesh.normals && result.jsonMesh.normals.length === positions.length
          ? result.jsonMesh.normals
          : [];
      if (normals.length === 0) {
        VertexData.ComputeNormals(positions, indices, normals);
      }
      vd.positions = positions;
      vd.indices = indices;
      vd.normals = normals;
      if (result.jsonMesh.uvs && result.jsonMesh.uvs.length > 0) {
        vd.uvs = result.jsonMesh.uvs;
      }
      if (result.jsonMesh.colors && result.jsonMesh.colors.length > 0) {
        vd.colors = result.jsonMesh.colors;
      }
      vd.applyToMesh(mesh, true);
      return mesh;
    }

    // 2. Wavefront OBJ text
    if (result.format === 'obj') {
      const objText = result.textData || new TextDecoder().decode(result.data);
      const parsed = this.parseWavefrontObjToMesh(meshName, objText, scene);
      if (parsed && parsed.getTotalVertices() > 0) {
        return parsed;
      }
    }

    // 3. Binary GLB / STL (or fallback OBJ via SceneLoader)
    const ext = result.format === 'stl' ? 'stl' : result.format === 'obj' ? 'obj' : 'glb';
    const mimeType =
      ext === 'glb'
        ? 'model/gltf-binary'
        : ext === 'stl'
          ? 'model/stl'
          : 'text/plain';
    const tempFilename = `${meshName.replace(/[^a-zA-Z0-9_-]/g, '_')}_${Date.now()}.${ext}`;

    const file = new File([result.data as any], tempFilename, { type: mimeType });
    FilesInputStore.FilesToLoad[tempFilename.toLowerCase()] = file;

    try {
      const importRes = await SceneLoader.ImportMeshAsync('', 'file:', file, scene);
      const validMeshes: Mesh[] = [];
      const containerNodes: any[] = [];

      for (const m of importRes.meshes) {
        if (m instanceof Mesh && m.name !== '__root__' && m.getTotalVertices() > 0) {
          m.computeWorldMatrix(true);
          m.setParent(null);
          m.bakeCurrentTransformIntoVertices();
          validMeshes.push(m);
        } else {
          containerNodes.push(m);
        }
      }

      for (const c of containerNodes) {
        if (c && typeof c.dispose === 'function' && !c.isDisposed()) {
          c.dispose(true, false);
        }
      }

      if (validMeshes.length === 0) {
        throw new Error(`Imported ${ext.toUpperCase()} contained no valid 3D vertices.`);
      }

      let finalMesh: Mesh;
      if (validMeshes.length === 1) {
        finalMesh = validMeshes[0];
        finalMesh.name = meshName;
      } else {
        const merged = Mesh.MergeMeshes(validMeshes, true, true, undefined, false, true);
        if (!merged) {
          finalMesh = validMeshes[0];
        } else {
          finalMesh = merged;
        }
        finalMesh.name = meshName;
      }

      if (!finalMesh.isVerticesDataPresent(VertexBuffer.NormalKind)) {
        finalMesh.createNormals(true);
      }

      return finalMesh;
    } finally {
      delete FilesInputStore.FilesToLoad[tempFilename.toLowerCase()];
    }
  }

  /**
   * Lightweight synchronous Wavefront OBJ parser for direct mesh creation.
   */
  public parseWavefrontObjToMesh(meshName: string, objText: string, scene: Scene): Mesh | null {
    const rawVerts: Array<[number, number, number]> = [];
    const rawUVs: Array<[number, number]> = [];
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const lines = objText.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;

      if (line.startsWith('v ')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 4) {
          rawVerts.push([
            parseFloat(parts[1]) || 0,
            parseFloat(parts[2]) || 0,
            parseFloat(parts[3]) || 0,
          ]);
        }
      } else if (line.startsWith('vt ')) {
        const parts = line.split(/\s+/);
        if (parts.length >= 3) {
          rawUVs.push([parseFloat(parts[1]) || 0, parseFloat(parts[2]) || 0]);
        }
      } else if (line.startsWith('f ')) {
        const parts = line.split(/\s+/).slice(1);
        if (parts.length < 3) continue;

        const faceVertIndices: number[] = [];
        for (const token of parts) {
          const sub = token.split('/');
          let vIdx = parseInt(sub[0], 10);
          if (isNaN(vIdx)) continue;
          if (vIdx < 0) vIdx = rawVerts.length + vIdx;
          else vIdx = vIdx - 1;

          const v = rawVerts[vIdx] || [0, 0, 0];
          const newIndex = positions.length / 3;
          positions.push(v[0], v[1], v[2]);

          if (sub[1]) {
            let vtIdx = parseInt(sub[1], 10);
            if (!isNaN(vtIdx)) {
              if (vtIdx < 0) vtIdx = rawUVs.length + vtIdx;
              else vtIdx = vtIdx - 1;
              const uv = rawUVs[vtIdx] || [0, 0];
              uvs.push(uv[0], uv[1]);
            }
          }
          faceVertIndices.push(newIndex);
        }

        // Fan triangulation for triangles, quads, and n-gons
        for (let i = 1; i + 1 < faceVertIndices.length; i++) {
          indices.push(faceVertIndices[0], faceVertIndices[i], faceVertIndices[i + 1]);
        }
      }
    }

    if (positions.length === 0 || indices.length === 0) {
      return null;
    }

    const mesh = new Mesh(meshName, scene);
    const vd = new VertexData();
    const normals: number[] = [];
    VertexData.ComputeNormals(positions, indices, normals);
    vd.positions = positions;
    vd.indices = indices;
    vd.normals = normals;
    if (uvs.length === (positions.length / 3) * 2) {
      vd.uvs = uvs;
    }
    vd.applyToMesh(mesh, true);
    return mesh;
  }

  /**
   * Returns true if the mesh already carries a bound albedo/diffuse texture from the generator.
   */
  private meshHasEmbeddedTexture(mesh: Mesh): boolean {
    const mat = mesh.material;
    if (!mat) return false;
    if (mat instanceof PBRMaterial) {
      return Boolean(mat.albedoTexture);
    }
    if (mat instanceof StandardMaterial) {
      return Boolean(mat.diffuseTexture);
    }
    return Boolean((mat as any).albedoTexture || (mat as any).diffuseTexture);
  }

  /**
   * Projects a 2D reference image onto an untextured neural 3D mesh (e.g. Hunyuan3D with --disable_tex)
   * using foreground silhouette cropping, background color removal, and clean front/back hemisphere UVs.
   */
  private async applyReferenceImageProjectionTexture(
    mesh: Mesh,
    imageUrl: string,
    scene: Scene,
    meshName: string
  ): Promise<boolean> {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      return false;
    }

    // Verify 2D canvas is available before loading image (avoids hanging in headless jsdom without canvas)
    const probeCanvas = document.createElement('canvas');
    if (!probeCanvas.getContext('2d')) {
      return false;
    }

    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      let settled = false;
      const done = (val: HTMLImageElement | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => done(null), 5000);
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => done(el);
      el.onerror = () => done(null);
      el.src = imageUrl;
    });
    if (!img || !img.naturalWidth || !img.naturalHeight) {
      return false;
    }

    const srcW = Math.min(1024, img.naturalWidth);
    const srcH = Math.min(1024, img.naturalHeight);
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = srcW;
    srcCanvas.height = srcH;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return false;

    srcCtx.drawImage(img, 0, 0, srcW, srcH);
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH);
    const px = srcData.data;

    // Sample border/corner pixels to detect solid/patterned background when image has no alpha transparency
    let hasTransparency = false;
    for (let i = 3; i < px.length; i += 16) {
      if (px[i] < 220) {
        hasTransparency = true;
        break;
      }
    }

    const borderSamples: Array<[number, number, number]> = [];
    const stepX = Math.max(1, Math.floor(srcW / 16));
    const stepY = Math.max(1, Math.floor(srcH / 16));
    for (let x = 0; x < srcW; x += stepX) {
      const topIdx = x * 4;
      const botIdx = ((srcH - 1) * srcW + x) * 4;
      borderSamples.push([px[topIdx], px[topIdx + 1], px[topIdx + 2]]);
      borderSamples.push([px[botIdx], px[botIdx + 1], px[botIdx + 2]]);
    }
    for (let y = 0; y < srcH; y += stepY) {
      const leftIdx = y * srcW * 4;
      const rightIdx = (y * srcW + (srcW - 1)) * 4;
      borderSamples.push([px[leftIdx], px[leftIdx + 1], px[leftIdx + 2]]);
      borderSamples.push([px[rightIdx], px[rightIdx + 1], px[rightIdx + 2]]);
    }
    // Deduplicate border samples into a compact background color palette (handles 2-tone checkerboards & gradients)
    const bgPalette: Array<[number, number, number]> = [];
    for (const [r, g, b] of borderSamples) {
      const similar = bgPalette.some(
        ([pr, pg, pb]) => Math.abs(pr - r) + Math.abs(pg - g) + Math.abs(pb - b) < 24
      );
      if (!similar && bgPalette.length < 16) {
        bgPalette.push([r, g, b]);
      }
    }

    const isForeground = (idx: number): boolean => {
      if (hasTransparency) {
        return px[idx + 3] > 180;
      }
      const r = px[idx];
      const g = px[idx + 1];
      const b = px[idx + 2];
      // Must be distinctly different from EVERY border background color (removes 2-tone checkerboards & halo pixels)
      for (const [br, bg, bb] of bgPalette) {
        const dr = r - br;
        const dg = g - bg;
        const db = b - bb;
        if (dr * dr + dg * dg + db * db < 58 * 58) {
          return false;
        }
      }
      return true;
    };

    let fgMinX = srcW;
    let fgMinY = srcH;
    let fgMaxX = 0;
    let fgMaxY = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let fgCount = 0;

    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const idx = (y * srcW + x) * 4;
        if (isForeground(idx)) {
          if (x < fgMinX) fgMinX = x;
          if (y < fgMinY) fgMinY = y;
          if (x > fgMaxX) fgMaxX = x;
          if (y > fgMaxY) fgMaxY = y;
          // Sample central body region for dominant fill color
          if (x > srcW * 0.25 && x < srcW * 0.75 && y > srcH * 0.35 && y < srcH * 0.8) {
            sumR += px[idx];
            sumG += px[idx + 1];
            sumB += px[idx + 2];
            fgCount++;
          }
        }
      }
    }

    if (fgMaxX <= fgMinX || fgMaxY <= fgMinY) {
      fgMinX = 0;
      fgMinY = 0;
      fgMaxX = srcW - 1;
      fgMaxY = srcH - 1;
    }

    const domR = fgCount > 0 ? Math.round(sumR / fgCount) : 185;
    const domG = fgCount > 0 ? Math.round(sumG / fgCount) : 180;
    const domB = fgCount > 0 ? Math.round(sumB / fgCount) : 165;

    // Build a 2048x1024 atlas: Left half = edge-dilated Front projection, Right half = per-row matched Back colors
    const outW = 2048;
    const outH = 1024;
    const halfW = outW / 2;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return false;

    const fgW = Math.max(1, fgMaxX - fgMinX + 1);
    const fgH = Math.max(1, fgMaxY - fgMinY + 1);

    // Build foreground mask, erode 3 pixels to strip anti-aliased/JPEG background halos,
    // then dilate pure interior foreground colors outward (24 passes) so silhouette edges are 100% clean.
    let fgMask = new Uint8Array(srcW * srcH);
    const workPx = new Uint8ClampedArray(px);
    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const pIdx = y * srcW + x;
        const idx = pIdx * 4;
        if (isForeground(idx)) {
          fgMask[pIdx] = 1;
          workPx[idx + 3] = 255;
        }
      }
    }

    const erodePasses = 3;
    for (let pass = 0; pass < erodePasses; pass++) {
      const eroded = new Uint8Array(fgMask);
      for (let y = 1; y < srcH - 1; y++) {
        for (let x = 1; x < srcW - 1; x++) {
          const pIdx = y * srcW + x;
          if (!fgMask[pIdx]) continue;
          if (
            !fgMask[pIdx - 1] ||
            !fgMask[pIdx + 1] ||
            !fgMask[pIdx - srcW] ||
            !fgMask[pIdx + srcW]
          ) {
            eroded[pIdx] = 0;
          }
        }
      }
      fgMask = eroded;
    }

    const dilatePasses = 24;
    for (let pass = 0; pass < dilatePasses; pass++) {
      const nextMask = new Uint8Array(fgMask);
      const nextPx = new Uint8ClampedArray(workPx);
      let changed = false;
      for (let y = 0; y < srcH; y++) {
        for (let x = 0; x < srcW; x++) {
          const pIdx = y * srcW + x;
          if (fgMask[pIdx]) continue;
          let rAcc = 0;
          let gAcc = 0;
          let bAcc = 0;
          let nCnt = 0;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = y + dy;
            if (ny < 0 || ny >= srcH) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              if (nx < 0 || nx >= srcW) continue;
              const np = ny * srcW + nx;
              if (fgMask[np]) {
                const nIdx = np * 4;
                rAcc += workPx[nIdx];
                gAcc += workPx[nIdx + 1];
                bAcc += workPx[nIdx + 2];
                nCnt++;
              }
            }
          }
          if (nCnt > 0) {
            const idx = pIdx * 4;
            nextPx[idx] = Math.round(rAcc / nCnt);
            nextPx[idx + 1] = Math.round(gAcc / nCnt);
            nextPx[idx + 2] = Math.round(bAcc / nCnt);
            nextPx[idx + 3] = 255;
            nextMask[pIdx] = 1;
            changed = true;
          }
        }
      }
      fgMask = nextMask;
      workPx.set(nextPx);
      if (!changed) break;
    }

    // Fill any remaining distant background pixels with the dominant body color
    for (let pIdx = 0; pIdx < srcW * srcH; pIdx++) {
      if (!fgMask[pIdx]) {
        const idx = pIdx * 4;
        workPx[idx] = domR;
        workPx[idx + 1] = domG;
        workPx[idx + 2] = domB;
        workPx[idx + 3] = 255;
      }
    }
    srcCtx.putImageData(new ImageData(workPx, srcW, srcH), 0, 0);

    // Fill entire atlas with dominant body color first
    outCtx.fillStyle = `rgb(${domR}, ${domG}, ${domB})`;
    outCtx.fillRect(0, 0, outW, outH);

    // Draw cropped, edge-dilated front image into the left half [0..halfW]
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(srcCanvas, fgMinX, fgMinY, fgW, fgH, 0, 0, halfW, outH);

    // Build per-row matched back-hemisphere colors from foreground silhouette edge pixels
    // (so e.g. black ear tips stay dark on the back of ears while the back of the head/body stays clean body color without face features)
    for (let row = 0; row < outH; row++) {
      const sy = Math.min(srcH - 1, fgMinY + Math.floor((row / outH) * fgH));
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let cnt = 0;
      // Sample outer 30% edges of the foreground on this row to avoid eyes/mouth in the center
      let rowLeft = fgMaxX;
      let rowRight = fgMinX;
      for (let sx = fgMinX; sx <= fgMaxX; sx++) {
        if (isForeground((sy * srcW + sx) * 4)) {
          if (sx < rowLeft) rowLeft = sx;
          if (sx > rowRight) rowRight = sx;
        }
      }
      if (rowRight >= rowLeft) {
        const span = Math.max(1, rowRight - rowLeft);
        const edgeBand = Math.max(2, Math.floor(span * 0.28));
        for (let sx = rowLeft; sx <= rowRight; sx++) {
          const inOuterBand = sx <= rowLeft + edgeBand || sx >= rowRight - edgeBand;
          if (!inOuterBand && row > outH * 0.25 && row < outH * 0.65) continue;
          const idx = (sy * srcW + sx) * 4;
          if (isForeground(idx)) {
            rSum += px[idx];
            gSum += px[idx + 1];
            bSum += px[idx + 2];
            cnt++;
          }
        }
      }
      const br = cnt > 0 ? Math.round((rSum / cnt) * 0.85 + domR * 0.15) : domR;
      const bg = cnt > 0 ? Math.round((gSum / cnt) * 0.85 + domG * 0.15) : domG;
      const bb = cnt > 0 ? Math.round((bSum / cnt) * 0.85 + domB * 0.15) : domB;
      outCtx.fillStyle = `rgb(${br}, ${bg}, ${bb})`;
      outCtx.fillRect(halfW, row, halfW, 1);
    }

    // Build seam-free front/back hemisphere UVs (splitting only triangles that cross the silhouette)
    const rawPos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const rawNorm = mesh.getVerticesData(VertexBuffer.NormalKind);
    const rawIdx = mesh.getIndices();
    if (!rawPos || !rawIdx || rawIdx.length < 3) return false;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < rawPos.length; i += 3) {
      if (rawPos[i] < minX) minX = rawPos[i];
      if (rawPos[i] > maxX) maxX = rawPos[i];
      if (rawPos[i + 1] < minY) minY = rawPos[i + 1];
      if (rawPos[i + 1] > maxY) maxY = rawPos[i + 1];
    }
    const sizeX = Math.max(1e-5, maxX - minX);
    const sizeY = Math.max(1e-5, maxY - minY);

    const newPos: number[] = [];
    const newNorm: number[] = [];
    const newUvs: number[] = [];
    const newIdx: number[] = [];
    const frontMap = new Map<number, number>();
    const backMap = new Map<number, number>();

    const getOrAddVertex = (origIdx: number, isFront: boolean): number => {
      const cache = isFront ? frontMap : backMap;
      const existing = cache.get(origIdx);
      if (existing !== undefined) return existing;

      const x = rawPos[origIdx * 3];
      const y = rawPos[origIdx * 3 + 1];
      const z = rawPos[origIdx * 3 + 2];
      const nx = rawNorm ? rawNorm[origIdx * 3] : 0;
      const ny = rawNorm ? rawNorm[origIdx * 3 + 1] : 0;
      const nz = rawNorm ? rawNorm[origIdx * 3 + 2] : isFront ? 1 : -1;

      const uNorm = Math.max(0.005, Math.min(0.995, (maxX - x) / sizeX));
      const vNorm = Math.max(0.005, Math.min(0.995, (y - minY) / sizeY));
      const u = isFront ? uNorm * 0.49 : 0.51 + (1 - uNorm) * 0.48;

      const nextVert = newPos.length / 3;
      newPos.push(x, y, z);
      newNorm.push(nx, ny, nz);
      newUvs.push(u, vNorm);
      cache.set(origIdx, nextVert);
      return nextVert;
    };

    for (let t = 0; t + 2 < rawIdx.length; t += 3) {
      const i0 = rawIdx[t];
      const i1 = rawIdx[t + 1];
      const i2 = rawIdx[t + 2];
      const ax = rawPos[i1 * 3] - rawPos[i0 * 3];
      const ay = rawPos[i1 * 3 + 1] - rawPos[i0 * 3 + 1];
      const bx = rawPos[i2 * 3] - rawPos[i0 * 3];
      const by = rawPos[i2 * 3 + 1] - rawPos[i0 * 3 + 1];
      // Generous front hemisphere threshold (-0.22) keeps curved cheeks/snout/brow cleanly in front UV space
      const avgNz = rawNorm
        ? (rawNorm[i0 * 3 + 2] + rawNorm[i1 * 3 + 2] + rawNorm[i2 * 3 + 2]) / 3
        : ax * by - ay * bx;
      const isFront = avgNz >= -0.22;
      newIdx.push(
        getOrAddVertex(i0, isFront),
        getOrAddVertex(i1, isFront),
        getOrAddVertex(i2, isFront)
      );
    }

    const vd = new VertexData();
    vd.positions = newPos;
    vd.normals = newNorm;
    vd.uvs = newUvs;
    vd.indices = newIdx;
    vd.applyToMesh(mesh, true);

    const dataUrl = outCanvas.toDataURL('image/png');
    const tex = new Texture(dataUrl, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE);
    tex.name = `${meshName}_projected_albedo.png`;
    tex.wrapU = Texture.CLAMP_ADDRESSMODE;
    tex.wrapV = Texture.CLAMP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 8;

    const mat = new PBRMaterial(`${meshName}_projected_mat`, scene);
    mat.albedoTexture = tex;
    mat.albedoColor = Color3.White();
    mat.roughness = 0.62;
    mat.metallic = 0.02;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    mesh.material = mat;

    return true;
  }

  /**
   * Scales the mesh to match targetSize or targetHeight (default 1.5m)
   * and shifts vertices so the horizontal center is at X=0, Z=0 and the base rests at Y=0.
   * When autoOrientFront is true (e.g. Hunyuan3D), rotates 180° around Y so the mesh faces +Z.
   */
  private normalizeAndGroundMeshGeometry(mesh: Mesh, args: any, autoOrientFront: boolean = false): void {
    const rawPositions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!rawPositions || rawPositions.length < 3) return;

    const positions = Array.from(rawPositions);
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;

    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i];
      const y = positions[i + 1];
      const z = positions[i + 2];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }

    const sizeX = Math.max(1e-5, maxX - minX);
    const sizeY = Math.max(1e-5, maxY - minY);
    const sizeZ = Math.max(1e-5, maxZ - minZ);
    const centerX = (minX + maxX) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;

    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;

    if (args.targetSize && typeof args.targetSize === 'object') {
      const tx = Number(args.targetSize.x);
      const ty = Number(args.targetSize.y);
      const tz = Number(args.targetSize.z);
      if (tx > 0 && ty > 0 && tz > 0) {
        scaleX = tx / sizeX;
        scaleY = ty / sizeY;
        scaleZ = tz / sizeZ;
      } else if (ty > 0) {
        const uniform = ty / sizeY;
        scaleX = uniform;
        scaleY = uniform;
        scaleZ = uniform;
      }
    } else {
      const targetHeight =
        typeof args.targetHeight === 'number' && args.targetHeight > 0
          ? args.targetHeight
          : 1.5;
      const uniform = targetHeight / sizeY;
      scaleX = uniform;
      scaleY = uniform;
      scaleZ = uniform;
    }

    for (let i = 0; i < positions.length; i += 3) {
      const nx = (positions[i] - centerX) * scaleX;
      const ny = (positions[i + 1] - minY) * scaleY;
      const nz = (positions[i + 2] - centerZ) * scaleZ;
      if (autoOrientFront) {
        positions[i] = -nx;
        positions[i + 1] = ny;
        positions[i + 2] = -nz;
      } else {
        positions[i] = nx;
        positions[i + 1] = ny;
        positions[i + 2] = nz;
      }
    }

    mesh.setVerticesData(VertexBuffer.PositionKind, positions, true);
    const indices = mesh.getIndices();
    if (indices && indices.length > 0) {
      const normals: number[] = [];
      VertexData.ComputeNormals(positions, indices, normals);
      mesh.setVerticesData(VertexBuffer.NormalKind, normals, true);
    }
    mesh.refreshBoundingInfo();
  }
}

