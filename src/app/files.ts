/**
 * The Files panel's contents: every image brought into this session. Files hold their
 * pixels in the ImageStore, so a file can be placed as a layer any number of times.
 */
import type { ImageId } from "../model/document";
import { newId } from "./images";

export interface FileEntry {
  readonly id: string;
  readonly name: string;
  readonly imageId: ImageId;
  readonly width: number;
  readonly height: number;
  /** Object URL of a small preview, once generated. */
  readonly thumbUrl?: string;
}

export const THUMB_SIZE = 96;

export class FileLibrary {
  private entries: FileEntry[] = [];

  get list(): readonly FileEntry[] {
    return this.entries;
  }

  get(id: string): FileEntry | undefined {
    return this.entries.find((f) => f.id === id);
  }

  byImage(imageId: ImageId): FileEntry | undefined {
    return this.entries.find((f) => f.imageId === imageId);
  }

  usesImage(imageId: ImageId): boolean {
    return this.entries.some((f) => f.imageId === imageId);
  }

  add(entry: Omit<FileEntry, "id">): FileEntry {
    const file: FileEntry = { ...entry, id: newId("file") };
    this.entries = [...this.entries, file];
    return file;
  }

  remove(id: string): FileEntry | undefined {
    const file = this.get(id);
    if (file) this.entries = this.entries.filter((f) => f.id !== id);
    return file;
  }

  /** Empties the panel (opening a project), returning what it held. */
  clear(): FileEntry[] {
    const old = this.entries;
    this.entries = [];
    return old;
  }

    /** Puts a removed file back at `index` (undo). */
  insert(file: FileEntry, index: number): void {
    if (this.get(file.id)) return;
    const i = Math.max(0, Math.min(index, this.entries.length));
    this.entries = [...this.entries.slice(0, i), file, ...this.entries.slice(i)];
  }

  /** Stores a file's thumbnail. Returns false if the file is gone (removed meanwhile). */
  setThumb(id: string, thumbUrl: string): boolean {
    if (!this.get(id)) return false;
    this.entries = this.entries.map((f) => (f.id === id ? { ...f, thumbUrl } : f));
    return true;
  }
}

/** Renders a small PNG preview of a bitmap and returns an object URL for it. */
export async function makeThumbnail(bitmap: ImageBitmap): Promise<string> {
  const k = Math.min(1, (THUMB_SIZE * 2) / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * k));
  const h = Math.max(1, Math.round(bitmap.height * k));
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  return URL.createObjectURL(await canvas.convertToBlob({ type: "image/png" }));
}
