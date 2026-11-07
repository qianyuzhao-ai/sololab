use std::{
    collections::{BTreeMap, HashMap},
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Duration,
};

use keyring::Entry;
use process_wrap::tokio::CommandWrap;
use rmcp::{
    model::{CallToolRequestParams, JsonObject},
    service::RunningService,
    transport::TokioChildProcess,
    RoleClient, ServiceExt,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, State};
use tokio::{process::Command, sync::Mutex, time::timeout};
use uuid::Uuid;

const SERVICE: &str = "app.sololab.desktop";
type Result<T> = std::result::Result<T, String>;
type Env = BTreeMap<String, String>;
type Key = (String, Uuid);
type Session = RunningService<RoleClient, ()>;
type ActiveCall = (Key, Uuid, Arc<AtomicBool>);

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Tool {
    name: String,
    description: String,
    input_schema: JsonObject,
    destructive: bool,
    confirm: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    id: Uuid,
    revision: Uuid,
    name: String,
    command: String,
    args: Vec<String>,
    env_names: Vec<String>,
    enabled: bool,
    tools: Vec<Tool>,
    #[serde(default)]
    confirmations: BTreeMap<String, bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    id: Option<Uuid>,
    name: String,
    command: String,
    args: Vec<String>,
    env: Option<Env>,
    enabled: bool,
    confirmations: BTreeMap<String, bool>,
}

#[derive(Default)]
pub struct Bridge {
    processes: Mutex<HashMap<Key, (Uuid, Session)>>,
    calls: Mutex<HashMap<Uuid, ActiveCall>>,
    shutting_down: AtomicBool,
    config: Mutex<()>,
}

fn owner_path(root: &Path, owner: &str) -> Result<PathBuf> {
    if owner.is_empty()
        || owner.len() > 128
        || !owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("账号标识无效".into());
    }
    Ok(root.join("local-mcp").join(format!("{owner}.json")))
}

fn config_path(app: &AppHandle, owner: &str) -> Result<PathBuf> {
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "无法定位本机配置目录")?;
    owner_path(&root, owner)
}

fn load(path: &Path) -> Result<Vec<Server>> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "本机 MCP 配置格式不正确".into()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(_) => Err("无法读取本机 MCP 配置".into()),
    }
}

fn save(path: &Path, servers: &[Server]) -> Result<()> {
    let dir = path.parent().ok_or("本机 MCP 配置目录无效")?;
    fs::create_dir_all(dir).map_err(|_| "无法建立本机 MCP 配置目录")?;
    let temporary = path.with_extension(format!("{}.tmp", Uuid::new_v4()));
    let bytes = serde_json::to_vec(servers).map_err(|_| "无法编码本机 MCP 配置")?;
    if bytes.len() > 1_900_000 {
        return Err("本机 MCP 工具清单过大".into());
    }
    fs::write(&temporary, bytes).map_err(|_| "无法写入本机 MCP 配置")?;
    fs::rename(&temporary, path).map_err(|_| "无法保存本机 MCP 配置".into())
}

fn secrets_entry(owner: &str, server: &Server) -> Result<Entry> {
    Entry::new(
        SERVICE,
        &format!("local-mcp:{owner}:{}:{}", server.id, server.revision),
    )
    .map_err(|_| "无法打开钥匙串".into())
}

fn read_env(owner: &str, server: &Server) -> Result<Env> {
    if server.env_names.is_empty() {
        return Ok(Env::new());
    }
    let value = secrets_entry(owner, server)?
        .get_password()
        .map_err(|_| "无法读取 MCP 环境变量的钥匙串记录")?;
    serde_json::from_str(&value).map_err(|_| "MCP 钥匙串记录格式不正确".into())
}

fn clean_env(owner: &str, server: &Server) {
    if !server.env_names.is_empty() {
        if let Ok(entry) = secrets_entry(owner, server) {
            let _ = entry.delete_credential();
        }
    }
}

async fn executable_path() -> String {
    static PATH: tokio::sync::OnceCell<String> = tokio::sync::OnceCell::const_new();
    PATH.get_or_init(|| async {
        let mut command = Command::new("/bin/zsh");
        command
            .args(["-lc", "print -r -- \"$PATH\""])
            .stderr(Stdio::null())
            .kill_on_drop(true);
        if let Ok(Ok(result)) = timeout(Duration::from_secs(2), command.output()).await {
            if result.status.success() {
                if let Some(path) = String::from_utf8_lossy(&result.stdout).lines().last() {
                    if !path.is_empty() {
                        return path.to_owned();
                    }
                }
            }
        }
        format!(
            "/opt/homebrew/bin:/usr/local/bin:{}",
            std::env::var("PATH").unwrap_or_else(|_| "/usr/bin:/bin".into())
        )
    })
    .await
    .clone()
}

fn redact_text(text: &str, env: &Env) -> String {
    env.values()
        .filter(|value| !value.is_empty())
        .fold(text.to_owned(), |text, value| {
            text.replace(value, "[已隐藏]")
        })
}

fn redact(value: &mut Value, env: &Env) {
    match value {
        Value::String(text) => *text = redact_text(text, env),
        Value::Array(items) => items.iter_mut().for_each(|item| redact(item, env)),
        Value::Object(items) => items.values_mut().for_each(|item| redact(item, env)),
        _ => {}
    }
}

async fn start(server: &Server, env: &Env) -> Result<Session> {
    let mut command = Command::new(&server.command);
    // 只继承运行本地工具所需的环境，应用进程里的其他变量不交给 MCP。
    command
        .args(&server.args)
        .env_clear()
        .env("PATH", executable_path().await)
        .kill_on_drop(true);
    for name in ["HOME", "TMPDIR", "LANG", "USER"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    command.envs(env);
    let mut command = CommandWrap::from(command);
    #[cfg(unix)]
    command.wrap(process_wrap::tokio::ProcessGroup::leader());
    let (transport, _) = TokioChildProcess::builder(command)
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "无法启动本机 MCP，请检查命令和 PATH")?;
    timeout(Duration::from_secs(15), ().serve(transport))
        .await
        .map_err(|_| "本机 MCP 启动超时")?
        .map_err(|_| "本机 MCP 握手失败".into())
}

async fn discover(peer: &rmcp::Peer<RoleClient>, server: &Server, env: &Env) -> Result<Vec<Tool>> {
    let tools = timeout(Duration::from_secs(10), peer.list_all_tools())
        .await
        .map_err(|_| "读取本机 MCP 工具超时")?
        .map_err(|_| "无法读取本机 MCP 工具")?;
    if tools.len() > 128 {
        return Err("本机 MCP 最多支持 128 个工具".into());
    }
    let mut out = Vec::with_capacity(tools.len());
    for tool in tools {
        let name = tool.name.into_owned();
        if name.is_empty() || name.len() > 256 || redact_text(&name, env) != name {
            return Err("本机 MCP 返回了无效工具名称".into());
        }
        let destructive = tool.annotations.as_ref().is_none_or(|a| {
            a.destructive_hint == Some(true)
                || (a.read_only_hint != Some(true) && a.destructive_hint != Some(false))
        });
        let mut schema = Value::Object((*tool.input_schema).clone());
        redact(&mut schema, env);
        if schema.to_string().len() > 8192 {
            return Err("本机工具参数格式过大".into());
        }
        out.push(Tool {
            confirm: server
                .confirmations
                .get(&name)
                .copied()
                .unwrap_or(destructive),
            name,
            description: redact_text(tool.description.as_deref().unwrap_or(""), env)
                .chars()
                .take(1000)
                .collect(),
            destructive,
            input_schema: schema.as_object().cloned().ok_or("工具参数格式无效")?,
        });
    }
    Ok(out)
}

impl Bridge {
    async fn stop(&self, key: &Key) {
        let removed = self.processes.lock().await.remove(key);
        if let Some((_, mut session)) = removed {
            let _ = session.close_with_timeout(Duration::from_secs(4)).await;
        }
    }

    pub async fn shutdown(&self) {
        self.shutting_down.store(true, Ordering::Release);
        let _guard = self.config.lock().await;
        self.stop_all(None).await;
    }

    async fn stop_all(&self, owner: Option<&str>) {
        let mut processes = self.processes.lock().await;
        let keys: Vec<_> = processes
            .keys()
            .filter(|(account, _)| owner.is_none_or(|owner| account == owner))
            .cloned()
            .collect();
        let sessions: Vec<_> = keys
            .iter()
            .filter_map(|key| processes.remove(key))
            .collect();
        drop(processes);
        let mut tasks = tokio::task::JoinSet::new();
        for (_, mut session) in sessions {
            tasks.spawn(async move {
                let _ = session.close_with_timeout(Duration::from_secs(4)).await;
            });
        }
        while tasks.join_next().await.is_some() {}
    }

    async fn peer(&self, key: &Key, server: &Server, env: &Env) -> Result<rmcp::Peer<RoleClient>> {
        let mut processes = self.processes.lock().await;
        if let Some((revision, session)) = processes.get(key) {
            if *revision == server.revision
                && !session.is_closed()
                && !session.peer().is_transport_closed()
            {
                return Ok(session.peer().clone());
            }
        }
        processes.remove(key);
        let session = start(server, env).await?;
        let peer = session.peer().clone();
        processes.insert(key.clone(), (server.revision, session));
        Ok(peer)
    }
}

#[tauri::command]
pub async fn local_mcp_device(bridge: State<'_, Bridge>) -> Result<Value> {
    let _guard = bridge.config.lock().await;
    let entry = Entry::new(SERVICE, "local-mcp-device-id").map_err(|_| "无法打开设备钥匙串")?;
    let id = match entry.get_password() {
        Ok(value) => Uuid::parse_str(&value).map_err(|_| "设备标识无效")?,
        Err(keyring::Error::NoEntry) => {
            let id = Uuid::new_v4();
            entry
                .set_password(&id.to_string())
                .map_err(|_| "无法保存设备标识")?;
            id
        }
        Err(_) => return Err("无法读取设备标识".into()),
    };
    let name = std::process::Command::new("/usr/sbin/scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().chars().take(80).collect::<String>())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Mac".into());
    Ok(json!({ "deviceId": id, "name": name, "platform": "macos" }))
}

#[tauri::command]
pub async fn local_mcp_list(app: AppHandle, owner: String) -> Result<Vec<Server>> {
    load(&config_path(&app, &owner)?)
}

#[tauri::command]
pub async fn local_mcp_save(
    app: AppHandle,
    bridge: State<'_, Bridge>,
    owner: String,
    draft: Draft,
) -> Result<Server> {
    let _guard = bridge.config.lock().await;
    if bridge.shutting_down.load(Ordering::Acquire) {
        return Err("应用正在退出".into());
    }
    let path = config_path(&app, &owner)?;
    let mut servers = load(&path)?;
    let previous = draft
        .id
        .and_then(|id| servers.iter().find(|s| s.id == id))
        .cloned();
    if (draft.id.is_some() && previous.is_none()) || (previous.is_none() && servers.len() >= 20) {
        return Err("本机 MCP 不存在或已达到 20 个连接上限".into());
    }
    let env = match draft.env {
        Some(env) => env,
        None => previous
            .as_ref()
            .map(|old| read_env(&owner, old))
            .transpose()?
            .unwrap_or_default(),
    };
    if draft.name.trim().is_empty()
        || draft.name.chars().count() > 40
        || draft.command.trim().is_empty()
        || draft.command.len() > 1024
        || draft.args.len() > 64
        || draft.args.iter().any(|a| a.len() > 2048)
        || env.len() > 32
        || env.iter().any(|(k, v)| {
            k.is_empty()
                || k.len() > 128
                || v.len() > 8192
                || !k.bytes().enumerate().all(|(i, b)| {
                    b == b'_' || b.is_ascii_alphabetic() || (i > 0 && b.is_ascii_digit())
                })
        })
    {
        return Err("请检查名称、命令、参数和环境变量".into());
    }
    let mut server = Server {
        id: draft.id.unwrap_or_else(Uuid::new_v4),
        revision: Uuid::new_v4(),
        name: draft.name.trim().to_owned(),
        command: draft.command.trim().to_owned(),
        args: draft.args,
        env_names: env.keys().cloned().collect(),
        enabled: draft.enabled,
        tools: previous
            .as_ref()
            .map_or_else(Vec::new, |old| old.tools.clone()),
        confirmations: draft.confirmations,
    };
    if redact_text(&server.command, &env) != server.command
        || server.args.iter().any(|arg| redact_text(arg, &env) != *arg)
        || redact_text(&server.name, &env) != server.name
    {
        return Err("命令、参数和名称不能包含环境变量的值".into());
    }
    let session = if server.enabled {
        let mut session = start(&server, &env).await?;
        match discover(session.peer(), &server, &env).await {
            Ok(tools) => server.tools = tools,
            Err(error) => {
                let _ = session.close_with_timeout(Duration::from_secs(4)).await;
                return Err(error);
            }
        }
        Some(session)
    } else {
        None
    };
    if !env.is_empty() {
        let value = serde_json::to_string(&env).map_err(|_| "无法编码环境变量")?;
        secrets_entry(&owner, &server)?
            .set_password(&value)
            .map_err(|_| "无法写入 MCP 钥匙串记录")?;
    }
    servers.retain(|item| item.id != server.id);
    servers.push(server.clone());
    if let Err(error) = save(&path, &servers) {
        clean_env(&owner, &server);
        return Err(error);
    }
    let key = (owner.clone(), server.id);
    bridge.stop(&key).await;
    if let Some(session) = session {
        bridge
            .processes
            .lock()
            .await
            .insert(key, (server.revision, session));
    }
    if let Some(old) = previous {
        clean_env(&owner, &old);
    }
    Ok(server)
}

#[tauri::command]
pub async fn local_mcp_remove(
    app: AppHandle,
    bridge: State<'_, Bridge>,
    owner: String,
    id: Uuid,
) -> Result<()> {
    let _guard = bridge.config.lock().await;
    let path = config_path(&app, &owner)?;
    let mut servers = load(&path)?;
    if let Some(index) = servers.iter().position(|s| s.id == id) {
        let removed = servers.remove(index);
        save(&path, &servers)?;
        bridge.stop(&(owner.clone(), id)).await;
        clean_env(&owner, &removed);
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Call {
    call_id: Uuid,
    server_id: Uuid,
    revision: Uuid,
    tool: String,
    args: JsonObject,
    approved: bool,
}

#[tauri::command]
pub async fn local_mcp_call(
    app: AppHandle,
    bridge: State<'_, Bridge>,
    owner: String,
    call: Call,
) -> Result<Value> {
    let key = (owner.clone(), call.server_id);
    let cancelled = Arc::new(AtomicBool::new(false));
    {
        let mut calls = bridge.calls.lock().await;
        if calls.contains_key(&call.call_id) {
            return Err("本机调用已在处理".into());
        }
        calls.insert(
            call.call_id,
            (key.clone(), call.revision, cancelled.clone()),
        );
    }
    let result = async {
        let guard = bridge.config.lock().await;
        if cancelled.load(Ordering::Acquire) || bridge.shutting_down.load(Ordering::Acquire) {
            return Err("本机调用已取消".into());
        }
        let server = load(&config_path(&app, &owner)?)?
            .into_iter()
            .find(|s| s.id == call.server_id && s.enabled && s.revision == call.revision)
            .ok_or("本机 MCP 已停用或配置已更新")?;
        if !server.tools.iter().any(|tool| tool.name == call.tool) {
            return Err("没有这个本机工具".into());
        }
        let env = read_env(&owner, &server)?;
        let peer = bridge.peer(&key, &server, &env).await?;
        drop(guard);

        let tools = discover(&peer, &server, &env).await?;
        let current = tools
            .iter()
            .find(|tool| tool.name == call.tool)
            .ok_or("没有这个本机工具")?;
        if cancelled.load(Ordering::Acquire) {
            return Err("本机调用已取消".into());
        }
        if current.confirm && !call.approved {
            return Err("这项工具需要在 Mac 上确认".into());
        }
        let mut response = serde_json::to_value(
            timeout(
                Duration::from_secs(55),
                peer.call_tool(CallToolRequestParams::new(call.tool).with_arguments(call.args)),
            )
            .await
            .map_err(|_| "本机工具调用超时，结果可能未知")?
            .map_err(|_| "本机工具调用失败")?,
        )
        .map_err(|_| "无法读取本机工具结果")?;
        redact(&mut response, &env);
        if response.get("isError").and_then(Value::as_bool) == Some(true) {
            return Err("本机工具执行失败，请检查工具配置和参数".into());
        }
        let text = response.to_string();
        if text.chars().count() > 4000 {
            return Ok(
                json!({ "truncated": true, "head": text.chars().take(3600).collect::<String>() }),
            );
        }
        Ok(response)
    }
    .await;
    bridge.calls.lock().await.remove(&call.call_id);
    result
}

#[tauri::command]
pub async fn local_mcp_cancel(
    bridge: State<'_, Bridge>,
    owner: String,
    call_id: Uuid,
) -> Result<()> {
    let active = bridge.calls.lock().await.get(&call_id).cloned();
    if let Some((key, revision, cancelled)) = active {
        if key.0 == owner {
            cancelled.store(true, Ordering::Release);
            let mut processes = bridge.processes.lock().await;
            let removed = if processes
                .get(&key)
                .is_some_and(|(current, _)| *current == revision)
            {
                processes.remove(&key)
            } else {
                None
            };
            drop(processes);
            if let Some((_, mut session)) = removed {
                let _ = session.close_with_timeout(Duration::from_secs(4)).await;
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn local_mcp_stop_all(bridge: State<'_, Bridge>, owner: String) -> Result<()> {
    let _guard = bridge.config.lock().await;
    bridge.stop_all(Some(&owner)).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn lists_tools_calls_and_restarts_after_crash() {
        let bridge = Bridge::default();
        let key = ("fixture".into(), Uuid::new_v4());
        let config = Server {
            id: key.1,
            revision: Uuid::new_v4(),
            name: "stdio fixture".into(),
            command: "node".into(),
            args: vec![format!(
                "{}/tests/fixtures/stdio-mcp.mjs",
                env!("CARGO_MANIFEST_DIR")
            )],
            env_names: vec![],
            enabled: true,
            tools: vec![],
            confirmations: BTreeMap::new(),
        };
        let env = Env::from([("SOLOLAB_MCP_FIXTURE".into(), "fixture secret".into())]);
        let peer = bridge.peer(&key, &config, &env).await.unwrap();
        let tools = discover(&peer, &config, &env).await.unwrap();
        assert!(
            !tools
                .iter()
                .find(|tool| tool.name == "read")
                .unwrap()
                .confirm
        );
        assert!(
            tools
                .iter()
                .find(|tool| tool.name == "write")
                .unwrap()
                .confirm
        );
        let result = peer
            .call_tool(CallToolRequestParams::new("read"))
            .await
            .unwrap();
        let mut value = serde_json::to_value(result).unwrap();
        redact(&mut value, &env);
        assert!(value.to_string().contains("[已隐藏]"));
        assert!(peer
            .call_tool(CallToolRequestParams::new("crash"))
            .await
            .is_err());
        let peer = bridge.peer(&key, &config, &env).await.unwrap();
        assert!(peer
            .call_tool(CallToolRequestParams::new("read"))
            .await
            .is_ok());
        bridge.shutdown().await;
        assert!(bridge.processes.lock().await.is_empty());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn secrets_round_trip_through_macos_keychain() {
        let server = Server {
            id: Uuid::new_v4(),
            revision: Uuid::new_v4(),
            name: "fixture".into(),
            command: "node".into(),
            args: vec![],
            env_names: vec!["FIXTURE".into()],
            enabled: true,
            tools: vec![],
            confirmations: BTreeMap::new(),
        };
        let env = Env::from([("FIXTURE".into(), "macOS keychain test only".into())]);
        secrets_entry("fixture-test", &server)
            .unwrap()
            .set_password(&serde_json::to_string(&env).unwrap())
            .unwrap();
        let observed = read_env("fixture-test", &server);
        clean_env("fixture-test", &server);
        assert_eq!(observed.unwrap(), env);
        assert!(!serde_json::to_string(&server)
            .unwrap()
            .contains("macOS keychain test only"));
        assert!(matches!(
            secrets_entry("fixture-test", &server)
                .unwrap()
                .get_password(),
            Err(keyring::Error::NoEntry)
        ));
    }
}
