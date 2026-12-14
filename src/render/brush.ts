/**
 * Draws brush and eraser strokes into a paint target on the GPU. The CPU reference, and the
 * description of the two steps, is in brush-reference.ts.
 *
 * During a stroke three textures take part, all the size of the image:
 * - base: a copy of the image from before the stroke,
 * - coverage: the stroke so far (R8, each dab keeps the maximum),
 * - the image itself, redrawn as base + coverage wherever new dabs land.
 */
import type { Rect } from "../model/cutout";
import { dabBounds, type StrokeStyle } from "./brush-reference";
import { compileProgram, createRenderTarget, deleteRenderTarget, FULLSCREEN_VS, uniforms, type RenderTarget, type Uniforms } from "./gl";
import { unionRect } from "./paint-image";

const DAB_VS = /* glsl */ `#version 300 es
in vec2 a_pos;     // layer px
in vec2 a_center;  // layer px
uniform vec2 u_size;
out vec2 v_center;
void main() {
  v_center = a_center;
  gl_Position = vec4(a_pos / u_size * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** dabCoverage() from brush-reference.ts. */
const DAB_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_center;
uniform mat2 u_toDoc;
uniform float u_radius;
uniform float u_hardness;
out vec4 outColor;
void main() {
  float d = length(u_toDoc * (gl_FragCoord.xy - v_center));
  float r = max(u_radius, 0.5);
  float inner = max(0.0, min(u_hardness * r, r - 1.0));
  float cov = d <= inner ? 1.0 : 1.0 - smoothstep(inner, r, d);
  outColor = vec4(cov, 0.0, 0.0, 1.0);
}
`;

const APPLY_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_base;
uniform sampler2D u_coverage;
uniform vec4 u_paint;
uniform float u_opacity;
out vec4 outColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float a = texelFetch(u_coverage, p, 0).r * u_opacity;
  outColor = texelFetch(u_base, p, 0) * (1.0 - a) + u_paint * a;
}
`;

interface Stroke {
  target: RenderTarget;
  channels: 1 | 4;
  style: StrokeStyle;
  rect: Rect | null;
}

export class BrushRenderer {
  private readonly dabProgram: WebGLProgram;
  private readonly dabU: Uniforms;
  private readonly applyProgram: WebGLProgram;
  private readonly applyU: Uniforms;
  private readonly dabVao: WebGLVertexArrayObject;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private coverage: RenderTarget | null = null;
  private base: { target: RenderTarget; channels: 1 | 4 } | null = null;
  private stroke: Stroke | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.dabProgram = compileProgram(gl, DAB_VS, DAB_FS);
    this.dabU = uniforms(gl, this.dabProgram, ["u_size", "u_toDoc", "u_radius", "u_hardness"]);
    this.applyProgram = compileProgram(gl, FULLSCREEN_VS, APPLY_FS);
    this.applyU = uniforms(gl, this.applyProgram, ["u_base", "u_coverage", "u_paint", "u_opacity"]);
    const dabVao = gl.createVertexArray();
    const emptyVao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!dabVao || !emptyVao || !buffer) throw new Error("Could not create brush buffers");
    this.dabVao = dabVao;
    this.emptyVao = emptyVao;
    this.buffer = buffer;
    gl.bindVertexArray(dabVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const pos = gl.getAttribLocation(this.dabProgram, "a_pos");
    const center = gl.getAttribLocation(this.dabProgram, "a_center");
    gl.enableVertexAttribArray(pos);
    gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(center);
    gl.vertexAttribPointer(center, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
  }

  get active(): boolean {
    return this.stroke !== null;
  }

  /** Starts a stroke on `target` (RGBA8 for 4 channels, R8 for 1). */
  begin(target: RenderTarget, channels: 1 | 4, style: StrokeStyle): void {
    const { gl } = this;
    const { width, height } = target;
    if (!this.coverage || this.coverage.width !== width || this.coverage.height !== height) {
      if (this.coverage) deleteRenderTarget(gl, this.coverage);
      this.coverage = null;
      this.coverage = createRenderTarget(gl, width, height, gl.R8);
    }
    let base = this.base;
    if (!base || base.channels !== channels || base.target.width !== width || base.target.height !== height) {
      if (base) deleteRenderTarget(gl, base.target);
      this.base = null;
      base = { target: createRenderTarget(gl, width, height, channels === 4 ? gl.RGBA8 : gl.R8), channels };
      this.base = base;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.coverage.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, base.target.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    this.stroke = { target, channels, style, rect: null };
  }

  /** Draws dabs (centres in layer px). Returns the area they changed, or null. */
  dabs(points: readonly { x: number; y: number }[]): Rect | null {
    const s = this.stroke;
    const coverage = this.coverage;
    const base = this.base;
    if (!s || !coverage || !base || points.length === 0) return null;
    const { gl } = this;
    const { width, height } = s.target;

    const verts = new Float32Array(points.length * 6 * 4);
    let n = 0;
    let dirty: Rect | null = null;
    for (const p of points) {
      const r = dabBounds(p.x, p.y, s.style, width, height);
      if (!r) continue;
      dirty = unionRect(dirty, r);
      const x0 = r.x;
      const y0 = r.y;
      const x1 = r.x + r.width;
      const y1 = r.y + r.height;
      for (const [x, y] of [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y0],
        [x1, y1],
        [x0, y1],
      ] as const) {
        verts.set([x, y, p.x, p.y], n * 4);
        n++;
      }
    }
    if (!dirty) return null;

    // 1. Coverage, keeping the maximum of overlapping dabs.
    gl.bindFramebuffer(gl.FRAMEBUFFER, coverage.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.useProgram(this.dabProgram);
    const [a, b, d, e] = s.style.toDoc;
    gl.uniform2f(this.dabU.u_size!, width, height);
    gl.uniformMatrix2fv(this.dabU.u_toDoc!, false, new Float32Array([a, d, b, e]));
    gl.uniform1f(this.dabU.u_radius!, s.style.radius);
    gl.uniform1f(this.dabU.u_hardness!, s.style.hardness);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.bindVertexArray(this.dabVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, verts.subarray(0, n * 4), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);

    // 2. The image = base + coverage, only where the new dabs landed.
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.target.framebuffer);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(dirty.x, dirty.y, dirty.width, dirty.height);
    gl.useProgram(this.applyProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, base.target.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, coverage.texture);
    gl.uniform1i(this.applyU.u_base!, 0);
    gl.uniform1i(this.applyU.u_coverage!, 1);
    const paint = s.style.paint;
    gl.uniform4f(this.applyU.u_paint!, (paint[0] ?? 0) / 255, (paint[1] ?? 0) / 255, (paint[2] ?? 0) / 255, (paint[3] ?? 0) / 255);
    gl.uniform1f(this.applyU.u_opacity!, s.style.opacity);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    s.rect = unionRect(s.rect, dirty);
    return dirty;
  }

  /** Reads `rect` of the image as it was before the stroke in progress (or the last one). */
  readBase(rect: Rect): Uint8Array | undefined {
    const b = this.base;
    if (!b) return undefined;
    return readTargetRect(this.gl, b.target, rect, b.channels);
  }

  /** Ends the stroke and returns the area it changed, or null if it changed nothing. */
  end(): Rect | null {
    const rect = this.stroke?.rect ?? null;
    this.stroke = null;
    return rect;
  }

  /** Abandons the stroke, putting the image back as it was. */
  cancel(): void {
    const s = this.stroke;
    this.stroke = null;
    if (!s || !this.base) return;
    const { gl } = this;
    const { width, height } = s.target;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.base.target.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.target.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /** Frees the stroke buffers (they are kept between strokes on the same image size). */
  releaseBuffers(): void {
    if (this.stroke) return;
    if (this.coverage) deleteRenderTarget(this.gl, this.coverage);
    if (this.base) deleteRenderTarget(this.gl, this.base.target);
    this.coverage = null;
    this.base = null;
  }

  dispose(): void {
    this.stroke = null;
    this.releaseBuffers();
    this.gl.deleteProgram(this.dabProgram);
    this.gl.deleteProgram(this.applyProgram);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.dabVao);
    this.gl.deleteVertexArray(this.emptyVao);
  }
}

/** Reads `rect` of a render target as bytes with 1 or 4 channels, rows top to bottom. */
export function readTargetRect(gl: WebGL2RenderingContext, target: RenderTarget, rect: Rect, channels: 1 | 4): Uint8Array {
  const rgba = new Uint8Array(rect.width * rect.height * 4);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.readPixels(rect.x, rect.y, rect.width, rect.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (channels === 4) return rgba;
  const out = new Uint8Array(rect.width * rect.height);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4]!;
  return out;
}
