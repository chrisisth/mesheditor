import { describe, it, expect } from 'vitest';
import {
  autoDetectViewTagFromFilename,
  compute2DSignedDistanceField,
  computeUniformSpriteGridRects,
  computeWalkaroundFrameSchedule,
  extractSilhouetteMask,
  parseTexturePackerJson,
  PhotogrammetryRawViewInput,
  reconstructLocalPhotogrammetryData,
} from '../../src/photogrammetry/PhotogrammetryEngine';
import {
  createDefaultNeural3DProviders,
  Neural3DGeneratorService,
} from '../../src/Neural3DGeneratorService';
import {
  createBuiltinEditorTools,
  PhotogrammetryEditorTool,
} from '../../src/tools/editor';

/**
 * Helper: generates a synthetic RGBA image with a colored circular silhouette on a white background.
 */
function makeSyntheticCircleView(
  tag: PhotogrammetryRawViewInput['tag'],
  size: number,
  color: [number, number, number],
  useAlpha = false
): PhotogrammetryRawViewInput {
  const rgba = new Uint8ClampedArray(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.34;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= radius) {
        rgba[p] = color[0];
        rgba[p + 1] = color[1];
        rgba[p + 2] = color[2];
        rgba[p + 3] = 255;
      } else {
        rgba[p] = 250;
        rgba[p + 1] = 250;
        rgba[p + 2] = 250;
        rgba[p + 3] = useAlpha ? 0 : 255;
      }
    }
  }
  return { tag, width: size, height: size, rgba };
}

describe('PhotogrammetryEngine & PhotogrammetryEditorTool', () => {
  it('auto-detects canonical view tags from filenames', () => {
    expect(autoDetectViewTagFromFilename('statue_front.png')).toBe('front');
    expect(autoDetectViewTagFromFilename('object_S.jpg')).toBe('back');
    expect(autoDetectViewTagFromFilename('chair-left-view.webp')).toBe('left');
    expect(autoDetectViewTagFromFilename('chair_right.png')).toBe('right');
    expect(autoDetectViewTagFromFilename('scan_ne.png')).toBe('front_right');
    expect(autoDetectViewTagFromFilename('top_view.png')).toBe('top');
    expect(autoDetectViewTagFromFilename('IMG_4021.jpg')).toBe('unassigned');
  });

  it('extracts clean silhouettes from both solid backgrounds and transparent PNGs', () => {
    const solidView = makeSyntheticCircleView('front', 64, [200, 40, 40], false);
    const solidMask = extractSilhouetteMask(solidView.rgba, 64, 64, 38);
    expect(solidMask[32 * 64 + 32]).toBe(1); // center is foreground
    expect(solidMask[0]).toBe(0); // corner is background

    const alphaView = makeSyntheticCircleView('back', 64, [40, 180, 40], true);
    const alphaMask = extractSilhouetteMask(alphaView.rgba, 64, 64, 38);
    expect(alphaMask[32 * 64 + 32]).toBe(1);
    expect(alphaMask[0]).toBe(0);

    const sdf = compute2DSignedDistanceField(solidMask, 64);
    expect(sdf[32 * 64 + 32]).toBeLessThan(0); // inside is negative
    expect(sdf[0]).toBeGreaterThan(0); // outside is positive
  });

  it('rejects reconstruction when any of the 4 required cardinal views (N/S/W/E) is missing', () => {
    const partial = [
      makeSyntheticCircleView('front', 48, [220, 40, 40]),
      makeSyntheticCircleView('back', 48, [40, 220, 40]),
      makeSyntheticCircleView('left', 48, [40, 40, 220]),
    ];
    expect(() => reconstructLocalPhotogrammetryData(partial)).toThrow(/Right \(E\)/);
  });

  it('reconstructs a grounded 3D mesh with baked UV texture, vertex colors, or untextured clay', () => {
    const views: PhotogrammetryRawViewInput[] = [
      makeSyntheticCircleView('front', 48, [220, 40, 40]),
      makeSyntheticCircleView('back', 48, [40, 220, 40]),
      makeSyntheticCircleView('left', 48, [40, 40, 220]),
      makeSyntheticCircleView('right', 48, [220, 200, 40]),
    ];

    // 1. Baked UV texture mode
    const baked = reconstructLocalPhotogrammetryData(views, {
      resolution: 28,
      colorMode: 'baked_texture',
      textureSize: 128,
      targetHeight: 2.0,
    });
    expect(baked.positions.length).toBeGreaterThan(300);
    expect(baked.indices.length).toBeGreaterThan(300);
    expect(baked.uvs).toBeDefined();
    expect(baked.bakedTextureRgba).toBeDefined();
    expect(baked.bakedTextureRgba?.length).toBe(128 * 128 * 4);
    expect(baked.colors).toBeUndefined();

    // Verify grounded at Y = 0 and height = 2.0m
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 1; i < baked.positions.length; i += 3) {
      if (baked.positions[i] < minY) minY = baked.positions[i];
      if (baked.positions[i] > maxY) maxY = baked.positions[i];
    }
    expect(minY).toBeCloseTo(0, 3);
    expect(maxY - minY).toBeCloseTo(2.0, 2);

    // 2. Vertex Colors mode
    const vcol = reconstructLocalPhotogrammetryData(views, {
      resolution: 28,
      colorMode: 'vertex_colors',
      targetHeight: 1.5,
    });
    expect(vcol.colors).toBeDefined();
    expect(vcol.colors?.length).toBe((vcol.positions.length / 3) * 4);
    expect(vcol.bakedTextureRgba).toBeUndefined();

    // 3. Untextured clay mode
    const clay = reconstructLocalPhotogrammetryData(views, {
      resolution: 28,
      colorMode: 'none',
      targetHeight: 1.5,
    });
    expect(clay.colors).toBeUndefined();
    expect(clay.bakedTextureRgba).toBeUndefined();
    expect(clay.positions.length).toBeGreaterThan(300);
  });

  it('detects multi-view capable Neural 3D Generator providers correctly', () => {
    const providers = createDefaultNeural3DProviders();
    expect(Neural3DGeneratorService.getMultiViewProvider(providers)).toBeNull();

    providers.hi3d.enabled = true;
    expect(Neural3DGeneratorService.getMultiViewProvider(providers)).toBeNull();

    providers.hunyuan3d.enabled = true;
    expect(Neural3DGeneratorService.getMultiViewProvider(providers)?.id).toBe('hunyuan3d');

    providers.trellis.enabled = true;
    expect(Neural3DGeneratorService.getMultiViewProvider(providers)?.id).toBe('trellis');
  });

  it('registers PhotogrammetryEditorTool in built-in tools and shows warning banner when no external neural generator is configured', () => {
    const tools = createBuiltinEditorTools();
    const pgTool = tools.find((t) => t.name === 'photogrammetry') as PhotogrammetryEditorTool;
    expect(pgTool).toBeDefined();
    expect(pgTool.dialogId).toBe('dialog-photogrammetry');
    expect(pgTool.category).toBe('Creation');
    expect(pgTool.getViewTemplate()).toContain('id="dialog-photogrammetry"');

    // Mount template into DOM and verify warning banner + disabled button until 4 tags are assigned
    document.body.innerHTML = pgTool.getViewTemplate();
    const providers = createDefaultNeural3DProviders();
    const mockApp = {
      getElement: (id: string) => document.getElementById(id),
      service: {
        aiAgent: {
          getNeural3DProviders: () => providers,
        },
      },
    };

    pgTool.onOpen(mockApp);
    const banner = document.getElementById('photogrammetryModeBanner');
    const runBtn = document.getElementById('btnReconstructPhotogrammetry') as HTMLButtonElement;
    expect(banner?.classList.contains('photogrammetry-banner-warn')).toBe(true);
    expect(runBtn.disabled).toBe(true);

    // Enable TRELLIS 2 -> banner switches to external active state
    providers.trellis.enabled = true;
    pgTool.onUpdateUI(mockApp);
    expect(banner?.classList.contains('photogrammetry-banner-ok')).toBe(true);
    expect(document.getElementById('photogrammetryModeBannerText')?.textContent).toContain(
      'TRELLIS 2'
    );
  });

  it('computes 360° walkaround video frame schedules and reconstructs using custom azimuth angles', () => {
    const schedule = computeWalkaroundFrameSchedule(12, 'cw');
    expect(schedule).toHaveLength(12);
    expect(schedule[0].azimuthDeg).toBeCloseTo(0, 5);
    expect(schedule[0].tag).toBe('front');
    expect(schedule[3].azimuthDeg).toBeCloseTo(90, 5);
    expect(schedule[3].tag).toBe('right');
    expect(schedule[6].azimuthDeg).toBeCloseTo(180, 5);
    expect(schedule[6].tag).toBe('back');
    expect(schedule[9].azimuthDeg).toBeCloseTo(270, 5);
    expect(schedule[9].tag).toBe('left');

    const ccw = computeWalkaroundFrameSchedule(8, 'ccw');
    expect(ccw).toHaveLength(8);
    expect(ccw.some((f) => f.tag === 'front')).toBe(true);
    expect(ccw.some((f) => f.tag === 'back')).toBe(true);
    expect(ccw.some((f) => f.tag === 'left')).toBe(true);
    expect(ccw.some((f) => f.tag === 'right')).toBe(true);

    // Reconstruct directly from 12 walkaround video frames (including unassigned intermediate angles)
    const walkaroundViews: PhotogrammetryRawViewInput[] = schedule.map((step) => ({
      ...makeSyntheticCircleView(step.tag, 40, [180, 120, 80]),
      azimuthDeg: step.azimuthDeg,
    }));
    const mesh = reconstructLocalPhotogrammetryData(walkaroundViews, {
      resolution: 26,
      colorMode: 'vertex_colors',
      targetHeight: 1.5,
    });
    expect(mesh.positions.length).toBeGreaterThan(300);
    expect(mesh.colors?.length).toBe((mesh.positions.length / 3) * 4);
  });

  it('masks multi-color backgrounds (e.g. dark table + white paper) via color_key mode', () => {
    const size = 64;
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const p = (y * size + x) * 4;
        const dist = Math.hypot(x - 32, y - 32);
        if (dist <= 12) {
          // Teal/pink figurine in the center
          rgba[p] = 70;
          rgba[p + 1] = 190;
          rgba[p + 2] = 200;
          rgba[p + 3] = 255;
        } else if (x >= 10 && x <= 54 && y >= 10 && y <= 54) {
          // Off-white paper sheet under the figurine
          rgba[p] = 235;
          rgba[p + 1] = 232;
          rgba[p + 2] = 224;
          rgba[p + 3] = 255;
        } else {
          // Dark wooden table around the paper
          rgba[p] = 45;
          rgba[p + 1] = 35;
          rgba[p + 2] = 30;
          rgba[p + 3] = 255;
        }
      }
    }

    const mask = extractSilhouetteMask(rgba, size, size, {
      mode: 'color_key',
      tolerance: 28,
      keyColors: [
        [45, 35, 30], // dark table
        [235, 232, 224], // white paper
      ],
      edgeConnected: true,
    });

    expect(mask[0]).toBe(0); // dark table corner -> background
    expect(mask[14 * size + 14]).toBe(0); // white paper -> background
    expect(mask[32 * size + 32]).toBe(1); // center figurine -> foreground

    const inverted = extractSilhouetteMask(rgba, size, size, {
      mode: 'color_key',
      tolerance: 28,
      keyColors: [
        [45, 35, 30],
        [235, 232, 224],
      ],
      edgeConnected: true,
      invertMask: true,
    });
    expect(inverted[32 * size + 32]).toBe(0);
    expect(inverted[0]).toBe(1);
  });

  it('parses TexturePacker JSON (Hash and Array) and computes uniform spritesheet grids', () => {
    const hashJson = JSON.stringify({
      frames: {
        'knight_front.png': {
          frame: { x: 0, y: 0, w: 64, h: 64 },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: 64, h: 64 },
          sourceSize: { w: 64, h: 64 },
        },
        'knight_right.png': {
          frame: { x: 64, y: 0, w: 48, h: 60 },
          rotated: true,
          trimmed: true,
          spriteSourceSize: { x: 8, y: 2, w: 48, h: 60 },
          sourceSize: { w: 64, h: 64 },
        },
      },
      meta: { app: 'TexturePacker', size: { w: 128, h: 64 } },
    });

    const parsedHash = parseTexturePackerJson(hashJson);
    expect(parsedHash).toHaveLength(2);
    expect(parsedHash[0]).toMatchObject({ name: 'knight_front.png', x: 0, y: 0, w: 64, h: 64 });
    expect(parsedHash[1]).toMatchObject({
      name: 'knight_right.png',
      x: 64,
      y: 0,
      w: 48,
      h: 60,
      rotated: true,
      trimmed: true,
      sourceSize: { w: 64, h: 64 },
    });
    expect(autoDetectViewTagFromFilename(parsedHash[0].name)).toBe('front');
    expect(autoDetectViewTagFromFilename(parsedHash[1].name)).toBe('right');

    const arrayJson = JSON.stringify({
      frames: [
        { filename: 'hero_back.png', frame: { x: 0, y: 0, w: 32, h: 32 } },
        { filename: 'hero_left.png', frame: { x: 32, y: 0, w: 32, h: 32 } },
      ],
    });
    const parsedArr = parseTexturePackerJson(arrayJson);
    expect(parsedArr).toHaveLength(2);
    expect(parsedArr[0].name).toBe('hero_back.png');
    expect(parsedArr[1].name).toBe('hero_left.png');

    expect(() => parseTexturePackerJson('{"bad":true}')).toThrow(/missing.*"frames"/i);

    const grid = computeUniformSpriteGridRects(256, 128, 64, 64);
    expect(grid).toHaveLength(8);
    expect(grid[0]).toMatchObject({ name: 'sprite_01.png', x: 0, y: 0, w: 64, h: 64 });
    expect(grid[4]).toMatchObject({ name: 'sprite_05.png', x: 0, y: 64, w: 64, h: 64 });
    expect(() => computeUniformSpriteGridRects(32, 32, 64, 64)).toThrow(/larger than spritesheet/i);
  });

  it('rounds boxy 45-degree corners into circular cross-sections when organicRounding is increased', () => {
    const views: PhotogrammetryRawViewInput[] = [
      makeSyntheticCircleView('front', 48, [100, 200, 80], true),
      makeSyntheticCircleView('back', 48, [100, 200, 80], true),
      makeSyntheticCircleView('left', 48, [100, 200, 80], true),
      makeSyntheticCircleView('right', 48, [100, 200, 80], true),
    ];

    const boxy = reconstructLocalPhotogrammetryData(views, {
      resolution: 32,
      organicRounding: 0,
      smoothingIterations: 0,
      colorMode: 'none',
      targetHeight: 1.0,
    });
    const organic = reconstructLocalPhotogrammetryData(views, {
      resolution: 32,
      organicRounding: 1.0,
      smoothingIterations: 0,
      colorMode: 'none',
      targetHeight: 1.0,
    });

    // Measure maximum radial distance at mid-height (Y ~ 0.5) near the 45° diagonal (|x| ~ |z|)
    const maxDiagRadius = (pos: Float32Array) => {
      let maxR = 0;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i];
        const y = pos[i + 1];
        const z = pos[i + 2];
        if (Math.abs(y - 0.5) < 0.1 && Math.abs(Math.abs(x) - Math.abs(z)) < 0.08) {
          const r = Math.hypot(x, z);
          if (r > maxR) maxR = r;
        }
      }
      return maxR;
    };

    const boxyDiag = maxDiagRadius(boxy.positions);
    const organicDiag = maxDiagRadius(organic.positions);
    // Boxy 4-view intersection protrudes ~sqrt(2) * 0.5 (~0.707) at 45°; organic rounding carves it down to ~0.5
    expect(organicDiag).toBeLessThan(boxyDiag - 0.08);
  });
});
