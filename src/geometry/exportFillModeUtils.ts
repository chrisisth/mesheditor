import { Material, type Scene } from '@babylonjs/core';

/**
 * glTF/GLB cannot store wireframe fill modes. Temporarily switches every wireframe
 * material and mesh fill-mode override in the scene to triangle fill so the exporter
 * writes regular triangle geometry, and returns a function that restores the originals.
 */
export function normalizeWireframeFillModesForGltfExport(scene: Scene): () => void {
  const originalMaterialFillModes = new Map<Material, number>();
  const originalMeshFillModes = new Map<object, number>();

  for (const material of scene.materials) {
    if (material.fillMode === Material.WireFrameFillMode) {
      originalMaterialFillModes.set(material, material.fillMode);
      material.fillMode = Material.TriangleFillMode;
    }
  }
  for (const mesh of scene.meshes) {
    const overrideFillMode = (mesh as any).overrideRenderingFillMode as number | null | undefined;
    if (overrideFillMode === Material.WireFrameFillMode) {
      originalMeshFillModes.set(mesh, overrideFillMode);
      (mesh as any).overrideRenderingFillMode = Material.TriangleFillMode;
    }
  }

  return () => {
    for (const [material, fillMode] of originalMaterialFillModes) {
      material.fillMode = fillMode;
    }
    for (const [mesh, fillMode] of originalMeshFillModes) {
      (mesh as any).overrideRenderingFillMode = fillMode;
    }
  };
}
