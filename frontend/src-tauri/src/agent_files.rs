//! The Files pane of the agent view's workspace (ticket CORT-62), as the
//! Claude desktop app has a file tree beside the chat: the session folder's
//! files, as git sees them (what `.gitignore` leaves out stays out), or, out
//! of a repository, a plain walk that skips the usual heavy folders.

use serde::Serialize;
use std::collections::HashSet;
use std::path::Path;
use std::process::{Command, Stdio};

/// Enough for a large project; the tree says when more were left out.
const MAX_FILES: usize = 20_000;

/// Folders a walk outside git never enters: they are built or fetched.
const SKIPPED: &[&str] = &[".git", "node_modules", "target", ".venv", "__pycache__", ".next", "dist", "build"];

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFiles {
    /// The folder the paths are relative to (the session's).
    pub root: String,
    /// Relative paths, with `/`, sorted.
    pub files: Vec<String>,
    /// More files than `MAX_FILES`: the rest were left out.
    pub truncated: bool,
    /// Listed by git (ignored files left out), not by a walk.
    pub git: bool,
}

fn git_files(cwd: &str) -> Option<Vec<String>> {
    let mut cmd = Command::new("git");
    cmd.current_dir(cwd)
        .args(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let root = Path::new(cwd);
    let mut seen = HashSet::new();
    Some(
        text.split('\0')
            .filter(|p| !p.is_empty())
            // A tracked file deleted on disk is not there to open.
            .filter(|p| seen.insert(p.to_string()) && root.join(p).is_file())
            .map(String::from)
            .collect(),
    )
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
    if out.len() > MAX_FILES {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_symlink() {
            continue;
        }
        if kind.is_dir() {
            let name = entry.file_name();
            if SKIPPED.iter().any(|s| name == *s) {
                continue;
            }
            walk(root, &path, out);
        } else if let Ok(rel) = path.strip_prefix(root) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
        if out.len() > MAX_FILES {
            return;
        }
    }
}

pub fn project_files(cwd: &str) -> Result<ProjectFiles, String> {
    let root = Path::new(cwd);
    if cwd.trim().is_empty() || !root.is_dir() {
        return Err(format!("not a folder: {}", cwd));
    }
    let (mut files, git) = match git_files(cwd) {
        Some(files) => (files, true),
        None => {
            let mut files = Vec::new();
            walk(root, root, &mut files);
            (files, false)
        }
    };
    files.sort();
    let truncated = files.len() > MAX_FILES;
    files.truncate(MAX_FILES);
    Ok(ProjectFiles { root: cwd.to_string(), files, truncated, git })
}

#[tauri::command]
pub async fn agent_project_files(cwd: String) -> Result<ProjectFiles, String> {
    tauri::async_runtime::spawn_blocking(move || project_files(&cwd)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_a_repository_as_git_sees_it() {
        let dir = std::env::temp_dir().join(format!("cortx-files-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::create_dir_all(dir.join("node_modules/x")).unwrap();
        std::fs::write(dir.join("src/main.rs"), "fn main() {}").unwrap();
        std::fs::write(dir.join("README.md"), "hi").unwrap();
        std::fs::write(dir.join("node_modules/x/index.js"), "").unwrap();
        std::fs::write(dir.join(".gitignore"), "node_modules\n").unwrap();
        let cwd = dir.to_string_lossy().to_string();

        // Out of git: a walk, heavy folders skipped.
        let walked = project_files(&cwd).unwrap();
        assert!(!walked.git);
        assert_eq!(walked.files, vec![".gitignore", "README.md", "src/main.rs"]);

        let ok = Command::new("git").current_dir(&dir).args(["init", "-q"]).status().map(|s| s.success()).unwrap_or(false);
        if ok {
            let listed = project_files(&cwd).unwrap();
            assert!(listed.git);
            assert_eq!(listed.files, vec![".gitignore", "README.md", "src/main.rs"]);
        }
        let _ = std::fs::remove_dir_all(&dir);
        assert!(project_files("").is_err());
    }
}
