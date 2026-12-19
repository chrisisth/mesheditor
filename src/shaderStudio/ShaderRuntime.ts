import {
  Color3,
  Effect,
  Matrix,
  Mesh,
  Observer,
  PostProcess,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
} from '@babylonjs/core';
import {
  DEFAULT_MATERIAL_VERTEX_SHADER,
  hexToRgbNormalized,
  ShaderCompileResult,
  ShaderDefinition,
  ShaderUniformDef,
} from './ShaderStudioTypes';

interface ActivePostEntry {
  def: ShaderDefinition;
  post: PostProcess;
}

interface ActiveMaterialEntry {
  def: ShaderDefinition;
  mat: ShaderMaterial;
}

interface MeshAssignment {
  shaderId: string;
  prevMaterial: any;
}

/**
 * Manages live compilation, multi-mesh Material Shader assignment, uniform updates, cleanup,
 * Post-Process chains (with world-space camera matrices & scene depth), and UV texture baking.
 */
export class ShaderStudioRuntime {
  private activeMaterials: Map<string, ActiveMaterialEntry> = new Map();
  private meshAssignments: Map<Mesh, MeshAssignment> = new Map();
  private activePostProcesses: Map<string, ActivePostEntry> = new Map();
  private renderObserver: Observer<Scene> | null = null;
  private shaderVersionCounter = 0;
  private startTimeMs = Date.now();
  private lastCompileError = '';

  public getLastCompileError(): string {
    return this.lastCompileError;
  }

  public isMaterialShaderActive(shaderId: string): boolean {
    for (const [mesh, info] of this.meshAssignments.entries()) {
      if (!mesh.isDisposed() && info.shaderId === shaderId) return true;
    }
    return false;
  }

  public getActiveMaterialShaderId(): string | null {
    for (const [mesh, info] of this.meshAssignments.entries()) {
      if (!mesh.isDisposed()) return info.shaderId;
    }
    return null;
  }

  public getAssignedMeshCount(shaderId: string): number {
    let count = 0;
    for (const [mesh, info] of this.meshAssignments.entries()) {
      if (!mesh.isDisposed() && info.shaderId === shaderId) count += 1;
    }
    return count;
  }

  public getMeshAssignmentsByShaderId(): Record<string, string[]> {
    const map: Record<string, string[]> = {};
    for (const [mesh, info] of this.meshAssignments.entries()) {
      if (mesh.isDisposed()) continue;
      if (!map[info.shaderId]) map[info.shaderId] = [];
      if (mesh.name && !map[info.shaderId].includes(mesh.name)) {
        map[info.shaderId].push(mesh.name);
      }
    }
    return map;
  }

  public isPostProcessActive(shaderId: string): boolean {
    return this.activePostProcesses.has(shaderId);
  }

  public getActivePostProcessIds(): string[] {
    return Array.from(this.activePostProcesses.keys());
  }

  public hasActiveMaterial(): boolean {
    return this.getActiveMaterialShaderId() !== null;
  }

  public hasActivePostProcess(): boolean {
    return this.activePostProcesses.size > 0;
  }

  /**
   * Compiles and applies a Material shader (to one or more meshes) or a Post-Process shader live.
   */
  public async applyShader(
    scene: Scene,
    def: ShaderDefinition,
    targetMeshes: Mesh | Mesh[] | null
  ): Promise<ShaderCompileResult> {
    this.lastCompileError = '';
    const clonedDef: ShaderDefinition = {
      ...def,
      uniforms: def.uniforms.map((u) => ({
        ...u,
        value: Array.isArray(u.value) ? [...u.value] : u.value,
      })),
    };

    if (clonedDef.mode === 'postprocess') {
      return this.applyPostProcessShader(scene, clonedDef);
    }
    const meshes = Array.isArray(targetMeshes)
      ? targetMeshes.filter((m) => m && !m.isDisposed())
      : targetMeshes && !targetMeshes.isDisposed()
      ? [targetMeshes]
      : [];
    return this.applyMaterialShader(scene, clonedDef, meshes);
  }

  private async applyMaterialShader(
    scene: Scene,
    def: ShaderDefinition,
    targetMeshes: Mesh[]
  ): Promise<ShaderCompileResult> {
    if (targetMeshes.length === 0) {
      return {
        success: false,
        error: 'No mesh selected. Select or create a mesh first to apply a Material Shader.',
      };
    }

    // Preserve each target mesh's original non-shader material once
    for (const mesh of targetMeshes) {
      if (!this.meshAssignments.has(mesh)) {
        this.meshAssignments.set(mesh, { shaderId: def.id, prevMaterial: mesh.material });
      } else {
        this.meshAssignments.get(mesh)!.shaderId = def.id;
      }
    }

    // Collect all meshes currently assigned to this shaderId (existing + newly targeted)
    const meshesUsingShader: Mesh[] = [];
    for (const [m, info] of this.meshAssignments.entries()) {
      if (m.isDisposed()) {
        this.meshAssignments.delete(m);
        continue;
      }
      if (info.shaderId === def.id) {
        meshesUsingShader.push(m);
      }
    }

    // Dispose old compiled ShaderMaterial for THIS shaderId only (other shaders stay intact on their meshes!)
    const prevEntry = this.activeMaterials.get(def.id);
    if (prevEntry) {
      try {
        prevEntry.mat.dispose(true, false);
      } catch {
        // ignore
      }
      this.activeMaterials.delete(def.id);
    }

    this.shaderVersionCounter += 1;
    const shaderKey = `shaderStudioMat_${this.shaderVersionCounter}`;
    const vertCode = (def.vertexShader || DEFAULT_MATERIAL_VERTEX_SHADER).trim();
    const fragCode = def.fragmentShader.trim();

    Effect.ShadersStore[`${shaderKey}VertexShader`] = vertCode;
    Effect.ShadersStore[`${shaderKey}FragmentShader`] = fragCode;

    const uniformNames = [
      'world',
      'worldView',
      'worldViewProjection',
      'view',
      'projection',
      'uTime',
      'uCameraPosition',
      'uResolution',
      ...def.uniforms.map((u) => u.name),
    ];

    const mat = new ShaderMaterial(
      `ShaderStudio_${def.name}_${this.shaderVersionCounter}`,
      scene,
      { vertex: shaderKey, fragment: shaderKey },
      {
        attributes: ['position', 'normal', 'uv'],
        uniforms: Array.from(new Set(uniformNames)),
        needAlphaBlending: Boolean(def.transparent),
      }
    );

    mat.backFaceCulling = def.backFaceCulling !== false;
    this.syncMaterialUniforms(scene, mat, def.uniforms);

    for (const mesh of meshesUsingShader) {
      mesh.material = mat;
    }
    this.activeMaterials.set(def.id, { def, mat });

    this.ensureRenderLoop(scene);

    const compileResult = await this.waitForMaterialCompilation(mat, targetMeshes[0]);
    if (!compileResult.success) {
      compileResult.error = this.formatCompileError(compileResult.error);
      this.lastCompileError = compileResult.error;
    }
    return compileResult;
  }

  private formatCompileError(raw?: string): string {
    const cleaned = String(raw || 'Shader compilation failed.')
      .split('\n')
      .filter((line) => !/^\s+at\s+/.test(line))
      .join('\n')
      .trim();
    return cleaned || 'Shader compilation failed.';
  }

  private waitForMaterialCompilation(
    mat: ShaderMaterial,
    mesh: Mesh
  ): Promise<ShaderCompileResult> {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (res: ShaderCompileResult) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      const prevOnError = mat.onError;
      mat.onError = (effect, errors) => {
        if (typeof prevOnError === 'function') {
          try {
            prevOnError(effect, errors);
          } catch {
            // ignore
          }
        }
        finish({
          success: false,
          error: (errors || 'GLSL compilation error').trim(),
        });
      };

      try {
        const subMesh = mesh.subMeshes?.[0];
        if (subMesh) {
          mat.isReadyForSubMesh(mesh, subMesh);
        } else {
          mat.isReady(mesh);
        }
        const effect = mat.getEffect();
        if (effect) {
          const existingErr = effect.getCompilationError();
          if (existingErr) {
            finish({ success: false, error: existingErr.trim() });
            return;
          }
          if (effect.isReady()) {
            finish({ success: true });
            return;
          }
          effect.onErrorObservable.addOnce((eff) => {
            const err = eff?.getCompilationError() || 'GLSL compilation error';
            finish({ success: false, error: err.trim() });
          });
          effect.onCompileObservable.addOnce(() => {
            finish({ success: true });
          });
        }
      } catch (err: any) {
        finish({ success: false, error: err?.message || String(err) });
        return;
      }

      setTimeout(() => {
        try {
          const effect = mat.getEffect();
          const err = effect?.getCompilationError();
          if (err) {
            finish({ success: false, error: err.trim() });
            return;
          }
        } catch {
          // ignore
        }
        finish({ success: true });
      }, 280);
    });
  }

  private async applyPostProcessShader(
    scene: Scene,
    def: ShaderDefinition
  ): Promise<ShaderCompileResult> {
    const camera = scene.activeCamera;
    if (!camera) {
      return { success: false, error: 'No active camera found in scene for Post-Process shader.' };
    }

    // Replace existing post-process instance for the same shader ID, while keeping other active post-processes stacked!
    this.removePostProcessById(def.id);

    this.shaderVersionCounter += 1;
    const shaderKey = `shaderStudioPost_${this.shaderVersionCounter}`;
    Effect.ShadersStore[`${shaderKey}FragmentShader`] = def.fragmentShader.trim();

    const usesDepth = /\bdepthSampler\b/.test(def.fragmentShader);
    let depthMap: any = null;
    if (usesDepth) {
      try {
        const depthRenderer = scene.enableDepthRenderer(camera, false);
        depthMap = depthRenderer?.getDepthMap() || null;
      } catch {
        depthMap = null;
      }
    }

    const uniformNames = Array.from(
      new Set([
        'uTime',
        'uResolution',
        'uCameraPosition',
        'uInvViewProjection',
        'uCameraMinZ',
        'uCameraMaxZ',
        ...def.uniforms.map((u) => u.name),
      ])
    );

    const samplerNames = usesDepth ? ['depthSampler'] : null;

    const post = new PostProcess(
      `ShaderStudioPost_${def.id}_${this.shaderVersionCounter}`,
      shaderKey,
      uniformNames,
      samplerNames,
      1.0,
      camera
    );

    const invViewProj = new Matrix();
    const entry: ActivePostEntry = { def, post };
    this.activePostProcesses.set(def.id, entry);

    post.onApply = (effect) => {
      const elapsed = (Date.now() - this.startTimeMs) / 1000;
      const engine = scene.getEngine();
      effect.setFloat('uTime', elapsed);
      effect.setVector2(
        'uResolution',
        new Vector2(engine.getRenderWidth() || 1024, engine.getRenderHeight() || 768)
      );
      if (scene.activeCamera) {
        effect.setVector3(
          'uCameraPosition',
          scene.activeCamera.globalPosition || scene.activeCamera.position
        );
        effect.setFloat('uCameraMinZ', scene.activeCamera.minZ ?? 0.1);
        effect.setFloat('uCameraMaxZ', scene.activeCamera.maxZ ?? 1000.0);
        try {
          scene.getTransformMatrix().invertToRef(invViewProj);
          effect.setMatrix('uInvViewProjection', invViewProj);
        } catch {
          // ignore if singular
        }
      }
      if (usesDepth && depthMap) {
        effect.setTexture('depthSampler', depthMap);
      }
      this.applyUniformsToEffect(effect, entry.def.uniforms);
    };

    return new Promise((resolve) => {
      let settled = false;
      const finish = (res: ShaderCompileResult) => {
        if (settled) return;
        settled = true;
        if (!res.success) {
          res.error = this.formatCompileError(res.error);
          this.lastCompileError = res.error;
          this.removePostProcessById(def.id);
        }
        resolve(res);
      };

      const effect = post.getEffect();
      if (effect) {
        const existingErr = effect.getCompilationError();
        if (existingErr) {
          finish({ success: false, error: existingErr.trim() });
          return;
        }
        effect.onErrorObservable.addOnce((eff) => {
          const err = eff?.getCompilationError() || 'Post-Process GLSL error';
          finish({ success: false, error: err.trim() });
        });
        effect.onCompileObservable.addOnce(() => {
          finish({ success: true });
        });
      }

      setTimeout(() => {
        const err = post.getEffect()?.getCompilationError();
        if (err) {
          finish({ success: false, error: err.trim() });
          return;
        }
        finish({ success: true });
      }, 280);
    });
  }

  /**
   * Updates a single uniform value live for the given shader ID without recompiling.
   */
  public updateUniformValue(
    scene: Scene,
    shaderId: string,
    name: string,
    value: number | string | number[]
  ): void {
    const postEntry = this.activePostProcesses.get(shaderId);
    if (postEntry) {
      const u = postEntry.def.uniforms.find((item) => item.name === name);
      if (u) u.value = value;
      return;
    }

    const matEntry = this.activeMaterials.get(shaderId);
    if (matEntry) {
      const u = matEntry.def.uniforms.find((item) => item.name === name);
      if (u) u.value = value;
      this.syncMaterialUniforms(scene, matEntry.mat, matEntry.def.uniforms);
    }
  }

  private syncMaterialUniforms(
    scene: Scene,
    mat: ShaderMaterial,
    uniforms: ShaderUniformDef[]
  ): void {
    const elapsed = (Date.now() - this.startTimeMs) / 1000;
    const engine = scene.getEngine();
    mat.setFloat('uTime', elapsed);
    mat.setVector2(
      'uResolution',
      new Vector2(engine.getRenderWidth() || 1024, engine.getRenderHeight() || 768)
    );
    if (scene.activeCamera) {
      mat.setVector3('uCameraPosition', scene.activeCamera.globalPosition || scene.activeCamera.position);
    }

    for (const u of uniforms) {
      if (u.type === 'float') {
        mat.setFloat(u.name, Number(u.value) || 0);
      } else if (u.type === 'int') {
        mat.setInt(u.name, Math.round(Number(u.value) || 0));
      } else if (u.type === 'bool') {
        mat.setFloat(u.name, u.value ? 1.0 : 0.0);
      } else if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        mat.setColor3(u.name, new Color3(r, g, b));
      } else if (u.type === 'vec2' && Array.isArray(u.value)) {
        mat.setVector2(u.name, new Vector2(Number(u.value[0]) || 0, Number(u.value[1]) || 0));
      } else if (u.type === 'vec3' && Array.isArray(u.value)) {
        mat.setVector3(
          u.name,
          new Vector3(Number(u.value[0]) || 0, Number(u.value[1]) || 0, Number(u.value[2]) || 0)
        );
      } else if (u.type === 'vec4' && Array.isArray(u.value)) {
        mat.setVector4(
          u.name,
          new Vector4(
            Number(u.value[0]) || 0,
            Number(u.value[1]) || 0,
            Number(u.value[2]) || 0,
            Number(u.value[3]) || 0
          )
        );
      }
    }
  }

  private applyUniformsToEffect(effect: Effect, uniforms: ShaderUniformDef[]): void {
    for (const u of uniforms) {
      if (u.type === 'float') {
        effect.setFloat(u.name, Number(u.value) || 0);
      } else if (u.type === 'int') {
        effect.setInt(u.name, Math.round(Number(u.value) || 0));
      } else if (u.type === 'bool') {
        effect.setFloat(u.name, u.value ? 1.0 : 0.0);
      } else if (u.type === 'color') {
        const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
        effect.setColor3(u.name, new Color3(r, g, b));
      } else if (u.type === 'vec2' && Array.isArray(u.value)) {
        effect.setVector2(u.name, new Vector2(Number(u.value[0]) || 0, Number(u.value[1]) || 0));
      } else if (u.type === 'vec3' && Array.isArray(u.value)) {
        effect.setVector3(
          u.name,
          new Vector3(Number(u.value[0]) || 0, Number(u.value[1]) || 0, Number(u.value[2]) || 0)
        );
      } else if (u.type === 'vec4' && Array.isArray(u.value)) {
        effect.setVector4(
          u.name,
          new Vector4(
            Number(u.value[0]) || 0,
            Number(u.value[1]) || 0,
            Number(u.value[2]) || 0,
            Number(u.value[3]) || 0
          )
        );
      }
    }
  }

  private ensureRenderLoop(scene: Scene): void {
    if (this.renderObserver) return;
    this.renderObserver = scene.onBeforeRenderObservable.add(() => {
      for (const entry of this.activeMaterials.values()) {
        this.syncMaterialUniforms(scene, entry.mat, entry.def.uniforms);
      }
    });
  }

  public removeMaterialShaderFromMesh(mesh: Mesh): void {
    const info = this.meshAssignments.get(mesh);
    if (!info) return;
    if (!mesh.isDisposed()) {
      mesh.material = info.prevMaterial || null;
    }
    this.meshAssignments.delete(mesh);
    if (this.getAssignedMeshCount(info.shaderId) === 0) {
      const entry = this.activeMaterials.get(info.shaderId);
      if (entry) {
        try {
          entry.mat.dispose(true, false);
        } catch {
          // ignore
        }
        this.activeMaterials.delete(info.shaderId);
      }
    }
  }

  public removeMaterialShader(shaderId?: string): void {
    for (const [mesh, info] of Array.from(this.meshAssignments.entries())) {
      if (shaderId && info.shaderId !== shaderId) continue;
      if (!mesh.isDisposed()) {
        mesh.material = info.prevMaterial || null;
      }
      this.meshAssignments.delete(mesh);
    }

    if (shaderId) {
      const entry = this.activeMaterials.get(shaderId);
      if (entry) {
        try {
          entry.mat.dispose(true, false);
        } catch {
          // ignore
        }
        this.activeMaterials.delete(shaderId);
      }
    } else {
      for (const entry of this.activeMaterials.values()) {
        try {
          entry.mat.dispose(true, false);
        } catch {
          // ignore
        }
      }
      this.activeMaterials.clear();
    }
  }

  public removePostProcessById(shaderId: string): void {
    const existing = this.activePostProcesses.get(shaderId);
    if (existing) {
      try {
        existing.post.dispose();
      } catch {
        // ignore
      }
      this.activePostProcesses.delete(shaderId);
    }
  }

  public removeAllPostProcesses(): void {
    for (const entry of this.activePostProcesses.values()) {
      try {
        entry.post.dispose();
      } catch {
        // ignore
      }
    }
    this.activePostProcesses.clear();
  }

  public dispose(scene?: Scene): void {
    this.removeMaterialShader();
    this.removeAllPostProcesses();
    if (this.renderObserver && scene) {
      scene.onBeforeRenderObservable.remove(this.renderObserver);
    }
    this.renderObserver = null;
  }

  /**
   * Bakes a Material Shader's fragment output in UV space [0..1]
   * into a standalone PNG Data URL using an offscreen WebGL canvas.
   */
  public bakeMaterialShaderToDataUrl(
    def: ShaderDefinition,
    resolution: number = 1024
  ): { dataUrl: string; error?: string } {
    if (typeof document === 'undefined') {
      return { dataUrl: '', error: 'Document is not available for offscreen baking.' };
    }

    const size = Math.max(128, Math.min(4096, Math.round(resolution)));
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const gl = (canvas.getContext('webgl2', { preserveDrawingBuffer: true }) ||
      canvas.getContext('webgl', { preserveDrawingBuffer: true })) as WebGLRenderingContext | null;

    if (!gl) {
      return { dataUrl: '', error: 'Unable to create offscreen WebGL context for texture baking.' };
    }

    const bakeVertexSource = `precision highp float;
attribute vec2 aPos;
varying vec2 vUV;
varying vec3 vNormalW;
varying vec3 vPositionW;
varying vec3 vPositionL;
void main(void) {
  vUV = aPos * 0.5 + 0.5;
  vNormalW = vec3(0.0, 0.0, 1.0);
  vPositionW = vec3(vUV * 2.0 - 1.0, 0.0);
  vPositionL = vPositionW;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

    const compile = (type: number, source: string): { shader: WebGLShader | null; error?: string } => {
      const sh = gl.createShader(type);
      if (!sh) return { shader: null, error: 'Failed to allocate WebGL shader.' };
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(sh) || 'Unknown GLSL compile error during bake.';
        gl.deleteShader(sh);
        return { shader: null, error: log };
      }
      return { shader: sh };
    };

    const vRes = compile(gl.VERTEX_SHADER, bakeVertexSource);
    if (!vRes.shader) return { dataUrl: '', error: vRes.error };

    const fRes = compile(gl.FRAGMENT_SHADER, def.fragmentShader);
    if (!fRes.shader) {
      gl.deleteShader(vRes.shader);
      return { dataUrl: '', error: fRes.error };
    }

    const program = gl.createProgram();
    if (!program) return { dataUrl: '', error: 'Failed to create WebGL program.' };
    gl.attachShader(program, vRes.shader);
    gl.attachShader(program, fRes.shader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) || 'Failed to link bake shader program.';
      gl.deleteProgram(program);
      return { dataUrl: '', error: log };
    }

    gl.viewport(0, 0, size, size);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const posLoc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const elapsed = (Date.now() - this.startTimeMs) / 1000;
    const setUniform = (name: string, fn: (loc: WebGLUniformLocation) => void) => {
      const loc = gl.getUniformLocation(program, name);
      if (loc) fn(loc);
    };

    setUniform('uTime', (loc) => gl.uniform1f(loc, elapsed));
    setUniform('uResolution', (loc) => gl.uniform2f(loc, size, size));
    setUniform('uCameraPosition', (loc) => gl.uniform3f(loc, 0.0, 0.0, 2.5));

    for (const u of def.uniforms) {
      setUniform(u.name, (loc) => {
        if (u.type === 'float') {
          gl.uniform1f(loc, Number(u.value) || 0);
        } else if (u.type === 'int') {
          gl.uniform1i(loc, Math.round(Number(u.value) || 0));
        } else if (u.type === 'bool') {
          gl.uniform1f(loc, u.value ? 1.0 : 0.0);
        } else if (u.type === 'color') {
          const [r, g, b] = hexToRgbNormalized(String(u.value || '#ffffff'));
          gl.uniform3f(loc, r, g, b);
        } else if (u.type === 'vec2' && Array.isArray(u.value)) {
          gl.uniform2f(loc, Number(u.value[0]) || 0, Number(u.value[1]) || 0);
        } else if (u.type === 'vec3' && Array.isArray(u.value)) {
          gl.uniform3f(loc, Number(u.value[0]) || 0, Number(u.value[1]) || 0, Number(u.value[2]) || 0);
        } else if (u.type === 'vec4' && Array.isArray(u.value)) {
          gl.uniform4f(
            loc,
            Number(u.value[0]) || 0,
            Number(u.value[1]) || 0,
            Number(u.value[2]) || 0,
            Number(u.value[3]) || 0
          );
        }
      });
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
    const dataUrl = canvas.toDataURL('image/png');

    gl.deleteBuffer(buf);
    gl.deleteShader(vRes.shader);
    gl.deleteShader(fRes.shader);
    gl.deleteProgram(program);
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    return { dataUrl };
  }
}
