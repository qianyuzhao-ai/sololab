fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "auth_token_get",
        "auth_token_set",
        "auth_token_clear",
        "local_mcp_device",
        "local_mcp_list",
        "local_mcp_save",
        "local_mcp_remove",
        "local_mcp_call",
        "local_mcp_cancel",
        "local_mcp_stop_all",
        "codex_start",
        "codex_runtime_status",
        "codex_install_runtime",
        "codex_send",
        "codex_stop",
        "codex_stderr",
        "codex_pick_project",
        "codex_list_projectless_threads",
        "terminal_start",
        "terminal_write",
        "terminal_resize",
        "terminal_stop",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("生成桌面权限失败");
}
