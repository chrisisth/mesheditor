import { Mesh, NullEngine, Scene, VertexBuffer } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureMeshSurfaceSnapshot } from '../../src/geometry/facetSurfaceUtils';
import { ensureVertexAttributesMatchPositions } from '../../src/geometry/vertexAttributeUtils';

describe('ensureVertexAttributesMatchPositions', () => {
  let engine: NullEngine;
  let scene: Scene;

  beforeEach(() => {
    engine = new NullEngine();
    scene = new Scene(engine);
  });

  afterEach(() => {
    scene.dispose();
    engine.dispose();
  });

  function createSkinnedTriangle(): Mesh {
    const mesh = new Mesh('SkinnedTriangle', scene);
    mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0, 1, 0, 0, 0, 1, 0], true);
    mesh.setVerticesData(VertexBuffer.MatricesIndicesKind, [0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0], true, 4);
    mesh.setVerticesData(VertexBuffer.MatricesWeightsKind, [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], true, 4);
    mesh.setIndices([0, 1, 2]);
    return mesh;
  }

  function boneOf(mesh: Mesh, vertex: number): number {
    return mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)![vertex * 4];
  }

  it('keeps skin data on the same vertex when a rebuild reorders vertices', () => {
    const mesh = createSkinnedTriangle();
    const snapshot = captureMeshSurfaceSnapshot(mesh);

    // Rebuild: reversed vertex order plus one new vertex next to the old vertex 1.
    mesh.setVerticesData(VertexBuffer.PositionKind, [0, 1, 0, 1, 0, 0, 0, 0, 0, 1.1, 0, 0], true);
    mesh.setIndices([0, 1, 2, 1, 3, 2]);
    ensureVertexAttributesMatchPositions(mesh, snapshot);

    expect(mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)).toHaveLength(16);
    expect(boneOf(mesh, 0)).toBe(2);
    expect(boneOf(mesh, 1)).toBe(1);
    expect(boneOf(mesh, 2)).toBe(0);
    expect(boneOf(mesh, 3)).toBe(1);
  });

  it('keeps index mapping for vertices that moved in place', () => {
    const mesh = createSkinnedTriangle();
    const snapshot = captureMeshSurfaceSnapshot(mesh);

    mesh.setVerticesData(VertexBuffer.PositionKind, [0, 0, 0.5, 1, 0, 0.5, 0, 1, 0.5, 0.5, 0.5, 0.5], true);
    mesh.setIndices([0, 1, 2, 1, 3, 2]);
    ensureVertexAttributesMatchPositions(mesh, snapshot);

    expect([0, 1, 2].map((vertex) => boneOf(mesh, vertex))).toEqual([0, 1, 2]);
  });
});
