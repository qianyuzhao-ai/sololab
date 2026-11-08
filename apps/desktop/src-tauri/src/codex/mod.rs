use process_wrap::tokio::CommandWrap;
pub(crate) mod runtime;
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex as SyncMutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, EventTarget, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdin, Command},
    sync::{oneshot, Mutex},
    task::JoinHandle,
    time::timeout,
};

const MAX_MESSAGE_BYTES: usize = 8 * 1024 * 1024;
const STDERR_LINES: usize = 500;
const IO_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Bridge {
    state: Mutex<ProcessState>,
    stderr: Arc<SyncMutex<VecDeque<String>>>,
    runtime_install: Mutex<()>,
}

#[derive(Default)]
struct ProcessState {
    session: Option<Session>,
    shutting_down: bool,
}

struct Session {
    stdin: Arc<Mutex<ChildStdin>>,
    stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

async fn checked_command(bin: &Path) -> Result<Command, String> {
    if !bin.is_file() {
        return Err("Codex 还没下载，请先下载固定版本的运行时".into());
    }
    let pin = runtime::pin();

    let output = timeout(
        IO_TIMEOUT,
        Command::new(bin)
            .arg("--version")
            .env_remove("CODEX_HOME")
            .kill_on_drop(true)
            .output(),
    )
    .await
    .map_err(|_| "检查 Codex 版本超时")?
    .map_err(|e| format!("无法执行 Codex：{e}"))?;
    if !output.status.success()
        || String::from_utf8_lossy(&output.stdout).trim() != format!("codex-cli {}", pin.version)
    {
        return Err(format!("Codex 版本不匹配，需要 {}", pin.version));
    }

    let mut command = Command::new(bin);
    // 用 Codex 的默认目录 ~/.codex，共用用户的登录、历史和配置。
    command
        .env_remove("CODEX_HOME")
        .args(["app-server", "--listen", "stdio://"]);
    Ok(command)
}

impl Bridge {
    async fn start(
        &self,
        command: impl AsyncFnOnce() -> Result<Command, String>,
        on_message: impl Fn(String) + Send + 'static,
        on_close: impl FnOnce(String) + Send + 'static,
    ) -> Result<(), String> {
        let mut state = self.state.lock().await;
        if state.shutting_down {
            return Err("SoloLab 正在退出".into());
        }
        if state
            .session
            .as_ref()
            .is_some_and(|s| !s.task.is_finished())
        {
            return Ok(());
        }
        let mut command = command().await?;
        command
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let mut command = CommandWrap::from(command);
        #[cfg(unix)]
        command.wrap(process_wrap::tokio::ProcessGroup::leader());
        let mut child = command
            .spawn()
            .map_err(|e| format!("无法启动 Codex：{e}"))?;
        let stdin = Arc::new(Mutex::new(child.stdin().take().expect("stdin 已接管")));
        let mut stdout = BufReader::new(child.stdout().take().expect("stdout 已接管")).lines();
        let mut stderr = BufReader::new(child.stderr().take().expect("stderr 已接管")).lines();
        let (stop, mut stopped) = oneshot::channel();
        let buffer = Arc::clone(&self.stderr);
        buffer.lock().expect("stderr 锁损坏").clear();
        let task = tokio::spawn(async move {
            let mut messages = tokio::spawn(async move {
                while let Some(line) = stdout.next_line().await? {
                    on_message(line);
                }
                Ok::<_, std::io::Error>(())
            });
            let mut diagnostics = tokio::spawn(async move {
                while let Ok(Some(line)) = stderr.next_line().await {
                    let mut lines = buffer.lock().expect("stderr 锁损坏");
                    if lines.len() == STDERR_LINES {
                        lines.pop_front();
                    }
                    lines.push_back(line);
                }
            });

            let reason = tokio::select! {
                status = child.inner_mut().wait() => match status {
                    Ok(status) => format!("Codex 已退出（{status}）"),
                    Err(e) => format!("等待 Codex 退出失败：{e}"),
                },
                _ = &mut stopped => "Codex 已停止".into(),
                result = &mut messages => match result {
                    Ok(Ok(())) => "Codex 消息管道已关闭".into(),
                    Ok(Err(e)) => format!("读取 Codex 消息失败：{e}"),
                    Err(e) => format!("Codex 消息转发已停止：{e}"),
                },
            };
            // 即使主进程先退出，也清理同进程组里还活着的子进程。
            let _ = child.start_kill();
            let _ = timeout(IO_TIMEOUT, child.wait()).await;
            if timeout(Duration::from_secs(1), &mut diagnostics)
                .await
                .is_err()
            {
                diagnostics.abort();
                let _ = diagnostics.await;
            }
            if !messages.is_finished()
                && timeout(Duration::from_secs(1), &mut messages)
                    .await
                    .is_err()
            {
                messages.abort();
                let _ = messages.await;
            }
            on_close(reason);
        });
        state.session = Some(Session { stdin, stop, task });
        Ok(())
    }

    async fn send(&self, mut message: String) -> Result<(), String> {
        if message.len() > MAX_MESSAGE_BYTES {
            return Err("Codex 消息超过 8 MB".into());
        }
        if message.is_empty() || message.contains(['\r', '\n']) {
            return Err("Codex 消息必须是单行".into());
        }
        let stdin = {
            let state = self.state.lock().await;
            let session = state
                .session
                .as_ref()
                .filter(|s| !s.task.is_finished())
                .ok_or("Codex 没有运行")?;
            Arc::clone(&session.stdin)
        };
        message.push('\n');
        timeout(IO_TIMEOUT, async {
            stdin.lock().await.write_all(message.as_bytes()).await
        })
        .await
        .map_err(|_| "写入 Codex 超时")?
        .map_err(|e| format!("写入 Codex 失败：{e}"))
    }

    async fn stop(&self, shutdown: bool) {
        let mut state = self.state.lock().await;
        state.shutting_down |= shutdown;
        if let Some(Session { stop, task, .. }) = state.session.take() {
            let _ = stop.send(());
            let _ = task.await;
        }
    }

    pub async fn shutdown(&self) {
        self.stop(true).await;
    }
}

#[tauri::command]
pub async fn codex_start(app: AppHandle, bridge: State<'_, Bridge>) -> Result<(), String> {
    let messages = app.clone();
    let runtime_app = app.clone();
    bridge
        .start(
            async || {
                let bin = runtime::runtime_bin(&runtime_app)?;
                checked_command(&bin).await
            },
            move |line| {
                let _ =
                    messages.emit_to(EventTarget::webview_window("main"), "codex://message", line);
            },
            move |reason| {
                let _ = app.emit_to(
                    EventTarget::webview_window("main"),
                    "codex://closed",
                    reason,
                );
            },
        )
        .await
}

#[tauri::command]
pub async fn codex_send(bridge: State<'_, Bridge>, message: String) -> Result<(), String> {
    bridge.send(message).await
}

#[tauri::command]
pub async fn codex_stop(bridge: State<'_, Bridge>) -> Result<(), String> {
    bridge.stop(false).await;
    Ok(())
}

#[tauri::command]
pub fn codex_stderr(bridge: State<'_, Bridge>) -> Vec<String> {
    bridge
        .stderr
        .lock()
        .expect("stderr 锁损坏")
        .iter()
        .cloned()
        .collect()
}

#[tauri::command]
// 参数用 Window 不用 WebviewWindow：内置浏览器往主窗口加了子 WebView 后，
// 主窗口就不算 WebviewWindow 了，取 WebviewWindow 参数会直接报错。
pub async fn codex_pick_project(window: tauri::Window) -> Result<Option<PathBuf>, String> {
    use tauri_plugin_dialog::DialogExt;

    let (selected, result) = oneshot::channel();
    window
        .dialog()
        .file()
        .set_title("选择 Coding 项目目录")
        .set_parent(&window)
        .pick_folder(move |folder| {
            let _ = selected.send(folder);
        });
    result
        .await
        .map_err(|_| "未能打开目录选择器".to_owned())?
        .map(|folder| folder.into_path().map_err(|e| e.to_string()))
        .transpose()
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum AttachmentKind {
    Folder,
    File,
    Image,
}

#[tauri::command]
pub async fn codex_pick_attachments(
    window: tauri::Window,
) -> Result<Vec<(PathBuf, AttachmentKind)>, String> {
    #[cfg(target_os = "macos")]
    {
        use objc2::MainThreadMarker;
        use objc2_app_kit::{NSModalResponseOK, NSOpenPanel};

        let (selected, result) = oneshot::channel();
        window
            .run_on_main_thread(move || {
                let Some(main_thread) = MainThreadMarker::new() else {
                    return;
                };
                let panel = NSOpenPanel::openPanel(main_thread);
                panel.setCanChooseFiles(true);
                panel.setCanChooseDirectories(true);
                panel.setAllowsMultipleSelection(true);
                let paths = if panel.runModal() == NSModalResponseOK {
                    panel
                        .URLs()
                        .iter()
                        .filter_map(|url| url.to_file_path())
                        .collect::<Vec<_>>()
                } else {
                    Vec::new()
                };
                let _ = selected.send(paths);
            })
            .map_err(|error| error.to_string())?;
        let paths = result.await.map_err(|_| "未能打开文件选择器".to_owned())?;
        Ok(paths
            .into_iter()
            .map(|path| {
                let kind = if path.is_dir() {
                    AttachmentKind::Folder
                } else if path.is_file()
                    && path
                        .extension()
                        .and_then(|ext| ext.to_str())
                        .is_some_and(|ext| {
                            matches!(
                                ext.to_ascii_lowercase().as_str(),
                                "png" | "jpg" | "jpeg" | "webp" | "gif"
                            )
                        })
                {
                    AttachmentKind::Image
                } else {
                    AttachmentKind::File
                };
                (path, kind)
            })
            .collect())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window;
        Err("文件和文件夹选择器仅支持 macOS".to_owned())
    }
}

#[tauri::command]
pub async fn codex_list_projectless_threads(app: AppHandle) -> Result<Vec<String>, String> {
    use tauri::Manager;

    #[derive(serde::Deserialize)]
    struct DesktopState {
        #[serde(default, rename = "projectless-thread-ids")]
        projectless_thread_ids: Vec<String>,
    }

    let path = app
        .path()
        .home_dir()
        .map_err(|e| e.to_string())?
        .join(".codex/.codex-global-state.json");

    tauri::async_runtime::spawn_blocking(move || {
        let raw = match std::fs::read(path) {
            Ok(raw) => raw,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(_) => return Err("无法读取本机 Codex 会话归属".to_owned()),
        };
        serde_json::from_slice::<DesktopState>(&raw)
            .map(|state| state.projectless_thread_ids)
            .map_err(|_| "无法解析本机 Codex 会话归属".to_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc;

    async fn receive<T>(rx: &mut mpsc::UnboundedReceiver<T>) -> T {
        timeout(IO_TIMEOUT, rx.recv()).await.unwrap().unwrap()
    }

    #[tokio::test]
    async fn forwards_lines_and_reports_exit_once() {
        let bridge = Bridge::default();
        let (messages, mut lines) = mpsc::unbounded_channel();
        let (closed, mut reasons) = mpsc::unbounded_channel();
        bridge
            .start(
                async || {
                    let mut command = Command::new("/bin/sh");
                    command.args([
                        "-c",
                        r#"while IFS= read -r line; do
                            [ "$line" = quit ] && exit 17
                            printf '%s\n' "$line"
                        done"#,
                    ]);
                    Ok(command)
                },
                move |line| messages.send(line).unwrap(),
                move |reason| closed.send(reason).unwrap(),
            )
            .await
            .unwrap();
        bridge
            .start(
                async || panic!("重复启动不应执行命令"),
                |_| panic!("不应替换消息回调"),
                |_| panic!("不应替换退出回调"),
            )
            .await
            .unwrap();

        assert!(bridge
            .send("a\nb".into())
            .await
            .unwrap_err()
            .contains("单行"));
        assert!(bridge
            .send("字".repeat(MAX_MESSAGE_BYTES / 3 + 1))
            .await
            .unwrap_err()
            .contains("8 MB"));
        for line in [r#"{"id":1}"#, r#"{"text":"中文\n第二行"}"#] {
            bridge.send(line.into()).await.unwrap();
            assert_eq!(receive(&mut lines).await, line);
        }
        bridge.send("quit".into()).await.unwrap();
        assert!(!receive(&mut reasons).await.is_empty());
        bridge.stop(false).await;
        assert!(reasons.recv().await.is_none());
        assert!(bridge.send("after exit".into()).await.is_err());
    }

    #[tokio::test]
    async fn keeps_latest_stderr_lines_and_stops_on_shutdown() {
        let bridge = Bridge::default();
        let (messages, mut lines) = mpsc::unbounded_channel();
        let (closed, mut reasons) = mpsc::unbounded_channel();
        bridge
            .start(
                async || {
                    let mut command = Command::new("/bin/sh");
                    command.args([
                        "-c",
                        r#"i=1
                        while [ "$i" -le 503 ]; do
                            printf '%s\n' "$i" >&2
                            i=$((i + 1))
                        done
                        printf 'ready\n'
                        sleep 60"#,
                    ]);
                    Ok(command)
                },
                move |line| messages.send(line).unwrap(),
                move |reason| closed.send(reason).unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(receive(&mut lines).await, "ready");
        bridge.shutdown().await;
        assert_eq!(receive(&mut reasons).await, "Codex 已停止");
        {
            let stderr = bridge.stderr.lock().unwrap();
            assert_eq!(stderr.len(), STDERR_LINES);
            assert_eq!(stderr.front().unwrap(), "4");
            assert_eq!(stderr.back().unwrap(), "503");
        }
        assert!(bridge
            .start(async || panic!("退出后不能重启"), |_| {}, |_| {})
            .await
            .is_err());
    }
}
