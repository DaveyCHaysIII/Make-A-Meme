/**
 * WebGL2 compositor: draws a Doc into an offscreen render target, one full-canvas
 * pass per layer, ping-ponging between two targets. Colours stay premultiplied
 * throughout. The CPU reference in reference.ts mirrors this file.
 */
import type { Cutout } from "../model/cutout";
import type { Doc, ImageId, Layer, LayerId } from "../model/document";
import { invert, layerToDoc, type Affine } from "../model/transform";
import { isNeutral, POSTERIZE_MIN } from "../model/adjust";
import { ADJUST_GLSL, contrastFactor, hueMatrix } from "./adjust";
import { BLEND_GLSL, BLEND_INDEX } from "./blend";
import {
  compileProgram,
  createRenderTarget,
  createTexture,
  deleteRenderTarget,
  FULLSCREEN_VS,
  uniforms,
  type RenderTarget,
  type Uniforms,
} from "./gl";
import type { Rect } from "../model/cutout";
import { BrushRenderer, readTargetRect } from "./brush";
import { BOXED_PASS_MAX_SHARE, layerPassRect } from "./pass-rect";
import { MaskRenderer } from "./mask";
import { PaintImage } from "./paint-image";
import { premultiply, type RgbaImage } from "./pixels";

/**
 * Pixels for a layer: a decoded bitmap (already premultiplied), raw straight-alpha RGBA, or
 * a PaintImage that the brush and eraser change (premultiplied RGBA, or a 1-channel mask edit).
 */
export type LayerSource = ImageBitmap | RgbaImage | PaintImage;

export type SourceLookup = (id: ImageId) => LayerSource | undefined;

/**
 * The JPEG-ified copy of a layer's pixels (an image id the SourceLookup knows), or undefined
 * if there is none yet. Its colour replaces the layer's; the alpha stays the layer's own.
 */
export type JpegLookup = (layer: Layer) => ImageId | undefined;

/**
 * Options for one composite. Export and copy pass only `region` (the crop frame), so view
 * aids such as `ghost` never reach the user's image.
 */
export interface CompositeOptions {
  /** Shows the hidden part of this layer's cut-out at `alpha` (0..1), so it can be edited. */
  ghost?: { layerId: LayerId; alpha: number };
  /**
   * The part of the document to draw, in canvas pixels (whole numbers). It may reach past
   * the canvas: layers carry on there, over transparency. Default: the canvas.
   */
  region?: Rect;
}

const LAYER_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_dst;
uniform sampler2D u_src;
uniform sampler2D u_mask;
uniform bool u_hasMask;
uniform bool u_invertMask;
uniform sampler2D u_edit;  // eraser mask edit: 128/255 leaves the mask, below hides, above shows
uniform bool u_hasEdit;
uniform float u_ghost;   // 0..1: how much of the cut-out's hidden part to show (view only)
uniform mat3 u_docToLocal;
uniform vec2 u_srcSize;
uniform vec2 u_layerScale; // |scaleX|, |scaleY|: converts layer px to canvas px
uniform float u_opacity;
uniform int u_blendMode;
uniform sampler2D u_jpeg;  // JPEG-ified colour (premultiplied over black, opaque)
uniform bool u_hasJpeg;
uniform bool u_hasAdjust;
out vec4 outColor;
${BLEND_GLSL}
vec4 premulAt(vec2 local) {
  vec2 uv = local / u_srcSize;
  vec4 s = texture(u_src, uv);
  if (u_hasJpeg) s.rgb = min(texture(u_jpeg, uv).rgb, vec3(s.a));
  return s;
}
vec3 straightAt(vec2 local) {
  vec4 s = premulAt(local);
  return s.a > 0.0 ? s.rgb / s.a : vec3(0.0);
}
${ADJUST_GLSL}
void main() {
  vec4 dst = texelFetch(u_dst, ivec2(gl_FragCoord.xy), 0);
  vec2 local = (u_docToLocal * vec3(gl_FragCoord.xy, 1.0)).xy;
  // Distance to the nearest layer edge in canvas px gives a one-pixel anti-aliased edge.
  vec2 edge = min(local, u_srcSize - local) * u_layerScale;
  float cov = clamp(min(edge.x, edge.y) + 0.5, 0.0, 1.0);
  if (cov <= 0.0) { outColor = dst; return; }
  float mask = 1.0;
  if (u_hasMask) {
    mask = texture(u_mask, local / u_srcSize).r;
    if (u_invertMask) mask = 1.0 - mask;
  }
  if (u_hasEdit) {
    float e = texture(u_edit, local / u_srcSize).r * 255.0;
    mask = clamp(mask + (e - 128.0) / 127.0, 0.0, 1.0);
  }
  if (u_hasMask || u_hasEdit) mask += (1.0 - mask) * u_ghost;
  vec4 s = premulAt(local);
  if (u_hasAdjust && s.a > 0.0) s.rgb = adjustPixel(s.rgb / s.a, local) * s.a;
  vec4 src = s * (cov * mask * u_opacity);
  outColor = compositePremul(u_blendMode, dst, src);
}
`;

/** Converts premultiplied to straight 8-bit for readback/export. */
const UNPREMULTIPLY_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform ivec2 u_offset;
out vec4 outColor;
void main() {
  vec4 c = texelFetch(u_src, ivec2(gl_FragCoord.xy) + u_offset, 0);
  outColor = c.a > 0.0 ? vec4(clamp(c.rgb / c.a, 0.0, 1.0), clamp(c.a, 0.0, 1.0)) : vec4(0.0);
}
`;

/** Above this many canvas pixels (4096 × 4096), accumulate in 8-bit to save GPU memory. */
export const HALF_FLOAT_MAX_PIXELS = 4096 * 4096;

interface CachedMask {
  cutout: Cutout;
  width: number;
  height: number;
  target: RenderTarget;
}

interface CachedTexture {
  texture: WebGLTexture;
  source: LayerSource;
}

interface PaintTarget {
  image: PaintImage;
  target: RenderTarget;
}

export class Compositor {
  private readonly layerProgram: WebGLProgram;
  private readonly layerU: Uniforms;
  private readonly unpremulProgram: WebGLProgram;
  private readonly unpremulU: Uniforms;
  private readonly vao: WebGLVertexArrayObject;
  private readonly halfFloat: boolean;
  private readonly textures = new Map<ImageId, CachedTexture>();
  private readonly masks = new Map<LayerId, CachedMask>();
  /** GPU copies of PaintImages. While a stroke runs these are ahead of the CPU copy. */
  private readonly paintTargets = new Map<ImageId, PaintTarget>();
  private readonly maskRenderer: MaskRenderer;
  readonly brush: BrushRenderer;
  private targets: [RenderTarget, RenderTarget] | null = null;
  private result: RenderTarget | null = null;
  private _generation = 0;
  private _region: Rect = { x: 0, y: 0, width: 0, height: 0 };
  readonly maxTextureSize: number;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly lookup: SourceLookup,
    private readonly jpegLookup: JpegLookup = () => undefined,
  ) {
    this.layerProgram = compileProgram(gl, FULLSCREEN_VS, LAYER_FS);
    this.layerU = uniforms(gl, this.layerProgram, [
      "u_dst",
      "u_src",
      "u_mask",
      "u_hasMask",
      "u_invertMask",
      "u_edit",
      "u_hasEdit",
      "u_ghost",
      "u_docToLocal",
      "u_srcSize",
      "u_layerScale",
      "u_opacity",
      "u_blendMode",
      "u_jpeg",
      "u_hasJpeg",
      "u_hasAdjust",
      "u_brightness",
      "u_contrast",
      "u_hue",
      "u_hasHue",
      "u_saturation",
      "u_deepFry",
      "u_posterize",
    ]);
    this.unpremulProgram = compileProgram(gl, FULLSCREEN_VS, UNPREMULTIPLY_FS);
    this.unpremulU = uniforms(gl, this.unpremulProgram, ["u_src", "u_offset"]);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error("createVertexArray failed");
    this.vao = vao;
    // Half-float accumulation avoids banding when many layers stack. Fall back to 8-bit.
    this.halfFloat = !!gl.getExtension("EXT_color_buffer_float");
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.maskRenderer = new MaskRenderer(gl);
    this.brush = new BrushRenderer(gl);
  }

  /** Renders `doc` and returns the premultiplied result, or null for an empty document. */
  composite(doc: Doc, options: CompositeOptions = {}): RenderTarget | null {
    const { gl } = this;
    this._generation++;
    if (doc.width === 0 || doc.height === 0) return (this.result = null);
    const region = options.region ?? { x: 0, y: 0, width: doc.width, height: doc.height };
    if (!(region.width > 0 && region.height > 0)) return (this.result = null);
    this._region = region;
    let [a, b] = this.ensureTargets(region.width, region.height);
    this.updateMasks(doc);

    gl.bindVertexArray(this.vao);
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, region.width, region.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(this.layerProgram);
    gl.uniform1i(this.layerU.u_dst!, 0);
    gl.uniform1i(this.layerU.u_src!, 1);
    gl.uniform1i(this.layerU.u_mask!, 2);
    gl.uniform1i(this.layerU.u_edit!, 3);
    gl.uniform1i(this.layerU.u_jpeg!, 4);

    const area = region.width * region.height;
    for (const layer of doc.layers) {
      if (!layer.visible || layer.opacity <= 0) continue;
      const box = layerPassRect(layer, region);
      // Entirely outside what is drawn: nothing to do.
      if (!box) continue;
      const tex = this.textureFor(layer);
      if (!tex) continue;
      const ghost = options.ghost?.layerId === layer.id ? options.ghost.alpha : 0;
      if (box.width * box.height <= BOXED_PASS_MAX_SHARE * area) {
        // A small layer (a caption, a sticker) is drawn in its box only (speed pass): the
        // box is copied to the other target, which the shader reads as what lies below,
        // and the result stays in `a`, unchanged outside the box.
        const x1 = box.x + box.width;
        const y1 = box.y + box.height;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.framebuffer);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.framebuffer);
        gl.blitFramebuffer(box.x, box.y, x1, y1, box.x, box.y, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(box.x, box.y, box.width, box.height);
        this.drawLayer(layer, tex, b, a, ghost, region);
        gl.disable(gl.SCISSOR_TEST);
      } else {
        this.drawLayer(layer, tex, a, b, ghost, region);
        [a, b] = [b, a];
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    return (this.result = a);
  }

  /**
   * Counts composite() calls. A caller that caches lastResult checks this to tell whether
   * someone else (e.g. export) has composited since, replacing the result.
   */
  get generation(): number {
    return this._generation;
  }

  /** The target from the last composite() call. */
  get lastResult(): RenderTarget | null {
    return this.result;
  }

  /** The part of the document lastResult holds, in canvas pixels. */
  get lastRegion(): Rect {
    return this._region;
  }

  /** Composites `doc` and reads it back as straight-alpha RGBA, rows top to bottom. */
  readPixels(doc: Doc, options: CompositeOptions = {}): RgbaImage {
    const { gl } = this;
    const src = this.composite(doc, options);
    if (!src) return { width: 0, height: 0, data: new Uint8Array(0) };
    const out = createRenderTarget(gl, src.width, src.height, gl.RGBA8);
    try {
      gl.bindVertexArray(this.vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
      gl.viewport(0, 0, out.width, out.height);
      gl.useProgram(this.unpremulProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.texture);
      gl.uniform1i(this.unpremulU.u_src!, 0);
      gl.uniform2i(this.unpremulU.u_offset!, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const data = new Uint8Array(out.width * out.height * 4);
      gl.readPixels(0, 0, out.width, out.height, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return { width: out.width, height: out.height, data };
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      deleteRenderTarget(gl, out);
    }
  }

  /**
   * Composites `doc` and reads the straight-alpha colour of one canvas pixel, or null
   * outside the canvas.
   */
  samplePixel(doc: Doc, x: number, y: number): [number, number, number, number] | null {
    const { gl } = this;
    const px = Math.floor(x);
    const py = Math.floor(y);
    if (px < 0 || py < 0 || px >= doc.width || py >= doc.height) return null;
    const src = this.composite(doc);
    if (!src) return null;
    const out = createRenderTarget(gl, 1, 1, gl.RGBA8);
    try {
      gl.bindVertexArray(this.vao);
      gl.bindFramebuffer(gl.FRAMEBUFFER, out.framebuffer);
      gl.viewport(0, 0, 1, 1);
      gl.useProgram(this.unpremulProgram);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, src.texture);
      gl.uniform1i(this.unpremulU.u_src!, 0);
      gl.uniform2i(this.unpremulU.u_offset!, px, py);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const data = new Uint8Array(4);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, data);
      return [data[0]!, data[1]!, data[2]!, data[3]!];
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindVertexArray(null);
      deleteRenderTarget(gl, out);
    }
  }

  /** Deletes the GPU texture for an image that is no longer needed. */
  releaseImage(id: ImageId): void {
    const t = this.textures.get(id);
    if (t) this.gl.deleteTexture(t.texture);
    this.textures.delete(id);
    const p = this.paintTargets.get(id);
    if (p) deleteRenderTarget(this.gl, p.target);
    this.paintTargets.delete(id);
  }

  /**
   * The render target holding a PaintImage on the GPU, made from its CPU copy on first use
   * (or again after the graphics context was lost). The brush draws into it directly.
   */
  paintTarget(id: ImageId): RenderTarget | undefined {
    const image = this.lookup(id);
    if (!(image instanceof PaintImage)) return undefined;
    const cached = this.paintTargets.get(id);
    if (cached && cached.image === image) return cached.target;
    if (cached) deleteRenderTarget(this.gl, cached.target);
    this.paintTargets.delete(id);
    const { gl } = this;
    const target = createRenderTarget(gl, image.width, image.height, image.channels === 4 ? gl.RGBA8 : gl.R8);
    if (image.fill !== undefined) {
      const v = image.fill / 255;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.clearColor(v, v, v, v);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const format = image.channels === 4 ? gl.RGBA : gl.RED;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, image.width, image.height, format, gl.UNSIGNED_BYTE, image.data);
    }
    // Pixels that were only on a lost GPU copy are gone; the CPU copy is all there is.
    image.clearStale();
    this.paintTargets.set(id, { image, target });
    return target;
  }

  /**
   * Makes `dstId` (a PaintImage the size of the source, made with PaintImage.onGpu, or a
   * plain one for raw sources) a copy of image `srcId`, on the GPU where possible so
   * nothing has to wait for pixels to come back. Bitmaps stay premultiplied.
   */
  copyImage(srcId: ImageId, dstId: ImageId): void {
    const source = this.lookup(srcId);
    const dst = this.lookup(dstId);
    if (!source || !(dst instanceof PaintImage)) throw new Error("copyImage: missing image");
    if (!(source instanceof ImageBitmap) && !(source instanceof PaintImage)) {
      // Raw RGBA (tests, and no GPU round trip needed): premultiply on the CPU.
      dst.clearStale();
      dst.writeRect({ x: 0, y: 0, width: dst.width, height: dst.height }, Uint8Array.from(premultiply(source).data));
      return;
    }
    const { gl } = this;
    const srcFb = source instanceof PaintImage ? this.paintTarget(srcId)?.framebuffer : undefined;
    const tempFb = srcFb ? null : gl.createFramebuffer();
    const target = createRenderTarget(gl, dst.width, dst.height, dst.channels === 4 ? gl.RGBA8 : gl.R8);
    try {
      if (tempFb) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, tempFb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textureForSource(srcId, source as ImageBitmap), 0);
      }
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, srcFb ?? tempFb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer);
      gl.blitFramebuffer(0, 0, dst.width, dst.height, 0, 0, dst.width, dst.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    } finally {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (tempFb) gl.deleteFramebuffer(tempFb);
    }
    dst.markStale({ x: 0, y: 0, width: dst.width, height: dst.height });
    const old = this.paintTargets.get(dstId);
    if (old) deleteRenderTarget(gl, old.target);
    this.paintTargets.set(dstId, { image: dst, target });
  }

  /**
   * Reads back the stale tiles of a PaintImage under `rect` (all of it without one), so
   * its CPU copy can be read there. With `fromStrokeBase`, reads the pixels from before the
   * brush stroke in progress instead (for that stroke's undo).
   */
  syncTiles(id: ImageId, rect?: Rect, fromStrokeBase = false): void {
    const image = this.lookup(id);
    if (!(image instanceof PaintImage) || !image.hasStale) return;
    const cached = this.paintTargets.get(id);
    if (!cached || cached.image !== image) {
      image.clearStale();
      return;
    }
    for (const tile of image.staleTiles(rect)) {
      const px = fromStrokeBase ? this.brush.readBase(tile) : readTargetRect(this.gl, cached.target, tile, image.channels);
      if (!px) throw new Error("No brush stroke to read from");
      image.fillTile(tile, px);
    }
  }

  /**
   * Reads back up to `maxTiles` stale tiles of any PaintImage. Returns true if more are
   * left. Called while idle (never during a stroke), a few tiles per frame.
   */
  syncSome(maxTiles: number): boolean {
    if (this.brush.active) return true;
    let left = maxTiles;
    for (const [id, { image, target }] of this.paintTargets) {
      if (this.lookup(id) !== image) continue;
      for (const tile of image.staleTiles(undefined, left)) {
        image.fillTile(tile, readTargetRect(this.gl, target, tile, image.channels));
        left--;
      }
      if (left <= 0) break;
    }
    for (const { image } of this.paintTargets.values()) if (image.hasStale) return true;
    return false;
  }

  /** Copies `rect` of a PaintImage's CPU pixels to its GPU copy (after undo or redo). */
  uploadRect(id: ImageId, rect: Rect): void {
    const cached = this.paintTargets.get(id);
    if (!cached || cached.image !== this.lookup(id)) return;
    const { gl } = this;
    const { image } = cached;
    gl.bindTexture(gl.TEXTURE_2D, cached.target.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const format = image.channels === 4 ? gl.RGBA : gl.RED;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, rect.x, rect.y, rect.width, rect.height, format, gl.UNSIGNED_BYTE, image.readRect(rect));
  }

  private drawLayer(layer: Layer, tex: WebGLTexture, from: RenderTarget, to: RenderTarget, ghost: number, region: Rect): void {
    const { gl } = this;
    const inv = invert(layerToDoc(layer.transform, layer.width, layer.height));
    // Target pixel (0, 0) is canvas pixel (region.x, region.y).
    const m: Affine = [inv[0], inv[1], inv[2] + inv[0] * region.x + inv[1] * region.y, inv[3], inv[4], inv[5] + inv[3] * region.x + inv[4] * region.y];
    // GLSL mat3 is column-major.
    const mat3 = new Float32Array([m[0], m[3], 0, m[1], m[4], 0, m[2], m[5], 1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.framebuffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniformMatrix3fv(this.layerU.u_docToLocal!, false, mat3);
    gl.uniform2f(this.layerU.u_srcSize!, layer.width, layer.height);
    gl.uniform2f(this.layerU.u_layerScale!, Math.abs(layer.transform.scaleX), Math.abs(layer.transform.scaleY));
    gl.uniform1f(this.layerU.u_opacity!, layer.opacity);
    gl.uniform1i(this.layerU.u_blendMode!, BLEND_INDEX[layer.blendMode]);
    const mask = layer.cutout ? this.masks.get(layer.id) : undefined;
    gl.uniform1i(this.layerU.u_hasMask!, mask ? 1 : 0);
    gl.uniform1i(this.layerU.u_invertMask!, layer.cutout?.invert ? 1 : 0);
    gl.uniform1f(this.layerU.u_ghost!, Math.min(1, Math.max(0, ghost)));
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, mask ? mask.target.texture : null);
    const edit = layer.maskId ? this.paintTarget(layer.maskId) : undefined;
    gl.uniform1i(this.layerU.u_hasEdit!, edit ? 1 : 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, edit ? edit.texture : null);
    this.setFilters(layer);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Sets the adjustment and filter uniforms for a layer (see render/adjust.ts). */
  private setFilters(layer: Layer): void {
    const { gl } = this;
    const u = this.layerU;
    const f = layer.filters;
    const jpegId = f && f.jpeg > 0 ? this.jpegLookup(layer) : undefined;
    const jpegSource = jpegId ? this.lookup(jpegId) : undefined;
    const jpeg = jpegId && jpegSource && !(jpegSource instanceof PaintImage) ? this.textureForSource(jpegId, jpegSource) : undefined;
    gl.uniform1i(u.u_hasJpeg!, jpeg ? 1 : 0);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, jpeg ?? null);
    const a = layer.adjust;
    const on = !isNeutral(a) || (!!f && (f.deepFry > 0 || f.posterize >= POSTERIZE_MIN));
    gl.uniform1i(u.u_hasAdjust!, on ? 1 : 0);
    if (!on) return;
    gl.uniform1f(u.u_brightness!, a?.brightness ?? 0);
    gl.uniform1f(u.u_contrast!, contrastFactor(a?.contrast ?? 0));
    const hue = a?.hue ?? 0;
    gl.uniform1i(u.u_hasHue!, hue !== 0 ? 1 : 0);
    const m = hueMatrix(hue);
    // GLSL mat3 is column-major.
    gl.uniformMatrix3fv(u.u_hue!, false, new Float32Array([m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!]));
    gl.uniform1f(u.u_saturation!, a?.bw ? 0 : (a?.saturation ?? 1));
    gl.uniform1f(u.u_deepFry!, f?.deepFry ?? 0);
    gl.uniform1f(u.u_posterize!, f && f.posterize >= POSTERIZE_MIN ? f.posterize : 0);
  }

  /**
   * Reads an image's pixels back from the GPU, premultiplied, rows top to bottom (for
   * JPEG-ify). The GPU copies into a buffer in the background, so the main thread only
   * waits for the final copy out. Undefined for masks, missing images, or if the graphics
   * context is lost meanwhile.
   */
  async readImage(id: ImageId): Promise<RgbaImage | undefined> {
    const source = this.lookup(id);
    if (!source) return undefined;
    if (!(source instanceof ImageBitmap) && !(source instanceof PaintImage)) return premultiply(source);
    if (source instanceof PaintImage && source.channels !== 4) return undefined;
    const { gl } = this;
    const { width, height } = source;
    const target = source instanceof PaintImage ? this.paintTarget(id) : undefined;
    const fb = target ? null : gl.createFramebuffer();
    const buffer = gl.createBuffer();
    let sync: WebGLSync | null = null;
    try {
      if (fb) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.textureForSource(id, source as ImageBitmap), 0);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target!.framebuffer);
      }
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, width * height * 4, gl.STREAM_READ);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      // Poll between frames until the GPU has finished the copy.
      for (;;) {
        if (gl.isContextLost() || !sync) return undefined;
        const status = gl.clientWaitSync(sync, 0, 0);
        if (status === gl.WAIT_FAILED) return undefined;
        if (status !== gl.TIMEOUT_EXPIRED) break;
        await new Promise((r) => setTimeout(r, 4));
      }
      const data = new Uint8Array(width * height * 4);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, data);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      return { width, height, data };
    } finally {
      if (!gl.isContextLost()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (fb) gl.deleteFramebuffer(fb);
        gl.deleteBuffer(buffer);
        if (sync) gl.deleteSync(sync);
      }
    }
  }

  /**
   * Redraws the masks of layers whose cut-out changed since the last frame, and frees the
   * masks of layers that no longer have one. The model is immutable, so a changed cut-out
   * is a different object.
   */
  private updateMasks(doc: Doc): void {
    const seen = new Set<LayerId>();
    for (const layer of doc.layers) {
      if (!layer.cutout || !layer.visible) continue;
      seen.add(layer.id);
      const cached = this.masks.get(layer.id);
      if (cached && cached.cutout === layer.cutout && cached.width === layer.width && cached.height === layer.height) continue;
      // The old mask is drawn over when it is the right size: a Scissors drag allocates nothing.
      this.masks.delete(layer.id);
      let target: RenderTarget;
      try {
        target = this.maskRenderer.build(layer.cutout, layer.width, layer.height, cached?.target);
      } catch (err) {
        if (cached) deleteRenderTarget(this.gl, cached.target);
        throw err;
      }
      if (cached && cached.target !== target) deleteRenderTarget(this.gl, cached.target);
      this.masks.set(layer.id, { cutout: layer.cutout, width: layer.width, height: layer.height, target });
    }
    for (const [id, m] of this.masks) {
      if (seen.has(id)) continue;
      deleteRenderTarget(this.gl, m.target);
      this.masks.delete(id);
    }
  }

  /** Draws the mask for a cut-out and reads it back: for tests against the CPU reference. */
  readMask(cutout: Cutout, width: number, height: number): { width: number; height: number; data: Uint8Array } {
    const { gl } = this;
    const t = this.maskRenderer.build(cutout, width, height);
    try {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.framebuffer);
      // R8 targets can always be read as RGBA bytes.
      const rgba = new Uint8Array(t.width * t.height * 4);
      gl.readPixels(0, 0, t.width, t.height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      const data = new Uint8Array(t.width * t.height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4]!;
      return { width: t.width, height: t.height, data };
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      deleteRenderTarget(gl, t);
    }
  }

  private textureFor(layer: Layer): WebGLTexture | undefined {
    const source = this.lookup(layer.imageId);
    if (!source) return undefined;
    if (source instanceof PaintImage) return source.channels === 4 ? this.paintTarget(layer.imageId)?.texture : undefined;
    return this.textureForSource(layer.imageId, source);
  }

  private textureForSource(id: ImageId, source: ImageBitmap | RgbaImage): WebGLTexture {
    const cached = this.textures.get(id);
    if (cached && cached.source === source) return cached.texture;
    if (cached) this.gl.deleteTexture(cached.texture);

    const { gl } = this;
    const texture = createTexture(gl);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (source instanceof ImageBitmap) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } else {
      const p = premultiply(source);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, p.width, p.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, p.data);
    }
    this.textures.set(id, { texture, source });
    return texture;
  }

  private ensureTargets(width: number, height: number): [RenderTarget, RenderTarget] {
    const { gl } = this;
    const t = this.targets;
    if (t && t[0].width === width && t[0].height === height) return t;
    if (t) t.forEach((x) => deleteRenderTarget(gl, x));
    this.targets = null;
    this.result = null;

    // Half-float avoids banding but doubles memory, so only use it up to HALF_FLOAT_MAX_PIXELS.
    // If an allocation fails anyway, fall back to 8-bit before giving up.
    const formats = this.halfFloat && width * height <= HALF_FLOAT_MAX_PIXELS ? [gl.RGBA16F, gl.RGBA8] : [gl.RGBA8];
    let lastError: unknown;
    for (const format of formats) {
      let first: RenderTarget | undefined;
      try {
        first = createRenderTarget(gl, width, height, format);
        this.targets = [first, createRenderTarget(gl, width, height, format)];
        return this.targets;
      } catch (err) {
        if (first) deleteRenderTarget(gl, first);
        lastError = err;
      }
    }
    throw lastError;
  }

  dispose(): void {
    const { gl } = this;
    this.targets?.forEach((x) => deleteRenderTarget(gl, x));
    this.textures.forEach((t) => gl.deleteTexture(t.texture));
    this.textures.clear();
    this.masks.forEach((m) => deleteRenderTarget(gl, m.target));
    this.masks.clear();
    this.paintTargets.forEach((p) => deleteRenderTarget(gl, p.target));
    this.paintTargets.clear();
    this.maskRenderer.dispose();
    this.brush.dispose();
    gl.deleteProgram(this.layerProgram);
    gl.deleteProgram(this.unpremulProgram);
    gl.deleteVertexArray(this.vao);
  }
}
