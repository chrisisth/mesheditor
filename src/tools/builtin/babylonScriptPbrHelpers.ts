import {
  Color3,
  Mesh,
  PBRMaterial,
  Texture,
  VertexBuffer,
} from '@babylonjs/core';
import {
  applyCanonicalPbrPreset,
  attachPbrTextureSetToMaterial,
  ColorGradientSpec,
  extractPbrMapsFromCanvas,
  generatePbrTextureSet,
  normalizeHexString,
  ProceduralTextureType,
  resolveCanonicalPreset,
} from '../textureUtils';
import { ToolExecutionContext } from '../ToolExecutionContext';

export interface ScriptPBRMaterialOptions {
  color?: string;
  secondaryColor?: string;
  accentColor?: string;
  palette?: string[];
  colorGradient?: ColorGradientSpec;
  roughness?: number;
  metallic?: number;
  emissive?: string;
  emissiveIntensity?: number;
  alpha?: number;
  transmission?: number;
  ior?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: string;
  anisotropy?: number;
  anisotropyAngle?: number;
  subsurface?: number;
  subsurfaceTint?: string;
  pattern?: ProceduralTextureType;
  preset?: string;
  scale?: number;
  uScale?: number;
  vScale?: number;
  bumpLevel?: number;
  aoStrength?: number;
  size?: number;
  seed?: number;
  backFaceCulling?: boolean;
}

export interface ScriptCanvasPBROptions {
  roughness?: number;
  metallic?: number;
  roughnessVariation?: number;
  bumpLevel?: number;
  aoStrength?: number;
  uScale?: number;
  vScale?: number;
  scale?: number;
  delight?: boolean;
  ensureSeamless?: boolean;
  clearcoat?: number;
  clearcoatRoughness?: number;
  alpha?: number;
  emissiveIntensity?: number;
  emissiveDrawFn?: (ctx: CanvasRenderingContext2D, size: number) => void;
  backFaceCulling?: boolean;
}

export interface ScriptFacadeMaterialOptions {
  floors?: number;
  bays?: number;
  glassColor?: string;
  glassAltColor?: string;
  frameColor?: string;
  spandrelColor?: string;
  litColor?: string;
  litRatio?: number;
  mullionWidth?: number;
  spandrelHeight?: number;
  roughness?: number;
  metallic?: number;
  clearcoat?: number;
  uScale?: number;
  vScale?: number;
  size?: number;
  seed?: number;
}

export interface ScriptWaterMaterialOptions {
  color?: string;
  deepColor?: string;
  alpha?: number;
  roughness?: number;
  ior?: number;
  rippleScale?: number;
  rippleStrength?: number;
  transmission?: number;
}

export interface ScriptVertexGradientOptions {
  fromColor?: string;
  toColor?: string;
  bottomColor?: string;
  topColor?: string;
  axis?: 'y' | 'x' | 'z' | 'radial';
  min?: number;
  max?: number;
  noise?: number;
  aoBottom?: number;
  seed?: number;
}

function seededRand(seed: number): () => number {
  let s = (Math.floor(seed) || 1337) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createSafe2DCanvas(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return { canvas, ctx };
  } catch {
    return null;
  }
}

export function createScriptPbrHelpers(context: ToolExecutionContext) {
  const createMaterial = (
    name: string,
    hexColor: string = '#58a6ff',
    roughness: number = 0.45,
    metallic: number = 0.1,
    emissiveHex?: string
  ): PBRMaterial => {
    const mat = context.getOrCreateMaterial(name, hexColor, roughness, metallic);
    if (emissiveHex) {
      mat.emissiveColor = Color3.FromHexString(normalizeHexString(emissiveHex));
    }
    return mat;
  };

  const applyExtendedPbrProps = (mat: PBRMaterial, opts: ScriptPBRMaterialOptions) => {
    if (typeof opts.emissiveIntensity === 'number') {
      mat.emissiveIntensity = opts.emissiveIntensity;
    }
    if (typeof opts.alpha === 'number' && opts.alpha < 1) {
      mat.alpha = Math.max(0, Math.min(1, opts.alpha));
      mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      mat.needDepthPrePass = true;
    }
    if (typeof opts.transmission === 'number' && opts.transmission > 0) {
      mat.subSurface.isRefractionEnabled = true;
      mat.subSurface.refractionIntensity = Math.max(0, Math.min(1, opts.transmission));
      mat.subSurface.indexOfRefraction = opts.ior ?? 1.5;
    } else if (typeof opts.ior === 'number') {
      mat.indexOfRefraction = opts.ior;
    }
    if (typeof opts.clearcoat === 'number' && opts.clearcoat > 0) {
      mat.clearCoat.isEnabled = true;
      mat.clearCoat.intensity = Math.max(0, Math.min(1, opts.clearcoat));
      if (typeof opts.clearcoatRoughness === 'number') {
        mat.clearCoat.roughness = Math.max(0, Math.min(1, opts.clearcoatRoughness));
      }
    }
    if (typeof opts.sheen === 'number' && opts.sheen > 0) {
      mat.sheen.isEnabled = true;
      mat.sheen.intensity = Math.max(0, Math.min(1, opts.sheen));
      if (typeof opts.sheenRoughness === 'number') {
        mat.sheen.roughness = Math.max(0, Math.min(1, opts.sheenRoughness));
      }
      if (opts.sheenColor) {
        mat.sheen.color = Color3.FromHexString(normalizeHexString(opts.sheenColor));
      }
    }
    if (typeof opts.anisotropy === 'number' && opts.anisotropy > 0) {
      mat.anisotropy.isEnabled = true;
      mat.anisotropy.intensity = Math.max(0, Math.min(1, opts.anisotropy));
      if (typeof opts.anisotropyAngle === 'number') {
        mat.anisotropy.angle = opts.anisotropyAngle;
      }
    }
    if (typeof opts.subsurface === 'number' && opts.subsurface > 0) {
      mat.subSurface.isTranslucencyEnabled = true;
      mat.subSurface.translucencyIntensity = Math.max(0, Math.min(1, opts.subsurface));
      if (opts.subsurfaceTint) {
        mat.subSurface.tintColor = Color3.FromHexString(normalizeHexString(opts.subsurfaceTint));
      }
    }
    if (typeof opts.backFaceCulling === 'boolean') {
      mat.backFaceCulling = opts.backFaceCulling;
    }
  };

  const createPBRMaterial = (
    name: string,
    colorOrOpts: string | ScriptPBRMaterialOptions = '#8c96a4',
    roughness?: number,
    metallic?: number,
    emissiveHex?: string
  ): PBRMaterial => {
    if (typeof colorOrOpts === 'string' || colorOrOpts === undefined || colorOrOpts === null) {
      return createMaterial(
        name,
        typeof colorOrOpts === 'string' ? colorOrOpts : '#8c96a4',
        roughness ?? 0.45,
        metallic ?? 0.1,
        emissiveHex
      );
    }

    const opts = colorOrOpts;
    const preset = opts.preset ? resolveCanonicalPreset(opts.preset) : null;
    const resolvedColor = opts.color || preset?.defaultColorHex || '#8c96a4';
    const resolvedRoughness = opts.roughness ?? preset?.roughness ?? 0.5;
    const resolvedMetallic = opts.metallic ?? preset?.metallic ?? 0.05;
    const mat = createMaterial(name, resolvedColor, resolvedRoughness, resolvedMetallic, opts.emissive);

    if (opts.preset) {
      applyCanonicalPbrPreset(mat, opts.preset, {
        baseColorHex: opts.color,
        roughness: opts.roughness,
        metallic: opts.metallic,
        clearcoat: opts.clearcoat,
        clearcoatRoughness: opts.clearcoatRoughness,
        sheen: opts.sheen,
        sheenColorHex: opts.sheenColor,
        sheenRoughness: opts.sheenRoughness,
        anisotropy: opts.anisotropy,
        subsurfaceTranslucency: opts.subsurface,
      });
    }

    applyExtendedPbrProps(mat, opts);

    const texturesEnabled = context.aiAgent?.config?.createTextures !== false;
    const normalMapsEnabled = context.aiAgent?.config?.createNormalMaps !== false && texturesEnabled;
    const pattern = opts.pattern || preset?.defaultTextureType;

    if (texturesEnabled && pattern) {
      try {
        const texSet = generatePbrTextureSet({
          type: pattern,
          primaryColor: resolvedColor,
          secondaryColor: opts.secondaryColor,
          accentColor: opts.accentColor,
          palette: opts.palette,
          colorGradient: opts.colorGradient,
          scale: opts.scale ?? 1.0,
          size: opts.size ?? 256,
          baseRoughness: resolvedRoughness,
          metallic: resolvedMetallic,
          normalStrength: normalMapsEnabled ? (opts.bumpLevel ?? 1.0) : 0,
          aoStrength: opts.aoStrength ?? 0.65,
          seed: opts.seed,
        });
        attachPbrTextureSetToMaterial(mat, texSet, name, {
          uScale: opts.uScale ?? opts.scale ?? 1,
          vScale: opts.vScale ?? opts.scale ?? 1,
          bumpLevel: normalMapsEnabled ? (opts.bumpLevel ?? 0.6) : 0,
          aoStrength: opts.aoStrength ?? 0.65,
        });
        if (!normalMapsEnabled && mat.bumpTexture) {
          mat.bumpTexture.dispose();
          mat.bumpTexture = null;
        }
      } catch (err) {
        console.warn(`[ExecuteBabylonCodeTool] Procedural PBR map synthesis skipped for "${name}":`, err);
      }
    }

    return mat;
  };

  const createPBRFromCanvas = (
    name: string,
    size: number = 512,
    drawFn?: (ctx: CanvasRenderingContext2D, size: number) => void,
    opts: ScriptCanvasPBROptions = {}
  ): PBRMaterial => {
    const texSize = Math.max(64, Math.min(1024, Math.round(size) || 512));
    const baseRoughness = opts.roughness ?? 0.4;
    const metallic = opts.metallic ?? 0.1;
    const mat = createMaterial(name, '#ffffff', baseRoughness, metallic);
    applyExtendedPbrProps(mat, opts);

    const texturesEnabled = context.aiAgent?.config?.createTextures !== false;
    const normalMapsEnabled = context.aiAgent?.config?.createNormalMaps !== false && texturesEnabled;

    const surface = createSafe2DCanvas(texSize);
    if (texturesEnabled && surface && typeof drawFn === 'function') {
      try {
        drawFn(surface.ctx, texSize);
        const texSet = extractPbrMapsFromCanvas(surface.canvas, {
          delight: opts.delight ?? false,
          ensureSeamless: opts.ensureSeamless ?? false,
          baseRoughness,
          roughnessVariation: opts.roughnessVariation ?? 0.2,
          metallic,
          normalStrength: normalMapsEnabled ? (opts.bumpLevel ?? 1.0) : 0,
          aoStrength: opts.aoStrength ?? 0.5,
        });
        attachPbrTextureSetToMaterial(mat, texSet, name, {
          uScale: opts.uScale ?? opts.scale ?? 1,
          vScale: opts.vScale ?? opts.scale ?? 1,
          bumpLevel: normalMapsEnabled ? (opts.bumpLevel ?? 0.6) : 0,
          aoStrength: opts.aoStrength ?? 0.5,
        });
        if (!normalMapsEnabled && mat.bumpTexture) {
          mat.bumpTexture.dispose();
          mat.bumpTexture = null;
        }
      } catch (err) {
        console.warn(`[ExecuteBabylonCodeTool] createPBRFromCanvas failed for "${name}":`, err);
      }
    }

    if (texturesEnabled && typeof opts.emissiveDrawFn === 'function') {
      const emSurface = createSafe2DCanvas(texSize);
      if (emSurface) {
        try {
          emSurface.ctx.fillStyle = '#000000';
          emSurface.ctx.fillRect(0, 0, texSize, texSize);
          opts.emissiveDrawFn(emSurface.ctx, texSize);
          const emUrl = emSurface.canvas.toDataURL('image/png');
          const emTex = new Texture(emUrl, context.scene, false, true);
          emTex.name = `${name}_emissive`;
          emTex.uScale = opts.uScale ?? opts.scale ?? 1;
          emTex.vScale = opts.vScale ?? opts.scale ?? 1;
          mat.emissiveTexture = emTex;
          mat.emissiveColor = Color3.White();
          mat.emissiveIntensity = opts.emissiveIntensity ?? 0.85;
        } catch {
          // Headless canvas fallback
        }
      }
    }

    return mat;
  };

  const createFacadeMaterial = (name: string, opts: ScriptFacadeMaterialOptions = {}): PBRMaterial => {
    const floors = Math.max(1, Math.min(32, Math.round(opts.floors ?? 8)));
    const bays = Math.max(1, Math.min(32, Math.round(opts.bays ?? 6)));
    const glassColor = opts.glassColor || '#264f78';
    const glassAltColor = opts.glassAltColor || '#1c3b5c';
    const frameColor = opts.frameColor || '#8d99a8';
    const spandrelColor = opts.spandrelColor || '#182b40';
    const litColor = opts.litColor || '#ffe4b5';
    const litRatio = Math.max(0, Math.min(1, opts.litRatio ?? 0.18));
    const mullionFrac = Math.max(0.02, Math.min(0.25, opts.mullionWidth ?? 0.08));
    const spandrelFrac = Math.max(0.05, Math.min(0.45, opts.spandrelHeight ?? 0.22));
    const size = Math.max(128, Math.min(1024, Math.round(opts.size ?? 512)));
    const seed = opts.seed ?? 42;

    const litCells: boolean[] = [];
    const rng = seededRand(seed);
    for (let f = 0; f < floors; f++) {
      for (let b = 0; b < bays; b++) {
        litCells.push(rng() < litRatio);
      }
    }

    return createPBRFromCanvas(
      name || 'Facade_PBR',
      size,
      (ctx, s) => {
        const floorH = s / floors;
        const bayW = s / bays;
        const mW = Math.max(2, bayW * mullionFrac);
        const sH = Math.max(3, floorH * spandrelFrac);

        ctx.fillStyle = frameColor;
        ctx.fillRect(0, 0, s, s);

        let idx = 0;
        for (let f = 0; f < floors; f++) {
          const y0 = f * floorH;
          // Spandrel band at floor slab level
          ctx.fillStyle = spandrelColor;
          ctx.fillRect(0, y0, s, sH);

          for (let b = 0; b < bays; b++) {
            const x0 = b * bayW;
            const gx = x0 + mW * 0.5;
            const gy = y0 + sH;
            const gw = Math.max(2, bayW - mW);
            const gh = Math.max(2, floorH - sH - mW * 0.5);

            const grad = ctx.createLinearGradient(gx, gy, gx, gy + gh);
            if (litCells[idx]) {
              grad.addColorStop(0, glassColor);
              grad.addColorStop(0.4, litColor);
              grad.addColorStop(1, glassAltColor);
            } else {
              grad.addColorStop(0, glassColor);
              grad.addColorStop(1, glassAltColor);
            }
            ctx.fillStyle = grad;
            ctx.fillRect(gx, gy, gw, gh);

            // Subtle sky reflection diagonal streak
            ctx.fillStyle = 'rgba(255,255,255,0.08)';
            ctx.fillRect(gx + gw * 0.08, gy + gh * 0.06, gw * 0.22, gh * 0.85);
            idx++;
          }
        }
      },
      {
        roughness: opts.roughness ?? 0.14,
        metallic: opts.metallic ?? 0.35,
        clearcoat: opts.clearcoat ?? 0.85,
        clearcoatRoughness: 0.08,
        bumpLevel: 0.45,
        aoStrength: 0.4,
        uScale: opts.uScale ?? 1,
        vScale: opts.vScale ?? 1,
        emissiveIntensity: litRatio > 0 ? 0.55 : 0,
        emissiveDrawFn:
          litRatio > 0
            ? (ctx, s) => {
                const floorH = s / floors;
                const bayW = s / bays;
                const mW = Math.max(2, bayW * mullionFrac);
                const sH = Math.max(3, floorH * spandrelFrac);
                ctx.fillStyle = litColor;
                let idx = 0;
                for (let f = 0; f < floors; f++) {
                  for (let b = 0; b < bays; b++) {
                    if (litCells[idx]) {
                      ctx.fillRect(
                        b * bayW + mW * 0.5,
                        f * floorH + sH,
                        Math.max(2, bayW - mW),
                        Math.max(2, floorH - sH - mW * 0.5)
                      );
                    }
                    idx++;
                  }
                }
              }
            : undefined,
      }
    );
  };

  const createWaterMaterial = (name: string, opts: ScriptWaterMaterialOptions = {}): PBRMaterial => {
    return createPBRMaterial(name || 'Water_PBR', {
      color: opts.color || '#2c8fa8',
      secondaryColor: opts.deepColor || '#165268',
      roughness: opts.roughness ?? 0.06,
      metallic: 0.05,
      alpha: opts.alpha ?? 0.82,
      ior: opts.ior ?? 1.333,
      transmission: opts.transmission ?? 0.35,
      clearcoat: 0.9,
      clearcoatRoughness: 0.04,
      subsurface: 0.35,
      subsurfaceTint: opts.color || '#45b8d4',
      pattern: 'noise',
      scale: opts.rippleScale ?? 3.0,
      bumpLevel: opts.rippleStrength ?? 0.16,
      aoStrength: 0.15,
    });
  };

  const generatePBRTexture = async (
    name: string,
    prompt: string,
    opts: {
      style?: string;
      preset?: string;
      uScale?: number;
      vScale?: number;
      normalStrength?: number;
      applyToMesh?: string;
    } = {}
  ): Promise<PBRMaterial> => {
    const registry = context.aiAgent?.toolRegistry;
    if (registry) {
      try {
        const resStr = await registry.execute(
          'modeler_generate_texture',
          {
            prompt,
            materialName: name,
            style: opts.style,
            materialPreset: opts.preset,
            uvScale: opts.uScale ?? opts.vScale ?? 1.0,
            normalStrength: opts.normalStrength ?? 1.2,
            applyToMesh: opts.applyToMesh,
          },
          context
        );
        const parsed = JSON.parse(resStr);
        const matName = parsed?.materialName || name;
        const found = context.scene.getMaterialByName(matName);
        if (found && found instanceof PBRMaterial) {
          if (opts.uScale !== undefined && found.albedoTexture instanceof Texture) {
            found.albedoTexture.uScale = opts.uScale;
          }
          if (opts.vScale !== undefined && found.albedoTexture instanceof Texture) {
            found.albedoTexture.vScale = opts.vScale;
          }
          return found;
        }
      } catch (err) {
        console.warn(`[ExecuteBabylonCodeTool] generatePBRTexture fallback for "${name}":`, err);
      }
    }
    return createPBRMaterial(name, { preset: opts.preset || 'natural_stone', scale: opts.uScale ?? 1 });
  };

  const paintVertexGradient = (mesh: Mesh, opts: ScriptVertexGradientOptions = {}): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    if (!positions || positions.length === 0) return mesh;

    const axis = opts.axis || 'y';
    const cFrom = Color3.FromHexString(normalizeHexString(opts.fromColor || opts.bottomColor || '#555555'));
    const cTo = Color3.FromHexString(normalizeHexString(opts.toColor || opts.topColor || '#ffffff'));
    const noiseAmp = Math.max(0, Math.min(0.4, opts.noise ?? 0));
    const aoBottom = Math.max(0, Math.min(0.85, opts.aoBottom ?? 0));
    const rng = seededRand(opts.seed ?? 101);

    const vertCount = positions.length / 3;
    let minVal = opts.min ?? Infinity;
    let maxVal = opts.max ?? -Infinity;

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < vertCount; i++) {
        const x = positions[i * 3];
        const y = positions[i * 3 + 1];
        const z = positions[i * 3 + 2];
        const v = axis === 'x' ? x : axis === 'z' ? z : axis === 'radial' ? Math.hypot(x, z) : y;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (!Number.isFinite(minVal)) minVal = lo;
      if (!Number.isFinite(maxVal)) maxVal = hi;
    }

    const span = Math.max(1e-5, maxVal - minVal);
    const colors = new Float32Array(vertCount * 4);
    for (let i = 0; i < vertCount; i++) {
      const x = positions[i * 3];
      const y = positions[i * 3 + 1];
      const z = positions[i * 3 + 2];
      const v = axis === 'x' ? x : axis === 'z' ? z : axis === 'radial' ? Math.hypot(x, z) : y;
      let t = Math.max(0, Math.min(1, (v - minVal) / span));
      if (noiseAmp > 0) {
        t = Math.max(0, Math.min(1, t + (rng() - 0.5) * 2 * noiseAmp));
      }
      const aoFactor = aoBottom > 0 ? 1 - aoBottom * Math.pow(1 - t, 2) : 1;
      colors[i * 4] = Math.max(0, Math.min(1, (cFrom.r + (cTo.r - cFrom.r) * t) * aoFactor));
      colors[i * 4 + 1] = Math.max(0, Math.min(1, (cFrom.g + (cTo.g - cFrom.g) * t) * aoFactor));
      colors[i * 4 + 2] = Math.max(0, Math.min(1, (cFrom.b + (cTo.b - cFrom.b) * t) * aoFactor));
      colors[i * 4 + 3] = 1.0;
    }

    mesh.setVerticesData(VertexBuffer.ColorKind, colors, false);
    mesh.useVertexColors = true;
    return mesh;
  };

  const applyWorldUV = (mesh: Mesh, scale: number = 1.0): Mesh => {
    if (!mesh || mesh.isDisposed()) return mesh;
    mesh.computeWorldMatrix(true);
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind);
    if (!positions || positions.length === 0) return mesh;

    const wm = mesh.getWorldMatrix();
    const m = wm.m;
    const vertCount = positions.length / 3;
    const uvs = new Float32Array(vertCount * 2);
    const s = Number.isFinite(scale) && scale !== 0 ? scale : 1.0;

    for (let i = 0; i < vertCount; i++) {
      const lx = positions[i * 3];
      const ly = positions[i * 3 + 1];
      const lz = positions[i * 3 + 2];
      const wx = lx * m[0] + ly * m[4] + lz * m[8] + m[12];
      const wy = lx * m[1] + ly * m[5] + lz * m[9] + m[13];
      const wz = lx * m[2] + ly * m[6] + lz * m[10] + m[14];

      const nx = normals ? Math.abs(normals[i * 3]) : 0;
      const ny = normals ? Math.abs(normals[i * 3 + 1]) : 1;
      const nz = normals ? Math.abs(normals[i * 3 + 2]) : 0;

      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = wx * s;
        uvs[i * 2 + 1] = wz * s;
      } else if (nx >= nz) {
        uvs[i * 2] = wz * s;
        uvs[i * 2 + 1] = wy * s;
      } else {
        uvs[i * 2] = wx * s;
        uvs[i * 2 + 1] = wy * s;
      }
    }

    mesh.setVerticesData(VertexBuffer.UVKind, uvs, false);
    return mesh;
  };

  return {
    createMaterial,
    createPBRMaterial,
    createPBRFromCanvas,
    createFacadeMaterial,
    createWaterMaterial,
    generatePBRTexture,
    paintVertexGradient,
    applyWorldUV,
  };
}
