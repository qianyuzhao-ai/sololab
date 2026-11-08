//! SoloLab 的 Mac App：只套壳，界面就是打包进来的网页（apps/web）。
//!
//! Rust 负责会话钥匙串、登录启动和系统通知。
//! 网页通过 auth_token_get / auth_token_set / auth_token_clear 三个命令读写。

mod browser;
mod codex;
mod files;
mod local_mcp;
mod terminal;

use keyring::Entry;
use tauri::Manager;

/// 钥匙串里的条目：服务名用 App 的 identifier，账户名固定。
const SERVICE: &str = "app.sololab.desktop";
const ACCOUNT: &str = "session-token";

fn entry() -> Result<Entry, String> {
    Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

#[tauri::command]
fn auth_token_get() -> Result<Option<String>, String> {
    match entry()?.get_password() {
        Ok(token) => Ok(Some(token)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn auth_token_set(token: String) -> Result<(), String> {
    // 会话 token 很短；太长的直接拒绝，防止页面里的脚本拿钥匙串当存储用。
    if token.is_empty() || token.len() > 4096 {
        return Err("token 格式不对".into());
    }
    entry()?.set_password(&token).map_err(|e| e.to_string())
}

#[tauri::command]
fn auth_token_clear() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(codex::Bridge::default())
        .manage(local_mcp::Bridge::default())
        .manage(terminal::Terminal::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            auth_token_get,
            auth_token_set,
            auth_token_clear,
            local_mcp::local_mcp_device,
            local_mcp::local_mcp_list,
            local_mcp::local_mcp_save,
            local_mcp::local_mcp_remove,
            local_mcp::local_mcp_call,
            local_mcp::local_mcp_cancel,
            codex::codex_start,
            codex::runtime::codex_runtime_status,
            codex::runtime::codex_install_runtime,
            codex::codex_send,
            codex::codex_stop,
            codex::codex_stderr,
            codex::codex_pick_project,
            codex::codex_pick_attachments,
            codex::codex_list_projectless_threads,
            terminal::terminal_start,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_stop,
            browser::browser_open,
            browser::browser_set_bounds,
            browser::browser_set_visible,
            browser::browser_navigate,
            browser::browser_go,
            browser::browser_reload,
            browser::browser_close,
            browser::browser_clear_data,
            browser::browser_port_open,
            browser::browser_open_external,
            files::file_open_with_apps,
            files::file_open_with,
            files::file_reveal,
            local_mcp::local_mcp_stop_all
        ])
        .build(tauri::generate_context!())
        .expect("启动 SoloLab 失败")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                // 用 get_window：主窗口里有内置浏览器的子 WebView 时，get_webview_window 会找不到它。
                if let Some(window) = app.get_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
            if let tauri::RunEvent::ExitRequested {
                api, code: None, ..
            } = event
            {
                api.prevent_exit();
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    handle.state::<terminal::Terminal>().stop();
                    let codex = handle.state::<codex::Bridge>();
                    let mcp = handle.state::<local_mcp::Bridge>();
                    tokio::join!(codex.shutdown(), mcp.shutdown());
                    handle.exit(0);
                });
            }
        });
}
