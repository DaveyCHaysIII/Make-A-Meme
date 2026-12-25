/**
 * Building and reading a `.meme` project (M8, ADR 10) from the app's state: which images go
 * in the zip under which names, and loading them back into the image store.
 */
import { fromProject, toProject, type LoadedProject } from "../model/project";
import type { Doc, ImageId, Layer } from "../model/document";
import type { LayerSource } from "../render/compositor";
import { PaintImage } from "../render/paint-image";
import { maskToPng, packProject, pngToBitmap, pngToMask, sourceToPng, unpackProject } from "./project-file";

export interface ProjectSources {
  readonly doc: Doc;
  readonly files: readonly { readonly id: string; readonly name: string; readonly imageId: ImageId }[];
  readonly app: string;
  readonly unknown?: Record<string, unknown>;
  image(id: ImageId): LayerSource | undefined;
  /** Brings a PaintImage's CPU copy up to date with the GPU. */
  sync(id: ImageId): void;
}

/** Packs the project: `project.json` plus one PNG per image it needs. */
export async function buildProject(p: ProjectSources): Promise<Blob> {
  const names = new Map<ImageId, string>();
  const masks = new Set<ImageId>();
  let images = 0;
  let maskCount = 0;
  const name = (id: ImageId, mask: boolean) => {
    let n = names.get(id);
    if (!n) {
      n = mask ? `masks/${++maskCount}.png` : `images/${++images}.png`;
      names.set(id, n);
      if (mask) masks.add(id);
    }
    return n;
  };
  // Files first, so a layer placed from a file shares its image.
  for (const f of p.files) name(f.imageId, false);
  for (const l of p.doc.layers) {
    if (l.kind !== "image") continue;
    name(l.imageId, false);
    if (l.maskId) name(l.maskId, true);
  }
  const pngs = new Map<string, Uint8Array>();
  for (const [id, n] of names) {
    const source = p.image(id);
    if (!source) throw new Error(`An image is missing (${n})`);
    if (source instanceof PaintImage) p.sync(id);
    pngs.set(n, masks.has(id) && source instanceof PaintImage ? await maskToPng(source) : await sourceToPng(source));
  }
  const data = toProject({ doc: p.doc, files: p.files, app: p.app, ...(p.unknown ? { unknown: p.unknown } : {}) }, (id) => names.get(id)!);
  return packProject(data, pngs);
}

/** A project read from a file, with its pictures decoded but not yet in the image store. */
export interface ReadProject {
  readonly project: LoadedProject;
  /** By zip name. Masks are 1-channel PaintImages; the rest bitmaps. */
  readonly sources: ReadonlyMap<string, LayerSource>;
  /** Zip names the file refers to but doesn't contain, or couldn't be decoded. */
  readonly missing: readonly string[];
}

/** Reads a `.meme` file. Throws ProjectFileError or ProjectError if it can't be read at all. */
export async function readProject(bytes: Uint8Array): Promise<ReadProject> {
  const { data, entries } = unpackProject(bytes);
  const project = fromProject(data);
  const maskNames = new Set(project.doc.layers.flatMap((l) => (l.kind === "image" && l.maskId ? [l.maskId] : [])));
  const sources = new Map<string, LayerSource>();
  const missing: string[] = [];
  for (const n of project.images) {
    const png = entries.get(n);
    try {
      if (!png) throw new Error("missing");
      sources.set(n, maskNames.has(n) ? await pngToMask(png) : await pngToBitmap(png));
    } catch {
      missing.push(n);
    }
  }
  return { project, sources, missing };
}

/** The layers with their zip names swapped for image store ids (`ids`), dropping missing masks. */
export function withImageIds(layers: readonly Layer[], ids: ReadonlyMap<string, ImageId>): Layer[] {
  return layers.map((l) => {
    if (l.kind !== "image") return l;
    const { maskId, ...rest } = l;
    const mask = maskId ? ids.get(maskId) : undefined;
    return { ...rest, imageId: ids.get(l.imageId) ?? l.imageId, ...(mask ? { maskId: mask } : {}) };
  });
}
