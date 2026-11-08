//! Coding 工作台的内置浏览器。
//!
//! 每个标签页是主窗口里的一个子 WebView（Tauri 的多 webview，需要 `unstable` 特性），
//! 叠在网页里浏览器面板的位置上。网页那边负责算位置、大小，这里只管创建、移动、导航和回传事件。
//! 子 WebView 不在 capabilities 里，打开的网页调不了任何 Tauri 命令。

use serde::Serialize;
use std::{
    net::{SocketAddr, TcpStream},
    time::Duration,
};
use tauri::{
    ipc::Channel,
    webview::{NewWindowResponse, PageLoadEvent},
    AppHandle, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewBuilder, WebviewUrl,
    Window,
};

/// 所有标签页共用的独立数据存储（cookie、localStorage），跟 App 自己的分开。macOS 14 以上才生效。
const DATA_STORE: [u8; 16] = *b"sololab-browser!";

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum BrowserEvent {
    /// 开始或结束加载一个地址。
    Load { url: String, loading: bool },
    /// 网页标题变了。
    Title { title: String },
    /// 网页要开新窗口（target=_blank、window.open），交给网页那边开成新标签。
    NewTab { url: String },
}

fn label(id: &str) -> Result<String, String> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .chars()
            .all(|char| char.is_ascii_alphanumeric() || char == '-')
    {
        return Err("标签页 id 无效".into());
    }
    Ok(format!("browser-{id}"))
}

/// 只开 http、https。别的协议（file、javascript、自定义协议）一律拒绝。
fn parse_url(url: &str) -> Result<Url, String> {
    let parsed = Url::parse(url).map_err(|_| "网址无效".to_string())?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        _ => Err("只支持 http 和 https 网址".into()),
    }
}

fn bounds(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        position: LogicalPosition::new(x, y).into(),
        size: LogicalSize::new(width.max(1.0), height.max(1.0)).into(),
    }
}

fn webview(app: &AppHandle, id: &str) -> Result<tauri::Webview, String> {
    app.get_webview(&label(id)?)
        .ok_or_else(|| "标签页不存在".to_string())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn browser_open(
    window: Window,
    id: String,
    url: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    events: Channel<BrowserEvent>,
) -> Result<(), String> {
    let label = label(&id)?;
    if window.app_handle().get_webview(&label).is_some() {
        return Err("标签页已经存在".into());
    }
    let url = parse_url(&url)?;
    let load = events.clone();
    let title = events.clone();
    let new_tab = events;
    let builder = WebviewBuilder::new(label, WebviewUrl::External(url))
        .data_store_identifier(DATA_STORE)
        .on_navigation(|url| matches!(url.scheme(), "http" | "https" | "about" | "blob" | "data"))
        .on_page_load(move |_, payload| {
            let _ = load.send(BrowserEvent::Load {
                url: payload.url().to_string(),
                loading: matches!(payload.event(), PageLoadEvent::Started),
            });
        })
        .on_document_title_changed(move |_, value| {
            let _ = title.send(BrowserEvent::Title { title: value });
        })
        .on_new_window(move |url, _| {
            let _ = new_tab.send(BrowserEvent::NewTab {
                url: url.to_string(),
            });
            NewWindowResponse::Deny
        });
    window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(width.max(1.0), height.max(1.0)),
        )
        .map_err(|error| error.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn browser_set_bounds(
    app: AppHandle,
    id: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    webview(&app, &id)?
        .set_bounds(bounds(x, y, width, height))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn browser_set_visible(app: AppHandle, id: String, visible: bool) -> Result<(), String> {
    let view = webview(&app, &id)?;
    if visible { view.show() } else { view.hide() }.map_err(|error| error.to_string())
}

#[tauri::command]
pub fn browser_navigate(app: AppHandle, id: String, url: String) -> Result<(), String> {
    webview(&app, &id)?
        .navigate(parse_url(&url)?)
        .map_err(|error| error.to_string())
}

/// 后退（-1）、前进（1）。
#[tauri::command]
pub fn browser_go(app: AppHandle, id: String, delta: i32) -> Result<(), String> {
    webview(&app, &id)?
        .eval(format!("history.go({})", delta.clamp(-1, 1)))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn browser_reload(app: AppHandle, id: String) -> Result<(), String> {
    webview(&app, &id)?
        .reload()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn browser_close(app: AppHandle, id: String) -> Result<(), String> {
    match app.get_webview(&label(&id)?) {
        Some(view) => view.close().map_err(|error| error.to_string()),
        None => Ok(()),
    }
}

fn macos_major_version() -> Option<u32> {
    let output = std::process::Command::new("/usr/bin/sw_vers")
        .arg("-productVersion")
        .output()
        .ok()?;
    String::from_utf8(output.stdout)
        .ok()?
        .trim()
        .split('.')
        .next()?
        .parse()
        .ok()
}

/// 清掉内置浏览器的 cookie 和网站数据。macOS 13 上浏览器跟 App 共用存储，清了会把 App 自己的数据也清掉，所以不做。
#[tauri::command]
pub fn browser_clear_data(app: AppHandle, id: String) -> Result<(), String> {
    if macos_major_version().is_none_or(|major| major < 14) {
        return Err("清除浏览数据需要 macOS 14 或更高版本".into());
    }
    webview(&app, &id)?
        .clear_all_browsing_data()
        .map_err(|error| error.to_string())
}

/// 本机这个端口有没有服务在听。启动服务后用它等端口就绪。
#[tauri::command]
pub async fn browser_port_open(port: u16) -> bool {
    tauri::async_runtime::spawn_blocking(move || {
        let address = SocketAddr::from(([127, 0, 0, 1], port));
        TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok()
    })
    .await
    .unwrap_or(false)
}

/// 用 Google Chrome 打开；没装 Chrome 就用系统默认浏览器。
#[tauri::command]
pub fn browser_open_external(url: String) -> Result<(), String> {
    let url = parse_url(&url)?;
    let chrome = std::process::Command::new("/usr/bin/open")
        .args(["-a", "Google Chrome", url.as_str()])
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    if chrome {
        return Ok(());
    }
    std::process::Command::new("/usr/bin/open")
        .arg(url.as_str())
        .status()
        .map_err(|error| error.to_string())
        .and_then(|status| {
            if status.success() {
                Ok(())
            } else {
                Err("无法打开浏览器".into())
            }
        })
}
