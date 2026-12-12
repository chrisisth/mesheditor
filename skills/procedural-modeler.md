---
id: procedural-modeler
name: Procedural Modeler (MeshBuilder, CSG2, Extrude, Lathe)
description: Concise workflow guide for building 3D meshes using Babylon.js tools, box-modeling (extrude, inset, arc, cut-through), solidify, Sub-D smoothing, lathes, CSG2 booleans, and PBR materials.
enabled: true
---

# Procedural Modeler Skill (Core Tools & Full Studio)

Use this skill when building or extending 3D models via dedicated `modeler_*` tools or procedural Babylon.js scripts.

## 1. Core Workflow
1. **Coordinate System**: Left-handed **Y-up** (`X` width, `Y` height, `Z` depth). Ground standing assets at **`Y = 0`** (a box of `height: 2` rests on ground at `position.y = 1`).
2. **Inspect First (when editing)**: Call `modeler_get_scene_info` before modifying existing meshes.
3. **Choose the Right Modeling Tool**:
   - **Complex multi-part / parametric assets**: Prefer `modeler_execute_babylon_code` with built-in PBR and geometry helpers (`createPBRMaterial`, `createFacadeMaterial`, `createBeveledBox`, `extrudeShape2D`, `createWallWithOpenings`, `createLoft`, `createTree`, `mergeMeshes`, `radialArray`, `gridArray`).
   - **Primitives & Revolved/Swept Shapes**: `modeler_create_primitive`, `modeler_create_rounded_box`, `modeler_create_lathe`, `modeler_create_tube`, `modeler_extrude_polygon`, `modeler_extrude_shape`.
   - **Architecture**: `modeler_create_wall`, `modeler_create_arch`, `modeler_create_column`, `modeler_create_stairs`, `modeler_create_roof`, `modeler_create_molding`.
   - **Organic & Smooth Blending**: `modeler_create_sdf_mesh` (smooth union/subtraction metaballs), `modeler_subd_smooth` (1–2 iterations turns low-poly blockouts into smooth cushions, rocks, helmets, or hulls).
4. **Box-Modeling & Topology Refinements**:
   - **Hollow Vessels & Shells (`modeler_solidify_mesh`)**: Add wall thickness (`0.05–0.2m`) to bowls, cups, helmets, armor, or pipes — faster and cleaner than CSG subtraction.
   - **Facet Operations**: `modeler_facet_extrude` (towers, limbs, chimneys), `modeler_facet_inset` (recessed windows/doors with negative `depth`, raised panels with positive `depth`), `modeler_facet_arc` (handles, bridges, domes), `modeler_facet_cut_through` (doorways, portals).
   - **CSG Booleans (`modeler_boolean_operation`)**: Use `union`, `subtract`, or `intersect` (with optional `nonDestructive: true` and `bevelWidth` for chamfered edges).

## 2. PBR Materials & UVs
- **100% PBR**: Always use `modeler_create_material` (with `materialPreset` + `withProceduralMaps: true`) or `modeler_generate_texture` (with a surface-only material prompt — never put object names in texture prompts).
- **Double-Sided Without Self-Z-Fighting**: Keep `backFaceCulling: false` and `twoSidedLighting: true` on materials, and avoid `sideOrientation: Mesh.DOUBLESIDE` on closed solids.
- **UV Mapping**: Use `modeler_uv_unwrap` (Smart Seams + uniform Texel Density) or `modeler_auto_uv_mapping` so PBR textures never stretch.

## 3. Game-Asset Post-Processing
- **Retopology (`modeler_retopologize_mesh`)**: Decimate or retopologize only when high-poly organic sculpts, SDF meshes, or neural assets exceed the user's `maxPolygons` budget.
- **Baking (`modeler_bake_textures`)**: Bake high-poly detail into tangent-space Normal & AO maps onto low-poly targets.
- **3D Text, Decals & Terrain**: Use `modeler_create_text_mesh` for signage/typography, `modeler_decal` for surface emblems/weathering, and `modeler_create_heightmap` for landscapes.
