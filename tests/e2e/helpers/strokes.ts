/**
 * Recorded strokes for brush tests: pointer positions (document px) as a mouse reports
 * them, uneven spacing included. Deterministic, so golden images stay stable.
 */
import { dabSpacing, StrokePath } from "../../../src/tools/stroke-path";
import { apply, invert, layerToDoc, type Transform } from "../../../src/model/transform";

export type Pt = { x: number; y: number };

/** A wavy left-to-right stroke whose samples bunch up and spread out like a real drag. */
export function wave(x0: number, x1: number, y: number, amp: number): Pt[] {
  const pts: Pt[] = [];
  let t = 0;
  let i = 0;
  while (t <= 1) {
    pts.push({ x: x0 + (x1 - x0) * t, y: y + amp * Math.sin(t * Math.PI * 3) });
    t += 0.02 + 0.03 * ((i++ * 7) % 5) / 4;
  }
  pts.push({ x: x1, y: y + amp * Math.sin(Math.PI * 3) });
  return pts;
}

/** A loop that crosses itself, so overlapping dabs in one stroke are tested. */
export function loop(cx: number, cy: number, r: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * Math.PI * 2.4;
    pts.push({ x: cx + r * Math.cos(a) + i * 0.6, y: cy + r * Math.sin(a) });
  }
  return pts;
}

/** The dabs the tool places for these points, in the layer's own pixels. */
export function dabsFor(points: Pt[], size: number, transform: Transform, width: number, height: number): Pt[] {
  const path = new StrokePath(dabSpacing(size));
  const doc = [...points.flatMap((p) => path.add(p)), ...path.end()];
  const toLocal = invert(layerToDoc(transform, width, height));
  return doc.map((p) => {
    const [x, y] = apply(toLocal, p.x, p.y);
    return { x, y };
  });
}

/** The layer → document linear part used for dab shapes. */
export function toDocLinear(transform: Transform, width: number, height: number): [number, number, number, number] {
  const m = layerToDoc(transform, width, height);
  return [m[0], m[1], m[3], m[4]];
}
