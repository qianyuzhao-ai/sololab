use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::{
    io::{Read, Write},
    path::PathBuf,
    sync::{Arc, Mutex},
};
use tauri::{ipc::Channel, State};

type TerminalWriter = Arc<Mutex<Box<dyn Write + Send>>>;

#[derive(Default)]
pub struct Terminal {
    session: Arc<Mutex<TerminalState>>,
}

#[derive(Default)]
struct TerminalState {
    requested: Option<String>,
    running: Option<Session>,
    shutting_down: bool,
}

struct Session {
    id: String,
    master: Box<dyn MasterPty + Send>,
    writer: TerminalWriter,
    killer: Option<Box<dyn ChildKiller + Send + Sync>>,
}

impl Drop for Session {
    fn drop(&mut self) {
        if let Some(killer) = self.killer.as_mut() {
            let _ = killer.kill();
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum TerminalEvent {
    Output { bytes: Vec<u8> },
    Closed { code: Option<u32> },
}

impl Terminal {
    pub fn stop(&self) {
        let mut state = self.session.lock().expect("终端锁损坏");
        state.shutting_down = true;
        state.requested = None;
        state.running.take();
    }
}

fn size(cols: u16, rows: u16) -> Result<PtySize, String> {
    if cols == 0 || rows == 0 {
        return Err("终端尺寸无效".into());
    }
    Ok(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    })
}

#[tauri::command]
pub async fn terminal_start(
    terminal: State<'_, Terminal>,
    id: String,
    cwd: PathBuf,
    cols: u16,
    rows: u16,
    events: Channel<TerminalEvent>,
) -> Result<(), String> {
    let session = Arc::clone(&terminal.session);
    let size = size(cols, rows)?;
    {
        let mut state = session.lock().expect("终端锁损坏");
        if state.shutting_down {
            return Err("SoloLab 正在退出".into());
        }
        state.requested = Some(id.clone());
        state.running.take();
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !cwd.is_absolute() || !cwd.is_dir() {
            return Err("项目目录不可用".into());
        }

        let pty = native_pty_system()
            .openpty(size)
            .map_err(|error| error.to_string())?;
        let mut reader = pty
            .master
            .try_clone_reader()
            .map_err(|error| error.to_string())?;
        let writer = pty
            .master
            .take_writer()
            .map_err(|error| error.to_string())?;
        let mut command = CommandBuilder::new_default_prog();
        command.cwd(cwd);
        command.env("TERM", "xterm-256color");
        let mut child = pty
            .slave
            .spawn_command(command)
            .map_err(|error| error.to_string())?;
        drop(pty.slave);
        let killer = child.clone_killer();

        let running = Session {
            id: id.clone(),
            master: pty.master,
            writer: Arc::new(Mutex::new(writer)),
            killer: Some(killer),
        };
        {
            let mut state = session.lock().expect("终端锁损坏");
            if state.requested.as_deref() != Some(&id) {
                drop(state);
                drop(running);
                let _ = child.wait();
                return Err("终端已取消启动".into());
            }
            state.running = Some(running);
        }
        std::thread::spawn(move || {
            let mut buffer = [0; 8192];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) => break,
                    Ok(count) => {
                        if events
                            .send(TerminalEvent::Output {
                                bytes: buffer[..count].to_vec(),
                            })
                            .is_err()
                        {
                            stop_session(&session, &id);
                            break;
                        }
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            drop(reader);
            let code = child.wait().ok().map(|status| status.exit_code());
            let mut current = session.lock().expect("终端锁损坏");
            if current.running.as_ref().is_some_and(|entry| entry.id == id) {
                // 已经回收了子进程，清理句柄时不能再向原 PID 发信号。
                current.requested = None;
                if let Some(mut closed) = current.running.take() {
                    closed.killer = None;
                }
                let _ = events.send(TerminalEvent::Closed { code });
            }
        });
        Ok(())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub async fn terminal_write(
    terminal: State<'_, Terminal>,
    id: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let writer = terminal
        .session
        .lock()
        .expect("终端锁损坏")
        .running
        .as_ref()
        .filter(|entry| entry.id == id)
        .map(|entry| Arc::clone(&entry.writer))
        .ok_or("终端已关闭")?;
    tauri::async_runtime::spawn_blocking(move || {
        writer
            .lock()
            .expect("终端写入锁损坏")
            .write_all(&bytes)
            .map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
pub fn terminal_resize(
    terminal: State<'_, Terminal>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let session = terminal.session.lock().expect("终端锁损坏");
    let entry = session
        .running
        .as_ref()
        .filter(|entry| entry.id == id)
        .ok_or("终端已关闭")?;
    entry
        .master
        .resize(size(cols, rows)?)
        .map_err(|error| error.to_string())
}

fn stop_session(session: &Mutex<TerminalState>, id: &str) {
    let mut current = session.lock().expect("终端锁损坏");
    if current.requested.as_deref() == Some(id) {
        current.requested = None;
        current.running.take();
    }
}

#[tauri::command]
pub fn terminal_stop(terminal: State<'_, Terminal>, id: String) {
    stop_session(&terminal.session, &id);
}
