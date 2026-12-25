//! The system clipboard: images in and out, and files copied in the file manager. Only OS
//! work: the page draws and decodes; this moves raw RGBA pixels and file paths.

use std::path::PathBuf;
use std::sync::Mutex;

use arboard::{Clipboard, ImageData};

/// One clipboard handle for the whole session. On Linux the app has to stay the clipboard's
/// owner to keep serving a copied image to other apps, so the handle must outlive the copy.
#[derive(Default)]
pub struct SystemClipboard(Mutex<Option<Clipboard>>);

impl SystemClipboard {
    fn with<T>(&self, f: impl FnOnce(&mut Clipboard) -> Result<T, String>) -> Result<T, String> {
        let mut slot = self.0.lock().map_err(|e| e.to_string())?;
        if slot.is_none() {
            *slot = Some(Clipboard::new().map_err(|e| format!("The clipboard isn't available: {e}"))?);
        }
        f(slot.as_mut().expect("set above"))
    }
}

/// Largest image taken from or put on the clipboard, in pixels: 16k × 16k.
pub const MAX_PIXELS: usize = 16384 * 16384;

/// An image as the page reads it: width and height (little-endian u32 each), then
/// straight-alpha RGBA rows, top to bottom.
pub fn pack_image(width: usize, height: usize, rgba: &[u8]) -> Result<Vec<u8>, String> {
    if width == 0 || height == 0 || width.saturating_mul(height) > MAX_PIXELS {
        return Err(format!("The clipboard image is too large or empty ({width} × {height})"));
    }
    if rgba.len() != width * height * 4 {
        return Err("The clipboard image's size doesn't match its pixels".into());
    }
    let mut out = Vec::with_capacity(8 + rgba.len());
    out.extend_from_slice(&u32::try_from(width).map_err(|e| e.to_string())?.to_le_bytes());
    out.extend_from_slice(&u32::try_from(height).map_err(|e| e.to_string())?.to_le_bytes());
    out.extend_from_slice(rgba);
    Ok(out)
}

/// A number that changes whenever anything is put on the clipboard, by any app: Windows'
/// clipboard sequence number. None where the system has no such counter (Linux), and the
/// page then compares the picture itself.
pub fn stamp() -> Option<u32> {
    #[cfg(windows)]
    {
        clipboard_win::seq_num().map(|n| n.get())
    }
    #[cfg(not(windows))]
    {
        None
    }
}

impl SystemClipboard {
    /// Files copied in the file manager (an empty list when there are none).
    pub fn files(&self) -> Result<Vec<PathBuf>, String> {
        self.with(|c| Ok(c.get().file_list().unwrap_or_default()))
    }

    /// The clipboard image, packed by `pack_image`, or nothing when it holds no image.
    pub fn read_image(&self) -> Result<Option<Vec<u8>>, String> {
        self.with(|c| match c.get_image() {
            Ok(image) => pack_image(image.width, image.height, &image.bytes).map(Some),
            Err(arboard::Error::ContentNotAvailable) => Ok(None),
            Err(e) => Err(format!("Couldn't read the clipboard: {e}")),
        })
    }

    /// Puts straight-alpha RGBA pixels on the clipboard as an image.
    pub fn write_image(&self, width: usize, height: usize, rgba: Vec<u8>) -> Result<(), String> {
        if width == 0 || height == 0 || width.saturating_mul(height) > MAX_PIXELS || rgba.len() != width * height * 4 {
            return Err(format!("Can't copy an image of {width} × {height} with {} bytes", rgba.len()));
        }
        self.with(|c| {
            c.set_image(ImageData { width, height, bytes: rgba.into() })
                .map_err(|e| format!("Couldn't copy to the clipboard: {e}"))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packs_width_height_then_pixels() {
        let packed = pack_image(2, 1, &[1, 2, 3, 4, 5, 6, 7, 8]).unwrap();
        assert_eq!(&packed[..8], &[2, 0, 0, 0, 1, 0, 0, 0]);
        assert_eq!(&packed[8..], &[1, 2, 3, 4, 5, 6, 7, 8]);
    }

    #[test]
    fn refuses_empty_mismatched_or_huge_images() {
        assert!(pack_image(0, 1, &[]).is_err());
        assert!(pack_image(2, 2, &[0; 4]).is_err());
        assert!(pack_image(MAX_PIXELS, 2, &[]).is_err());
    }
}
