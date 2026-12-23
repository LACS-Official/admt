//! 环境体检医生：聚合底层可诊断项，输出结构化结果供前端一键排障。
//!
//! 设计原则：
//! - 仅在这里实现「无法用现有命令替代」的检测（ADB 端口占用 / 冲突进程 / adb 进程数）。
//! - ADB 工具路径、scrcpy、驱动、管理员权限等已有专门命令，由前端聚合复用，避免重复实现。

use crate::error::Result;
use serde::Serialize;
use tauri::Manager;

/// 单个端口监听进程信息
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortListener {
    pub pid: u32,
    pub name: String,
    /// 是否为标准 adb.exe / adb 进程
    pub is_adb: bool,
}

/// ADB 服务端口与冲突进程体检结果
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbConflictReport {
    pub platform: String,
    pub port: u16,
    /// 端口上是否存在 LISTENING 进程（有则说明 adb server 已在跑，或有程序抢占）
    pub port_in_use: bool,
    pub listeners: Vec<PortListener>,
    /// 系统中 adb.exe / adb 进程总数
    pub adb_process_count: usize,
    /// 非 adb 却监听 5037 的进程名（典型：各手机助手 / 模拟器自带 adb 导致端口互抢）
    pub conflicting_names: Vec<String>,
    /// 是否检测到潜在冲突（多进程抢占、或非 adb 程序占用端口）
    pub conflict: bool,
    pub detail: String,
}

fn run_capture(program: &str, args: &[&str]) -> Option<String> {
    let mut cmd = std::process::Command::new(program);
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        // 部分命令即便无匹配也会非零退出，这里仍返回 stdout 供上层判空
        return Some(String::from_utf8_lossy(&out.stdout).to_string());
    }
    Some(String::from_utf8_lossy(&out.stdout).to_string())
}

/// 解析进程名（windows tasklist）
#[cfg(windows)]
fn process_name_by_pid(pid: u32) -> String {
    let out = run_capture(
        "tasklist",
        &["/FI", &format!("PID eq {}", pid), "/NH", "/FO", "CSV"],
    );
    if let Some(text) = out {
        for line in text.lines() {
            // CSV: "name","pid","..."
            if let Some(first) = line.split(',').next() {
                let name = first.trim_matches('"').trim();
                if !name.is_empty() && !name.starts_with("INFO") {
                    return name.to_string();
                }
            }
        }
    }
    format!("pid-{}", pid)
}

#[cfg(not(windows))]
fn process_name_by_pid(pid: u32) -> String {
    let out = run_capture("ps", &["-p", &pid.to_string(), "-o", "comm="]);
    out.map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("pid-{}", pid))
}

fn is_adb_name(name: &str) -> bool {
    let n = name.to_lowercase();
    n == "adb.exe" || n == "adb"
}

/// 查询指定端口的 LISTENING 进程
fn collect_listeners(port: u16) -> Vec<PortListener> {
    let mut listeners = Vec::new();
    let mut seen: std::collections::HashSet<u32> = std::collections::HashSet::new();

    #[cfg(windows)]
    {
        if let Some(text) = run_capture("netstat", &["-ano", "-p", "tcp"]) {
            for line in text.lines() {
                if !line.to_uppercase().contains("LISTENING") {
                    continue;
                }
                // 协议 本地地址 外部地址 状态 PID：按本地地址列末尾端口精确匹配，避免 5037 误命中 50370
                let cols: Vec<&str> = line.split_whitespace().collect();
                let local_addr = match cols.get(1) {
                    Some(v) => *v,
                    None => continue,
                };
                if local_addr.rsplit(':').next().and_then(|p| p.parse::<u16>().ok())
                    != Some(port)
                {
                    continue;
                }
                if let Some(pid_str) = cols.last() {
                    if let Ok(pid) = pid_str.parse::<u32>() {
                        if pid == 0 || seen.contains(&pid) {
                            continue;
                        }
                        seen.insert(pid);
                        let name = process_name_by_pid(pid);
                        listeners.push(PortListener {
                            pid,
                            is_adb: is_adb_name(&name),
                            name,
                        });
                    }
                }
            }
        }
    }

    #[cfg(not(windows))]
    {
        // 优先 lsof，退回 ss
        let mut pids: Vec<u32> = Vec::new();
        if let Some(text) = run_capture("lsof", &["-nP", "-iTCP", "-sTCP:LISTEN"]) {
            for line in text.lines().skip(1) {
                let cols: Vec<&str> = line.split_whitespace().collect();
                // COMMAND PID USER ... ；本地地址含 :port
                if let Some(local) = cols.get(8) {
                    if local.ends_with(&format!(":{}", port)) {
                        if let Some(pid) = cols.get(1).and_then(|p| p.parse::<u32>().ok()) {
                            pids.push(pid);
                        }
                    }
                }
            }
        }
        if pids.is_empty() {
            if let Some(text) = run_capture("ss", &["-ltnp"]) {
                for line in text.lines() {
                    let matches_port = line.split_whitespace().any(|token| {
                        token
                            .rsplit(':')
                            .next()
                            .and_then(|p| {
                                p.trim_end_matches(|c: char| !c.is_ascii_digit())
                                    .parse::<u16>()
                                    .ok()
                            })
                            == Some(port)
                    });
                    if matches_port {
                        // users:(("adb",pid=1234,fd=...))
                        for seg in line.split(',') {
                            if let Some(rest) = seg.strip_prefix("pid=") {
                                if let Ok(pid) = rest.trim().trim_end_matches(')').parse::<u32>() {
                                    pids.push(pid);
                                }
                            }
                        }
                    }
                }
            }
        }
        for pid in pids {
            if pid == 0 || seen.contains(&pid) {
                continue;
            }
            seen.insert(pid);
            let name = process_name_by_pid(pid);
            listeners.push(PortListener {
                pid,
                is_adb: is_adb_name(&name),
                name,
            });
        }
    }

    listeners
}

/// 统计当前 adb 进程数量
fn count_adb_processes() -> usize {
    #[cfg(windows)]
    {
        let text = run_capture("tasklist", &["/FI", "IMAGENAME eq adb.exe", "/NH"]);
        text.map(|t| {
            t.lines()
                .filter(|l| l.to_lowercase().contains("adb.exe"))
                .count()
        })
        .unwrap_or(0)
    }
    #[cfg(not(windows))]
    {
        let text = run_capture("ps", &["-eo", "comm="]);
        text.map(|t| {
            t.lines().filter(|l| l.trim() == "adb").count()
        })
        .unwrap_or(0)
    }
}

/// 检测 ADB 服务端口（默认 5037）是否被占用、是否存在冲突进程。
/// 只读，不修改任何系统状态；所有修复动作由前端调用既有命令完成。
#[tauri::command]
pub async fn check_adb_conflicts(port: Option<u16>) -> Result<AdbConflictReport> {
    let target_port = port.unwrap_or(5037);
    let listeners = collect_listeners(target_port);
    let adb_process_count = count_adb_processes();

    let conflicting_names: Vec<String> = listeners
        .iter()
        .filter(|l| !l.is_adb)
        .map(|l| l.name.clone())
        .collect();

    // 端口被非 adb 程序监听，或 adb 进程数 > 1 → 判定潜在冲突
    let port_held_by_foreign = listeners.iter().any(|l| !l.is_adb);
    let conflict = port_held_by_foreign || adb_process_count > 1;

    let detail = if listeners.is_empty() {
        format!("端口 {} 当前无监听进程，ADB 服务未运行（属正常空闲状态）", target_port)
    } else if port_held_by_foreign {
        format!(
            "端口 {} 被 {} 占用，可能与 ADMT 内置 adb 冲突（多个手机助手/模拟器会自带 adb 抢占该端口）",
            target_port,
            conflicting_names.join("、")
        )
    } else if adb_process_count > 1 {
        format!("端口 {} 由 adb 监听，但检测到 {} 个 adb 进程同时存在，建议重启 ADB 服务归一", target_port, adb_process_count)
    } else {
        format!("端口 {} 由单个 adb 进程正常监听", target_port)
    };

    Ok(AdbConflictReport {
        platform: std::env::consts::OS.to_string(),
        port: target_port,
        port_in_use: !listeners.is_empty(),
        listeners,
        adb_process_count,
        conflicting_names,
        conflict,
        detail,
    })
}

/// 系统版本描述（诊断快照用）
fn detect_os_version() -> String {
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        if let Ok(hklm) = RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey("SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion")
        {
            let product: String = hklm.get_value("ProductName").unwrap_or_default();
            let display: String = hklm.get_value("DisplayVersion").unwrap_or_default();
            let ubr: u32 = hklm.get_value("UBR").unwrap_or(0);
            if !product.is_empty() {
                let build: String = hklm.get_value("CurrentBuildNumber").unwrap_or_default();
                let mut s = format!("{} (Build {}", product, build);
                if !display.is_empty() {
                    s.push_str(&format!(", {display}"));
                }
                if ubr > 0 {
                    s.push_str(&format!(".{ubr}"));
                }
                s.push(')');
                return s;
            }
        }
        "Windows".to_string()
    }
    #[cfg(not(windows))]
    {
        if let Ok(out) = std::process::Command::new("uname").args(["-sr"]).output() {
            if out.status.success() {
                return String::from_utf8_lossy(&out.stdout).trim().to_string();
            }
        }
        std::env::consts::OS.to_string()
    }
}

/// WebView 运行时版本（Windows 读 EdgeUpdate 注册表；其余平台为系统 WebKit）
fn detect_webview_version() -> String {
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        const KEY: &str = "SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-9BDF-00C3A9A7E4C5}";
        const KEY2: &str = "SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-9BDF-00C3A9A7E4C5}";
        for (hive, key) in [(HKEY_LOCAL_MACHINE, KEY), (HKEY_CURRENT_USER, KEY2)] {
            if let Ok(pv) = RegKey::predef(hive).open_subkey(key).and_then(|k| k.get_value::<String, _>("pv")) {
                if !pv.is_empty() && pv != "0.0.0.0" {
                    return format!("WebView2 Runtime {pv}");
                }
            }
        }
        "WebView2 未检测到".to_string()
    }
    #[cfg(not(windows))]
    {
        "系统 WebKit".to_string()
    }
}

/// 关于页「运行环境」诊断快照：版本/构建/工具链/平台/WebView/目录
#[tauri::command]
pub async fn get_diagnostic_info(app: tauri::AppHandle) -> Result<serde_json::Value> {
    let pkg = app.package_info();
    let data_dir = app.path().app_data_dir().map(|p| p.display().to_string()).unwrap_or_default();
    let config_dir = app.path().app_config_dir().map(|p| p.display().to_string()).unwrap_or_default();
    let exe_path = std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default();
    Ok(serde_json::json!({
        "version": pkg.version.to_string(),
        "buildDate": env!("BUILD_DATE"),
        "commit": option_env!("GIT_HASH").unwrap_or(""),
        "tauriVersion": env!("ADMT_TAURI_VERSION"),
        "rustVersion": env!("ADMT_RUSTC_VERSION"),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "osVersion": detect_os_version(),
        "webview": detect_webview_version(),
        "dataDir": data_dir,
        "configDir": config_dir,
        "exePath": exe_path,
    }))
}
