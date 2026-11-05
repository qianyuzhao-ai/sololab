// 发布版不弹出额外的命令行窗口（只对 Windows 有意义，留着以后用）。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    sololab_desktop_lib::run()
}
