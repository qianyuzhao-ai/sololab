//! Coding 文件树右键菜单里要交给 macOS 的事：在 Finder 中显示、用别的应用打开。

use std::path::{Path, PathBuf};
use std::process::Command;

/// 「打开方式」里列的应用：只列本机装了的。名字就是 `open -a` 认的应用名。
const KNOWN_APPS: &[(&str, &[&str])] = &[
    (
        "Visual Studio Code",
        &["/Applications/Visual Studio Code.app"],
    ),
    ("Cursor", &["/Applications/Cursor.app"]),
    ("Zed", &["/Applications/Zed.app"]),
    ("Sublime Text", &["/Applications/Sublime Text.app"]),
    ("Xcode", &["/Applications/Xcode.app"]),
    (
        "TextEdit",
        &[
            "/System/Applications/TextEdit.app",
            "/Applications/TextEdit.app",
        ],
    ),
];

fn existing(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path);
    if !path.is_absolute() || !path.exists() {
        return Err("文件不存在".into());
    }
    Ok(path)
}

fn run(command: &mut Command) -> Result<(), String> {
    let status = command.status().map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("打开失败".into())
    }
}

/// 本机装了的「打开方式」应用。
#[tauri::command]
pub fn file_open_with_apps() -> Vec<String> {
    KNOWN_APPS
        .iter()
        .filter(|(_, bundles)| bundles.iter().any(|bundle| Path::new(bundle).exists()))
        .map(|(name, _)| (*name).to_string())
        .collect()
}

/// 用指定应用打开；不给应用就用系统默认的。应用只能是上面列表里的。
#[tauri::command]
pub fn file_open_with(path: String, app: Option<String>) -> Result<(), String> {
    let path = existing(&path)?;
    let mut command = Command::new("/usr/bin/open");
    if let Some(app) = app {
        if !KNOWN_APPS.iter().any(|(name, _)| *name == app) {
            return Err("不支持这个应用".into());
        }
        command.arg("-a").arg(app);
    }
    run(command.arg(path))
}

/// 在 Finder 里选中这个文件或文件夹。
#[tauri::command]
pub fn file_reveal(path: String) -> Result<(), String> {
    let path = existing(&path)?;
    run(Command::new("/usr/bin/open").arg("-R").arg(path))
}
