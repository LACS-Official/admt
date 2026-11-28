//! 深度刷机 Phase 1：设备枚举与环境体检（零写入、零风险）
//!
//! 对应 `docs/FLASH_MODE_INTEGRATION.md` §8.2 Phase 1：
//! - `detect_flash_device`：USB 枚举扫描 5 组 VID/PID（高通 9008/900E、MTK BROM/Preloader）
//! - `check_flash_env`：驱动与外部工具安装状态体检
//! - `launch_flash_tool`：启动用户自装的外部工具（QFIL/SP Flash Tool/edl/mtkclient）
//!
//! 本阶段不读写字库任何字节，仅做「看见 + 引导 + 检查」。

use crate::error::Result;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::Emitter;
use tokio::io::AsyncBufReadExt;

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

/// 深刷设备识别结果。`kind` 取值：
/// `qcom-edl` | `qcom-900e` | `mtk-brom` | `mtk-preloader` | `none`
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashDeviceInfo {
    pub kind: String,
    pub vid: String,
    pub pid: String,
    pub instance_id: Option<String>,
    pub name: Option<String>,
    /// 是否当前在线。false 表示来自注册表的历史接入记录（曾插入过，当前不在线）
    pub present: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashDetectResult {
    pub devices: Vec<FlashDeviceInfo>,
    pub checked_at: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashDriverStatus {
    pub id: String,
    pub label: String,
    pub installed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashToolStatus {
    pub id: String,
    pub label: String,
    pub installed: bool,
    pub path: Option<String>,
    /// `qcom` | `mtk` | `both`
    pub target: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashEnvReport {
    pub platform: String,
    pub drivers: Vec<FlashDriverStatus>,
    pub tools: Vec<FlashToolStatus>,
}

/// 已知深刷 USB 标识：(vid, pid, kind)
const KNOWN_PIDS: &[(&str, &str, &str)] = &[
    ("05c6", "9008", "qcom-edl"),
    ("05c6", "900e", "qcom-900e"),
    ("0e8d", "0003", "mtk-brom"),
    ("0e8d", "2000", "mtk-preloader"),
    ("0e8d", "2001", "mtk-preloader"),
];

fn classify(vid: &str, pid: &str) -> Option<&'static str> {
    let v = vid.trim().to_lowercase();
    let p = pid.trim().to_lowercase();
    KNOWN_PIDS
        .iter()
        .find(|(dv, dp, _)| *dv == v && *dp == p)
        .map(|(_, _, k)| *k)
}

fn now_epoch() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// detect_flash_device
// ---------------------------------------------------------------------------

/// 枚举当前连接的深刷设备。只读，不与设备通信。
#[tauri::command]
pub async fn detect_flash_device() -> Result<FlashDetectResult> {
    let devices = enumerate_flash_devices();
    let online = devices.iter().filter(|d| d.present).count();
    log::info!(
        "[flash-detect] 扫描完成：在线 {} 台，历史接入记录 {} 条",
        online,
        devices.len() - online
    );
    Ok(FlashDetectResult {
        devices,
        checked_at: now_epoch(),
    })
}

/// 从 `(vid, pid, instance_id, name)` 四元组构建设备列表并过滤已知 PID。
/// `present=false` 表示来自历史记录（注册表回退），设备当前不在线。
fn build_device_list(raw: Vec<(String, String, String, String)>, present: bool) -> Vec<FlashDeviceInfo> {
    raw.into_iter()
        .filter_map(|(vid, pid, instance, name)| {
            let kind = classify(&vid, &pid)?;
            Some(FlashDeviceInfo {
                kind: kind.to_string(),
                vid,
                pid,
                instance_id: if instance.is_empty() {
                    None
                } else {
                    Some(instance)
                },
                name: if name.is_empty() { None } else { Some(name) },
                present,
            })
        })
        .collect()
}

#[cfg(windows)]
fn enumerate_flash_devices() -> Vec<FlashDeviceInfo> {
    // PowerShell 一次取全量 USB 设备的 InstanceId / FriendlyName，
    // 深刷设备在 Windows 上一律以 USB PnP 实体出现（9008 常伴 COM 口）。
    // 输出格式：`InstanceId|FriendlyName` 逐行，避免 ConvertTo-Json 单元素数组歧义。
    let script = "Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match 'VID_(05C6|0E8D)' } | ForEach-Object { $_.InstanceId + '|' + $_.FriendlyName }";
    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output();

    let mut raw: Vec<(String, String, String, String)> = Vec::new();
    match output {
        Ok(out) if out.status.success() => {
            let text = String::from_utf8_lossy(&out.stdout);
            for line in text.lines() {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                let (instance, name) = match line.split_once('|') {
                    Some((a, b)) => (a.trim().to_string(), b.trim().to_string()),
                    None => (line.to_string(), String::new()),
                };
                // InstanceId 形如 USB\VID_05C6&PID_9008\5&...
                if let Some((vid, pid)) = parse_vid_pid_from_instance(&instance) {
                    raw.push((vid, pid, instance, name));
                }
            }
        }
        Ok(out) => {
            log::warn!(
                "[flash-detect] PowerShell 枚举失败: {}",
                String::from_utf8_lossy(&out.stderr)
            );
        }
        Err(e) => {
            log::warn!("[flash-detect] PowerShell 调用失败: {e}");
        }
    }

    // PowerShell 不可用/失败时回退注册表历史枚举。
    // 注册表只能证明设备「曾经接入过」，不能代表当前在线，必须标记 present=false。
    if raw.is_empty() {
        return build_device_list(enumerate_from_registry(), false);
    }
    build_device_list(raw, true)
}

/// 从 `USB\VID_xxxx&PID_xxxx\...` 形态的 InstanceId 提取 vid/pid。
#[cfg(windows)]
fn parse_vid_pid_from_instance(instance: &str) -> Option<(String, String)> {
    let upper = instance.to_uppercase();
    let v_idx = upper.find("VID_")?;
    let vid = upper.get(v_idx + 4..v_idx + 8)?.to_string();
    let p_idx = upper.find("PID_")?;
    let pid = upper.get(p_idx + 4..p_idx + 8)?.to_string();
    Some((vid, pid))
}

/// 注册表回退：HKLM\SYSTEM\CurrentControlSet\Enum\USB 下按 VID_*/PID_* 子键枚举。
/// 只能发现「曾经接入过」的设备，仅作 PowerShell 失败时的兜底。
#[cfg(windows)]
fn enumerate_from_registry() -> Vec<(String, String, String, String)> {
    use winreg::enums::*;
    use winreg::RegKey;

    let mut raw = Vec::new();
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let usb = match hklm.open_subkey(r"SYSTEM\CurrentControlSet\Enum\USB") {
        Ok(k) => k,
        Err(_) => return raw,
    };
    for entry in usb.enum_keys().flatten() {
        let key_name = entry.to_uppercase();
        if !key_name.starts_with("VID_") || !key_name.contains("&PID_") {
            continue;
        }
        let (vid, pid) = match parse_vid_pid_from_instance(&key_name) {
            Some(v) => v,
            None => continue,
        };
        // 每个 VID&PID 键下按实例 ID 再分层
        if let Ok(dev_key) = usb.open_subkey(&entry) {
            for inst in dev_key.enum_keys().flatten() {
                raw.push((vid.clone(), pid.clone(), format!("USB\\{entry}\\{inst}"), String::new()));
            }
        }
    }
    raw
}

#[cfg(target_os = "linux")]
fn enumerate_flash_devices() -> Vec<FlashDeviceInfo> {
    // sysfs：/sys/bus/usb/devices/*/idVendor + idProduct
    let mut raw = Vec::new();
    if let Ok(entries) = std::fs::read_dir("/sys/bus/usb/devices") {
        for entry in entries.flatten() {
            let dir = entry.path();
            let vid = std::fs::read_to_string(dir.join("idVendor")).unwrap_or_default();
            let pid = std::fs::read_to_string(dir.join("idProduct")).unwrap_or_default();
            if vid.is_empty() || pid.is_empty() {
                continue;
            }
            let name = std::fs::read_to_string(dir.join("product")).unwrap_or_default();
            raw.push((
                vid.trim().to_lowercase(),
                pid.trim().to_lowercase(),
                entry.file_name().to_string_lossy().to_string(),
                name.trim().to_string(),
            ));
        }
    }
    build_device_list(raw, true)
}

#[cfg(target_os = "macos")]
fn enumerate_flash_devices() -> Vec<FlashDeviceInfo> {
    // macOS 对 EDL/BROM 支持有限，仅做尽力识别（system_profiler）。
    let output = std::process::Command::new("system_profiler")
        .arg("SPUSBDataType")
        .output();
    let mut raw = Vec::new();
    if let Ok(out) = output {
        let text = String::from_utf8_lossy(&out.stdout);
        let mut current_vid = String::new();
        let mut current_pid = String::new();
        let mut current_name = String::new();
        for line in text.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix("Product ID:") {
                current_pid = rest.trim().trim_start_matches("0x").to_lowercase();
            } else if let Some(rest) = trimmed.strip_prefix("Vendor ID:") {
                // 形如 "0x05c6  (Qualcomm Incorporated)"
                let hex = rest.split_whitespace().next().unwrap_or("");
                current_vid = hex.trim_start_matches("0x").to_lowercase();
            } else if let Some(rest) = trimmed.strip_prefix("Manufacturer:") {
                current_name = rest.trim().to_string();
                if !current_vid.is_empty() && !current_pid.is_empty() {
                    raw.push((
                        current_vid.clone(),
                        current_pid.clone(),
                        String::new(),
                        current_name.clone(),
                    ));
                    current_vid.clear();
                    current_pid.clear();
                }
            }
        }
    }
    build_device_list(raw, true)
}

// ---------------------------------------------------------------------------
// check_flash_env
// ---------------------------------------------------------------------------

/// 体检驱动与外部工具安装状态。只读。
#[tauri::command]
pub async fn check_flash_env() -> Result<FlashEnvReport> {
    let report = FlashEnvReport {
        platform: std::env::consts::OS.to_string(),
        drivers: check_drivers(),
        tools: check_tools(),
    };
    log::info!(
        "[flash-env] 体检完成：驱动 {}/{} 可用，工具 {}/{} 已安装",
        report.drivers.iter().filter(|d| d.installed).count(),
        report.drivers.len(),
        report.tools.iter().filter(|t| t.installed).count(),
        report.tools.len()
    );
    Ok(report)
}

#[cfg(windows)]
fn check_drivers() -> Vec<FlashDriverStatus> {
    use winreg::enums::*;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let services = hklm
        .open_subkey(r"SYSTEM\CurrentControlSet\Services")
        .ok();

    let service_exists = |name: &str| -> bool {
        services
            .as_ref()
            .map(|s| s.open_subkey(name).is_ok())
            .unwrap_or(false)
    };

    vec![
        FlashDriverStatus {
            id: "qcom-qdloader".into(),
            label: "Qualcomm HS-USB QDLoader 9008".into(),
            installed: service_exists("qcser"),
        },
        FlashDriverStatus {
            id: "qcom-usbdk".into(),
            label: "UsbDk（libusb 通道）".into(),
            installed: service_exists("UsbDk"),
        },
        FlashDriverStatus {
            id: "mtk-vcom".into(),
            label: "MediaTek DA/Preloader USB VCOM".into(),
            // MTK VCOM 驱动服务名随版本变化，多候选匹配
            installed: ["mtkcom", "usb2ser", "MTKUSB", "mtk_vcom"]
                .iter()
                .any(|n| service_exists(n)),
        },
    ]
}

#[cfg(not(windows))]
fn check_drivers() -> Vec<FlashDriverStatus> {
    // Linux/macOS 驱动为 libusb/udev 规则，无法稳定从用户态判定安装状态。
    vec![
        FlashDriverStatus {
            id: "qcom-qdloader".into(),
            label: "Qualcomm QDLoader（libusb/udev）".into(),
            installed: false,
        },
        FlashDriverStatus {
            id: "qcom-usbdk".into(),
            label: "UsbDk（libusb 通道）".into(),
            installed: false,
        },
        FlashDriverStatus {
            id: "mtk-vcom".into(),
            label: "MediaTek DA/Preloader USB VCOM".into(),
            installed: false,
        },
    ]
}

/// 在 PATH 与候选目录里找可执行文件。
pub(crate) fn find_tool(candidates: &[&str]) -> Option<String> {
    for c in candidates {
        let p = PathBuf::from(c);
        if p.is_file() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    // PATH 查找：Windows 用 where，Unix 用 which
    let first = candidates[0];
    let base = std::path::Path::new(first)
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| first.to_string());

    #[cfg(windows)]
    let lookup = std::process::Command::new("where").arg(&base).output();
    #[cfg(not(windows))]
    let lookup = std::process::Command::new("which").arg(&base).output();

    if let Ok(out) = lookup {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            if let Some(line) = text.lines().find(|l| !l.trim().is_empty()) {
                return Some(line.trim().to_string());
            }
        }
    }
    None
}

fn check_tools() -> Vec<FlashToolStatus> {
    #[cfg(windows)]
    let (qfil_cands, spft_cands, python_cands) = (
        vec![
            r"C:\Program Files (x86)\Qualcomm\QPST\bin\QFIL.exe",
            r"C:\Program Files\Qualcomm\QPST\bin\QFIL.exe",
            r"C:\Qualcomm\QPST\bin\QFIL.exe",
            r"C:\Program Files (x86)\Qualcomm\QPST\bin\QFIL.exe",
        ],
        vec![
            r"C:\Smart Phone Flash Tool\flash_tool.exe",
            r"C:\SP_Flash_Tool\flash_tool.exe",
            r"C:\Program Files\SP_Flash_Tool\flash_tool.exe",
            r"D:\SP_Flash_Tool\flash_tool.exe",
            r"D:\Smart Phone Flash Tool\flash_tool.exe",
        ],
        vec!["python", "python3"],
    );
    #[cfg(not(windows))]
    let (qfil_cands, spft_cands, python_cands) = (
        vec!["QFIL", "qfil"],
        vec!["flash_tool", "SP_Flash_Tool"],
        vec!["python", "python3"],
    );

    let qfil = find_tool(&qfil_cands);
    let spft = find_tool(&spft_cands);
    let python = find_tool(&python_cands);
    // edl / mtkclient 装在 Python Scripts 目录，`where edl` 即可命中；
    // 命中不了时也尝试常见 pip 脚本名。
    let edl = find_tool(&["edl", "edl.py"]);
    let mtk = find_tool(&["mtk", "mtk.py"]);

    vec![
        FlashToolStatus {
            id: "qfil".into(),
            label: "QFIL / QPST（高通官方线刷）".into(),
            installed: qfil.is_some(),
            path: qfil,
            target: "qcom".into(),
        },
        FlashToolStatus {
            id: "spft".into(),
            label: "SP Flash Tool（MTK 官方线刷）".into(),
            installed: spft.is_some(),
            path: spft,
            target: "mtk".into(),
        },
        FlashToolStatus {
            id: "python".into(),
            label: "Python 运行环境".into(),
            installed: python.is_some(),
            path: python,
            target: "both".into(),
        },
        FlashToolStatus {
            id: "edl".into(),
            label: "bkerler/edl（高通协议 CLI）".into(),
            installed: edl.is_some(),
            path: edl,
            target: "qcom".into(),
        },
        FlashToolStatus {
            id: "mtkclient".into(),
            label: "bkerler/mtkclient（MTK 深刷 CLI）".into(),
            installed: mtk.is_some(),
            path: mtk,
            target: "mtk".into(),
        },
    ]
}

// ---------------------------------------------------------------------------
// launch_flash_tool
// ---------------------------------------------------------------------------

/// 启动用户自装的外部工具。`custom_path` 优先于自动探测路径。
/// 仅 spawn 进程，不传任何刷写参数——Phase 1 零写入。
#[tauri::command]
pub async fn launch_flash_tool(tool_id: String, custom_path: Option<String>) -> Result<String> {
    let tools = check_tools();
    let known = tools.iter().find(|t| t.id == tool_id).ok_or_else(|| {
        crate::error::AdmtError::ConfigError {
            message: format!("未知工具: {tool_id}"),
        }
    })?;

    let target = custom_path
        .filter(|p| !p.trim().is_empty())
        .or_else(|| known.path.clone())
        .ok_or_else(|| {
            crate::error::AdmtError::FileNotFound {
                path: format!("未找到工具 {}，请先安装或手动指定路径", known.label),
            }
        })?;

    let target_path = PathBuf::from(&target);
    if !target_path.is_file() {
        return Err(crate::error::AdmtError::FileNotFound {
            path: target.clone(),
        });
    }

    log::info!("[flash-tool] 启动外部工具 {tool_id}: {target}");

    let mut cmd = std::process::Command::new(&target_path);
    // 工具工作目录设为其所在目录，部分工具依赖同目录配置文件
    if let Some(dir) = target_path.parent() {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // DETACHED_PROCESS：独立窗口运行，不随 ADMT 退出被杀
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_CONSOLE);
    }

    match cmd.spawn() {
        Ok(_) => {
            log::info!("[flash-tool] {tool_id} 已启动");
            Ok(format!("已启动 {}", known.label))
        }
        Err(e) => {
            log::error!("[flash-tool] {tool_id} 启动失败: {e}");
            Err(crate::error::AdmtError::CommandFailed {
                command: format!("launch_flash_tool({tool_id})"),
                error: e.to_string(),
            })
        }
    }
}

// ---------------------------------------------------------------------------
// flash_cli_run / flash_cli_stop（Phase 2：受控集成 bkerler/edl 与 mtkclient CLI）
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlashCliResult {
    pub success: bool,
    pub exit_code: Option<i32>,
    pub output: String,
    pub error: Option<String>,
    pub duration_ms: u64,
}

/// 当前正在运行的深刷 CLI 子进程 PID，0 表示无。
static FLASH_CLI_PID: AtomicU32 = AtomicU32::new(0);

fn resolve_cli_binary(tool_id: &str, tool_path: Option<String>) -> Result<String> {
    if let Some(p) = tool_path.filter(|s| !s.trim().is_empty()) {
        return Ok(p.trim().to_string());
    }
    let candidates: &[&str] = match tool_id {
        "mtk" => &["mtk", "mtk.py"],
        _ => &["edl", "edl.py"],
    };
    find_tool(candidates).ok_or_else(|| crate::error::AdmtError::FileNotFound {
        path: format!("未找到 {tool_id} 工具，请先安装对应 CLI 或手动指定路径"),
    })
}

/// 运行一次深刷 CLI 子进程（bkerler/edl 或 mtkclient），输出逐行实时推送到 `flash-cli-log` 事件。
/// bkerler/edl 典型参数（tool_id = "edl"）：
/// - 整包刷写：`["--loader", <programmer.mbn>, "rawxml", <rawprogram 所在目录>]`
/// - 单分区写入：`["--loader", <programmer.mbn>, "w", <partition>, <image.img>]`
/// - 擦除分区：`["--loader", <programmer.mbn>, "e", <partition>]`
/// - 重启设备：`["reset"]`
/// mtkclient 典型参数（tool_id = "mtk"）：
/// - 整包写入：`["wl", <镜像目录>]`（可选 `"--preloader", <file>` 前缀）
/// - 单分区写入：`["w", <partition>, <image>]`；读出备份：`["r", <partition>, <save.img>]`
/// - 擦除分区：`["e", <partition>]`；重启设备：`["reset"]`
#[tauri::command]
pub async fn flash_cli_run(
    app: tauri::AppHandle,
    tool_id: String,
    args: Vec<String>,
    tool_path: Option<String>,
    timeout_secs: Option<u64>,
) -> Result<FlashCliResult> {
    if !matches!(tool_id.as_str(), "edl" | "mtk") {
        return Err(crate::error::AdmtError::InvalidInput {
            message: format!("未知深刷 CLI: {tool_id}"),
        });
    }
    if args.is_empty() {
        return Err(crate::error::AdmtError::InvalidInput {
            message: "CLI 参数为空".to_string(),
        });
    }
    let binary = resolve_cli_binary(&tool_id, tool_path)?;
    let started = std::time::Instant::now();
    let timeout = std::time::Duration::from_secs(timeout_secs.unwrap_or(1800).clamp(30, 7200));
    log::info!(
        "[flash-cli] 启动 {}：{} {}（超时 {}s）",
        tool_id,
        binary,
        args.join(" "),
        timeout.as_secs()
    );

    let mut child = tokio::process::Command::new(&binary)
        .args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| crate::error::AdmtError::CommandFailed {
            command: format!("edl {}", args.join(" ")),
            error: format!("启动失败：{e}（请确认 edl 可执行）"),
        })?;

    if let Some(pid) = child.id() {
        FLASH_CLI_PID.store(pid, Ordering::SeqCst);
    }

    // stdout / stderr 各自逐行 emit 事件并写入共享缓冲
    let buffer = std::sync::Arc::new(tokio::sync::Mutex::new(Vec::<String>::new()));
    let mut readers = Vec::new();
    if let Some(pipe) = child.stdout.take() {
        let app = app.clone();
        let buffer = buffer.clone();
        readers.push(tokio::spawn(async move {
            let mut lines = tokio::io::BufReader::new(pipe).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app.emit(
                    "flash-cli-log",
                    serde_json::json!({ "line": line, "stream": "stdout" }),
                );
                buffer.lock().await.push(line);
            }
        }));
    }
    if let Some(pipe) = child.stderr.take() {
        let app = app.clone();
        let buffer = buffer.clone();
        readers.push(tokio::spawn(async move {
            let mut lines = tokio::io::BufReader::new(pipe).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let _ = app.emit(
                    "flash-cli-log",
                    serde_json::json!({ "line": line, "stream": "stderr" }),
                );
                buffer.lock().await.push(line);
            }
        }));
    }

    let wait = async {
        let status = child.wait().await;
        for r in readers {
            let _ = r.await;
        }
        status
    };

    let result = match tokio::time::timeout(timeout, wait).await {
        Ok(Ok(status)) => FlashCliResult {
            success: status.success(),
            exit_code: status.code(),
            output: buffer.lock().await.join("\n"),
            error: None,
            duration_ms: started.elapsed().as_millis() as u64,
        },
        Ok(Err(e)) => FlashCliResult {
            success: false,
            exit_code: None,
            output: buffer.lock().await.join("\n"),
            error: Some(format!("等待 edl 退出失败：{e}")),
            duration_ms: started.elapsed().as_millis() as u64,
        },
        Err(_) => {
            // 超时：终止整棵进程树
            let pid = FLASH_CLI_PID.swap(0, Ordering::SeqCst);
            if pid != 0 {
                kill_edl_process(pid).await;
            }
            FlashCliResult {
                success: false,
                exit_code: None,
                output: buffer.lock().await.join("\n"),
                error: Some(format!(
                    "执行超时（{}s），已终止 edl 进程",
                    timeout.as_secs()
                )),
                duration_ms: started.elapsed().as_millis() as u64,
            }
        }
    };

    FLASH_CLI_PID.store(0, Ordering::SeqCst);
    log::info!(
        "[flash-cli] 结束：success={} exit={:?} 用时 {}ms",
        result.success,
        result.exit_code,
        result.duration_ms
    );
    Ok(result)
}

async fn kill_edl_process(pid: u32) {
    #[cfg(windows)]
    let _ = tokio::process::Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .output()
        .await;
    #[cfg(not(windows))]
    let _ = tokio::process::Command::new("kill")
        .args(["-9", &pid.to_string()])
        .output()
        .await;
}

/// 终止当前正在运行的深刷 CLI 子进程（整棵进程树）。
#[tauri::command]
pub async fn flash_cli_stop() -> Result<String> {
    let pid = FLASH_CLI_PID.swap(0, Ordering::SeqCst);
    if pid == 0 {
        return Ok("当前没有正在运行的深刷 CLI 进程".to_string());
    }
    kill_edl_process(pid).await;
    log::info!("[flash-cli] 用户终止深刷 CLI 进程 (pid {pid})");
    Ok(format!("已终止深刷 CLI 进程 (pid {pid})"))
}
