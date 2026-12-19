import {
  DirectionalLight,
  HemisphericLight,
  Material,
  Mesh,
  MultiMaterial,
  NullEngine,
  PBRMaterial,
  PointerEventTypes,
  SceneLoader,
  Skeleton,
  SubMesh,
  TransformNode,
  UniversalCamera,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeshEditorService } from '../../src/MeshEditorService';
import { PrimitiveConfig } from '../../src/types';

function defaultPrimitiveConfig(overrides: Partial<PrimitiveConfig> = {}): PrimitiveConfig {
  return {
    shape: 'Box',
    name: 'TestMesh',
    size: 2,
    width: 2,
    height: 2,
    depth: 2,
    diameter: 2,
    thickness: 0.4,
    subdivisions: 2,
    tessellation: 16,
    color: '#4f8cf6',
    roughness: 0.4,
    metallic: 0.1,
    ...overrides,
  };
}

describe('MeshEditorService Integration Tests (Babylon NullEngine)', () => {
  let canvas: HTMLCanvasElement;
  let engine: NullEngine;
  let service: MeshEditorService;

  beforeEach(() => {
    canvas = document.createElement('canvas');
    canvas.id = 'renderCanvas';
    document.body.appendChild(canvas);

    engine = new NullEngine();
    service = new MeshEditorService(
      canvas,
      {
        onSelectionChanged: vi.fn(),
        onSceneModified: vi.fn(),
        onHistoryChanged: vi.fn(),
        onToast: vi.fn(),
        onStatsUpdated: vi.fn(),
      },
      engine
    );
  });

  afterEach(() => {
    service.dispose();
    canvas.remove();
  });

  describe('1. Scene & Engine Initialization', () => {
    it('initializes scene, camera, lights, and ground grid', () => {
      expect(service.getScene()).toBeDefined();
      expect(service.getEngine()).toBe(engine);
      expect(service.getCamera()).toBeDefined();
      expect(service.ambientLight).toBeDefined();
      expect(service.sunLight).toBeDefined();
      expect(service.gridMesh).toBeDefined();
      expect(service.isEditorHelper(service.gridMesh)).toBe(true);
    });

    it('updates scene settings (clearColor, grid, lighting, camera speed)', () => {
      service.setClearColor('#223344');
      expect(service.sceneParams.clearColor).toBe('#223344');

      service.setGridVisible(false);
      expect(service.gridMesh.isEnabled()).toBe(false);
      service.setGridVisible(true);
      expect(service.gridMesh.isEnabled()).toBe(true);

      service.setAmbientIntensity(0.5);
      expect(service.ambientLight.intensity).toBe(0.5);

      service.setSunIntensity(2.0);
      expect(service.sunLight.intensity).toBe(2.0);

      service.setCameraSpeed(1.2);
      expect(service.camera.speed).toBe(1.2);
    });
  });

  describe('2. Primitive Creation & Sample Model', () => {
    it('creates various primitive shapes with valid geometry and PBRMaterial', () => {
      const shapes: PrimitiveConfig['shape'][] = [
        'Box',
        'Sphere',
        'Cylinder',
        'Cone',
        'Capsule',
        'Torus',
        'Plane',
        'Ground',
        'Polyhedron',
      ];

      for (const shape of shapes) {
        const mesh = service.createPrimitive(defaultPrimitiveConfig({ shape, name: `My_${shape}` }));
        expect(mesh).toBeDefined();
        expect(mesh.name).toContain(`My_${shape}`);
        expect(mesh.getTotalVertices()).toBeGreaterThan(0);
        expect(mesh.material).toBeDefined();
        expect(service.importedMeshes).toContain(mesh);
        expect(service.selectedMesh).toBe(mesh);
      }
      expect(service.importedMeshes.length).toBe(shapes.length);
    });

    it('loads sample model and clears model cleanly', () => {
      service.loadSampleModel();
      expect(service.importedMeshes.length).toBeGreaterThan(0);

      service.clearModel();
      expect(service.importedMeshes.length).toBe(0);
      expect(service.selectedNodes.length).toBe(0);
      expect(service.selectedMesh).toBeNull();
    });
  });

  describe('3. Selection & Multi-Selection Proxy', () => {
    it('selects single mesh, toggles selection, and builds multi-selection proxy', () => {
      const box1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'BoxA' }));
      const box2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'BoxB' }));
      const box3 = service.createPrimitive(defaultPrimitiveConfig({ name: 'BoxC' }));

      service.selectMesh(box1);
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.selectedMesh).toBe(box1);

      // Toggle second node into selection
      service.toggleNodeSelection(box2);
      expect(service.selectedNodes).toEqual([box1, box2]);
      expect(service.selectedMesh).toBeNull(); // multi-selection sets selectedMesh to null

      // Toggle box1 off
      service.toggleNodeSelection(box1);
      expect(service.selectedNodes).toEqual([box2]);
      expect(service.selectedMesh).toBe(box2);

      // Select all 3 via selectNodes
      service.selectNodes([box1, box2, box3]);
      expect(service.selectedNodes.length).toBe(3);

      // Clear selection
      service.selectMesh(null);
      expect(service.selectedNodes.length).toBe(0);
      expect(service.selectedMesh).toBeNull();
    });

    it('performs range selection across visible outliner nodes', () => {
      const box1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'Range1' }));
      const box2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'Range2' }));
      const box3 = service.createPrimitive(defaultPrimitiveConfig({ name: 'Range3' }));

      service.selectNodes([box1]);
      service.rangeSelectNodes(box3);
      expect(service.selectedNodes).toContain(box1);
      expect(service.selectedNodes).toContain(box2);
      expect(service.selectedNodes).toContain(box3);
    });

    it('handles pointer pick multi-selection with Shift key', () => {
      const box1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'ShiftPick1' }));
      const box2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'ShiftPick2' }));

      // 1. Single click on box1 without shift
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { button: 0, clientX: 10, clientY: 10 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { button: 0, shiftKey: false, clientX: 10, clientY: 10 },
        pickInfo: { hit: true, pickedMesh: box1, subMeshId: null },
      } as any);
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.selectedMesh).toBe(box1);

      // 2. Shift + click on box2 adds box2 to selection
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { button: 0, clientX: 20, clientY: 20 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { button: 0, shiftKey: true, clientX: 20, clientY: 20 },
        pickInfo: { hit: true, pickedMesh: box2, subMeshId: null },
      } as any);
      expect(service.selectedNodes).toContain(box1);
      expect(service.selectedNodes).toContain(box2);
      expect(service.selectedNodes.length).toBe(2);

      // 3. Shift + click on box1 removes box1 from selection
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { button: 0, clientX: 10, clientY: 10 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { button: 0, shiftKey: true, clientX: 10, clientY: 10 },
        pickInfo: { hit: true, pickedMesh: box1, subMeshId: null },
      } as any);
      expect(service.selectedNodes).toEqual([box2]);
      expect(service.selectedMesh).toBe(box2);
    });

    it('selects meshes via screen marquee rectangle and supports additive selection', () => {
      const boxA = service.createPrimitive(defaultPrimitiveConfig({ name: 'MarqueeA' }));
      boxA.position.set(0, 0, 0);

      const boxFar = service.createPrimitive(defaultPrimitiveConfig({ name: 'MarqueeFar' }));
      boxFar.position.set(5000, 5000, 5000);

      service.scene.render();

      // Screen rect covering boxA at center
      const renderW = service.getEngine().getRenderWidth();
      const renderH = service.getEngine().getRenderHeight();
      const meshesInRect = service.getMeshesInScreenRect(0, 0, renderW, renderH);

      expect(meshesInRect).toContain(boxA);
      expect(meshesInRect).not.toContain(boxFar);

      // Select via marquee
      service.selectMeshesInScreenRect(0, 0, renderW, renderH, false);
      expect(service.selectedNodes).toContain(boxA);

      // Empty marquee without additive clears selection
      service.selectMeshesInScreenRect(0, 0, 5, 5, false);
      expect(service.selectedNodes.length).toBe(0);

      // Re-select boxA
      service.selectNodes([boxA]);
      expect(service.selectedNodes).toEqual([boxA]);

      // Empty marquee WITH additive preserves selection
      service.selectMeshesInScreenRect(0, 0, 5, 5, true);
      expect(service.selectedNodes).toEqual([boxA]);
    });

    it('updates and hides selection marquee visual element during drag', () => {
      service.updateMarqueeVisual(10, 20, 110, 120);
      const marqueeEl = service.getMarqueeElement();
      expect(marqueeEl).not.toBeNull();
      expect(marqueeEl?.style.display).toBe('block');
      expect(marqueeEl?.style.width).toBe('100px');
      expect(marqueeEl?.style.height).toBe('100px');

      service.hideMarqueeVisual();
      expect(marqueeEl?.style.display).toBe('none');
    });

    it('separates touch tap selection from touch orbit and never triggers marquee on touch drag', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ name: 'TouchTarget' }));
      service.selectNodes([box]);
      expect(service.selectedMesh).toBe(box);

      const initialCamPos = service.camera.position.clone();

      // 1-finger touch drag (> 10px) orbits camera and never activates marquee or clears selection
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 1, button: 0, clientX: 200, clientY: 200 },
        pickInfo: { hit: false },
      } as any);
      expect(service.isMarqueeCandidate).toBe(false);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'touch', pointerId: 1, button: 0, clientX: 280, clientY: 220 },
      } as any);
      expect(service.isMarqueeActive).toBe(false);
      expect(service.getMarqueeElement()?.style.display).not.toBe('block');
      expect(Vector3.Distance(initialCamPos, service.camera.position)).toBeGreaterThan(0.01);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 1, button: 0, clientX: 280, clientY: 220 },
        pickInfo: { hit: false },
      } as any);
      // Selection preserved after camera orbit drag
      expect(service.selectedNodes).toEqual([box]);

      // Short 1-finger touch tap (<= 10px) on empty space clears selection; tap on mesh selects it
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 2, button: 0, clientX: 50, clientY: 50 },
        pickInfo: { hit: false },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 2, button: 0, clientX: 54, clientY: 52 },
        pickInfo: { hit: false },
      } as any);
      expect(service.selectedNodes.length).toBe(0);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 3, button: 0, clientX: 150, clientY: 150 },
        pickInfo: { hit: true, pickedMesh: box, subMeshId: 0 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 3, button: 0, clientX: 152, clientY: 153 },
        pickInfo: { hit: true, pickedMesh: box, subMeshId: 0 },
      } as any);
      expect(service.selectedNodes).toEqual([box]);

      // 2-finger pinch zooms camera without changing selection
      const prePinchDist = Vector3.Distance(service.camera.position, service.touchOrbitTarget);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 10, button: 0, clientX: 100, clientY: 200 },
        pickInfo: { hit: false },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 11, button: 0, clientX: 200, clientY: 200 },
        pickInfo: { hit: false },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'touch', pointerId: 11, button: 0, clientX: 280, clientY: 200 },
      } as any);
      const postPinchDist = Vector3.Distance(service.camera.position, service.touchOrbitTarget);
      expect(postPinchDist).toBeLessThan(prePinchDist);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 10, button: 0, clientX: 100, clientY: 200 },
        pickInfo: { hit: false },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 11, button: 0, clientX: 280, clientY: 200 },
        pickInfo: { hit: false },
      } as any);
      expect(service.selectedNodes).toEqual([box]);
    });

    it('supports keyboard-free touch Box Select mode, +Select multi-selection, and persistent Touch Snap', () => {
      const box1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'TouchMulti1' }));
      box1.position.set(0, 0, 0);
      const box2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'TouchMulti2' }));
      box2.position.set(0.5, 0, 0);
      service.selectNodes([]);
      service.scene.render();

      // 1. Touch +Select allows toggling multiple meshes without Shift/Cmd
      service.setTouchMultiSelectActive(true);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 20, button: 0, clientX: 100, clientY: 100 },
        pickInfo: { hit: true, pickedMesh: box1, subMeshId: 0 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 20, button: 0, clientX: 101, clientY: 101 },
        pickInfo: { hit: true, pickedMesh: box1, subMeshId: 0 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 21, button: 0, clientX: 120, clientY: 120 },
        pickInfo: { hit: true, pickedMesh: box2, subMeshId: 0 },
      } as any);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 21, button: 0, clientX: 121, clientY: 121 },
        pickInfo: { hit: true, pickedMesh: box2, subMeshId: 0 },
      } as any);
      expect(service.selectedNodes).toContain(box1);
      expect(service.selectedNodes).toContain(box2);

      // 2. Touch Snap persists across pointer events without ctrlKey/metaKey
      service.setTouchSnapActive(true);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 22, button: 0, clientX: 10, clientY: 10, ctrlKey: false, metaKey: false },
        pickInfo: { hit: false },
      } as any);
      expect(service.isSnapModifierActive).toBe(true);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 22, button: 0, clientX: 10, clientY: 10, ctrlKey: false, metaKey: false },
        pickInfo: { hit: false },
      } as any);
      expect(service.isSnapModifierActive).toBe(true);
      service.setTouchSnapActive(false);

      // 3. Touch Box Select mode activates marquee on 1-finger drag without orbiting
      service.setTouchMultiSelectActive(false);
      service.selectNodes([]);
      service.setTouchDragMode('marquee');
      const preCam = service.camera.position.clone();
      const renderW = service.getEngine().getRenderWidth();
      const renderH = service.getEngine().getRenderHeight();

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERDOWN,
        event: { pointerType: 'touch', pointerId: 30, button: 0, clientX: 0, clientY: 0 },
        pickInfo: { hit: false },
      } as any);
      expect(service.isMarqueeCandidate).toBe(true);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'touch', pointerId: 30, button: 0, clientX: renderW, clientY: renderH },
      } as any);
      expect(service.isMarqueeActive).toBe(true);
      expect(Vector3.Distance(preCam, service.camera.position)).toBe(0);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        event: { pointerType: 'touch', pointerId: 30, button: 0, clientX: renderW, clientY: renderH },
        pickInfo: { hit: false },
      } as any);
      expect(service.selectedNodes).toContain(box1);
      expect(service.selectedNodes).toContain(box2);
      service.setTouchDragMode('orbit');
    });
  });

  describe('4. Grouping & Ungrouping with Undo/Redo', () => {
    it('groups selected meshes under a TransformNode and ungroups them', () => {
      const m1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'Part1' }));
      const m2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'Part2' }));

      m1.position.set(-2, 0, 0);
      m2.position.set(2, 0, 0);

      service.selectNodes([m1, m2]);
      const group = service.groupSelected();

      expect(group).not.toBeNull();
      expect(service.isGroupNode(group)).toBe(true);
      expect(m1.parent).toBe(group);
      expect(m2.parent).toBe(group);

      // Undo grouping
      expect(service.canUndo()).toBe(true);
      service.undo();
      expect(group!.isEnabled()).toBe(false);
      service.selectMesh(null);
      expect(m1.parent).toBeNull();
      expect(m2.parent).toBeNull();

      // Redo grouping
      expect(service.canRedo()).toBe(true);
      service.redo();
      expect(group!.isEnabled()).toBe(true);
      expect(m1.parent).toBe(group);
      expect(m2.parent).toBe(group);

      // Ungroup
      service.selectNodes([group!]);
      service.ungroupSelected();
      service.selectMesh(null);
      expect(m1.parent).toBeNull();
      expect(m2.parent).toBeNull();
    });

    it('merges selected meshes into a single combined mesh with multiMultiMaterials and undo/redo support', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'MeshA' }));
      const sphere = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Sphere', name: 'MeshB' }));
      sphere.position.x = 5;

      // When fewer than 2 meshes are selected, returns null and triggers warning
      service.selectMesh(box);
      expect(service.mergeSelectedMeshes()).toBeNull();

      // Select both meshes
      service.selectNodes([box, sphere]);
      expect(service.selectedNodes.length).toBe(2);

      const merged = service.mergeSelectedMeshes();
      expect(merged).not.toBeNull();
      expect(merged?.name).toBe(`${box.name}_merged`);
      expect(service.importedMeshes).toContain(merged);
      expect(service.importedMeshes).not.toContain(box);
      expect(service.importedMeshes).not.toContain(sphere);
      expect(box.isEnabled()).toBe(false);
      expect(sphere.isEnabled()).toBe(false);
      expect(service.selectedMesh).toBe(merged);

      // Undo merge
      service.undo();
      expect(service.importedMeshes).not.toContain(merged);
      expect(merged?.isEnabled()).toBe(false);
      expect(service.importedMeshes).toContain(box);
      expect(service.importedMeshes).toContain(sphere);
      expect(box.isEnabled()).toBe(true);
      expect(sphere.isEnabled()).toBe(true);
      expect(service.selectedNodes).toContain(box);
      expect(service.selectedNodes).toContain(sphere);

      // Redo merge
      service.redo();
      expect(service.importedMeshes).toContain(merged);
      expect(merged?.isEnabled()).toBe(true);
      expect(box.isEnabled()).toBe(false);
      expect(sphere.isEnabled()).toBe(false);
      expect(service.selectedMesh).toBe(merged);
    });
  });

  describe('5. Copy, Paste, Duplicate & Delete with Undo/Redo', () => {
    it('duplicates a selected mesh', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ name: 'OrigBox' }));
      expect(service.importedMeshes.length).toBe(1);

      service.selectMesh(box);
      service.duplicateSelectedMesh();

      expect(service.importedMeshes.length).toBe(2);
      expect(service.selectedMesh).not.toBe(box);
    });

    it('copies and pastes selected nodes with undo/redo support', () => {
      const sphere = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Sphere', name: 'CopySphere' }));
      service.selectMesh(sphere);

      service.copySelected();
      expect(service.clipboardNodes.length).toBe(1);

      const pasted = service.pasteAtCursor();
      expect(pasted.length).toBe(1);
      expect(service.importedMeshes.length).toBe(2);

      // Undo paste
      service.undo();
      expect(service.importedMeshes.length).toBe(1);

      // Redo paste
      service.redo();
      expect(service.importedMeshes.length).toBe(2);
    });

    it('preserves original mesh position and geometry when copying and pasting a mesh with an off-center pivot', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ name: 'OffsetBox', size: 2 }));
      // Shift vertices away from local origin (simulating imported/tube/baked geometry)
      const positions = Array.from(box.getVerticesData(VertexBuffer.PositionKind)!);
      for (let i = 0; i < positions.length; i += 3) {
        positions[i] += 5;
        positions[i + 1] += 2;
        positions[i + 2] -= 3;
      }
      box.setVerticesData(VertexBuffer.PositionKind, positions);
      box.computeWorldMatrix(true);
      box.refreshBoundingInfo();

      const origPos = box.position.clone();
      const origCenter = box.getBoundingInfo().boundingBox.centerWorld.clone();
      const origVerts = Array.from(box.getVerticesData(VertexBuffer.PositionKind)!);

      service.selectMesh(box);
      service.copySelected();
      const pasted = service.pasteAtCursor(200, 200);

      expect(pasted.length).toBe(1);
      const clone = pasted[0] as Mesh;
      expect(clone).not.toBe(box);
      expect(clone.geometry).not.toBe(box.geometry);

      box.computeWorldMatrix(true);
      box.refreshBoundingInfo();
      expect(box.position.x).toBeCloseTo(origPos.x, 5);
      expect(box.position.y).toBeCloseTo(origPos.y, 5);
      expect(box.position.z).toBeCloseTo(origPos.z, 5);

      const afterCenter = box.getBoundingInfo().boundingBox.centerWorld;
      expect(afterCenter.x).toBeCloseTo(origCenter.x, 5);
      expect(afterCenter.y).toBeCloseTo(origCenter.y, 5);
      expect(afterCenter.z).toBeCloseTo(origCenter.z, 5);

      const afterVerts = Array.from(box.getVerticesData(VertexBuffer.PositionKind)!);
      expect(afterVerts).toEqual(origVerts);
    });

    it('preserves original positions when copying and pasting multiple selected meshes and groups', () => {
      const m1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'MultiA', size: 2 }));
      const m2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'MultiB', size: 2 }));
      // Give m1 off-center vertices and move m2
      const p1 = Array.from(m1.getVerticesData(VertexBuffer.PositionKind)!);
      for (let i = 0; i < p1.length; i += 3) {
        p1[i] += 4;
        p1[i + 2] += 2;
      }
      m1.setVerticesData(VertexBuffer.PositionKind, p1);
      m1.computeWorldMatrix(true);
      m1.refreshBoundingInfo();

      m2.position.set(-3, 1, 2);
      m2.computeWorldMatrix(true);
      m2.refreshBoundingInfo();

      const m1OrigCenter = m1.getBoundingInfo().boundingBox.centerWorld.clone();
      const m2OrigCenter = m2.getBoundingInfo().boundingBox.centerWorld.clone();

      service.selectNodes([m1, m2]);
      service.copySelected();
      const pasted = service.pasteAtCursor(300, 300);

      expect(pasted.length).toBe(2);
      service.clearSelectionProxy();
      m1.computeWorldMatrix(true);
      m1.refreshBoundingInfo();
      m2.computeWorldMatrix(true);
      m2.refreshBoundingInfo();

      expect(m1.getBoundingInfo().boundingBox.centerWorld.x).toBeCloseTo(m1OrigCenter.x, 5);
      expect(m1.getBoundingInfo().boundingBox.centerWorld.y).toBeCloseTo(m1OrigCenter.y, 5);
      expect(m1.getBoundingInfo().boundingBox.centerWorld.z).toBeCloseTo(m1OrigCenter.z, 5);
      expect(m2.getBoundingInfo().boundingBox.centerWorld.x).toBeCloseTo(m2OrigCenter.x, 5);
      expect(m2.getBoundingInfo().boundingBox.centerWorld.y).toBeCloseTo(m2OrigCenter.y, 5);
      expect(m2.getBoundingInfo().boundingBox.centerWorld.z).toBeCloseTo(m2OrigCenter.z, 5);
    });

    it('deletes selected meshes and restores them via undo', () => {
      const m1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'DeleteMe' }));
      expect(service.importedMeshes).toContain(m1);

      service.selectMesh(m1);
      service.deleteSelected();
      expect(service.importedMeshes).not.toContain(m1);
      expect(m1.isEnabled()).toBe(false);

      // Undo deletion
      service.undo();
      expect(service.importedMeshes).toContain(m1);
      expect(m1.isEnabled()).toBe(true);

      // Redo deletion
      service.redo();
      expect(service.importedMeshes).not.toContain(m1);
    });
  });

  describe('6. Transform, Pivot, Alignment & Rotation Utilities', () => {
    it('snaps selected mesh to ground (Y >= 0) and centers to origin', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', height: 2 }));
      box.position.set(5, 10, -4);
      box.computeWorldMatrix(true);

      service.selectMesh(box);
      service.snapSelectedToGround();
      box.computeWorldMatrix(true);
      const minY = box.getBoundingInfo().boundingBox.minimumWorld.y;
      expect(minY).toBeCloseTo(0, 3);

      service.centerSelectedToOrigin();
      expect(box.position.x).toBeCloseTo(0, 3);
      expect(box.position.z).toBeCloseTo(0, 3);
    });

    it('sets and gets mesh rotation in degrees and bakes transform', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);

      service.setMeshRotationDegrees(box, 'y', 90);
      const rot = service.getMeshRotationDegrees(box);
      expect(rot.y).toBeCloseTo(90, 1);

      box.scaling.set(2, 2, 2);
      service.bakeSelectedTransform();
      expect(box.scaling.x).toBeCloseTo(1, 3);
      expect(box.scaling.y).toBeCloseTo(1, 3);
      expect(box.scaling.z).toBeCloseTo(1, 3);
    });
  });

  describe('7. Facet & Vertex Editing Operations', () => {
    function createFaceTestMesh(fourthVertex: [number, number, number] = [0, 0, 1]): Mesh {
      const mesh = new Mesh('CreateFaceTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [
        0, 0, 0,
        1, 0, 0,
        0, 1, 0,
        ...fourthVertex,
      ]);
      mesh.setIndices([0, 1, 2]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 3, mesh);
      return mesh;
    }

    function clickVertexHandle(vertexIndex: number, shiftKey: boolean): void {
      const handle = service.vertexHandles.find(
        (candidate) => (candidate as any).metadata?.vertexIndex === vertexIndex
      );
      expect(handle).toBeDefined();
      service.handleFacetPointer({
        pickInfo: { hit: true, pickedMesh: handle },
        event: { shiftKey },
      } as any);
    }

    it('scales vertex handles relative to mesh bounds and refreshes them when the multiplier changes', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      service.setFacetEditMode('vertex');

      const initialSelectedIndex = (service.vertexHandles[0] as any).metadata.vertexIndex as number;
      service.selectVertex(initialSelectedIndex);
      const initialSelectedHandle = service.activeVertexHandle!;
      const getDiameter = (handle: Mesh) => {
        handle.computeWorldMatrix(true);
        return handle.getBoundingInfo().boundingBox.extendSize.x * 2;
      };

      expect(getDiameter(initialSelectedHandle)).toBeCloseTo(0.06 * 1.35, 3);

      service.setVertexHandleSizeMultiplier(0.01);

      expect(initialSelectedHandle.isDisposed()).toBe(true);
      expect(service.vertexHandleSizeMultiplier).toBe(0.05);
      expect(getDiameter(service.activeVertexHandle!)).toBeCloseTo(0.06 * 0.05 * 1.35, 3);
      expect(getDiameter(service.vertexHandles.find((handle) => handle !== service.activeVertexHandle)!)).toBeCloseTo(
        0.06 * 0.05,
        3
      );
    });

    it('shows Create Face vertices with distinct colors in selection order', () => {
      const mesh = createFaceTestMesh();
      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');
      service.beginCreateFaceSelection();

      const getVertexColor = (vertexIndex: number) => {
        const handle = service.vertexHandles.find(
          (candidate) => (candidate as any).metadata?.vertexIndex === vertexIndex
        );
        return (handle?.material as any).emissiveColor.toHexString().toLowerCase();
      };

      clickVertexHandle(0, false);
      clickVertexHandle(1, true);
      clickVertexHandle(3, true);

      expect([getVertexColor(0), getVertexColor(1), getVertexColor(3)]).toEqual([
        '#ff4d4d',
        '#ffd24d',
        '#53d769',
      ]);

      service.refreshVertexHandles();

      expect([getVertexColor(0), getVertexColor(1), getVertexColor(3)]).toEqual([
        '#ff4d4d',
        '#ffd24d',
        '#53d769',
      ]);
    });

    it('creates a consistently wound face from Shift-selected vertices and supports undo/redo', () => {
      const mesh = createFaceTestMesh();
      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');

      clickVertexHandle(0, false);
      clickVertexHandle(1, true);
      clickVertexHandle(3, true);

      expect(service.selectedFaceVertexIndices).toEqual([0, 1, 3]);
      expect(service.createFaceFromSelectedVertices()).toBe(true);
      expect(Array.from(mesh.getIndices()!)).toEqual([0, 1, 2, 0, 3, 1]);
      expect(mesh.getVerticesData(VertexBuffer.NormalKind)).toHaveLength(12);
      expect(mesh.subMeshes[0].indexCount).toBe(6);
      expect(service.selectedFaceId).toBe(1);

      service.undo();
      expect(Array.from(mesh.getIndices()!)).toEqual([0, 1, 2]);
      expect(mesh.subMeshes[0].indexCount).toBe(3);

      service.redo();
      expect(Array.from(mesh.getIndices()!)).toEqual([0, 1, 2, 0, 3, 1]);
      expect(mesh.subMeshes[0].indexCount).toBe(6);
    });

    it('keeps the active vertex handle on the selected vertex, not on other Create Face picks', () => {
      const mesh = createFaceTestMesh();
      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');

      // Select the later handle first so the last selected handle in iteration order
      // is not the one holding the selected vertex.
      clickVertexHandle(1, false);
      clickVertexHandle(0, true);

      expect(service.selectedVertexIndex).toBe(0);
      expect((service.activeVertexHandle as any)?.metadata?.vertexIndices).toContain(0);
      expect((service.activeVertexHandle as any)?.metadata?.vertexIndices).not.toContain(1);
    });

    it('clears the Create Face vertex selection when another mesh is selected', () => {
      const mesh = createFaceTestMesh();
      const other = createFaceTestMesh();
      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');

      clickVertexHandle(0, false);
      clickVertexHandle(1, true);
      expect(service.selectedFaceVertexIndices).toEqual([0, 1]);

      service.selectMesh(other);
      expect(service.selectedFaceVertexIndices).toEqual([]);
    });

    it('falls back to the mesh underneath when a face pick hits the ground grid first', () => {
      const mesh = createFaceTestMesh();
      service.selectMesh(mesh);
      service.setFacetEditMode('face');

      const pickSpy = vi.spyOn(service.scene, 'pick').mockReturnValue({
        hit: true,
        pickedMesh: mesh,
        faceId: 0,
        pickedPoint: new Vector3(0.2, 0.2, 0),
      } as any);
      service.handleFacetPointer({
        pickInfo: { hit: true, pickedMesh: service.gridMesh, faceId: 0 },
        event: { shiftKey: false },
      } as any);
      const fallbackPickCount = pickSpy.mock.calls.length;
      pickSpy.mockRestore();

      expect(fallbackPickCount).toBeGreaterThan(0);
      expect(service.selectedFaceId).toBe(0);
    });

    it('shows edge-adjacent vertices while Create Face selection is active', () => {
      const mesh = new Mesh('CreateFaceAdjacentVerticesTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [
        0, 0, 0,
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
      ]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);

      service.selectFace(mesh, 0);
      service.setFacetEditMode('vertex');
      const visibleVertexIndices = () =>
        service.vertexHandles.map((handle) => (handle as any).metadata?.vertexIndex as number);

      expect(visibleVertexIndices()).toEqual([0, 1, 2]);
      expect(service.beginCreateFaceSelection()).toBe(true);
      expect(service.createFaceSelectionActive).toBe(true);
      expect(visibleVertexIndices()).toEqual([0, 1, 2, 3]);

      service.selectVertex(0);
      expect(visibleVertexIndices()).toContain(3);

      service.setFacetEditMode('face');
      expect(service.createFaceSelectionActive).toBe(false);
    });

    it('shows vertices on the face under the pointer in Vertex Mode', () => {
      const mesh = new Mesh('HoveredFaceVerticesTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [
        0, 0, 0,
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
      ]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);

      service.toggleFacetEditor(true);
      service.selectFace(mesh, 0);
      service.setFacetEditMode('vertex');
      const visibleVertexIndices = () =>
        service.vertexHandles.map((handle) => (handle as any).metadata?.vertexIndex as number);

      expect(visibleVertexIndices()).toEqual([0, 1, 2]);
      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: true, pickedMesh: mesh, faceId: 1 },
      } as any);

      expect(visibleVertexIndices()).toEqual([0, 1, 2, 3]);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: false, pickedMesh: null },
      } as any);

      expect(visibleVertexIndices()).toEqual([0, 1, 2]);
    });

    it('highlights the face under the pointer in Face Mode without changing selection', () => {
      const mesh = new Mesh('HoveredFaceHighlightTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [
        0, 0, 0,
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
      ]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);

      service.toggleFacetEditor(true);
      service.selectFace(mesh, 0);
      const selectedHighlight = service.facetHighlightMesh;
      vi.spyOn(service.scene, 'pick').mockReturnValue(null);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: true, pickedMesh: mesh, faceId: 1 },
      } as any);

      const hoveredHighlight = service.scene.getMeshByName('editor_facet_hover');
      expect(hoveredHighlight).toBeDefined();
      expect(hoveredHighlight).not.toBeNull();
      expect(hoveredHighlight).not.toBe(selectedHighlight);
      expect(service.selectedFaceId).toBe(0);
      expect(service.facetHighlightMesh).toBe(selectedHighlight);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: false, pickedMesh: null },
      } as any);

      expect(service.scene.getMeshByName('editor_facet_hover')).toBeNull();
      expect(service.selectedFaceId).toBe(0);
      expect(service.facetHighlightMesh).toBe(selectedHighlight);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: true, pickedMesh: mesh, faceId: 1 },
      } as any);
      service.handleFacetPointer({
        pickInfo: { hit: true, pickedMesh: mesh, faceId: 1 },
        event: { shiftKey: false },
      } as any);

      expect(service.selectedFaceId).toBe(1);
      expect(service.scene.getMeshByName('editor_facet_hover')).toBeNull();
      expect(service.facetHighlightMesh).not.toBe(selectedHighlight);
    });

    it('picks the selected mesh when a pointer move has no pick result', () => {
      const mesh = new Mesh('HoverFallbackVerticesTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);

      service.toggleFacetEditor(true);
      service.selectFace(mesh, 0);
      service.setFacetEditMode('vertex');
      const visibleVertexIndices = () =>
        service.vertexHandles.map((handle) => (handle as any).metadata?.vertexIndex as number);
      const scenePick = vi.spyOn(service.scene, 'pick').mockReturnValue({
        hit: true,
        pickedMesh: mesh,
        faceId: 1,
      } as any);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
      } as any);

      expect(scenePick).toHaveBeenCalled();
      expect(visibleVertexIndices()).toEqual([0, 1, 2, 3]);
    });

    it('re-picks the selected mesh when pointer movement reports another mesh', () => {
      const mesh = new Mesh('HoverOtherMeshFallbackTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);
      const otherMesh = new Mesh('HoverOtherMeshFallbackOccluder', service.scene);

      service.toggleFacetEditor(true);
      service.selectFace(mesh, 0);
      service.setFacetEditMode('vertex');
      const visibleVertexIndices = () =>
        service.vertexHandles.map((handle) => (handle as any).metadata?.vertexIndex as number);
      const scenePick = vi.spyOn(service.scene, 'pick').mockReturnValue({
        hit: true,
        pickedMesh: mesh,
        faceId: 1,
      } as any);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERMOVE,
        event: { pointerType: 'mouse' },
        pickInfo: { hit: true, pickedMesh: otherMesh, faceId: 0 },
      } as any);

      expect(scenePick).toHaveBeenCalled();
      expect(visibleVertexIndices()).toEqual([0, 1, 2, 3]);
    });

    it('re-picks a face when the pointer-up pick result misses', () => {
      const mesh = new Mesh('FacePickFallbackTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.subMeshes = [];
      new SubMesh(0, 0, 4, 0, 6, mesh);
      service.toggleFacetEditor(true);
      service.selectFace(mesh, 0);
      const scenePick = vi.spyOn(service.scene, 'pick').mockReturnValue({
        hit: true,
        pickedMesh: mesh,
        faceId: 1,
      } as any);

      service.scene.onPointerObservable.notifyObservers({
        type: PointerEventTypes.POINTERUP,
        pickInfo: { hit: false, pickedMesh: null },
        event: { button: 0, pointerType: 'mouse', shiftKey: false },
      } as any);

      expect(scenePick).toHaveBeenCalled();
      expect(service.selectedFaceId).toBe(1);
    });

    it('assigns a new face to the selected material group on multi-material meshes', () => {
      const mesh = new Mesh('CreateFaceMultiMaterialTestMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [
        0, 0, 0,
        1, 0, 0,
        0, 1, 0,
        0, 0, 1,
        1, 0, 1,
      ]);
      mesh.setIndices([0, 1, 2, 0, 3, 4]);
      mesh.subMeshes = [];
      const multiMaterial = new MultiMaterial('CreateFaceTestMultiMaterial', service.scene);
      multiMaterial.subMaterials = [
        new PBRMaterial('CreateFaceTestMaterial0', service.scene),
        new PBRMaterial('CreateFaceTestMaterial1', service.scene),
      ];
      mesh.material = multiMaterial;
      new SubMesh(0, 0, 5, 0, 3, mesh);
      new SubMesh(1, 0, 5, 3, 3, mesh);

      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');
      service.selectFace(mesh, 1);
      expect(service.selectedFaceId).toBe(1);
      expect(mesh.subMeshes.map((subMesh) => [subMesh.materialIndex, subMesh.indexStart, subMesh.indexCount])).toEqual([
        [0, 0, 3],
        [1, 3, 3],
      ]);
      service.selectVertex(0);
      service.selectVertex(3, true);
      service.selectVertex(1, true);

      expect(service.createFaceFromSelectedVertices()).toBe(true);
      expect(mesh.subMeshes.map((subMesh) => [subMesh.materialIndex, subMesh.indexCount])).toEqual([
        [0, 3],
        [1, 6],
      ]);
      expect(Array.from(mesh.getIndices()!).slice(6)).toEqual([0, 1, 3]);
      expect(mesh.getVerticesData(VertexBuffer.NormalKind)).toHaveLength(15);
    });

    it('rejects duplicate and degenerate faces without changing the mesh or history', () => {
      const mesh = createFaceTestMesh([2, 0, 0]);
      service.selectMesh(mesh);
      service.setFacetEditMode('vertex');
      const initialIndices = Array.from(mesh.getIndices()!);
      const initialUndoCount = service.undoStack.length;

      service.selectVertex(0);
      service.selectVertex(1, true);
      service.selectVertex(2, true);
      expect(service.createFaceFromSelectedVertices()).toBe(false);

      service.selectVertex(0);
      service.selectVertex(1, true);
      service.selectVertex(3, true);
      expect(service.createFaceFromSelectedVertices()).toBe(false);
      expect(Array.from(mesh.getIndices()!)).toEqual(initialIndices);
      expect(service.undoStack).toHaveLength(initialUndoCount);
    });

    it('toggles facet editor and extrudes, flips, or deletes a selected facet', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);

      const initialVerts = box.getTotalVertices();
      const initialIndices = box.getTotalIndices();

      const active = service.toggleFacetEditor(true);
      expect(active).toBe(true);

      // Select face 0 and extrude
      service.selectedFaceId = 0;
      service.extrudeSelectedFacet(0.5);
      expect(box.getTotalVertices()).toBeGreaterThan(initialVerts);
      expect(box.getTotalIndices()).toBeGreaterThan(initialIndices);

      // Flip normal on face 0
      service.selectedFaceId = 0;
      service.flipSelectedFacetNormal();

      // Inset face
      const vBeforeInset = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.insetSelectedFacet(0.2);
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeInset);

      // Subdivide face
      const vBeforeSubdiv = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.subdivideSelectedFacet();
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeSubdiv);

      // Solidify face
      const vBeforeSolidify = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.solidifyMeshOrFacet(0.2, true);
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeSolidify);

      // Bevel face
      service.selectedFaceId = 0;
      service.bevelSelectedFacet(0.1);

      // Arc face
      const vBeforeArc = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.arcSelectedFacet(3, 0.5);
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeArc);

      // Knife split face
      const vBeforeKnife = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.knifeSplitFacet();
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeKnife);

      // Relax face
      service.selectedFaceId = 0;
      service.relaxSelectedFacet();

      // Array duplicate face
      const vBeforeArray = box.getTotalVertices();
      service.selectedFaceId = 0;
      service.arraySelectedFacetOrMesh(2, 0.5, 0, 0);
      expect(box.getTotalVertices()).toBeGreaterThan(vBeforeArray);

      // Delete face 0
      const indicesBeforeDelete = box.getTotalIndices();
      service.selectedFaceId = 0;
      service.deleteSelectedFacet();
      expect(box.getTotalIndices()).toBeLessThan(indicesBeforeDelete);

      service.toggleFacetEditor(false);
      expect(service.facetEditorActive).toBe(false);
    });

    it('keeps packed and custom vertex attributes aligned across surface topology tools', () => {
      const topologyEdits: Array<{ name: string; run: (mesh: Mesh) => void }> = [
        { name: 'extrude', run: () => service.extrudeSelectedFacet(0.2) },
        { name: 'inset', run: () => service.insetSelectedFacet(0.2) },
        { name: 'subdivide face', run: () => service.subdivideSelectedFacet() },
        { name: 'subdivide mesh', run: (mesh) => service.subdivideMesh(mesh) },
        { name: 'solidify face', run: (mesh) => service.solidifyMeshOrFacet(0.2, true, mesh) },
        { name: 'solidify mesh', run: (mesh) => service.solidifyMeshOrFacet(0.2, false, mesh) },
        { name: 'bevel', run: () => service.bevelSelectedFacet(0.1) },
        { name: 'arc', run: () => service.arcSelectedFacet(2, 0.2) },
        { name: 'knife split', run: () => service.knifeSplitFacet() },
        { name: 'cut through', run: () => service.cutThroughSelectedFacet(0.2) },
        { name: 'array face', run: () => service.arraySelectedFacetOrMesh(1, 1, 0, 0) },
      ];

      for (const edit of topologyEdits) {
        const mesh = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
        const vertexCount = mesh.getTotalVertices();
        const skinIndices = new Uint8Array(vertexCount * 4);
        const skinWeights = new Uint8Array(vertexCount * 4);
        for (let vertex = 0; vertex < vertexCount; vertex++) {
          skinIndices[vertex * 4] = vertex % 4;
          skinWeights[vertex * 4] = 255;
        }
        mesh.setVerticesBuffer(
          new VertexBuffer(
            engine,
            skinIndices,
            VertexBuffer.MatricesIndicesKind,
            false,
            false,
            4,
            false,
            0,
            4,
            VertexBuffer.UNSIGNED_BYTE
          )
        );
        mesh.setVerticesBuffer(
          new VertexBuffer(
            engine,
            skinWeights,
            VertexBuffer.MatricesWeightsKind,
            false,
            false,
            4,
            false,
            0,
            4,
            VertexBuffer.UNSIGNED_BYTE,
            true
          )
        );
        mesh.setVerticesBuffer(
          new VertexBuffer(
            engine,
            Float32Array.from({ length: vertexCount * 2 }, (_, index) => index),
            'customData',
            false,
            false,
            2
          )
        );
        service.selectMesh(mesh);
        service.selectedFaceId = 0;

        expect(() => edit.run(mesh), edit.name).not.toThrow();
        expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind), edit.name).toHaveLength(
          mesh.getTotalVertices() * 4
        );
        expect(mesh.getVerticesData(VertexBuffer.MatricesWeightsKind), edit.name).toHaveLength(
          mesh.getTotalVertices() * 4
        );
        expect(mesh.getVerticesData('customData'), edit.name).toHaveLength(mesh.getTotalVertices() * 2);
        expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type, edit.name).toBe(
          VertexBuffer.UNSIGNED_BYTE
        );
        expect(mesh.getVertexBuffer(VertexBuffer.MatricesWeightsKind)?.type, edit.name).toBe(
          VertexBuffer.UNSIGNED_BYTE
        );
      }
    });

    it('keeps packed and custom vertex attributes aligned when UV unwrapping splits a seam', () => {
      const mesh = new Mesh('UvSeamAttributeMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
      mesh.setVerticesData(VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
      mesh.setVerticesData(VertexBuffer.UVKind, [0, 0, 1, 0, 1, 1, 0, 1]);
      mesh.setIndices([0, 1, 2, 0, 2, 3]);
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(16),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          Float32Array.from([10, 11, 20, 21, 30, 31, 40, 41]),
          'customData',
          false,
          false,
          2
        )
      );
      mesh.metadata = { uvSeams: ['0_2'] };

      service.uvUnwrapController.unwrapMesh(mesh, { method: 'smart_seams', textureResolution: 128 });

      expect(mesh.getTotalVertices()).toBeGreaterThan(4);
      expect(() => mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).not.toThrow();
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        mesh.getTotalVertices() * 4
      );
      expect(() => mesh.getVerticesData('customData')).not.toThrow();
      const unwrappedCustomData = Array.from(mesh.getVerticesData('customData') || []);
      expect(unwrappedCustomData).toHaveLength(mesh.getTotalVertices() * 2);

      service.undo();
      expect(mesh.getTotalVertices()).toBe(4);
      expect(Array.from(mesh.getVerticesData('customData') || [])).toEqual([
        10, 11, 20, 21, 30, 31, 40, 41,
      ]);

      service.redo();
      expect(mesh.getTotalVertices()).toBeGreaterThan(4);
      expect(Array.from(mesh.getVerticesData('customData') || [])).toEqual(unwrappedCustomData);
    });

    it('keeps packed and custom vertex attributes aligned for modifier bevel undo and redo', () => {
      const mesh = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      const originalVertexCount = mesh.getTotalVertices();
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(originalVertexCount * 4),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          Float32Array.from({ length: originalVertexCount * 2 }, (_, index) => index),
          'customData',
          false,
          false,
          2
        )
      );

      service.applyNonDestructiveBevel(mesh, { width: 0.1, segments: 2, angleThresholdDeg: 30 });
      expect(mesh.getTotalVertices()).toBeGreaterThan(originalVertexCount);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        mesh.getTotalVertices() * 4
      );
      expect(mesh.getVerticesData('customData')).toHaveLength(mesh.getTotalVertices() * 2);
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(
        VertexBuffer.UNSIGNED_BYTE
      );

      service.undo();
      expect(mesh.getTotalVertices()).toBe(originalVertexCount);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        originalVertexCount * 4
      );
      service.redo();
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        mesh.getTotalVertices() * 4
      );
    });

    it('keeps auxiliary vertex streams aligned through MiniCAD recipe rebuild history', () => {
      const mesh = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      const originalVertexCount = mesh.getTotalVertices();
      const customData = Float32Array.from(
        { length: originalVertexCount * 2 },
        (_, index) => index + 1
      );
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(originalVertexCount * 4),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setVerticesBuffer(new VertexBuffer(engine, customData, 'customData', false, false, 2));

      service.miniCadController.setBevelOnMesh(mesh, 2, 2, 30);
      expect(mesh.getTotalVertices()).toBeGreaterThan(originalVertexCount);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        mesh.getTotalVertices() * 4
      );
      expect(mesh.getVerticesData('customData')).toHaveLength(mesh.getTotalVertices() * 2);
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(
        VertexBuffer.UNSIGNED_BYTE
      );

      service.undo();
      expect(mesh.getTotalVertices()).toBe(originalVertexCount);
      expect(Array.from(mesh.getVerticesData('customData') || [])).toEqual(Array.from(customData));
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(
        VertexBuffer.UNSIGNED_BYTE
      );
      service.redo();
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(
        mesh.getTotalVertices() * 4
      );
      expect(mesh.getVerticesData('customData')).toHaveLength(mesh.getTotalVertices() * 2);
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(
        VertexBuffer.UNSIGNED_BYTE
      );
    });

    it('analyzes topology after knife-splitting a mesh with byte-packed skin indices', () => {
      const mesh = new Mesh('SkinnedKnifeMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0]);
      mesh.setVerticesData(VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
      mesh.setVerticesData(VertexBuffer.UVKind, [0, 0, 1, 0, 0, 1]);
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(12),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setVerticesData(
        VertexBuffer.MatricesWeightsKind,
        new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
        false,
        4
      );
      mesh.setIndices([0, 1, 2]);
      service.selectMesh(mesh);
      service.selectedFaceId = 0;

      service.knifeSplitFacet();

      expect(mesh.getTotalVertices()).toBe(4);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(16);
      expect(mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)).toHaveLength(16);
      expect(() => service.sculptController.analyzeTopology(mesh)).not.toThrow();
    });

    it('extends byte-packed skin attributes when extruding a facet', () => {
      const mesh = new Mesh('SkinnedExtrudeMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0]);
      mesh.setVerticesData(VertexBuffer.NormalKind, [0, 0, 1, 0, 0, 1, 0, 0, 1]);
      mesh.setVerticesData(VertexBuffer.UVKind, [0, 0, 1, 0, 0, 1]);
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(12),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setVerticesData(
        VertexBuffer.MatricesWeightsKind,
        new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
        false,
        4
      );
      mesh.setIndices([0, 1, 2]);
      service.selectMesh(mesh);
      service.selectedFaceId = 0;

      expect(() => service.extrudeSelectedFacet(0.5)).not.toThrow();

      expect(mesh.getTotalVertices()).toBe(6);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(24);
      expect(mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)).toHaveLength(24);
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(VertexBuffer.UNSIGNED_BYTE);
    });

    it('extends byte-packed skin attributes when extruding a quad', () => {
      const mesh = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'SkinnedQuadExtrudeMesh' }));
      const originalVertexCount = mesh.getTotalVertices();
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(originalVertexCount * 4),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      const weights = new Float32Array(originalVertexCount * 4);
      for (let vertexIndex = 0; vertexIndex < originalVertexCount; vertexIndex++) {
        weights[vertexIndex * 4] = 1;
      }
      mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, weights, false, 4);
      service.selectMesh(mesh);
      service.selectedFaceId = 0;

      expect(() => service.extrudeSelectedFacet(0.5)).not.toThrow();

      expect(mesh.getTotalVertices()).toBe(originalVertexCount + 4);
      expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength((originalVertexCount + 4) * 4);
      expect(mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)).toHaveLength((originalVertexCount + 4) * 4);
      expect(mesh.getVertexBuffer(VertexBuffer.MatricesIndicesKind)?.type).toBe(VertexBuffer.UNSIGNED_BYTE);
    });

    it('analyzes topology without reading a stale auxiliary vertex stream', () => {
      const mesh = new Mesh('StaleSkinStreamMesh', service.scene);
      mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]);
      mesh.setVerticesData(VertexBuffer.UVKind, [0, 0, 1, 0, 1, 1, 0, 1]);
      mesh.setVerticesBuffer(
        new VertexBuffer(
          engine,
          new Uint8Array(12),
          VertexBuffer.MatricesIndicesKind,
          false,
          false,
          4,
          false,
          0,
          4,
          VertexBuffer.UNSIGNED_BYTE
        )
      );
      mesh.setIndices([0, 1, 2, 0, 2, 3]);

      const analysis = service.sculptController.analyzeTopology(mesh);

      expect(analysis.vertexCount).toBe(4);
      expect(analysis.hasUVs).toBe(true);
    });

    it('detects quad faces on cubes and supports quad inset and vertex translation with undo', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', width: 2, height: 2, depth: 2 }));
      service.selectMesh(box);
      service.toggleFacetEditor(true);

      // Verify quad detection on face 0
      const quad = service.getQuadFaceInfo(box, 0);
      expect(quad).not.toBeNull();
      expect(quad!.quadPositions.length).toBe(4);
      expect(quad!.faceIds.length).toBe(2);

      // Inset the quad face of the cube
      const initialVertices = box.getTotalVertices();
      const initialIndices = box.getTotalIndices();
      service.selectedFaceId = 0;
      service.insetSelectedFacet(0.25);

      // Insetting a quad adds 4 inner vertices and 8 quad skirt triangles (24 indices)
      expect(box.getTotalVertices()).toBe(initialVertices + 4);
      expect(box.getTotalIndices()).toBe(initialIndices + 24);

      // Verify all newly generated face triangles maintain correct outward normal winding
      const positions = box.getVerticesData(VertexBuffer.PositionKind)!;
      const indices = box.getIndices()!;
      // Check the triangles of the inner quad and skirt quads on the +Z face
      for (let t = 0; t < 10; t++) {
        const triFaceId = t === 0 ? 0 : (t === 1 ? quad!.faceIds[1] : Math.floor((initialIndices + (t - 2) * 3) / 3));
        const i0 = indices[triFaceId * 3];
        const i1 = indices[triFaceId * 3 + 1];
        const i2 = indices[triFaceId * 3 + 2];
        const p0 = new Vector3(positions[i0 * 3], positions[i0 * 3 + 1], positions[i0 * 3 + 2]);
        const p1 = new Vector3(positions[i1 * 3], positions[i1 * 3 + 1], positions[i1 * 3 + 2]);
        const p2 = new Vector3(positions[i2 * 3], positions[i2 * 3 + 1], positions[i2 * 3 + 2]);
        const normal = Vector3.Cross(p2.subtract(p0), p1.subtract(p0)).normalize();
        // Since all triangles are on the +Z face (z ~ 0.5), normal.z must be positive (~ 1.0)
        expect(normal.z).toBeGreaterThan(0.9);
      }

      // Switch to Vertex Mode
      service.setFacetEditMode('vertex');
      expect(service.facetEditMode).toBe('vertex');

      // Select vertex and move it
      service.selectVertex(0);
      expect(service.selectedVertexIndex).toBe(0);
      expect(service.selectedVertexIndices.length).toBeGreaterThan(0);

      const oldPos = service.getSelectedVertexPosition()!;
      expect(oldPos).toBeDefined();

      service.setVertexPosition(5.0, 5.0, 5.0);
      const newPos = service.getSelectedVertexPosition()!;
      expect(newPos.x).toBeCloseTo(5.0);
      expect(newPos.y).toBeCloseTo(5.0);
      expect(newPos.z).toBeCloseTo(5.0);

      // Undo vertex position change
      expect(service.canUndo()).toBe(true);
      service.undo();
      const restoredPos = service.getSelectedVertexPosition()!;
      expect(restoredPos.x).toBeCloseTo(oldPos.x);

      // Redo vertex position change
      service.redo();
      const redonePos = service.getSelectedVertexPosition()!;
      expect(redonePos.x).toBeCloseTo(5.0);

      service.toggleFacetEditor(false);
      expect(service.facetEditorActive).toBe(false);
    });

    it('subdivides entire mesh and applies Sub-D smoothing and mesh solidification', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      const initialIndices = box.getTotalIndices();

      service.subdivideMesh(box);
      expect(box.getTotalIndices()).toBe(initialIndices * 4);

      service.subDSmoothMeshOrFacet(1);
      expect(box.getTotalIndices()).toBeGreaterThan(initialIndices * 4);

      const beforeSolidify = box.getTotalVertices();
      service.solidifyMeshOrFacet(0.1, false);
      expect(box.getTotalVertices()).toBeGreaterThan(beforeSolidify);
    });

    it('toggles mesh wireframe and manages material isolation', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);

      expect(service.isMeshWireframe(box)).toBe(false);
      service.setMeshWireframe(box, true);
      expect(service.isMeshWireframe(box)).toBe(true);

      service.toggleMeshWireframe(box);
      expect(service.isMeshWireframe(box)).toBe(false);

      const toggled = service.toggleSelectedWireframe();
      expect(toggled).toBe(true);
      expect(service.isMeshWireframe(box)).toBe(true);
    });
  });

  describe('8. Materials & UV Mapping', () => {
    it('creates a new material for selected mesh and applies UV projections', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);

      const newMat = service.createNewMaterialForSelected('CustomPBR');
      expect(newMat).not.toBeNull();
      expect(service.getSelectedMaterial()).toBe(newMat);

      service.applyTriplanarUVs(2.0, 3.0);
      service.applyPlanarUVs('top', 1.5, 2.5);
      service.applyPlanarUVs('front', 1.5, 2.5);
      service.applyPlanarUVs('side', 1.5, 2.5);
      service.applyCylindricalUVs(2.0, 4.0);
      service.scaleMeshUVs(2.0, 3.0, 0.1, 0.2);

      const uvs = box.getVerticesData('uv');
      expect(uvs).toBeDefined();
      expect(uvs!.length).toBeGreaterThan(0);
    });

    it('supports materials with transparent textures and configurable alpha settings', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      service.createNewMaterialForSelected('TranslucentMat');

      service.setTextureAlpha(true);
      service.setMaterialTransparencyMode(3);
      service.setMaterialTwoSided(true);
      service.setMaterialAlphaCutOff(0.4);

      const info = service.getMaterialTransparencyInfo();
      expect(info.twoSided).toBe(true);
      expect(info.mode).toBe(3);
      expect(info.alphaCutOff).toBe(0.4);
    });

    it('defaults texture alpha to false when assigning a texture, letting the user decide', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      service.createNewMaterialForSelected('TexAlphaMat');

      const dummyPngUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=';
      const applied = service.applyTextureToSelectedMaterial(dummyPngUrl, 'diffuse.png');
      expect(applied).toBe(true);

      const tex = service.getActiveMaterialTexture();
      expect(tex).toBeDefined();
      expect(tex?.hasAlpha).toBe(false);

      const info = service.getMaterialTransparencyInfo();
      expect(info.hasAlpha).toBe(false);
      expect(info.mode).toBe(0); // Opaque

      // User decides to enable texture alpha
      service.setTextureAlpha(true);
      expect(service.getActiveMaterialTexture()?.hasAlpha).toBe(true);
      expect(service.getMaterialTransparencyInfo().hasAlpha).toBe(true);

      // User decides to disable texture alpha
      service.setTextureAlpha(false);
      expect(service.getActiveMaterialTexture()?.hasAlpha).toBe(false);
      expect(service.getMaterialTransparencyInfo().hasAlpha).toBe(false);
      expect(service.getMaterialTransparencyInfo().mode).toBe(0);
    });

    it('supports bump and normal mapping with intensity level and axis inversion', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      const mat = service.createNewMaterialForSelected('BumpMat');
      expect(mat).toBeDefined();

      const dummyNormalDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=';
      const applied = service.applyBumpTextureToSelectedMaterial(dummyNormalDataUrl, 'stone_normal.png');
      expect(applied).toBe(true);

      let bumpInfo = service.getMaterialBumpInfo();
      expect(bumpInfo.hasBump).toBe(true);
      expect(bumpInfo.name).toBe('stone_normal.png');
      expect(bumpInfo.level).toBe(1.0);
      expect(bumpInfo.invertX).toBe(false);
      expect(bumpInfo.invertY).toBe(false);

      service.setBumpLevel(2.5);
      service.setInvertNormalMapX(true);
      service.setInvertNormalMapY(true);
      service.setUseParallax(true);
      service.setUseParallaxOcclusion(true);
      service.setParallaxScaleBias(0.08);

      bumpInfo = service.getMaterialBumpInfo();
      expect(bumpInfo.level).toBe(2.5);
      expect(bumpInfo.invertX).toBe(true);
      expect(bumpInfo.invertY).toBe(true);
      expect(bumpInfo.useParallax).toBe(true);
      expect(bumpInfo.useParallaxOcclusion).toBe(true);
      expect(bumpInfo.parallaxScaleBias).toBe(0.08);

      const normalApplied = service.applyNormalMapToSelectedMaterial(dummyNormalDataUrl, 'wall_norm.png');
      expect(normalApplied).toBe(true);
      expect(service.getMaterialBumpInfo().name).toBe('wall_norm.png');

      const removed = service.removeBumpTextureFromSelectedMaterial();
      expect(removed).toBe(true);
      expect(service.getMaterialBumpInfo().hasBump).toBe(false);
    });

    it('automatically recognizes dropped normal/bump map textures and assigns them to bumpTexture', async () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      service.createNewMaterialForSelected('WallMat');

      const normalFile = new File(['fake normal bytes'], 'WallMat_normal.png', { type: 'image/png' });
      await service.applyDroppedTextures([normalFile]);

      const bumpInfo = service.getMaterialBumpInfo();
      expect(bumpInfo.hasBump).toBe(true);
      expect(bumpInfo.name).toBe('WallMat_normal.png');
    });
  });

  describe('9. Camera Focus & Reset', () => {
    it('focuses on selected mesh, focuses on all, and resets camera', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      box.position.set(10, 5, 10);
      service.selectMesh(box);

      service.focusOnSelected();
      expect(service.camera.position.z).toBeGreaterThan(box.position.z);
      service.focusOnAll();
      service.resetCamera();
      expect(service.camera.position).toEqual(new Vector3(0, 2.5, 6));
    });
  });

  describe('10. Babylon Scene & Project State Serialization', () => {
    it('excludes editor cameras and lights from model exports', () => {
      const importedCamera = new UniversalCamera('editorCamera_1', Vector3.Zero(), service.scene);
      const importedAmbientLight = new HemisphericLight('ambientLight_1', Vector3.Up(), service.scene);
      const importedSunLight = new DirectionalLight('sunLight_1', Vector3.Down(), service.scene);

      expect(service.shouldExportNode(service.camera)).toBe(false);
      expect(service.shouldExportNode(service.ambientLight)).toBe(false);
      expect(service.shouldExportNode(service.sunLight)).toBe(false);
      expect(service.shouldExportNode(importedCamera)).toBe(false);
      expect(service.shouldExportNode(importedAmbientLight)).toBe(false);
      expect(service.shouldExportNode(importedSunLight)).toBe(false);
    });

    it('clears imported rig transform nodes and skeletons when loading another model', async () => {
      const importedMesh = new Mesh('LoadedMesh', service.scene);
      const spine = new TransformNode('Spine', service.scene);
      const skeleton = new Skeleton('LoadedRig', 'loaded-rig', service.scene);
      const generatedSpine = new TransformNode('SpineGeneratedAfterLoad', service.scene);
      const generatedSkeleton = new Skeleton('GeneratedRig', 'generated-rig', service.scene);
      generatedSpine.metadata = { isBoneNode: true, skeletonId: generatedSkeleton.id };
      importedMesh.skeleton = generatedSkeleton;
      const importedCamera = new UniversalCamera('editorCamera_1', Vector3.Zero(), service.scene);
      const importedAmbientLight = new HemisphericLight('ambientLight_1', Vector3.Up(), service.scene);
      const importedSunLight = new DirectionalLight('sunLight_1', Vector3.Down(), service.scene);

      vi.spyOn(SceneLoader, 'ImportMeshAsync').mockResolvedValue({
        meshes: [importedMesh],
        transformNodes: [spine],
        skeletons: [skeleton],
        cameras: [importedCamera],
        lights: [importedAmbientLight, importedSunLight],
        particleSystems: [],
      } as any);

      await service.loadFile(new File(['model'], 'model.glb'));
      service.clearModel();

      expect(spine.isDisposed()).toBe(true);
      expect(generatedSpine.isDisposed()).toBe(true);
      expect(service.scene.skeletons).not.toContain(skeleton);
      expect(service.scene.skeletons).not.toContain(generatedSkeleton);
      expect(importedCamera.isDisposed()).toBe(true);
      expect(importedAmbientLight.isDisposed()).toBe(true);
      expect(importedSunLight.isDisposed()).toBe(true);
    });

    it('exports clean .babylon project JSON excluding helper meshes and preserving tool metadata', async () => {
      // 1. Create a user mesh
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'UserBox' }));
      expect(box).toBeDefined();

      // 2. Add some voxels into VoxelPainter without baking
      service.voxelPainter.setVoxelSize(1.5);
      service.voxelPainter.setPaletteItem('stone');
      service.voxelPainter.blocks.set('0,0,0', { x: 0, y: 0, z: 0, paletteId: 'stone' });
      service.voxelPainter.blocks.set('0,1,0', { x: 0, y: 1, z: 0, paletteId: 'stone' });
      service.voxelPainter.blocks.set('1,0,0', { x: 1, y: 0, z: 0, paletteId: 'wood' });
      expect(service.voxelPainter.blocks.size).toBe(3);

      let exportedBlob: Blob | null = null;
      let exportedFilename = '';
      let exportedFormat = '';

      service.events.onExportModel = async (blob, filename, format) => {
        exportedBlob = blob;
        exportedFilename = filename;
        exportedFormat = format;
        return true;
      };

      await service.exportCurrentModel({ format: 'babylon', filename: 'my_project' });

      expect(exportedFormat).toBe('babylon');
      expect(exportedFilename).toBe('my_project');
      expect(exportedBlob).not.toBeNull();

      // Read back exported JSON
      const jsonText = await (exportedBlob as unknown as Blob).text();
      const parsed = JSON.parse(jsonText);

      // Verify metadata
      expect(parsed.metadata).toBeDefined();
      expect(parsed.metadata.meshEditor).toBeDefined();
      expect(parsed.metadata.meshEditor.version).toBe(1);
      expect(parsed.metadata.meshEditor.tools.voxelPainter).toBeDefined();
      expect(parsed.metadata.meshEditor.tools.voxelPainter.voxelSize).toBe(1.5);
      expect(parsed.metadata.meshEditor.tools.voxelPainter.paletteId).toBe('stone');
      expect(parsed.metadata.meshEditor.tools.voxelPainter.voxelData.runs.length).toBeGreaterThan(0);

      // Verify helper meshes are excluded
      const exportedMeshNames = (parsed.meshes || []).map((m: any) => m.name);
      expect(exportedMeshNames).not.toContain('editor_ground_grid');
      expect(exportedMeshNames).not.toContain('editor_voxel_highlight');

      // 3. Test clearModel resets voxel state
      service.clearModel();
      expect(service.voxelPainter.blocks.size).toBe(0);

      // 4. Test restoreProjectState restores voxel blocks and configuration
      service.restoreProjectState(parsed.metadata.meshEditor);
      expect(service.voxelPainter.blocks.size).toBe(3);
      expect(service.voxelPainter.voxelSize).toBe(1.5);
      expect(service.voxelPainter.currentPaletteId).toBe('stone');
      expect(service.voxelPainter.blocks.has('0,0,0')).toBe(true);
      expect(service.voxelPainter.blocks.has('0,1,0')).toBe(true);
      expect(service.voxelPainter.blocks.has('1,0,0')).toBe(true);
    });

    it('excludes deleted meshes when exporting GLTF/GLB and restores them on undo', async () => {
      service.clearModel();

      const boxA = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'MeshAlpha' }));
      const boxB = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'MeshBeta' }));

      expect(service.importedMeshes).toContain(boxA);
      expect(service.importedMeshes).toContain(boxB);

      // Delete boxB
      service.selectMesh(boxB);
      service.deleteSelected();

      expect(service.importedMeshes).not.toContain(boxB);
      expect(boxB.isEnabled()).toBe(false);

      let exportedBlob: Blob | null = null;
      let exportedFormat = '';
      service.events.onExportModel = async (blob, filename, format) => {
        exportedBlob = blob;
        exportedFormat = format;
        return true;
      };

      // Export as GLTF to inspect JSON node graph
      await service.exportCurrentModel({ format: 'gltf', filename: 'clean_export' });

      expect(exportedFormat).toBe('gltf');
      expect(exportedBlob).not.toBeNull();

      const jsonText = await (exportedBlob as unknown as Blob).text();
      const parsed = JSON.parse(jsonText);
      const nodeNames = (parsed.nodes || []).map((n: any) => n.name);

      expect(nodeNames).toContain(boxA.name);
      expect(nodeNames).not.toContain(boxB.name);
      expect(nodeNames).not.toContain(service.camera.name);
      expect(nodeNames).not.toContain(service.ambientLight.name);
      expect(nodeNames).not.toContain(service.sunLight.name);

      // Verify shouldExportNode directly
      expect(service.shouldExportNode(boxA)).toBe(true);
      expect(service.shouldExportNode(boxB)).toBe(false);

      // Undo deletion and verify boxB is restored
      service.undo();
      expect(service.importedMeshes).toContain(boxB);
      expect(boxB.isEnabled()).toBe(true);
      expect(service.shouldExportNode(boxB)).toBe(true);

      exportedBlob = null;
      await service.exportCurrentModel({ format: 'gltf', filename: 'restored_export' });
      const jsonRestored = JSON.parse(await (exportedBlob as unknown as Blob).text());
      const restoredNodeNames = (jsonRestored.nodes || []).map((n: any) => n.name);
      expect(restoredNodeNames).toContain(boxA.name);
      expect(restoredNodeNames).toContain(boxB.name);

      // Verify selectedOnly scope
      service.selectNodes([boxA]);
      expect(service.shouldExportNode(boxA, true)).toBe(true);
      expect(service.shouldExportNode(boxB, true)).toBe(false);

      exportedBlob = null;
      await service.exportCurrentModel({ format: 'gltf', filename: 'selected_only', selectedOnly: true });
      const jsonSelected = JSON.parse(await (exportedBlob as unknown as Blob).text());
      const selectedNodeNames = (jsonSelected.nodes || []).map((n: any) => n.name);
      expect(selectedNodeNames).toContain(boxA.name);
      expect(selectedNodeNames).not.toContain(boxB.name);
    });

    it('exports wireframe meshes as triangles and restores their display fill mode', async () => {
      service.clearModel();
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'WireframeExportMesh' }));
      box.material!.fillMode = Material.WireFrameFillMode;

      let exportedBlob: Blob | null = null;
      service.events.onExportModel = async (blob) => {
        exportedBlob = blob;
        return true;
      };
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

      await service.exportCurrentModel({ format: 'gltf', filename: 'wireframe_export' });

      consoleError.mockRestore();
      expect(exportedBlob).not.toBeNull();
      expect(box.material!.fillMode).toBe(Material.WireFrameFillMode);
    });

    it('exports wireframe meshes through exportToGLBBlob and restores their display fill mode', async () => {
      service.clearModel();
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', name: 'WireframeGlbBlobMesh' }));
      box.material!.fillMode = Material.WireFrameFillMode;
      (box as any).overrideRenderingFillMode = Material.WireFrameFillMode;

      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const blob = await service.exportToGLBBlob('wireframe_blob_export');
      consoleError.mockRestore();

      expect(blob).toBeInstanceOf(Blob);
      expect(box.material!.fillMode).toBe(Material.WireFrameFillMode);
      expect((box as any).overrideRenderingFillMode).toBe(Material.WireFrameFillMode);
    });

    it('preserves selected mesh and multi-selection proxy when switching gizmo modes', () => {
      const box1 = service.createPrimitive(defaultPrimitiveConfig({ name: 'GizmoMesh1' }));
      const box2 = service.createPrimitive(defaultPrimitiveConfig({ name: 'GizmoMesh2' }));

      // 1. Single selection
      service.selectNodes([box1]);
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.gizmoManager.gizmos.positionGizmo?.attachedNode).toBe(box1);

      // Switch to Rotate
      service.setGizmoMode('rotate');
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.selectedMesh).toBe(box1);
      expect(service.gizmoManager.rotationGizmoEnabled).toBe(true);
      expect(service.gizmoManager.positionGizmoEnabled).toBe(false);
      expect(service.gizmoManager.gizmos.rotationGizmo?.attachedNode).toBe(box1);

      // Switch to Scale
      service.setGizmoMode('scale');
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.gizmoManager.scaleGizmoEnabled).toBe(true);
      expect(service.gizmoManager.gizmos.scaleGizmo?.attachedNode).toBe(box1);

      // Switch to Bounds
      service.setGizmoMode('bounds');
      expect(service.selectedNodes).toEqual([box1]);
      expect(service.gizmoManager.boundingBoxGizmoEnabled).toBe(true);

      // 2. Multi-selection
      service.selectNodes([box1, box2]);
      expect(service.selectedNodes.length).toBe(2);
      expect(service.selectionProxyActive).toBe(true);
      const proxy = service.selectionProxyNode;
      expect(proxy).not.toBeNull();

      service.setGizmoMode('translate');
      expect(service.selectedNodes.length).toBe(2);
      expect(service.gizmoManager.positionGizmoEnabled).toBe(true);
      expect(service.gizmoManager.gizmos.positionGizmo?.attachedNode).toBe(proxy);

      service.setGizmoMode('rotate');
      expect(service.selectedNodes.length).toBe(2);
      expect(service.gizmoManager.rotationGizmoEnabled).toBe(true);
      expect(service.gizmoManager.gizmos.rotationGizmo?.attachedNode).toBe(proxy);
    });

    it('manages translate and rotate snapping with modifier key and scene tool settings', () => {
      // Default snapping values
      expect(service.sceneParams.translateSnap).toBe(0.1);
      expect(service.sceneParams.rotateSnap).toBe(5);

      service.setGizmoMode('translate');
      expect(service.gizmoManager.gizmos.positionGizmo?.snapDistance).toBe(0);

      // Activate snap modifier (e.g. Command/Meta or Ctrl key held)
      service.setSnapModifierActive(true);
      expect(service.isSnapModifierActive).toBe(true);
      expect(service.gizmoManager.gizmos.positionGizmo?.snapDistance).toBe(0.1);

      // Configure translate snap to 0.2 via scene tool
      service.setTranslateSnap(0.2);
      expect(service.sceneParams.translateSnap).toBe(0.2);
      expect(service.gizmoManager.gizmos.positionGizmo?.snapDistance).toBe(0.2);

      // Switch to rotate gizmo with snap modifier active
      service.setGizmoMode('rotate');
      const expectedDefaultRad = (5 * Math.PI) / 180;
      expect(service.gizmoManager.gizmos.rotationGizmo?.snapDistance).toBeCloseTo(expectedDefaultRad, 5);

      // Configure rotate snap to 15 degrees via scene tool
      service.setRotateSnap(15);
      expect(service.sceneParams.rotateSnap).toBe(15);
      const expected15Rad = (15 * Math.PI) / 180;
      expect(service.gizmoManager.gizmos.rotationGizmo?.snapDistance).toBeCloseTo(expected15Rad, 5);

      // Release snap modifier
      service.setSnapModifierActive(false);
      expect(service.isSnapModifierActive).toBe(false);
      expect(service.gizmoManager.gizmos.rotationGizmo?.snapDistance).toBe(0);
      expect(service.gizmoManager.gizmos.positionGizmo?.snapDistance).toBe(0);
    });
  });

  describe('11. Per-Facet UVs & Per-Facet Materials/Textures', () => {
    function createSharedQuadStripMesh(name: string): Mesh {
      const mesh = new Mesh(name, service.scene);
      const vd = new VertexData();
      // 6 shared vertices forming Quad A [0,1,2,3] and Quad B [2,3,4,5]
      vd.positions = [
        0, 0, 0,   // v0
        1, 0, 0,   // v1
        0, 0, 1,   // v2 (shared boundary)
        1, 0, 1,   // v3 (shared boundary)
        0, 0, 2,   // v4
        1, 0, 2,   // v5
      ];
      vd.uvs = [
        0.1, 0.1,
        0.2, 0.1,
        0.3, 0.3,  // shared v2
        0.4, 0.3,  // shared v3
        0.5, 0.8,
        0.6, 0.8,
      ];
      vd.indices = [
        // Quad A: faces 0, 1
        0, 1, 3,
        0, 3, 2,
        // Quad B: faces 2, 3
        2, 3, 5,
        2, 5, 4,
      ];
      vd.normals = [
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
        0, 1, 0,
      ];
      vd.applyToMesh(mesh, true);
      mesh.refreshBoundingInfo();
      service.importedMeshes.push(mesh);
      return mesh;
    }

    function readFaceUVs(mesh: Mesh, faceId: number): Array<[number, number]> {
      const indices = mesh.getIndices()!;
      const uvs = mesh.getVerticesData(VertexBuffer.UVKind)!;
      const tri: Array<[number, number]> = [];
      for (let k = 0; k < 3; k++) {
        const v = indices[faceId * 3 + k];
        tri.push([uvs[v * 2], uvs[v * 2 + 1]]);
      }
      return tri;
    }

    it('isolates shared vertices before editing facet UVs so neighboring faces stay untouched', () => {
      const strip = createSharedQuadStripMesh('SharedStrip');
      const neighborBeforeF2 = readFaceUVs(strip, 2);
      const neighborBeforeF3 = readFaceUVs(strip, 3);
      const vertCountBefore = strip.getTotalVertices();

      expect(service.selectFace(strip, 0)).toBe(true);
      expect(service.projectSelectedFacetUVs('fit')).toBe(true);

      // Shared boundary vertices v2 & v3 must have been duplicated
      expect(strip.getTotalVertices()).toBeGreaterThan(vertCountBefore);

      const fitInfo = service.getSelectedFacetUVInfo();
      expect(fitInfo).not.toBeNull();
      expect(fitInfo!.isQuad).toBe(true);
      expect(fitInfo!.uMin).toBeCloseTo(0, 4);
      expect(fitInfo!.uMax).toBeCloseTo(1, 4);
      expect(fitInfo!.vMin).toBeCloseTo(0, 4);
      expect(fitInfo!.vMax).toBeCloseTo(1, 4);

      // Neighboring Quad B UVs must remain completely unaffected
      expect(readFaceUVs(strip, 2)).toEqual(neighborBeforeF2);
      expect(readFaceUVs(strip, 3)).toEqual(neighborBeforeF3);

      // Remap region into [0.25..0.75, 0.1..0.9]
      expect(service.setSelectedFacetUVRect(0.25, 0.75, 0.1, 0.9)).toBe(true);
      const rectInfo = service.getSelectedFacetUVInfo()!;
      expect(rectInfo.uMin).toBeCloseTo(0.25, 4);
      expect(rectInfo.uMax).toBeCloseTo(0.75, 4);
      expect(rectInfo.vMin).toBeCloseTo(0.1, 4);
      expect(rectInfo.vMax).toBeCloseTo(0.9, 4);

      // Neighbor still untouched
      expect(readFaceUVs(strip, 2)).toEqual(neighborBeforeF2);

      // Undo -> back to Fit [0..1]
      expect(service.canUndo()).toBe(true);
      service.undo();
      expect(service.getSelectedFacetUVInfo()!.uMin).toBeCloseTo(0, 4);
      expect(service.getSelectedFacetUVInfo()!.uMax).toBeCloseTo(1, 4);

      // Undo again -> back to original shared-vertex count & UVs
      expect(service.canUndo()).toBe(true);
      service.undo();
      expect(strip.getTotalVertices()).toBe(vertCountBefore);
      expect(readFaceUVs(strip, 0)[2][0]).toBeCloseTo(0.4, 4);

      // Redo twice -> restored to [0.25..0.75, 0.1..0.9]
      expect(service.canRedo()).toBe(true);
      service.redo();
      expect(service.canRedo()).toBe(true);
      service.redo();
      const redoInfo = service.getSelectedFacetUVInfo()!;
      expect(redoInfo.uMin).toBeCloseTo(0.25, 4);
      expect(redoInfo.uMax).toBeCloseTo(0.75, 4);
    });

    it('supports planar projection, corner UV editing, and 90°/Flip UV transforms', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box', size: 2 }));
      expect(service.selectFace(box, 0)).toBe(true);

      // World planar projection on a 2x2 quad with 0.5 scale produces 1.0 UV span
      expect(service.projectSelectedFacetUVs('planar', { scaleU: 0.5, scaleV: 0.5 })).toBe(true);
      const planarInfo = service.getSelectedFacetUVInfo()!;
      expect(planarInfo.uMax - planarInfo.uMin).toBeCloseTo(1.0, 4);
      expect(planarInfo.vMax - planarInfo.vMin).toBeCloseTo(1.0, 4);

      // Explicit corner UV edit (Float32 vertex buffers introduce ~1e-7 rounding)
      const customCorners = [
        { u: 0.1, v: 0.2 },
        { u: 0.6, v: 0.2 },
        { u: 0.6, v: 0.5 },
        { u: 0.1, v: 0.5 },
      ];
      expect(service.setSelectedFacetCornerUVs(customCorners)).toBe(true);
      const cornerInfo = service.getSelectedFacetUVInfo()!;
      expect(cornerInfo.corners.length).toBe(4);
      customCorners.forEach((exp, idx) => {
        expect(cornerInfo.corners[idx].u).toBeCloseTo(exp.u, 5);
        expect(cornerInfo.corners[idx].v).toBeCloseTo(exp.v, 5);
      });

      // Rotate 90 degrees swaps spanU (0.5) and spanV (0.3) around UV center
      expect(service.transformSelectedFacetUVs({ rotateDeg: 90 })).toBe(true);
      const rotated = service.getSelectedFacetUVInfo()!;
      expect(rotated.uMax - rotated.uMin).toBeCloseTo(0.3, 4);
      expect(rotated.vMax - rotated.vMin).toBeCloseTo(0.5, 4);

      // Flip U & Flip V preserve bounding box
      expect(service.transformSelectedFacetUVs({ flipU: true, flipV: true })).toBe(true);
      const flipped = service.getSelectedFacetUVInfo()!;
      expect(flipped.uMin).toBeCloseTo(rotated.uMin, 4);
      expect(flipped.vMax).toBeCloseTo(rotated.vMax, 4);
    });

    it('assigns separate materials/textures per facet via MultiMaterial and collapses back to single material', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      const baseMat = service.createNewMaterialForSelected('BaseMat') as PBRMaterial;
      expect(baseMat).not.toBeNull();

      // Assign red material to quad at face 0
      service.selectFace(box, 0);
      const redMat = service.assignNewColorMaterialToSelectedFacet('#ff2244', 'RedPanel');
      expect(redMat).not.toBeNull();
      expect(box.material).toBeInstanceOf(MultiMaterial);
      expect(box.subMeshes.length).toBe(2);
      expect(service.getSelectedFacetMaterialInfo()?.materialName).toBe('RedPanel');
      expect(service.selectedSubMeshId).toBe(service.getSelectedFacetMaterialInfo()?.subMeshIndex);

      // Find a face still using BaseMat and assign a per-facet texture to it
      let baseFaceId = -1;
      for (let f = 0; f < 12; f++) {
        service.selectFace(box, f);
        if (service.getSelectedFacetMaterialInfo()?.material === baseMat) {
          baseFaceId = f;
          break;
        }
      }
      expect(baseFaceId).toBeGreaterThanOrEqual(0);

      const dummyPngUrl =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGP4DwQACfsD/fteaysAAAAASUVORK5CYII=';
      expect(service.assignTextureToSelectedFacet(dummyPngUrl, 'facetBrick.png')).toBe(true);
      expect(box.subMeshes.length).toBe(3);
      expect((box.material as MultiMaterial).subMaterials.length).toBe(3);
      const texMat = service.getSelectedFacetMaterialInfo()?.material as PBRMaterial;
      expect(texMat.albedoTexture?.name).toBe('facetBrick.png');

      // Re-assign BaseMat back to all non-base quads -> MultiMaterial collapses cleanly back to BaseMat
      for (let f = 0; f < 12; f++) {
        service.selectFace(box, f);
        if (service.getSelectedFacetMaterialInfo()?.material !== baseMat) {
          service.assignMaterialToSelectedFacet(baseMat);
        }
      }
      expect(box.material).toBe(baseMat);
      expect(box.subMeshes.length).toBe(1);

      // Undo collapses back to MultiMaterial cleanly without disposed material loss
      expect(service.canUndo()).toBe(true);
      service.undo();
      expect(box.material).toBeInstanceOf(MultiMaterial);
      expect(box.subMeshes.length).toBeGreaterThanOrEqual(2);
    });

    it('supports Single Triangle targeting and preserves MultiMaterial SubMeshes across Extrude and Delete', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      const baseMat = service.createNewMaterialForSelected('BaseMetal') as PBRMaterial;

      // Paint quad at face 0 with Red
      service.selectFace(box, 0);
      service.assignNewColorMaterialToSelectedFacet('#ef4444', 'RedCap');
      expect(box.subMeshes.length).toBe(2);

      // Pick a BaseMetal triangle in Single Triangle Mode and paint ONLY 1 triangle green
      let metalFace = -1;
      for (let f = 0; f < 12; f++) {
        service.selectFace(box, f);
        if (service.getSelectedFacetMaterialInfo()?.material === baseMat) {
          metalFace = f;
          break;
        }
      }
      expect(metalFace).toBeGreaterThanOrEqual(0);

      service.setFacetSingleTriangleMode(true);
      expect(service.getSelectedFacetUVInfo()?.isQuad).toBe(false);
      const greenMat = service.assignNewColorMaterialToSelectedFacet('#22c55e', 'TriAccent');
      expect(greenMat).not.toBeNull();
      expect(box.subMeshes.length).toBe(3);

      const greenSlotBefore = box.subMeshes.find((sm) => sm.getMaterial() === greenMat);
      expect(greenSlotBefore).toBeDefined();
      expect(greenSlotBefore!.indexCount).toBe(3); // Exactly 1 triangle!

      // Extrude RedCap quad -> MultiMaterial & all SubMesh index ranges must remain intact
      service.setFacetSingleTriangleMode(false);
      let redFace = -1;
      const triCountNow = box.getIndices()!.length / 3;
      for (let f = 0; f < triCountNow; f++) {
        service.selectFace(box, f);
        if (service.getSelectedFacetMaterialInfo()?.materialName === 'RedCap') {
          redFace = f;
          break;
        }
      }
      expect(redFace).toBeGreaterThanOrEqual(0);
      service.extrudeSelectedFacet(0.5);

      expect(box.material).toBeInstanceOf(MultiMaterial);
      expect(box.subMeshes.length).toBe(3);
      const sumAfterExtrude = box.subMeshes.reduce((acc, sm) => acc + sm.indexCount, 0);
      expect(sumAfterExtrude).toBe(box.getIndices()!.length);

      // Delete the single green triangle -> TriAccent slot compacts cleanly out of MultiMaterial
      service.setFacetSingleTriangleMode(true);
      let greenFace = -1;
      for (let f = 0; f < box.getIndices()!.length / 3; f++) {
        service.selectFace(box, f);
        if (service.getSelectedFacetMaterialInfo()?.material === greenMat) {
          greenFace = f;
          break;
        }
      }
      expect(greenFace).toBeGreaterThanOrEqual(0);
      service.deleteSelectedFacet();

      expect(box.material).toBeInstanceOf(MultiMaterial);
      expect(box.subMeshes.length).toBe(2);
      const sumAfterDelete = box.subMeshes.reduce((acc, sm) => acc + sm.indexCount, 0);
      expect(sumAfterDelete).toBe(box.getIndices()!.length);
    });

    it('maps Atlas tile UVs and assigns shared Atlas material per facet', () => {
      const box = service.createPrimitive(defaultPrimitiveConfig({ shape: 'Box' }));
      service.selectMesh(box);
      service.createNewMaterialForSelected('PlainWall');

      const atlas = service.textureAtlasManager.createProceduralTerrainAtlas('FacetAtlas');
      expect(atlas.frames.length).toBeGreaterThan(2);
      const targetFrame = atlas.frames[2];

      service.selectFace(box, 4);
      expect(service.assignAtlasTileToSelectedFacet(atlas.id, targetFrame.id, true)).toBe(true);

      const uvInfo = service.getSelectedFacetUVInfo()!;
      expect(uvInfo.uMin).toBeCloseTo(targetFrame.uMin, 4);
      expect(uvInfo.uMax).toBeCloseTo(targetFrame.uMax, 4);
      expect(uvInfo.vMin).toBeCloseTo(targetFrame.vMin, 4);
      expect(uvInfo.vMax).toBeCloseTo(targetFrame.vMax, 4);

      expect(box.material).toBeInstanceOf(MultiMaterial);
      const matInfo = service.getSelectedFacetMaterialInfo()!;
      expect(matInfo.materialName).toBe(`Atlas_${atlas.name}`);
      expect((matInfo.material as PBRMaterial).albedoTexture).toBeDefined();
    });
  });
});
