//! Icons of projects, scripts, tools and apps.
//!
//! An item's `icon` is a short string:
//!
//! - `image:<file>`: a picture the user chose, copied into the data folder's
//!   `images/` (so it survives the original being moved, and the git backup
//!   carries it). Files CortX writes there are named `icon-<uuid>.<ext>`.
//! - anything else: an emoji (or a couple of letters), drawn as text.
//!
//! The pictures are read back as `data:` URLs: small files, read once and
//! cached by the interface.

use base64::Engine;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

/// The prefix of an icon that is a picture.
pub const IMAGE_PREFIX: &str = "image:";
/// A picture bigger than this is refused: an icon is drawn at 40 px.
pub const MAX_ICON_BYTES: u64 = 5 * 1024 * 1024;
const FILE_PREFIX: &str = "icon-";

/// The picture kinds an icon can be, by extension, with their MIME type.
const KINDS: &[(&str, &str)] = &[
    ("png", "image/png"),
    ("jpg", "image/jpeg"),
    ("jpeg", "image/jpeg"),
    ("webp", "image/webp"),
    ("gif", "image/gif"),
    ("svg", "image/svg+xml"),
    ("ico", "image/x-icon"),
    ("bmp", "image/bmp"),
    ("avif", "image/avif"),
];

fn mime_of(ext: &str) -> Option<&'static str> {
    let ext = ext.to_ascii_lowercase();
    KINDS.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m)
}

fn ext_of_mime(mime: &str) -> Option<&'static str> {
    let mime = mime.to_ascii_lowercase();
    KINDS.iter().find(|(_, m)| *m == mime).map(|(e, _)| *e)
}

fn extension(path: &Path) -> Option<String> {
    path.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase())
}

/// The file an `image:` icon names, or `None` (an emoji, or a name that is
/// not a bare file name — never a way out of the folder).
pub fn image_file(icon: &str) -> Option<&str> {
    let name = icon.strip_prefix(IMAGE_PREFIX)?;
    let bare = !name.is_empty() && !name.contains(['/', '\\']) && name != "." && name != "..";
    bare.then_some(name)
}

fn store(images_dir: &Path, bytes: &[u8], ext: &str) -> Result<String, String> {
    if bytes.is_empty() {
        return Err("The picture is empty.".into());
    }
    if bytes.len() as u64 > MAX_ICON_BYTES {
        return Err(format!("The picture is too big for an icon (over {} MB).", MAX_ICON_BYTES / 1024 / 1024));
    }
    fs::create_dir_all(images_dir).map_err(|e| e.to_string())?;
    let name = format!("{FILE_PREFIX}{}.{ext}", uuid::Uuid::new_v4());
    fs::write(images_dir.join(&name), bytes).map_err(|e| e.to_string())?;
    Ok(format!("{IMAGE_PREFIX}{name}"))
}

/// Copy a picture into `images_dir`; returns the icon (`image:<file>`).
pub fn import_file(images_dir: &Path, source: &Path) -> Result<String, String> {
    let ext = extension(source).filter(|e| mime_of(e).is_some()).ok_or_else(|| {
        format!(
            "Not a picture CortX can use as an icon: {} (PNG, JPEG, WebP, GIF, SVG, ICO, BMP or AVIF).",
            source.display()
        )
    })?;
    let size = fs::metadata(source).map_err(|e| e.to_string())?.len();
    if size > MAX_ICON_BYTES {
        return Err(format!("The picture is too big for an icon (over {} MB).", MAX_ICON_BYTES / 1024 / 1024));
    }
    let bytes = fs::read(source).map_err(|e| e.to_string())?;
    store(images_dir, &bytes, &ext)
}

/// Store a picture given as base64 (pasted or dropped); returns the icon.
pub fn import_data(images_dir: &Path, base64: &str, mime: &str) -> Result<String, String> {
    let ext = ext_of_mime(mime).ok_or_else(|| format!("Not a picture CortX can use as an icon: {mime}."))?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64.trim())
        .map_err(|e| e.to_string())?;
    store(images_dir, &bytes, ext)
}

/// A picture file as a `data:` URL.
pub fn data_url(path: &Path) -> Result<String, String> {
    let ext = extension(path).unwrap_or_default();
    let mime = mime_of(&ext).ok_or_else(|| format!("Not a picture: {}", path.display()))?;
    let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size > MAX_ICON_BYTES {
        return Err(format!("The picture is too big for an icon (over {} MB).", MAX_ICON_BYTES / 1024 / 1024));
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// An `image:` icon's picture as a `data:` URL.
pub fn read(images_dir: &Path, icon: &str) -> Result<String, String> {
    let file = image_file(icon).ok_or_else(|| format!("Not a picture icon: {icon}"))?;
    data_url(&images_dir.join(file))
}

/// Where a project usually keeps its logo, most telling first.
const CANDIDATES: &[&str] = &[
    "icon.png",
    "icon.svg",
    "logo.png",
    "logo.svg",
    "favicon.svg",
    "favicon.png",
    "favicon.ico",
    "public/icon.png",
    "public/icon.svg",
    "public/logo.png",
    "public/logo.svg",
    "public/favicon.svg",
    "public/favicon.png",
    "public/favicon.ico",
    "public/apple-touch-icon.png",
    "static/favicon.png",
    "static/favicon.svg",
    "static/favicon.ico",
    "app/icon.png",
    "app/icon.svg",
    "app/favicon.ico",
    "src/app/icon.png",
    "src/app/favicon.ico",
    "assets/icon.png",
    "assets/logo.png",
    "assets/logo.svg",
    "src/assets/logo.png",
    "src/assets/logo.svg",
    "resources/icon.png",
    "build/icon.png",
    "src-tauri/icons/icon.png",
    "src-tauri/icons/128x128.png",
    "docs/logo.png",
    "docs/logo.svg",
    ".github/logo.png",
    ".github/logo.svg",
];

/// The pictures in a project's folder that look like its logo (at most
/// `limit`), as absolute paths. Only fixed places are looked at: nothing walks
/// the tree.
pub fn candidates(root: &Path, limit: usize) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for rel in CANDIDATES {
        let path = root.join(rel);
        let fits = fs::metadata(&path).map(|m| m.is_file() && m.len() > 0 && m.len() <= MAX_ICON_BYTES).unwrap_or(false);
        if fits {
            out.push(path);
            if out.len() >= limit {
                break;
            }
        }
    }
    out
}

/// Delete the pictures CortX stored (`icon-*`) that no icon names any more;
/// returns how many went. Other files in the folder are never touched.
pub fn prune<'a>(images_dir: &Path, in_use: impl IntoIterator<Item = &'a str>) -> usize {
    let keep: HashSet<&str> = in_use.into_iter().filter_map(image_file).collect();
    let Ok(entries) = fs::read_dir(images_dir) else { return 0 };
    let mut removed = 0;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if !name.starts_with(FILE_PREFIX) || keep.contains(name) {
            continue;
        }
        if fs::remove_file(entry.path()).is_ok() {
            removed += 1;
        }
    }
    removed
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_icons_name_a_bare_file_only() {
        assert_eq!(image_file("image:icon-1.png"), Some("icon-1.png"));
        assert_eq!(image_file("🚀"), None);
        assert_eq!(image_file("image:../settings.json"), None);
        assert_eq!(image_file("image:a\\b.png"), None);
        assert_eq!(image_file("image:"), None);
    }

    #[test]
    fn import_read_and_prune() {
        let dir = tempfile::tempdir().unwrap();
        let images = dir.path().join("images");
        let src = dir.path().join("logo.PNG");
        fs::write(&src, b"\x89PNG fake").unwrap();
        let icon = import_file(&images, &src).unwrap();
        let file = image_file(&icon).unwrap().to_string();
        assert!(file.starts_with("icon-") && file.ends_with(".png"));
        assert_eq!(read(&images, &icon).unwrap(), format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"\x89PNG fake")));

        let pasted = import_data(&images, &base64::engine::general_purpose::STANDARD.encode(b"<svg/>"), "image/svg+xml").unwrap();
        assert!(pasted.ends_with(".svg"));
        assert!(import_data(&images, "AAAA", "text/plain").is_err());
        assert!(import_file(&images, &dir.path().join("notes.txt")).is_err());

        // Someone else's file in the folder stays; the unused icon goes.
        fs::write(images.join("other.png"), b"x").unwrap();
        assert_eq!(prune(&images, [icon.as_str(), "🚀"]), 1);
        assert!(images.join(&file).exists());
        assert!(images.join("other.png").exists());
    }

    #[test]
    fn candidates_are_the_usual_logo_places() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir_all(dir.path().join("public")).unwrap();
        fs::write(dir.path().join("public/favicon.ico"), b"ico").unwrap();
        fs::write(dir.path().join("logo.svg"), b"<svg/>").unwrap();
        fs::write(dir.path().join("icon.png"), b"").unwrap(); // empty: skipped
        let found = candidates(dir.path(), 8);
        assert_eq!(found, vec![dir.path().join("logo.svg"), dir.path().join("public/favicon.ico")]);
    }
}
