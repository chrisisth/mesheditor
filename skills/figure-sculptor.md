---
id: figure-sculptor
name: Figure Sculptor & Game Retopology
description: Compact anatomy proportions, organic silhouette rules, and character modeling workflows using SDF blending, lofting, Sub-D smoothing, PBR skin/cloth presets, and auto-rigging.
enabled: true
---

# Figure Sculptor & Character Modeling Guide

Use this skill when building characters, creatures, animals, busts, statues, or organic figures.

## 1. Hierarchy of Forms & Silhouette
1. **Primary Volumes (50–65% of budget)**: Establish unmistakable silhouette, center of gravity, and grounding at `Y = 0` first.
   - **Head**: Slightly flattened ellipsoid with tapered jaw wedge (never a raw sphere).
   - **Ribcage / Torso**: Ovoid barrel tilted slightly backward (~5°); pelvis tilted forward (~10°) for natural lumbar S-curve.
   - **Limbs**: Tapered elliptical lofts or tubes (`createLoft` / `createTube`), wider at proximal joints (thigh, upper arm) and narrower at wrists/ankles.
2. **Secondary Landmarks (25–35%)**: Deltoids, pectorals, calves, clavicles, shoulder pads, boots, belts, hair volume, ears, snout/muzzle.
3. **Tertiary Accents (< 10–15%)**: Eyes, pupils, eyebrows, buttons, claws, rivets — ALWAYS keep low-poly (`segments: 6–8`). Never give an eye more triangles than the torso!

## 2. Standard Proportions (Grounded at Y = 0)
- **Realistic Human (1.75m, ~7.5–8 heads)**:
  - Feet/ankles: `0.00–0.10m` | Knees: `0.48m` | Pelvis/crotch: `0.86m` | Waist: `1.06m` | Chest/shoulders: `1.42m` (width ~`0.42–0.46m`) | Chin: `1.52m` | Crown: `1.75m`.
  - Arms hang with elbows near waist (`1.06m`), wrists near pelvis (`0.84m`), fingertips mid-thigh (`0.68m`).
- **Stylized / Cartoon Character (1.4–1.6m, ~3–4.5 heads)**:
  - Oversized head (25–33% of total height), compact rounded torso, expressive eyes set into slight orbital sockets, oversized boots/gloves for strong grounding.
- **Quadrupeds / Creatures**:
  - Horizontal ribcage + sloped haunches; digitigrade hind legs (hip → forward knee → rear hock → paw); smooth neck-to-shoulder transition.

## 3. Recommended Modeling Techniques
- **In `modeler_execute_babylon_code` (Script-First)**:
  - **Smooth organic unions**: Use `await createSDFMesh(name, primitives, { resolution: 36, smoothK: 0.12, material })` for blended torsos, heads, snouts, and creature bodies.
  - **Tapered torsos, limbs & tails**: Use `createLoft(name, rings, { sides: 14, material })` or `createTube(name, pts, { radiusStart, radiusEnd, smooth: true, tessellation: 10 })`.
  - **Soft cloth, armor & cushions**: Block out low-poly shells and call `subdSmooth(mesh, 1)` or `solidifyMesh(mesh, 0.03)`.
  - **Symmetry**: Build left limb/ear/boot cleanly, then `mirrorMesh(part, 'x', 'Right_...')`.
  - **Organic shading**: Call `paintVertexGradient(mesh, { fromColor, toColor, axis: 'y', aoBottom: 0.2 })` for subtle grounding AO and tonal warmth.
- **In Tool-Driven Pipelines (`Core Tools` / `Full Studio`)**:
  - Combine `modeler_create_sdf_mesh`, `modeler_create_tube`, `modeler_create_lathe`, `modeler_subd_smooth`, and `modeler_sculpt_mesh` (from `modeler_spawn_base_mesh` when clay sculpting is requested).

## 4. PBR Character Materials & Optional Rigging
- Use canonical PBR presets via `createPBRMaterial(name, { preset, color })`:
  - `'skin'` (subsurface translucency), `'hair'` / `'fur'` (anisotropy/sheen), `'velvet'` / `'fabric'` / `'leather'`, `'bone_horn'`, `'painted_metal'`, `'glossy_plastic'` (eyes/buttons with low roughness ~`0.08`).
- Keep `bumpLevel` subtle (`0.05–0.15`) on smooth stylized skin/helmets.
- If the user asks for a rigged/animated character, call `await rigMesh(mesh, { rigType: 'humanoid' | 'quadruped' | 'spine' })` (or `modeler_rig_and_weight`).
