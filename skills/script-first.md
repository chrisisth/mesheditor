---
id: script-first
name: Script-First Babylon.js Modeler
description: Compact, high-speed PBR-only Babylon.js scripting cheatsheet for building complete 3D models in a single modeler_execute_babylon_code call with high-level PBR and geometry helpers.
enabled: true
---

# Script-First Babylon.js Modeling Guide (100% PBR)

Build the **entire 3D model in ONE single `modeler_execute_babylon_code` call** whenever possible. Keep scripts concise by using the built-in PBR and geometry helpers instead of verbose boilerplate.

## 1. Coordinate System, Grounding & Polygon Budget
- Left-handed **Y-up**: `X` = width, `Y` = height, `Z` = depth.
- Ground every standing asset cleanly at **`Y = 0`** using `groundMesh(mesh, 0)` or `placeOnTop(upper, lower, gap)`.
- Overlap adjoining parts slightly (`0.01`–`0.03m`) to prevent floating gaps, and offset surface panels/trims by `0.01`–`0.03m` along the face normal to avoid Z-fighting.
- **Keep small details & foliage low-poly**: Use `tessellation: 6–8` for thin branches, rails, bolts, and foliage, or use `createTree` / `createFoliageCluster` (~100–350 tris each) instead of high-tessellation tubes.

## 2. PBR Material & Surface Helpers (PBR ONLY — Never use StandardMaterial)
- **`createPBRMaterial(name, opts)`** — full physically-based material with optional 4-map synthesis (Albedo + Normal + ORM + AO):
  - `preset` (30 canonical presets): `'architectural_glass'`, `'clear_glass'`, `'frosted_glass'`, `'gemstone'`, `'polished_steel'`, `'brushed_steel'`, `'aluminium'`, `'copper'`, `'brass'`, `'gold'`, `'painted_metal'`, `'candy_coat'`, `'glossy_plastic'`, `'matte_plastic'`, `'rubber'`, `'unfinished_wood'`, `'varnished_wood'`, `'natural_stone'`, `'marble'`, `'glazed_ceramic'`, `'skin'`, `'hair'`, `'fur'`, `'fabric'`, `'velvet'`, `'silk_satin'`, `'leather'`, `'foliage'`, `'bone_horn'`, `'clay'`.
  - `pattern` (27 procedural 4-map patterns): `'stone'`, `'wood'`, `'metal'`, `'brick'`, `'tiles'`, `'marble'`, `'fabric'`, `'leather'`, `'velvet'`, `'fur'`, `'hair'`, `'skin'`, `'bark'`, `'foliage'`, `'grass'`, `'sand'`, `'rust'`, `'carbon'`, `'scales'`, `'ceramic'`, `'bone'`, `'painted_metal'`, `'candy_coat'`, `'checker'`, `'grid'`, `'noise'`, `'gradient'`.
  - Full PBR options: `color`, `secondaryColor`, `accentColor`, `palette`, `colorGradient`, `roughness`, `metallic`, `alpha`, `transmission`, `ior`, `clearcoat`, `clearcoatRoughness`, `sheen`, `sheenRoughness`, `sheenColor`, `anisotropy`, `anisotropyAngle`, `subsurface`, `subsurfaceTint`, `emissive`, `emissiveIntensity`, `scale`, `uScale`, `vScale`, `bumpLevel`, `aoStrength`, `seed`, `backFaceCulling`.
- **`createPBRFromCanvas(name, size, drawFn, opts)`** — draw any custom 2D pattern in `drawFn(ctx, size)` and automatically synthesize matching Albedo + Normal + ORM + AO maps (plus optional `emissiveDrawFn(ctx, size)` for lit screens, signs, or windows).
- **`createFacadeMaterial(name, { floors, bays, glassColor, frameColor, spandrelColor, litColor, litRatio, uScale, vScale })`** — 1-line architectural glass curtainwall/window facade with clearcoat glass, metallic mullions, normal depth, and lit interior windows.
- **`createWaterMaterial(name, { color, deepColor, alpha, roughness, ior, rippleScale, rippleStrength })`** — 1-line PBR water for pools, ponds, and fountains.
- **`await generatePBRTexture(name, prompt, { style, preset, uScale, vScale, normalStrength })`** — generates a 4-map AI/procedural PBR material from a surface-only prompt inside the same script.
- **`paintVertexGradient(mesh, { fromColor, toColor, axis: 'y'|'x'|'z'|'radial', aoBottom, noise })`** — adds grounding AO or root-to-tip tonal variation that multiplies with `PBRMaterial` at zero polygon cost.
- **`applyWorldUV(mesh, scale)` / `autoUV(mesh, scale)`** — uniform world-space UVs so PBR textures never stretch on scaled or extruded meshes.

## 3. Geometry, Architecture, Organic & Nature Helpers (All Auto-Register)
- **Hard-Surface & Architecture**:
  - `createBeveledBox(name, { width, height, depth, radius, segments, material, position })`
  - `extrudeShape2D(name, points2D, height, { holes, y, bevel, material, position })` — bottom-aligned 2D polygon extrusion (`[x, z]` points, optional `bevel` chamfer, auto `earcut`).
  - `createWallWithOpenings(name, { width, height, thickness, openings: [{ x, y, width, height }], material, position })` — clean manifold wall with window/door cutouts (no CSG needed).
  - `createSweptProfile(name, profile2D, path3D, { smooth, cap, scale, material })` — moldings, cornices, frames, handrails, pipes.
  - `await createArch(name, opts)` / `await createStairs(name, opts)` / `await createColumn(name, opts)` / `await createRoof(name, opts)` / `await createMolding(name, opts)` — parametric architecture.
  - `facetExtrude(mesh, dir, dist)` / `facetInset(mesh, dir, inset, depth)` / `facetArc(mesh, dir, segs, height)` / `facetCutThrough(mesh, dir, depth)` / `subdivideMesh(mesh, iters)` — quick box-modeling edits.
- **Curved, Organic, Terrain & Post-Processing**:
  - `createLathe(name, profile2D, { tessellation, cap, material, position })` — revolved solid from `[radius, y]` pairs.
  - `createTube(name, pathPoints, { radius, radiusStart, radiusEnd, tessellation, smooth, material })` — smooth or tapered tubes/limbs/cables.
  - `createLoft(name, rings, { sides, cap, material, position })` — lofting over `{ y, rx, rz, offsetX, offsetZ, twist }` rings (hulls, torsos, columns, trunks).
  - `await createSDFMesh(name, primitives, { resolution, smoothK, material, position })` — smooth organic metaball/SDF blending.
  - `subdSmooth(mesh, iterations = 1)` — Catmull-Clark/Laplacian subdivision smoothing.
  - `solidifyMesh(mesh, thickness = 0.08)` — adds watertight wall thickness to hollow shells/bowls/helmets.
  - `deformMesh(mesh, (pos, normal, uv, idx) => void)` — vertex displacement with auto normal recomputation.
  - `await createTextMesh(text, { name, font, size, depth, color, material, position })` — 3D signage & typography.
  - `await placeDecal(targetMesh, { preset, prompt, position, size })` — surface decals & emblems.
  - `await createHeightmap(name, { preset, width, depth, maxHeight, ... })` — full sculpted terrain.
  - `await retopologizeMesh(mesh, { mode: 'decimate', targetTriangles })` / `await uvUnwrap(mesh)` / `await bakeTextures(lowMesh, highMesh)` / `await rigMesh(mesh, { rigType: 'humanoid'|'quadruped'|'spine' })` / `separateMesh(mesh)`.
- **Nature & Terrain**:
  - `createTree(name, { style: 'palm'|'pine'|'oak'|'cypress', height, bend, fronds, seed, trunkMat, foliageMat, position })` — clean low-poly trees (~200–350 tris).
  - `createFoliageCluster(name, { radius, lobes, detail: 'low'|'medium', seed, material, position })` — low-poly bushes, hedges, and canopies (~80–150 tris).
  - `createTerrainPatch(name, { width, depth, subdivisions, heightFn: (x, z) => y, material, position })` — sculpted ground, hills, or islands.
- **Composition, Arrays & Booleans**:
  - `mergeMeshes(meshes, name, { multiMaterial, disposeSource })` — **always prefer over raw `Mesh.MergeMeshes`** (normalizes missing UVs/Normals/Colors safely).
  - `mirrorMesh(mesh, 'x'|'y'|'z', newName)`
  - `arrayAlongPath(mesh, points, { alignToTangent, keepOriginal, merge, name })`
  - `radialArray(mesh, count, radius, { center, startAngle, endAngle, faceOutward, keepOriginal, merge, name })`
  - `gridArray(mesh, { cols, rows, layers, spacingX, spacingZ, spacingY, center, keepOriginal, merge, name })`
  - `scatterOnMesh(proto, target, count, { seed, minScale, maxScale, randomYaw, yOffset, keepOriginal, merge, name })`
  - `await booleanOp(baseMesh, toolMesh, 'subtract'|'union'|'intersect', newName, keepTool)`
  - `getMesh(name)` / `getBounds(mesh)` — find existing scene meshes and inspect `{ min, max, size, center }` cleanly.
  - `getPolyCount(mesh?)` — inspect triangle count of a mesh or the whole scene.

## 4. Clean Output & Anti-Pitfalls
- **Babylon classes in scope** (no imports needed): `scene`, `service`, `BABYLON`, `MeshBuilder`, `Mesh`, `TransformNode`, `Vector2`, `Vector3`, `Color3`, `Color4`, `Quaternion`, `Matrix`, `Curve3`, `Path3D`, `Axis`, `Space`, `Angle`, `Tools`, `PolygonMeshBuilder`, `GlowLayer`, `PBRMaterial`, `MultiMaterial`, `Texture`, `DynamicTexture`, `VertexData`, `VertexBuffer`, `CSG`, `CSG2`, `earcut`.
- **Group parts by material** via `mergeMeshes(...)` into ~4–14 logical named meshes and reuse shared `PBRMaterial` instances.
- **No self-Z-fighting**: Materials from `createPBRMaterial` are already double-sided (`backFaceCulling = false`). Do NOT pass `sideOrientation: Mesh.DOUBLESIDE` on closed solids.
- **Automatic rollback**: If a script throws an error, all meshes/materials created during that failed call are rolled back automatically and the error reports the failing line number.
- Return a concise summary string (e.g. `return "Built 8 PBR meshes grounded at Y=0";`).
