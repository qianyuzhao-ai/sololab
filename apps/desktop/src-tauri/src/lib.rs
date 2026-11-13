//! SoloLab 的 Mac App：只套壳，界面就是打包进来的网页（apps/web）。
//!
//! Rust 负责 Coding 工作台要用的本机能力：拉起 Codex、终端、内置浏览器、文件操作。

mod browser;
mod codex;
mod files;
mod terminal;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(codex::Bridge::default())
        .manage(terminal::Terminal::default())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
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
            files::file_reveal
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
                    handle.state::<codex::Bridge>().shutdown().await;
                    handle.exit(0);
                });
            }
        });
}
