/**
 * Speed benchmark (M7 speed pass): cold start, interactions on a 4K canvas, and export.
 *
 *   npm run bench            # builds unminified into .bench/, serves it, prints a table
 *   npm run bench -- --profile   # also writes a CPU profile per interaction to .bench/
 *   npm run bench -- --gpu       # uses this machine's GPU instead of software GL
 *
 * It measures the **main thread**: the JavaScript, layout and GL calls each frame costs,
 * from Chrome's own task counters. That is what keeps the UI at 60 fps or not, since the
 * GPU works in parallel on another process. In a container without a GPU, WebGL runs in
 * software (SwiftShader), so GPU time here means nothing; only a real build on a real PC
 * (the QA steps) can show the GPU's share. A frame's budget at 60 fps is 16.7 ms.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type CDPSession, type Page } from "@playwright/test";

const PORT = 4174;
const URL = `http://localhost:${PORT}`;
const OUT = ".bench";
const W = 3840;
const H = 2160;
const profile = process.argv.includes("--profile");
const realGpu = process.argv.includes("--gpu");

interface Hooks {
  [name: string]: (...args: unknown[]) => unknown;
}

function run(cmd: string, args: string[], wait: boolean): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: wait ? "inherit" : "pipe", shell: process.platform === "win32" });
    if (!wait) return resolve(child);
    child.on("exit", (code) => (code === 0 ? resolve(child) : reject(new Error(`${cmd} ${args.join(" ")} failed (${code})`))));
  });
}

async function waitForServer(): Promise<void> {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(URL)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("preview server didn't start");
}

const call = (page: Page, name: string, ...args: unknown[]) =>
  page.evaluate(
    ([n, a]) => ((window as unknown as { __makeAMeme: Hooks }).__makeAMeme[n as string]!(...(a as unknown[])) as unknown),
    [name, args] as const,
  );

/** Waits until two frames have been drawn, so a requested render has run. */
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

/** WebGL calls that make the page wait for the GPU process: each one stalls the main thread. */
const SYNC_CALLS = ["getError", "checkFramebufferStatus", "readPixels", "getParameter", "clientWaitSync", "finish", "getProgramParameter", "getShaderParameter"];

/** Counts the sync WebGL calls the page makes (installed before the app loads). */
function countSyncCalls(names: string[]): void {
  const counts: Record<string, number> = {};
  (window as unknown as { __syncCalls: Record<string, number> }).__syncCalls = counts;
  const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const name of names) {
    const original = proto[name]!;
    counts[name] = 0;
    proto[name] = function (this: unknown, ...args: unknown[]) {
      counts[name]! += 1;
      return original.apply(this, args);
    };
  }
}

interface Sample {
  task: number;
  script: number;
  layout: number;
  sync: number;
}

async function sample(page: Page, cdp: CDPSession): Promise<Sample> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const m = (name: string) => (metrics.find((x) => x.name === name)?.value ?? 0) * 1000;
  const sync = await page.evaluate(() => Object.values((window as unknown as { __syncCalls: Record<string, number> }).__syncCalls).reduce((a, b) => a + b, 0));
  return { task: m("TaskDuration"), script: m("ScriptDuration"), layout: m("LayoutDuration") + m("RecalcStyleDuration"), sync };
}

interface Result {
  name: string;
  steps: number;
  /** Main-thread time per step, all of it, less an idle frame's. */
  perStepMs: number;
  maxStepMs: number;
  scriptMs: number;
  layoutMs: number;
  /** Sync WebGL calls per step. */
  syncCalls: number;
}

/**
 * Runs `steps` steps of an interaction, each followed by a drawn frame, and reports the
 * main-thread time per step less the cost of an idle frame.
 */
async function measure(
  page: Page,
  cdp: CDPSession,
  name: string,
  steps: number,
  step: (i: number) => Promise<void>,
  idle: Pick<Result, "perStepMs" | "scriptMs" | "layoutMs" | "syncCalls">,
): Promise<Result> {
  if (profile) {
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
  }
  const start = await sample(page, cdp);
  let max = 0;
  let last = start;
  for (let i = 0; i < steps; i++) {
    await step(i);
    await frames(page);
    const now = await sample(page, cdp);
    max = Math.max(max, now.task - last.task - idle.perStepMs);
    last = now;
  }
  if (profile) {
    const { profile: p } = await cdp.send("Profiler.stop");
    writeFileSync(`${OUT}/${name.replace(/[^a-z0-9]+/gi, "-")}.cpuprofile`, JSON.stringify(p));
  }
  const per = (k: keyof Sample) => (last[k] - start[k]) / steps;
  return {
    name,
    steps,
    perStepMs: per("task") - idle.perStepMs,
    maxStepMs: max,
    scriptMs: per("script") - idle.scriptMs,
    layoutMs: per("layout") - idle.layoutMs,
    syncCalls: per("sync") - idle.syncCalls,
  };
}

/** Stops the benchmark if a crop drag didn't reach its handle, so it can't time nothing. */
async function expectCropWidth(page: Page, ok: (width: number) => boolean, what: string): Promise<void> {
  const crop = (await call(page, "crop")) as { width: number } | null;
  if (!crop || !ok(crop.width)) throw new Error(`The crop frame didn't change as expected after ${what}: ${JSON.stringify(crop)}`);
}

async function canvasPoint(page: Page, x: number, y: number): Promise<[number, number]> {
  const box = (await page.getByTestId("canvas").boundingBox())!;
  const view = (await call(page, "view")) as { zoom: number; offsetX: number; offsetY: number };
  return [box.x + x * view.zoom + view.offsetX, box.y + y * view.zoom + view.offsetY];
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await run("npx", ["vite", "build", "--minify", "false", "--outDir", `${OUT}/dist`, "--emptyOutDir", "--logLevel", "warn"], true);
  const server = await run("npx", ["vite", "preview", "--outDir", `${OUT}/dist`, "--port", String(PORT), "--strictPort"], false);
  try {
    await waitForServer();
    const browser = await chromium.launch(
      realGpu ? { headless: false } : { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
    );
    const results: Result[] = [];
    const notes: string[] = [];

    // ---- cold start ------------------------------------------------------------------
    const starts: number[] = [];
    for (let i = 0; i < 5; i++) {
      const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
      const p = await ctx.newPage();
      const t0 = Date.now();
      await p.goto(URL);
      await p.waitForFunction(() => (window as unknown as { __makeAMeme?: unknown }).__makeAMeme && document.querySelector("[data-testid=status]"));
      await frames(p);
      starts.push(Date.now() - t0);
      await ctx.close();
    }
    starts.sort((a, b) => a - b);
    notes.push(`Cold start (page load to first frame, browser build): median ${starts[2]} ms, worst ${starts[4]} ms`);

    // ---- the 4K document -------------------------------------------------------------
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(countSyncCalls, SYNC_CALLS);
    await page.goto(URL);
    await page.waitForFunction(() => !!(window as unknown as { __makeAMeme?: unknown }).__makeAMeme);
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Performance.enable");
    await call(page, "newDocument", W, H);
    await call(page, "addNoiseLayer", W, H, "photo");
    await call(page, "addNoiseLayer", 1600, 1200, "sticker");
    await call(page, "addTextLayer", { text: "TOP TEXT", style: { size: 160 }, transform: { x: W / 2, y: 200, scaleX: 1, scaleY: 1, rotation: 0 } });
    await call(page, "addTextLayer", { text: "BOTTOM TEXT", style: { size: 160 }, transform: { x: W / 2, y: H - 200, scaleX: 1, scaleY: 1, rotation: 0 } });
    // Adjusted, so every frame runs the adjustment shader on the 4K photo.
    await call(page, "selectLayer", "photo");
    await page.getByTestId("hue-value").click();
    await page.getByTestId("hue-value-input").fill("40");
    await page.keyboard.press("Enter");
    await frames(page);

    const zero = { perStepMs: 0, scriptMs: 0, layoutMs: 0, syncCalls: 0 };
    const idleMs = await measure(page, cdp, "idle frame", 20, async () => {}, zero);
    notes.push(`An idle frame (no input, plus the benchmark's own calls): ${idleMs.perStepMs.toFixed(1)} ms, subtracted from the rows`);

    const box = (await page.getByTestId("canvas").boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;

    await page.mouse.move(cx, cy);
    results.push(await measure(page, cdp, "zoom (wheel)", 30, async (i) => page.mouse.wheel(0, i < 15 ? -100 : 100), idleMs));

    results.push(
      await measure(page, cdp, "pan (middle drag)", 30, async (i) => {
        if (i === 0) await page.mouse.down({ button: "middle" });
        await page.mouse.move(cx + i * 6, cy + i * 3);
        if (i === 29) await page.mouse.up({ button: "middle" });
      }, idleMs),
    );

    await page.keyboard.press("v");
    await call(page, "selectLayer", "sticker");
    const [sx, sy] = await canvasPoint(page, W / 2, H / 2);
    results.push(
      await measure(page, cdp, "move a layer (Move drag)", 30, async (i) => {
        if (i === 0) {
          await page.mouse.move(sx, sy);
          await page.mouse.down();
        }
        await page.mouse.move(sx + i * 5, sy + i * 2);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );

    await call(page, "selectLayer", "photo");
    const slider = (await page.getByTestId("saturation-slider").boundingBox())!;
    results.push(
      await measure(page, cdp, "adjust (Saturation slider drag)", 30, async (i) => {
        const y = slider.y + slider.height / 2;
        if (i === 0) {
          await page.mouse.move(slider.x + 10, y);
          await page.mouse.down();
        }
        await page.mouse.move(slider.x + 10 + (i * (slider.width - 20)) / 29, y);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );

    await page.keyboard.press("b");
    const [bx, by] = await canvasPoint(page, 600, 1400);
    results.push(
      await measure(page, cdp, "paint (Brush stroke)", 30, async (i) => {
        if (i === 0) {
          await page.mouse.move(bx, by);
          await page.mouse.down();
        }
        await page.mouse.move(bx + i * 8, by - i * 4);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );

    await page.keyboard.press("t");
    await page.mouse.click(...(await canvasPoint(page, W / 2, H / 2 + 300)));
    results.push(await measure(page, cdp, "type text (per key)", 30, async (i) => page.keyboard.type("ABCDEFGHIJ"[i % 10]!), idleMs));
    await page.keyboard.press("Escape");

    await page.keyboard.press("c");
    // Fit, then zoom out, so the frame's handles are clear of the panels (earlier steps
    // zoomed and panned) and there is room to drag the frame out past the canvas.
    await page.keyboard.press("Control+0");
    await page.keyboard.press("Control+-");
    await frames(page);
    const handle = (await page.getByTestId("crop-handle-se").boundingBox())!;
    results.push(
      await measure(page, cdp, "crop frame (handle drag)", 30, async (i) => {
        if (i === 0) {
          await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
          await page.mouse.down();
        }
        await page.mouse.move(handle.x - i * 6, handle.y - i * 3);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );
    await expectCropWidth(page, (w) => w < W, "the handle drag");
    // Out past the canvas, into the transparent area around it: the case that used to remake
    // the GPU's buffers on every frame.
    const out = (await page.getByTestId("crop-handle-se").boundingBox())!;
    results.push(
      await measure(page, cdp, "crop frame (dragged out past the canvas)", 30, async (i) => {
        if (i === 0) {
          await page.mouse.move(out.x + out.width / 2, out.y + out.height / 2);
          await page.mouse.down();
        }
        await page.mouse.move(out.x + out.width / 2 + i * 12, out.y + out.height / 2 + i * 6);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );

    await expectCropWidth(page, (w) => w > W, "the drag out past the canvas");
    // Scissors: a closed shape on the sticker, then a point dragged (the cut-out updates live).
    await page.keyboard.press("s");
    await call(page, "selectLayer", "sticker");
    const pts: [number, number][] = [
      [W / 2 - 500, H / 2 - 400],
      [W / 2 + 500, H / 2 - 400],
      [W / 2 + 500, H / 2 + 400],
      [W / 2 - 500, H / 2 + 400],
    ];
    for (const [x, y] of pts) await page.mouse.click(...(await canvasPoint(page, x, y)));
    await page.mouse.click(...(await canvasPoint(page, pts[0]![0], pts[0]![1])));
    await frames(page);
    const [px, py] = await canvasPoint(page, pts[1]![0], pts[1]![1]);
    results.push(
      await measure(page, cdp, "cut-out (Scissors point drag)", 30, async (i) => {
        if (i === 0) {
          await page.mouse.move(px, py);
          await page.mouse.down();
        }
        await page.mouse.move(px + i * 4, py + i * 3);
        if (i === 29) await page.mouse.up();
      }, idleMs),
    );

    // ---- export ----------------------------------------------------------------------
    await call(page, "timeExport", "png");
    const png = (await call(page, "timeExport", "png")) as { readMs: number; encodeMs: number };
    const jpeg = (await call(page, "timeExport", "jpeg")) as { readMs: number; encodeMs: number };
    notes.push(
      `Export 4K: PNG ${Math.round(png.readMs + png.encodeMs)} ms (read-back ${Math.round(png.readMs)} ms, in software GL), JPEG ${Math.round(jpeg.readMs + jpeg.encodeMs)} ms`,
    );

    await browser.close();

    console.log("\nMain-thread time per step on a 3840 × 2160 canvas (budget 16.7 ms a frame):\n");
    console.log("| Interaction | JavaScript | style + layout | all main thread | worst step | sync GL calls |");
    console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
    const ms = (v: number) => `${Math.max(0, v).toFixed(1)} ms`;
    for (const r of results) {
      console.log(`| ${r.name} | ${ms(r.scriptMs)} | ${ms(r.layoutMs)} | ${ms(r.perStepMs)} | ${ms(r.maxStepMs)} | ${Math.max(0, r.syncCalls).toFixed(1)} |`);
    }
    console.log("\n\"All main thread\" includes waiting for the GPU, which in software GL (this container) is most of it.");
    console.log("");
    for (const n of notes) console.log(`- ${n}`);
    if (profile) console.log(`\nCPU profiles: ${OUT}/*.cpuprofile (open in Chrome DevTools → Performance)`);
  } finally {
    server.kill();
  }
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
