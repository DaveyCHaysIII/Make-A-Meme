/**
 * Project files (M8, ADR 10): the document as plain data, for `project.json` in a `.meme`
 * zip. Everything the app can recreate is stored as settings; pixels only where nothing else
 * can rebuild them (imported images, Brush paint, Eraser masks), as PNGs the app names.
 *
 * Rules (ADR 10):
 * - A setting missing from a file means its default ("as before"), so additions need no
 *   new format version.
 * - Settings this version doesn't know are kept (in `unknown`) and written back on save.
 * - FORMAT is raised only for a change that isn't an addition, with an upgrade step in
 *   UPGRADES from the version before.
 *
 * Pure data: no DOM, no WebGL.
 */
import { clampAdjustments, clampFilters, type Adjustments, type Filters } from "./adjust";
import type { CropFrame } from "./crop";
import { MAX_FEATHER, type CutRegion, type Cutout } from "./cutout";
import { BLEND_MODES, type BlendMode, type Doc, type ImageId, type Layer } from "./document";
import { sanitizeTextStyle, DEFAULT_TEXT_STYLE, type TextStyle } from "./text";
import type { Transform } from "./transform";

/** The format this app writes. */
export const FORMAT = 1;

type Json = Record<string, unknown>;

/**
 * Upgrade steps: UPGRADES[n] turns a format-n project into format n + 1. Empty while there
 * is only format 1.
 */
const UPGRADES: Readonly<Record<number, (p: Json) => Json>> = {};

/** A Files panel entry in a project. */
export interface ProjectFile {
  readonly id: string;
  readonly name: string;
  /** The image's name in the zip. */
  readonly image: string;
}

/** What a project holds, ready for the app to load its images into. */
export interface LoadedProject {
  /**
   * The document. Image layers' `imageId` and `maskId` are the image names in the zip until
   * the app swaps in real ids. Text layers have no image yet (`imageId` ""): the app draws it.
   */
  readonly doc: Doc;
  readonly files: readonly ProjectFile[];
  /** Every image name the project refers to. */
  readonly images: readonly string[];
  /** The file was written by a newer format: some of it may not show. */
  readonly newer: boolean;
  /** Top-level settings this version doesn't know, written back on save. */
  readonly unknown?: Json;
}

/** What to write: the document, the Files panel, and how each image is named in the zip. */
export interface ProjectToSave {
  readonly doc: Doc;
  readonly files: readonly { readonly id: string; readonly name: string; readonly imageId: ImageId }[];
  readonly app: string;
  /** Top-level settings kept from the file that was opened. */
  readonly unknown?: Json;
}

const LAYER_KEYS = new Set([
  "kind", "id", "name", "visible", "opacity", "blendMode", "transform", "unknown",
  "image", "width", "height", "cutout", "mask", "file", "adjust", "filters",
  "text", "style", "boxWidth", "maxWidth", "anchor",
]);
const TOP_KEYS = new Set(["format", "app", "canvas", "crop", "layers", "files"]);

/** Thrown for a file that isn't a project this app can read at all. */
export class ProjectError extends Error {}

/** The project as JSON-ready data. `imageName` gives each image its name in the zip. */
export function toProject(p: ProjectToSave, imageName: (id: ImageId) => string): Json {
  const layers = p.doc.layers.map((l) => {
    const base: Json = {
      ...(l.unknown ?? {}),
      kind: l.kind,
      id: l.id,
      name: l.name,
      visible: l.visible,
      opacity: l.opacity,
      blendMode: l.blendMode,
      transform: { ...l.transform },
      width: l.width,
      height: l.height,
      ...(l.adjust ? { adjust: { ...l.adjust } } : {}),
      ...(l.filters ? { filters: { ...l.filters } } : {}),
    };
    if (l.kind === "text") {
      return {
        ...base,
        text: l.text,
        style: { ...l.style },
        anchor: l.anchor,
        ...(l.boxWidth !== undefined ? { boxWidth: l.boxWidth } : {}),
        ...(l.maxWidth !== undefined ? { maxWidth: l.maxWidth } : {}),
      };
    }
    return {
      ...base,
      image: imageName(l.imageId),
      ...(l.maskId ? { mask: imageName(l.maskId) } : {}),
      ...(l.cutout ? { cutout: structuredClone(l.cutout) } : {}),
      ...(l.fileId ? { file: l.fileId } : {}),
    };
  });
  return {
    ...(p.unknown ?? {}),
    format: FORMAT,
    app: p.app,
    canvas: { width: p.doc.width, height: p.doc.height },
    ...(p.doc.crop ? { crop: { ...p.doc.crop } } : {}),
    layers,
    files: p.files.map((f) => ({ id: f.id, name: f.name, image: imageName(f.imageId) })),
  };
}

/** Reads a project's data, upgrading an older format and filling in defaults. */
export function fromProject(data: unknown): LoadedProject {
  if (!isObject(data) || typeof data.format !== "number" || !Number.isInteger(data.format) || data.format < 1) {
    throw new ProjectError("This isn't a Make-A-Meme project");
  }
  let p: Json = data;
  for (let v = p.format as number; v < FORMAT; v++) {
    const step = UPGRADES[v];
    if (!step) throw new ProjectError(`Can't read projects of format ${v}`);
    p = { ...step(p), format: v + 1 };
  }
  const newer = (p.format as number) > FORMAT;
  const canvas = isObject(p.canvas) ? p.canvas : {};
  const width = whole(canvas.width, 0);
  const height = whole(canvas.height, 0);
  const images = new Set<string>();
  const layers: Layer[] = [];
  const ids = new Set<string>();
  for (const raw of Array.isArray(p.layers) ? p.layers : []) {
    const layer = readLayer(raw, images, ids);
    if (layer) layers.push(layer);
  }
  const files: ProjectFile[] = [];
  for (const raw of Array.isArray(p.files) ? p.files : []) {
    if (!isObject(raw) || typeof raw.image !== "string" || !raw.image) continue;
    images.add(raw.image);
    files.push({ id: text(raw.id, `file-${files.length + 1}`), name: text(raw.name, "Image"), image: raw.image });
  }
  const crop = readCrop(p.crop);
  const doc: Doc = { width, height, layers, ...(crop ? { crop } : {}) };
  return { doc, files, images: [...images], newer, ...unknownOf(p, TOP_KEYS) };
}

function readLayer(raw: unknown, images: Set<string>, ids: Set<string>): Layer | null {
  if (!isObject(raw)) return null;
  let id = text(raw.id, "");
  if (!id || ids.has(id)) id = `layer-loaded-${ids.size + 1}`;
  ids.add(id);
  const base = {
    id,
    name: text(raw.name, "Layer"),
    visible: raw.visible !== false,
    opacity: clamp01(raw.opacity, 1),
    blendMode: (BLEND_MODES as readonly string[]).includes(raw.blendMode as string) ? (raw.blendMode as BlendMode) : "normal",
    transform: readTransform(raw.transform),
    width: whole(raw.width, 1, 1),
    height: whole(raw.height, 1, 1),
    ...(isObject(raw.adjust) ? { adjust: readAdjust(raw.adjust) } : {}),
    ...(isObject(raw.filters) ? { filters: readFilters(raw.filters) } : {}),
    ...unknownOf(raw, LAYER_KEYS),
  };
  if (raw.kind === "text") {
    return {
      ...base,
      kind: "text",
      text: typeof raw.text === "string" ? raw.text : "",
      style: sanitizeTextStyle({ ...DEFAULT_TEXT_STYLE, ...(isObject(raw.style) ? (raw.style as Partial<TextStyle>) : {}) }),
      anchor: raw.anchor === "bottom" ? "bottom" : "top",
      ...(positive(raw.boxWidth) ? { boxWidth: raw.boxWidth as number } : {}),
      ...(positive(raw.maxWidth) ? { maxWidth: raw.maxWidth as number } : {}),
      imageId: "",
    };
  }
  // An image layer, or a kind from a newer app this one can't draw: skipped.
  if (raw.kind !== "image" || typeof raw.image !== "string" || !raw.image) return null;
  images.add(raw.image);
  const mask = typeof raw.mask === "string" && raw.mask ? raw.mask : undefined;
  if (mask) images.add(mask);
  const cutout = readCutout(raw.cutout);
  return {
    ...base,
    kind: "image",
    imageId: raw.image,
    ...(mask ? { maskId: mask } : {}),
    ...(cutout ? { cutout } : {}),
    ...(typeof raw.file === "string" && raw.file ? { fileId: raw.file } : {}),
  };
}

function readTransform(raw: unknown): Transform {
  const t = isObject(raw) ? raw : {};
  return {
    x: num(t.x, 0),
    y: num(t.y, 0),
    scaleX: nonZero(t.scaleX),
    scaleY: nonZero(t.scaleY),
    rotation: num(t.rotation, 0),
  };
}

function readAdjust(raw: Json): Adjustments {
  return clampAdjustments({
    brightness: num(raw.brightness, 0),
    contrast: num(raw.contrast, 0),
    saturation: num(raw.saturation, 1),
    hue: num(raw.hue, 0),
    bw: raw.bw === true,
  });
}

function readFilters(raw: Json): Filters {
  return clampFilters({ deepFry: num(raw.deepFry, 0), jpeg: num(raw.jpeg, 0), posterize: num(raw.posterize, 0) });
}

function readCutout(raw: unknown): Cutout | undefined {
  if (!isObject(raw) || !Array.isArray(raw.regions)) return undefined;
  const regions: CutRegion[] = [];
  for (const r of raw.regions) {
    if (!isObject(r) || !Array.isArray(r.points)) continue;
    const points = r.points
      .filter(isObject)
      .map((pt) => ({ x: num(pt.x, NaN), y: num(pt.y, NaN) }))
      .filter((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y));
    if (points.length >= 3) regions.push({ mode: r.mode === "subtract" ? "subtract" : "add", points });
  }
  if (!regions.length) return undefined;
  return { regions, feather: Math.min(MAX_FEATHER, Math.max(0, num(raw.feather, 0))), invert: raw.invert === true };
}

function readCrop(raw: unknown): CropFrame | undefined {
  if (!isObject(raw)) return undefined;
  const width = whole(raw.width, 0);
  const height = whole(raw.height, 0);
  if (width < 1 || height < 1) return undefined;
  return { x: Math.round(num(raw.x, 0)), y: Math.round(num(raw.y, 0)), width, height, enabled: raw.enabled !== false };
}

function unknownOf(raw: Json, known: ReadonlySet<string>): { unknown?: Json } {
  const extra: Json = {};
  for (const [k, v] of Object.entries(raw)) if (!known.has(k)) extra[k] = v;
  // A layer saved by this version may carry what it kept from a newer one.
  if (isObject(raw.unknown)) Object.assign(extra, raw.unknown);
  return Object.keys(extra).length ? { unknown: extra } : {};
}

function isObject(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const whole = (v: unknown, fallback: number, min = 0) => Math.max(min, Math.round(num(v, fallback)));
const clamp01 = (v: unknown, fallback: number) => Math.min(1, Math.max(0, num(v, fallback)));
const nonZero = (v: unknown) => {
  const n = num(v, 1);
  return n === 0 ? 1 : n;
};
const positive = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > 0;
const text = (v: unknown, fallback: string) => (typeof v === "string" && v ? v : fallback);
