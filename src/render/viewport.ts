/**
 * Draws the composited document to the screen: neutral surround, a checkerboard
 * behind transparent areas, and the document scaled to fit.
 */
import { compileProgram, FULLSCREEN_VS, uniforms, type RenderTarget, type Uniforms } from "./gl";
import type { ViewState } from "./view";
import type { Rect } from "../model/cutout";

/** Where the composite sits in the document, and what to show as exported (#102). */
export interface ScreenFrame {
  /** The part of the document the texture holds, canvas px. */
  readonly region: { readonly x: number; readonly y: number };
  /** What export takes, canvas px. */
  readonly output: Rect;
  /** 0..1: how much darker everything outside `output` is drawn. */
  readonly dim: number;
  /**
   * Changes whenever the texture's pixels change (the compositor's generation). While it
   * stays the same, the mipmaps made for it are kept rather than made again every frame.
   */
  readonly version?: number;
}

/** Neutral grey shown around the document. */
export const SURROUND_RGB: readonly [number, number, number] = [0x3a / 255, 0x3c / 255, 0x41 / 255];

const SCREEN_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_doc;
uniform bool u_hasDoc;
uniform vec2 u_regionOrigin; // canvas px of the texture's top-left corner
uniform vec2 u_docSize;      // the texture's size, canvas px
uniform vec4 u_output;       // what export takes (x, y, w, h), canvas px
uniform float u_dim;         // 0..1: how much darker the rest is drawn
uniform vec2 u_screenSize;
uniform vec2 u_offset;   // screen position (y down, device px) of the canvas's top-left corner
uniform float u_scale;   // device px per doc px
uniform vec3 u_surround;
out vec4 outColor;
void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_screenSize.y - gl_FragCoord.y);
  vec2 doc = (screen - u_offset) / u_scale;
  if (!u_hasDoc) {
    outColor = vec4(u_surround, 1.0);
    return;
  }
  vec2 t = doc - u_regionOrigin;
  bool inRegion = t.x >= 0.0 && t.y >= 0.0 && t.x < u_docSize.x && t.y < u_docSize.y;
  vec4 c = inRegion ? texture(u_doc, t / u_docSize) : vec4(0.0);
  vec2 o = doc - u_output.xy;
  if (o.x >= 0.0 && o.y >= 0.0 && o.x < u_output.z && o.y < u_output.w) {
    // What gets exported: over a checkerboard where it's transparent.
    vec2 cell = floor((screen - u_offset) / 8.0);
    float checker = mod(cell.x + cell.y, 2.0) < 1.0 ? 1.0 : 0.8;
    outColor = vec4(c.rgb + vec3(checker) * (1.0 - c.a), 1.0);
    return;
  }
  // The rest (off the canvas, or cropped out): darkened, over the surround (#102).
  outColor = vec4(u_surround * (1.0 - c.a) + c.rgb * (1.0 - u_dim), 1.0);
}
`;

export class ScreenRenderer {
  private readonly program: WebGLProgram;
  private readonly u: Uniforms;
  /** The texture and version the mipmaps were last made for. */
  private mipmapped: { texture: WebGLTexture; version: number } | null = null;
  private readonly vao: WebGLVertexArrayObject;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly canvas: HTMLCanvasElement,
  ) {
    this.program = compileProgram(gl, FULLSCREEN_VS, SCREEN_FS);
    this.u = uniforms(gl, this.program, [
      "u_doc",
      "u_hasDoc",
      "u_docSize",
      "u_regionOrigin",
      "u_output",
      "u_dim",
      "u_screenSize",
      "u_offset",
      "u_scale",
      "u_surround",
    ]);
    const vao = gl.createVertexArray();
    if (!vao) throw new Error("createVertexArray failed");
    this.vao = vao;
  }

  /** Resizes the drawing buffer to the element's size. Returns the device pixel ratio used. */
  syncSize(): number {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return dpr;
  }

  /**
   * Draws `doc`, the composite of `frame.region`. Only `frame.output` (what export takes) is
   * drawn as it is; the rest is darkened by `frame.dim` (#102).
   */
  draw(doc: RenderTarget | null, view: ViewState, frame?: ScreenFrame): void {
    const { gl } = this;
    const dpr = this.syncSize();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.uniform1i(this.u.u_hasDoc!, doc ? 1 : 0);
    gl.uniform2f(this.u.u_screenSize!, this.canvas.width, this.canvas.height);
    gl.uniform3f(this.u.u_surround!, SURROUND_RGB[0], SURROUND_RGB[1], SURROUND_RGB[2]);
    if (doc) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, doc.texture);
      // Zoomed out, sample from mipmaps so detail averages instead of aliasing.
      if (view.zoom * dpr < 1) {
        const version = frame?.version;
        if (version === undefined || this.mipmapped?.texture !== doc.texture || this.mipmapped.version !== version) {
          gl.generateMipmap(gl.TEXTURE_2D);
          this.mipmapped = version === undefined ? null : { texture: doc.texture, version };
        }
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      // Zoomed far in, show crisp pixels rather than a blur.
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, view.zoom * dpr >= 2 ? gl.NEAREST : gl.LINEAR);
      gl.uniform1i(this.u.u_doc!, 0);
      gl.uniform2f(this.u.u_docSize!, doc.width, doc.height);
      const region = frame?.region ?? { x: 0, y: 0 };
      const out = frame?.output ?? { x: region.x, y: region.y, width: doc.width, height: doc.height };
      gl.uniform2f(this.u.u_regionOrigin!, region.x, region.y);
      gl.uniform4f(this.u.u_output!, out.x, out.y, out.width, out.height);
      gl.uniform1f(this.u.u_dim!, frame?.dim ?? 0);
      gl.uniform2f(this.u.u_offset!, view.offsetX * dpr, view.offsetY * dpr);
      gl.uniform1f(this.u.u_scale!, view.zoom * dpr);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
}
