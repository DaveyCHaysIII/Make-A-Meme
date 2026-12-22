/**
 * Draws a layer's scissors cut-out into a single-channel mask texture on the GPU.
 *
 * 1. Each region is filled with the stencil buffer (a triangle fan counting the winding
 *    number, then a cover pass where the count is non-zero), into a 4× multisampled
 *    buffer: "add" regions write 1, "subtract" regions write 0, per sample.
 * 2. The samples are resolved into an R8 texture: that is the anti-aliased hard mask.
 * 3. A feather is a separable Gaussian blur, run at a lower resolution for big feathers.
 *
 * Masks are only drawn when the cut-out changes. The CPU reference is mask-reference.ts.
 */
import { isDrawable, type Cutout, type Point } from "../model/cutout";
import { compileProgram, createRenderTarget, deleteRenderTarget, FULLSCREEN_VS, uniforms, type RenderTarget, type Uniforms } from "./gl";
import { maskPlan, MASK_MAX_SIDE } from "./mask-plan";

const FILL_VS = /* glsl */ `#version 300 es
in vec2 a_pos;          // layer pixels
uniform vec2 u_toClip;  // layer pixels → 0..2
void main() {
  gl_Position = vec4(a_pos * u_toClip - 1.0, 0.0, 1.0);
}
`;

const FILL_FS = /* glsl */ `#version 300 es
precision mediump float;
uniform float u_value;
out vec4 outColor;
void main() { outColor = vec4(u_value, 0.0, 0.0, 1.0); }
`;

/** One blur pass. Horizontal samples the source bilinearly (it may be larger); vertical reads texels. */
const BLUR_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_outSize;
uniform float u_sigma;
uniform int u_radius;
uniform bool u_vertical;
out vec4 outColor;
void main() {
  float sum = 0.0;
  float total = 0.0;
  ivec2 srcSize = textureSize(u_src, 0);
  for (int i = -u_radius; i <= u_radius; i++) {
    float fi = float(i);
    float w = exp(-(fi * fi) / (2.0 * u_sigma * u_sigma));
    float v;
    if (u_vertical) {
      ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(0, i);
      p.y = clamp(p.y, 0, srcSize.y - 1);
      v = texelFetch(u_src, p, 0).r;
    } else {
      v = texture(u_src, (gl_FragCoord.xy + vec2(fi, 0.0)) / u_outSize).r;
    }
    sum += w * v;
    total += w;
  }
  outColor = vec4(sum / total, 0.0, 0.0, 1.0);
}
`;

export class MaskRenderer {
  private readonly fillProgram: WebGLProgram;
  private readonly fillU: Uniforms;
  private readonly blurProgram: WebGLProgram;
  private readonly blurU: Uniforms;
  private readonly vao: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly samples: number;
  readonly maxSide: number;
  private msaa: { framebuffer: WebGLFramebuffer; color: WebGLRenderbuffer; stencil: WebGLRenderbuffer; width: number; height: number } | null =
    null;
  /** Scratch masks for feathering, kept between masks so a drag allocates nothing. */
  private scratch: { hard?: RenderTarget | undefined; tmp?: RenderTarget | undefined } = {};

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.fillProgram = compileProgram(gl, FILL_VS, FILL_FS);
    this.fillU = uniforms(gl, this.fillProgram, ["u_toClip", "u_value"]);
    this.blurProgram = compileProgram(gl, FULLSCREEN_VS, BLUR_FS);
    this.blurU = uniforms(gl, this.blurProgram, ["u_src", "u_outSize", "u_sigma", "u_radius", "u_vertical"]);
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    if (!vao || !buffer) throw new Error("Could not create mask buffers");
    this.vao = vao;
    this.buffer = buffer;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const loc = gl.getAttribLocation(this.fillProgram, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    this.maxSide = Math.min(MASK_MAX_SIDE, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number);
  }

  /**
   * Draws the mask for a cut-out on a layer of the given size. The caller owns the result.
   * `reuse`, the layer's previous mask, is drawn into if it is the right size, so a drag
   * that reshapes a cut-out allocates nothing (allocating waits for the GPU).
   */
  build(cutout: Cutout, layerWidth: number, layerHeight: number, reuse?: RenderTarget): RenderTarget {
    const { gl } = this;
    const plan = maskPlan(layerWidth, layerHeight, cutout.feather, this.maxSide);
    const { width, height } = plan;
    const msaa = this.ensureMsaa(width, height);
    const fits = (t: RenderTarget | undefined, w: number, h: number): t is RenderTarget => !!t && t.width === w && t.height === h;
    // Without feathering the hard mask is the result; with it, a scratch kept between masks.
    const hard = plan.blur
      ? this.scratchTarget("hard", width, height)
      : fits(reuse, width, height)
        ? reuse
        : createRenderTarget(gl, width, height, gl.R8);

    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.fillProgram);
    gl.uniform2f(this.fillU.u_toClip!, (2 * plan.scaleX) / width, (2 * plan.scaleY) / height);
    gl.enable(gl.STENCIL_TEST);
    gl.stencilMask(0xff);

    const cover = flatten([
      { x: -1, y: -1 },
      { x: layerWidth + 1, y: -1 },
      { x: layerWidth + 1, y: layerHeight + 1 },
      { x: -1, y: layerHeight + 1 },
    ]);
    for (const region of cutout.regions) {
      if (!isDrawable(region)) continue;
      // Count windings into the stencil: front faces add, back faces subtract.
      gl.clearStencil(0);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.INCR_WRAP);
      gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.DECR_WRAP);
      gl.bufferData(gl.ARRAY_BUFFER, flatten(region.points), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, region.points.length);
      // Cover: write the region's value wherever the winding number is non-zero.
      gl.colorMask(true, true, true, true);
      gl.stencilFunc(gl.NOTEQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.uniform1f(this.fillU.u_value!, region.mode === "add" ? 1 : 0);
      gl.bufferData(gl.ARRAY_BUFFER, cover, gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, 4);
    }
    gl.disable(gl.STENCIL_TEST);

    // Resolve the samples into the hard mask.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, hard.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);

    if (!plan.blur) {
      gl.bindVertexArray(null);
      return hard;
    }

    const { width: bw, height: bh, sigma, radius } = plan.blur;
    const tmp = this.scratchTarget("tmp", bw, bh);
    const out = fits(reuse, bw, bh) ? reuse : createRenderTarget(gl, bw, bh, gl.R8);
    gl.useProgram(this.blurProgram);
    gl.uniform1i(this.blurU.u_src!, 0);
    gl.uniform2f(this.blurU.u_outSize!, bw, bh);
    gl.uniform1f(this.blurU.u_sigma!, sigma);
    gl.uniform1i(this.blurU.u_radius!, radius);
    gl.viewport(0, 0, bw, bh);
    gl.activeTexture(gl.TEXTURE0);
    for (const [src, dst, vertical] of [
      [hard, tmp, false],
      [tmp, out, true],
    ] as const) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, src.texture);
      gl.uniform1i(this.blurU.u_vertical!, vertical ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    return out;
  }

  /** A scratch mask of exactly this size, kept for the next mask (only the latest size). */
  private scratchTarget(role: "hard" | "tmp", width: number, height: number): RenderTarget {
    const t = this.scratch[role];
    if (t && t.width === width && t.height === height) return t;
    if (t) deleteRenderTarget(this.gl, t);
    this.scratch[role] = undefined;
    const fresh = createRenderTarget(this.gl, width, height, this.gl.R8);
    this.scratch[role] = fresh;
    return fresh;
  }

  /** A multisampled colour + stencil buffer at least `width` × `height`, reused between masks. */
  private ensureMsaa(width: number, height: number) {
    const { gl } = this;
    const m = this.msaa;
    if (m && m.width >= width && m.height >= height) return m;
    const w = Math.max(width, m?.width ?? 0);
    const h = Math.max(height, m?.height ?? 0);
    this.freeMsaa();
    const framebuffer = gl.createFramebuffer();
    const color = gl.createRenderbuffer();
    const stencil = gl.createRenderbuffer();
    if (!framebuffer || !color || !stencil) throw new Error("Could not create mask framebuffer");
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.R8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, stencil);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.STENCIL_INDEX8, w, h);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.STENCIL_ATTACHMENT, gl.RENDERBUFFER, stencil);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.msaa = { framebuffer, color, stencil, width: w, height: h };
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      this.freeMsaa();
      throw new Error(`Mask framebuffer incomplete: 0x${status.toString(16)}`);
    }
    return this.msaa;
  }

  private freeMsaa(): void {
    const m = this.msaa;
    if (!m) return;
    this.gl.deleteFramebuffer(m.framebuffer);
    this.gl.deleteRenderbuffer(m.color);
    this.gl.deleteRenderbuffer(m.stencil);
    this.msaa = null;
  }

  dispose(): void {
    this.freeMsaa();
    for (const t of Object.values(this.scratch)) if (t) deleteRenderTarget(this.gl, t);
    this.scratch = {};
    this.gl.deleteProgram(this.fillProgram);
    this.gl.deleteProgram(this.blurProgram);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteVertexArray(this.vao);
  }
}

function flatten(points: readonly Point[]): Float32Array {
  const out = new Float32Array(points.length * 2);
  points.forEach((q, i) => {
    out[i * 2] = q.x;
    out[i * 2 + 1] = q.y;
  });
  return out;
}
