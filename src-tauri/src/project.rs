//! Project files (`.meme`, M8): the page packs and unpacks them; Rust only picks paths and
//! moves bytes. The page may write only the project's own file: one the user picked in the
//! Save project dialog, or one they opened (dialog, drop or double-click).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The open project's file, once it has one.
#[derive(Default)]
pub struct ProjectTarget(pub Mutex<Option<PathBuf>>);

/// A project opened by double-clicking it (passed on the command line), until the page asks.
#[derive(Default)]
pub struct LaunchFile(pub Mutex<Option<PathBuf>>);

pub const EXTENSION: &str = "meme";

/// Whether `path` names a project file, by extension.
pub fn is_project(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case(EXTENSION))
}

/// The path to save as: as picked, or with `.meme` added (Linux dialogs don't add it).
pub fn with_project_extension(path: &Path) -> PathBuf {
    if is_project(path) {
        path.to_path_buf()
    } else {
        let mut name = path.as_os_str().to_owned();
        name.push(".meme");
        PathBuf::from(name)
    }
}

/// The first command-line argument that is an existing project file.
pub fn launch_project(args: impl IntoIterator<Item = String>) -> Option<PathBuf> {
    args.into_iter().skip(1).map(PathBuf::from).find(|p| is_project(p) && p.is_file())
}

/// Writes the project next to its file first, then moves it into place, so a failed save
/// (a full disk) never leaves a half-written project behind.
pub fn write_project(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut temp = path.as_os_str().to_owned();
    temp.push(".saving");
    let temp = PathBuf::from(temp);
    std::fs::write(&temp, bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    std::fs::rename(&temp, path).map_err(|e| {
        let _ = std::fs::remove_file(&temp);
        format!("Couldn't save {}: {e}", path.display())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_meme_only_when_missing() {
        assert_eq!(with_project_extension(Path::new("/m/icon")), PathBuf::from("/m/icon.meme"));
        assert_eq!(with_project_extension(Path::new("/m/icon.MEME")), PathBuf::from("/m/icon.MEME"));
        assert_eq!(with_project_extension(Path::new("/m/icon.png")), PathBuf::from("/m/icon.png.meme"));
    }

    #[test]
    fn finds_a_project_on_the_command_line() {
        let dir = std::env::temp_dir().join(format!("make-a-meme-launch-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("icon.meme");
        std::fs::write(&file, b"zip").unwrap();
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(launch_project(args(&["app", "--flag", file.to_str().unwrap()])), Some(file.clone()));
        assert_eq!(launch_project(args(&["app", dir.join("missing.meme").to_str().unwrap()])), None);
        assert_eq!(launch_project(args(&[file.to_str().unwrap()])), None, "argument 0 is the app itself");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn replaces_the_file_whole() {
        let path = std::env::temp_dir().join(format!("make-a-meme-project-test-{}.meme", std::process::id()));
        std::fs::write(&path, b"old project").unwrap();
        write_project(&path, b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        let mut temp = path.as_os_str().to_owned();
        temp.push(".saving");
        assert!(!PathBuf::from(temp).exists());
        std::fs::remove_file(&path).unwrap();
    }
}
