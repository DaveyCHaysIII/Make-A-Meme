import { decodeImage, type ImageStore } from "./images";
import { makeThumbnail, type FileEntry, type FileLibrary } from "./files";

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif|ico)$/i;

export function isImageFile(file: File): boolean {
  return file.type.startsWith("image/") || isImageName(file.name);
}

/** Whether a file name has an image extension. */
export function isImageName(name: string): boolean {
  return IMAGE_EXT.test(name);
}

export function layerNameFromFile(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "Image";
}

export interface ImportResult {
  added: FileEntry[];
  failed: string[];
}

/** Decodes the files, in order, and adds them to the Files library. */
export async function importToLibrary(
  files: readonly File[],
  library: FileLibrary,
  images: ImageStore,
  maxSide: number,
  onThumb: () => void,
): Promise<ImportResult> {
  const added: FileEntry[] = [];
  const failed: string[] = [];

  for (const file of files) {
    if (!isImageFile(file)) {
      failed.push(file.name);
      continue;
    }
    try {
      const bitmap = await decodeImage(file, maxSide);
      const entry = library.add({
        name: layerNameFromFile(file.name),
        imageId: images.add(bitmap),
        width: bitmap.width,
        height: bitmap.height,
      });
      added.push(entry);
      // Thumbnails are cosmetic: generate them without holding up the import.
      makeThumbnail(bitmap)
        .then((url) => {
          // Removed before its thumbnail was ready: nothing will show or free it.
          if (!library.setThumb(entry.id, url)) return URL.revokeObjectURL(url);
          onThumb();
        })
        .catch(() => {});
    } catch {
      failed.push(file.name);
    }
  }
  return { added, failed };
}
