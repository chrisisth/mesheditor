import { NullEngine } from '@babylonjs/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeshEditorApp } from '../../src/MeshEditorApp';

describe('Viewport Rotation Action & Hotkey (Cmd+K)', () => {
  let container: HTMLDivElement;
  let engine: NullEngine;
  let app: MeshEditorApp;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    container.id = 'test-host-viewport-rotation';
    document.body.appendChild(container);
    engine = new NullEngine();
    app = new MeshEditorApp({
      container,
      engine,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    app.dispose();
    container.remove();
  });

  it('renders Viewport Rotation action in the Actions menu with Cmd+K shortcut tag', () => {
    const btn = app.getElement<HTMLButtonElement>('btnViewportRotation');
    expect(btn).toBeTruthy();
    expect(btn?.closest('#menuActions')).toBeTruthy();
    expect(btn?.querySelector('.btn-label')?.textContent?.trim()).toBe('Auto-Rotate Camera');
    expect(btn?.querySelector('.shortcut-tag')?.textContent?.trim()).toBe('⌘K');
  });

  it('toggles camera.useAutoRotationBehavior via menu action click', () => {
    const btn = app.getElement<HTMLButtonElement>('btnViewportRotation')!;
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
    expect(btn.classList.contains('active')).toBe(false);

    btn.click();
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(true);
    expect(app.service.isViewportRotationActive()).toBe(true);
    expect(btn.classList.contains('active')).toBe(true);

    btn.click();
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
    expect(app.service.isViewportRotationActive()).toBe(false);
    expect(btn.classList.contains('active')).toBe(false);
  });

  it('enables camera.useAutoRotationBehavior via Cmd+K and Ctrl+K hotkeys', () => {
    const cmdK = new KeyboardEvent('keydown', { key: 'k', metaKey: true, cancelable: true, bubbles: true });
    window.dispatchEvent(cmdK);
    expect(cmdK.defaultPrevented).toBe(true);
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(true);

    // Pressing Meta alone should not prematurely disable before K is pressed
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Meta', metaKey: true, bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(true);

    // Pressing Cmd+K again toggles it off
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, cancelable: true, bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);

    // Ctrl+K works as well
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true, bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(true);
  });

  it('orbits the camera around the scene target while enabled', () => {
    const startPos = app.service.camera.position.clone();
    (app.service.camera as any).useAutoRotationBehavior = true;

    app.service.updateViewportRotation(1000);
    app.service.updateViewportRotation(1100);

    const nextPos = app.service.camera.position.clone();
    expect(nextPos.x).not.toBeCloseTo(startPos.x, 4);
    expect(nextPos.y).toBeCloseTo(startPos.y, 4);
  });

  it('sets camera.useAutoRotationBehavior = false on mouse pointerdown, mousedown, or wheel input', () => {
    const btn = app.getElement<HTMLButtonElement>('btnViewportRotation')!;

    // Stop on pointerdown
    (app.service.camera as any).useAutoRotationBehavior = true;
    expect(btn.classList.contains('active')).toBe(true);
    window.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
    expect(btn.classList.contains('active')).toBe(false);

    // Stop on mousedown
    (app.service.camera as any).useAutoRotationBehavior = true;
    window.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);

    // Stop on wheel
    (app.service.camera as any).useAutoRotationBehavior = true;
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
  });

  it('sets camera.useAutoRotationBehavior = false on keyboard input', () => {
    const btn = app.getElement<HTMLButtonElement>('btnViewportRotation')!;

    (app.service.camera as any).useAutoRotationBehavior = true;
    expect(btn.classList.contains('active')).toBe(true);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
    expect(btn.classList.contains('active')).toBe(false);

    (app.service.camera as any).useAutoRotationBehavior = true;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect((app.service.camera as any).useAutoRotationBehavior).toBe(false);
  });
});
