//! The Changes pane of the agent view (ticket CORT-62), as the Claude desktop
//! app has a diff pane: what the session's folder has changed since the last
//! commit, file by file, and the commit and push that follow a review.
//!
//! Plain `git` in the session's folder, with the user's environment (their
//! hooks run as they would in a terminal: a pre-commit hook may need `node`).

use serde::Serialize;
use std::process::{Command, Stdio};

fn git(cwd: &str) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(cwd);
    crate::agent_gui::apply_user_env(&mut cmd, cwd);
    // Never wait on a prompt nobody can answer (credentials, an editor).
    cmd.env("GIT_TERMINAL_PROMPT", "0").env("GIT_EDITOR", "true");
    cmd.stdin(Stdio::null());
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    cmd
}

/// Run git; its stdout when it succeeded, its stderr (or stdout) otherwise.
fn run(cwd: &str, args: &[&str]) -> Result<String, String> {
    let out = git(cwd).args(args).output().map_err(|e| format!("git: {}", e))?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        Err(if err.is_empty() { String::from_utf8_lossy(&out.stdout).trim().to_string() } else { err })
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ChangedFile {
    pub path: String,
    /// `modified`, `added`, `deleted`, `renamed`, `untracked`, `conflicted`.
    pub status: String,
    pub added: Option<u32>,
    pub removed: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChanges {
    pub root: String,
    pub branch: Option<String>,
    pub upstream: Option<String>,
    /// Commits not pushed yet (with an upstream).
    pub ahead: Option<u32>,
    pub files: Vec<ChangedFile>,
}

fn status_word(x: char, y: char) -> &'static str {
    match (x, y) {
        ('?', '?') => "untracked",
        ('U', _) | (_, 'U') | ('A', 'A') | ('D', 'D') => "conflicted",
        ('R', _) | (_, 'R') => "renamed",
        ('A', _) => "added",
        ('D', _) | (_, 'D') => "deleted",
        _ => "modified",
    }
}

/// `git status --porcelain=v1 -z` → (path, status).
fn parse_status(out: &str) -> Vec<(String, String)> {
    let mut files = Vec::new();
    let mut parts = out.split('\0');
    while let Some(entry) = parts.next() {
        if entry.len() < 4 {
            continue;
        }
        let mut chars = entry.chars();
        let (x, y) = (chars.next().unwrap_or(' '), chars.next().unwrap_or(' '));
        let path = entry[3..].to_string();
        // A rename is followed by its old path.
        if x == 'R' || x == 'C' {
            parts.next();
        }
        files.push((path, status_word(x, y).to_string()));
    }
    files
}

/// `git diff --numstat -z` → path → (added, removed); binary files have none.
fn parse_numstat(out: &str) -> std::collections::HashMap<String, (Option<u32>, Option<u32>)> {
    let mut map = std::collections::HashMap::new();
    let mut parts = out.split('\0').peekable();
    while let Some(entry) = parts.next() {
        let mut fields = entry.splitn(3, '\t');
        let (Some(a), Some(r), Some(path)) = (fields.next(), fields.next(), fields.next()) else {
            continue;
        };
        // A rename: empty path here, then old and new paths.
        let path = if path.is_empty() {
            parts.next();
            parts.next().unwrap_or_default().to_string()
        } else {
            path.to_string()
        };
        map.insert(path, (a.parse().ok(), r.parse().ok()));
    }
    map
}

fn changes(cwd: &str) -> Result<GitChanges, String> {
    let root = run(cwd, &["rev-parse", "--show-toplevel"])
        .map_err(|_| "Not a git repository".to_string())?
        .trim()
        .to_string();
    let branch = run(&root, &["branch", "--show-current"]).ok().map(|b| b.trim().to_string()).filter(|b| !b.is_empty());
    let upstream = run(&root, &["rev-parse", "--abbrev-ref", "@{u}"]).ok().map(|u| u.trim().to_string());
    let ahead = upstream
        .as_ref()
        .and_then(|_| run(&root, &["rev-list", "--count", "@{u}..HEAD"]).ok())
        .and_then(|n| n.trim().parse().ok());
    let status = run(&root, &["status", "--porcelain=v1", "-z", "--untracked-files=all"])?;
    let has_head = run(&root, &["rev-parse", "--verify", "-q", "HEAD"]).is_ok();
    let numstat = if has_head {
        run(&root, &["diff", "HEAD", "--numstat", "-z", "-M"]).unwrap_or_default()
    } else {
        run(&root, &["diff", "--cached", "--numstat", "-z"]).unwrap_or_default()
    };
    let counts = parse_numstat(&numstat);
    let files = parse_status(&status)
        .into_iter()
        .map(|(path, status)| {
            let (added, removed) = match counts.get(&path) {
                Some(c) => *c,
                None if status == "untracked" => {
                    let lines = std::fs::read(std::path::Path::new(&root).join(&path))
                        .ok()
                        .filter(|b| b.len() < 5_000_000 && !b.contains(&0))
                        .map(|b| bytecount_lines(&b));
                    (lines, Some(0))
                }
                None => (None, None),
            };
            ChangedFile { path, status, added, removed }
        })
        .collect();
    Ok(GitChanges { root, branch, upstream, ahead, files })
}

fn bytecount_lines(bytes: &[u8]) -> u32 {
    let n = bytes.iter().filter(|&&b| b == b'\n').count();
    (if bytes.last().is_some_and(|&b| b != b'\n') { n + 1 } else { n }) as u32
}

/// What the session's folder changed since the last commit.
#[tauri::command]
pub async fn agent_git_changes(cwd: String) -> Result<GitChanges, String> {
    tauri::async_runtime::spawn_blocking(move || changes(&cwd)).await.map_err(|e| e.to_string())?
}

fn diff(root: &str, path: &str, untracked: bool) -> Result<String, String> {
    if untracked {
        // `--no-index` answers 1 when the files differ: that is its success.
        let out = git(root)
            .args(["diff", "--no-index", "--no-color", "--", "/dev/null", path])
            .output()
            .map_err(|e| format!("git: {}", e))?;
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    let has_head = run(root, &["rev-parse", "--verify", "-q", "HEAD"]).is_ok();
    if has_head {
        run(root, &["diff", "HEAD", "--no-color", "-M", "--", path])
    } else {
        run(root, &["diff", "--cached", "--no-color", "--", path])
    }
}

/// One file's diff against the last commit (unified, as git prints it).
#[tauri::command]
pub async fn agent_git_diff(root: String, path: String, untracked: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || diff(&root, &path, untracked)).await.map_err(|e| e.to_string())?
}

/// Commit every change (`git add -A`, then `git commit`). Its summary line.
#[tauri::command]
pub async fn agent_git_commit(root: String, message: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if message.trim().is_empty() {
            return Err("A commit needs a message".to_string());
        }
        run(&root, &["add", "-A"])?;
        let out = run(&root, &["commit", "-m", message.trim()])?;
        Ok(out.lines().next().unwrap_or_default().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Push the branch (to its upstream, or to `origin` as a new one).
#[tauri::command]
pub async fn agent_git_push(root: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let has_upstream = run(&root, &["rev-parse", "--abbrev-ref", "@{u}"]).is_ok();
        let out = git(&root)
            .args(if has_upstream { vec!["push"] } else { vec!["push", "-u", "origin", "HEAD"] })
            .output()
            .map_err(|e| format!("git: {}", e))?;
        // git push reports on stderr, success or not.
        let text = String::from_utf8_lossy(&out.stderr).trim().to_string();
        if out.status.success() {
            Ok(text)
        } else {
            Err(text)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_and_numstat_are_read() {
        let status = " M src/a.ts\0?? notes.md\0R  new.ts\0old.ts\0D  gone.rs\0";
        assert_eq!(
            parse_status(status),
            vec![
                ("src/a.ts".to_string(), "modified".to_string()),
                ("notes.md".to_string(), "untracked".to_string()),
                ("new.ts".to_string(), "renamed".to_string()),
                ("gone.rs".to_string(), "deleted".to_string()),
            ]
        );
        let numstat = "3\t1\tsrc/a.ts\0-\t-\timg.png\x000\t0\t\0old.ts\0new.ts\0";
        let map = parse_numstat(numstat);
        assert_eq!(map.get("src/a.ts"), Some(&(Some(3), Some(1))));
        assert_eq!(map.get("img.png"), Some(&(None, None)));
        assert_eq!(map.get("new.ts"), Some(&(Some(0), Some(0))));
    }

    #[test]
    fn a_real_repository() {
        let dir = std::env::temp_dir().join(format!("cortx-git-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let d = dir.to_str().unwrap();
        let ok = |args: &[&str]| assert!(Command::new("git").current_dir(d).args(args).output().unwrap().status.success());
        ok(&["init", "-q"]);
        ok(&["-c", "user.email=a@b", "-c", "user.name=a", "commit", "-q", "--allow-empty", "-m", "init"]);
        std::fs::write(dir.join("a.txt"), "one\ntwo\n").unwrap();
        let c = changes(d).unwrap();
        assert_eq!(c.files, vec![ChangedFile { path: "a.txt".into(), status: "untracked".into(), added: Some(2), removed: Some(0) }]);
        assert!(diff(&c.root, "a.txt", true).unwrap().contains("+two"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
