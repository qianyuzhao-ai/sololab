use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha512};
use std::{
    fs,
    io::{self, BufReader},
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tokio::{process::Command, time::sleep};

use super::{checked_command, Bridge};

const PIN: &str = include_str!("../../../../../packages/codex-protocol/codex.json");
const MAX_ARCHIVE_BYTES: &str = "209715200";

#[derive(Deserialize)]
pub(super) struct Pin {
    pub(super) version: String,
    target: String,
    tarball: String,
    integrity: String,
    #[serde(rename = "downloadBytes")]
    download_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    installed: bool,
    version: String,
    download_bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(tag = "stage", rename_all = "camelCase")]
pub enum InstallProgress {
    Downloading { bytes: u64 },
    Verifying,
    Extracting,
}

pub(super) fn pin() -> Pin {
    serde_json::from_str(PIN).expect("codex.json 格式不正确")
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|path| path.join("codex"))
        .map_err(|error| error.to_string())
}

pub(super) fn runtime_bin(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("SOLOLAB_CODEX_BIN").filter(|path| !path.is_empty()) {
        return Ok(PathBuf::from(path));
    }
    Ok(root(app)?.join(pin().version).join("bin/codex"))
}

#[tauri::command]
pub fn codex_runtime_status(app: AppHandle) -> Result<RuntimeStatus, String> {
    let pin = pin();
    Ok(RuntimeStatus {
        installed: runtime_bin(&app)?.is_file(),
        version: pin.version,
        download_bytes: pin.download_bytes,
    })
}

async fn download(
    url: &str,
    path: &Path,
    progress: &Channel<InstallProgress>,
) -> Result<(), String> {
    let mut child = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "--fail",
            "--silent",
            "--location",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--connect-timeout",
            "20",
            "--max-time",
            "900",
            "--max-filesize",
            MAX_ARCHIVE_BYTES,
            "--output",
        ])
        .arg(path)
        .arg(url)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| "无法启动 Codex 下载")?;
    let mut last_bytes = 0;
    let _ = progress.send(InstallProgress::Downloading { bytes: 0 });
    loop {
        tokio::select! {
            result = child.wait() => {
                if result.is_ok_and(|status| status.success()) {
                    return Ok(());
                }
                return Err("Codex 下载失败，请检查网络后重试。".into());
            }
            _ = sleep(Duration::from_millis(250)) => {
                let bytes = fs::metadata(path).map_or(0, |file| file.len());
                if bytes != last_bytes {
                    last_bytes = bytes;
                    let _ = progress.send(InstallProgress::Downloading { bytes });
                }
            }
        }
    }
}

fn verify(path: &Path, integrity: &str) -> Result<(), String> {
    let expected = integrity
        .strip_prefix("sha512-")
        .ok_or("Codex 校验值格式无效")?;
    let file = fs::File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha512::new();
    io::copy(&mut BufReader::new(file), &mut hasher).map_err(|error| error.to_string())?;
    if STANDARD.encode(hasher.finalize()) != expected {
        return Err("Codex 下载包校验失败，请重试。".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn codex_install_runtime(
    app: AppHandle,
    bridge: State<'_, Bridge>,
    progress: Channel<InstallProgress>,
) -> Result<(), String> {
    let _install = bridge
        .runtime_install
        .try_lock()
        .map_err(|_| "Codex 正在安装")?;
    if runtime_bin(&app)?.is_file() {
        return Ok(());
    }
    if std::env::var_os("SOLOLAB_CODEX_BIN").is_some_and(|path| !path.is_empty()) {
        return Err("开发运行时路径不可用，请检查 SOLOLAB_CODEX_BIN。".into());
    }
    let pin = pin();
    if !cfg!(all(target_os = "macos", target_arch = "aarch64"))
        || pin.target != "aarch64-apple-darwin"
    {
        return Err("此版本只提供 Apple 芯片 Mac 的 Codex 运行时。".into());
    }
    let root = root(&app)?;
    fs::create_dir_all(&root).map_err(|error| error.to_string())?;
    let archive = tempfile::NamedTempFile::new_in(&root).map_err(|error| error.to_string())?;
    download(&pin.tarball, archive.path(), &progress).await?;

    let _ = progress.send(InstallProgress::Verifying);
    let archive_path = archive.path().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || verify(&archive_path, &pin.integrity))
        .await
        .map_err(|error| error.to_string())??;

    let _ = progress.send(InstallProgress::Extracting);
    let staging = root.join(format!(".{}.installing", pin.version));
    fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
    let status = Command::new("/usr/bin/tar")
        .arg("-xzf")
        .arg(archive.path())
        .arg("-C")
        .arg(&staging)
        .args(["--strip-components", "3", "--"])
        .arg(format!("package/vendor/{}", pin.target))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .status()
        .await
        .map_err(|error| error.to_string())?;
    if !status.success() {
        return Err("无法解压 Codex 运行时，请重试。".into());
    }
    checked_command(&staging.join("bin/codex")).await?;
    fs::rename(staging, root.join(pin.version)).map_err(|error| error.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_modified_runtime_archive() {
        let mut archive = tempfile::NamedTempFile::new().unwrap();
        use std::io::Write;
        archive.write_all(b"trusted contents").unwrap();
        let integrity = format!(
            "sha512-{}",
            STANDARD.encode(Sha512::digest(b"trusted contents"))
        );
        assert!(verify(archive.path(), &integrity).is_ok());
        archive.write_all(b"unexpected bytes").unwrap();
        assert!(verify(archive.path(), &integrity).is_err());
    }
}
