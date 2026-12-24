/**
 * Times frames on the GPU with WebGL timer queries, where the browser offers them
 * (EXT_disjoint_timer_query_webgl2; WebView2 on Windows does, software GL doesn't). Used
 * only while frame timing is on (Ctrl+Shift+F). Results arrive a few frames late and
 * are read without waiting for the GPU.
 */

interface TimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

export class GpuTimer {
  private readonly ext: TimerExt | null;
  private readonly pending: WebGLQuery[] = [];
  private current: WebGLQuery | null = null;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExt | null;
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    if (!this.ext || this.current || this.pending.length > 4) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.current = q;
  }

  end(): void {
    if (!this.ext || !this.current) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.pending.push(this.current);
    this.current = null;
  }

  /** Calls `report` with each finished timing (ms), oldest first. */
  poll(report: (ms: number) => void): void {
    const { gl, ext } = this;
    if (!ext) return;
    // A disjoint event (e.g. the GPU clocked down) makes the pending timings meaningless.
    const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length) {
      const q = this.pending[0]!;
      if (!(gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) as boolean)) break;
      const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
      this.pending.shift();
      gl.deleteQuery(q);
      if (!disjoint) report(ns / 1e6);
    }
  }

  dispose(): void {
    for (const q of this.pending) this.gl.deleteQuery(q);
    this.pending.length = 0;
    if (this.current) this.gl.deleteQuery(this.current);
    this.current = null;
  }
}
