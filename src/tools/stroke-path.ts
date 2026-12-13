/**
 * Turns pointer positions into evenly spaced brush dabs along a smoothed path.
 *
 * Smoothing: each point is used as the control point of a quadratic curve that runs from
 * the midpoint before it to the midpoint after it, so the path has no corners at pointer
 * samples. The path lags one sample behind the pointer until the stroke ends.
 *
 * Positions are document pixels. Pure math: no DOM, no GL.
 */

export interface DabPoint {
  readonly x: number;
  readonly y: number;
}

/** Distance between dabs as a fraction of the brush diameter. */
export const DAB_SPACING = 0.1;
/** The curve is walked in pieces this long (document px) to measure its length. */
const FLATTEN_STEP = 1;

export function dabSpacing(diameter: number): number {
  return Math.max(0.5, diameter * DAB_SPACING);
}

export class StrokePath {
  private readonly points: DabPoint[] = [];
  /** The end of the path drawn so far: dabs have been placed up to here. */
  private drawnTo: DabPoint | null = null;
  /** Distance along the path since the last dab. */
  private sinceDab = 0;

  constructor(private readonly spacing: number) {
    if (!(spacing > 0)) throw new Error("spacing must be positive");
  }

  /** Adds a pointer position and returns the new dabs. The first point is always a dab. */
  add(p: DabPoint): DabPoint[] {
    const last = this.points.at(-1);
    if (last && last.x === p.x && last.y === p.y) return [];
    this.points.push(p);
    const n = this.points.length;
    if (n === 1) {
      this.drawnTo = p;
      this.sinceDab = 0;
      return [p];
    }
    if (n === 2) return [];
    // Curve from the previous midpoint to the next, with the middle point as control.
    const a = this.points[n - 3]!;
    const c = this.points[n - 2]!;
    const b = this.points[n - 1]!;
    const end = mid(c, b);
    const start = n === 3 ? a : mid(a, c);
    return this.walk(start, c, end);
  }

  /** Finishes the path at the last pointer position and returns the remaining dabs. */
  end(): DabPoint[] {
    const n = this.points.length;
    if (n < 2 || !this.drawnTo) return [];
    const last = this.points[n - 1]!;
    const from = this.drawnTo;
    const out = this.walk(from, mid(from, last), last);
    this.drawnTo = last;
    return out;
  }

  /** Places dabs along a quadratic curve, carrying the leftover distance over. */
  private walk(p0: DabPoint, ctrl: DabPoint, p1: DabPoint): DabPoint[] {
    const out: DabPoint[] = [];
    const length = dist(p0, ctrl) + dist(ctrl, p1);
    const steps = Math.max(1, Math.ceil(length / FLATTEN_STEP));
    let prev = p0;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const q = quad(p0, ctrl, p1, t);
      let seg = dist(prev, q);
      let from = prev;
      while (this.sinceDab + seg >= this.spacing) {
        const k = (this.spacing - this.sinceDab) / seg;
        const dab = { x: from.x + (q.x - from.x) * k, y: from.y + (q.y - from.y) * k };
        out.push(dab);
        seg -= this.spacing - this.sinceDab;
        this.sinceDab = 0;
        from = dab;
      }
      this.sinceDab += seg;
      prev = q;
    }
    this.drawnTo = p1;
    return out;
  }
}

function mid(a: DabPoint, b: DabPoint): DabPoint {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function dist(a: DabPoint, b: DabPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function quad(p0: DabPoint, c: DabPoint, p1: DabPoint, t: number): DabPoint {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
  };
}
