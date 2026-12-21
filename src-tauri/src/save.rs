//! Saving the finished meme: the system Save dialog picks a path, and the page's encoded
//! PNG or JPEG is written there. Only the path the user just picked can be written.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The path picked in the last Save dialog, until the page writes it.
#[derive(Default)]
pub struct SaveTarget(pub Mutex<Option<PathBuf>>);

/// The formats the app saves, by extension.
pub const EXTENSIONS: [&str; 3] = ["png", "jpg", "jpeg"];

/// The path to write: as picked, or with `.png` added when it has no image extension
/// (Linux dialogs don't add the filter's extension).
pub fn with_image_extension(path: &Path) -> PathBuf {
    let known = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()));
    if known {
        path.to_path_buf()
    } else {
        let mut name = path.as_os_str().to_owned();
        name.push(".png");
        PathBuf::from(name)
    }
}

/// Writes `bytes` to the picked path, then forgets it so it can't be written again.
pub fn write_target(target: &mut Option<PathBuf>, bytes: &[u8]) -> Result<PathBuf, String> {
    let path = target.take().ok_or("No save location was picked")?;
    std::fs::write(&path, bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_png_only_when_the_extension_is_missing() {
        assert_eq!(with_image_extension(Path::new("/m/meme")), PathBuf::from("/m/meme.png"));
        assert_eq!(with_image_extension(Path::new("/m/meme.JPG")), PathBuf::from("/m/meme.JPG"));
        assert_eq!(with_image_extension(Path::new("/m/meme.jpeg")), PathBuf::from("/m/meme.jpeg"));
        assert_eq!(with_image_extension(Path::new("/m/meme.v2")), PathBuf::from("/m/meme.v2.png"));
    }

    #[test]
    fn writes_only_the_picked_path_once() {
        let path = std::env::temp_dir().join(format!("make-a-meme-save-test-{}.png", std::process::id()));
        let mut target = Some(path.clone());
        assert_eq!(write_target(&mut target, b"png").unwrap(), path);
        assert_eq!(std::fs::read(&path).unwrap(), b"png");
        assert!(write_target(&mut target, b"again").is_err());
        std::fs::remove_file(path).unwrap();
    }
}
