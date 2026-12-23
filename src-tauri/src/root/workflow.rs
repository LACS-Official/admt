//! Root 工作流的安全闭环与设备端辅助修补通道。
//!
//! 提供：前置检查、原镜像备份、fastboot 在线探测、刷后 root 验证、
//! 日志落盘、备份清单，以及「把原镜像交给设备端官方 App 修补并取回产物」。

use crate::error::{AdmtError, Result};
use crate::root::patch::{
    sha256_file, validate_input_image, validate_patched_image, PatchOutcome, ERR_OUTPUT_INVALID,
};
use crate::utils::{execute_adb_command, execute_fastboot_command};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::collections::BTreeSet;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::Manager;

fn patch_err(detail: impl AsRef<str>) -> AdmtError {
    AdmtError::Command(format!("{}:{}", ERR_OUTPUT_INVALID, detail.as_ref()))
}

async fn adb_run(serial: &str, args: &[&str], timeout: u64) -> Result<String> {
    let mut full: Vec<&str> = vec!["-s", serial];
    full.extend_from_slice(args);
    let result = execute_adb_command(&full, Some(timeout)).await?;
    let output = if result.output.trim().is_empty() {
        result.error.clone().unwrap_or_default()
    } else {
        result.output
    };
    if !result.success {
        return Err(AdmtError::Command(format!(
            "设备命令执行失败: {}",
            output.trim()
        )));
    }
    Ok(output)
}

fn app_dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    app.path()
        .app_data_dir()
        .map_err(|e| AdmtError::Io(format!("无法定位应用数据目录: {}", e)))
}

// ---------------------------------------------------------------- 前置检查

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootPreflight {
    pub serial: String,
    pub connected: bool,
    pub model: Option<String>,
    pub sdk: Option<i32>,
    pub bootloader_unlocked: Option<bool>,
    pub verified_boot_state: Option<String>,
    pub ab_slot: Option<String>,
    pub anti_rollback: Option<String>,
    pub avb_enabled: Option<bool>,
    pub recommended_partition: String,
    pub requested_partition: String,
    pub available_partitions: Vec<String>,
    pub partition_table_detected: bool,
    pub build_incremental: Option<String>,
    pub blockers: Vec<String>,
    pub warnings: Vec<String>,
}

const ROOT_RELEVANT_PARTITIONS: [&str; 8] = [
    "boot",
    "init_boot",
    "vendor_boot",
    "recovery",
    "dtbo",
    "vbmeta",
    "super",
    "misc",
];

fn normalize_partition_name(raw: &str) -> String {
    let name = raw.trim();
    for suffix in ["_a", "_b"] {
        if let Some(base) = name.strip_suffix(suffix) {
            if !base.is_empty() {
                return base.to_string();
            }
        }
    }
    name.to_string()
}

/// 解析 `ls /dev/block/by-name` 输出，归并 A/B 槽位后缀，仅保留与 Root 刷写相关的分区。
fn parse_root_relevant_partitions(output: &str) -> Vec<String> {
    let mut set = BTreeSet::new();
    for token in output.split_whitespace() {
        let base = normalize_partition_name(token);
        if ROOT_RELEVANT_PARTITIONS.contains(&base.as_str()) {
            set.insert(base);
        }
    }
    set.into_iter().collect()
}

/// 设备真实分区表优先：存在 init_boot 才推荐 init_boot，仅有 boot（如 Redmi K40 / alioth）时推荐 boot；
/// 只有读不到分区表时才退回按 SDK 版本推断。
fn infer_recommended_partition(
    available: &[String],
    table_detected: bool,
    sdk: Option<i32>,
) -> &'static str {
    if table_detected {
        if available.iter().any(|p| p == "init_boot") {
            return "init_boot";
        }
        if available.iter().any(|p| p == "boot") {
            return "boot";
        }
    }
    if sdk.map(|v| v >= 33).unwrap_or(false) {
        "init_boot"
    } else {
        "boot"
    }
}

fn is_version_token(token: &str) -> bool {
    let rest = if let Some(r) = token.strip_prefix("OS") {
        r
    } else if let Some(r) = token.strip_prefix('V') {
        r
    } else {
        return false;
    };
    let parts: Vec<&str> = rest.split('.').collect();
    if parts.len() < 4 {
        return false;
    }
    let last = parts[parts.len() - 1];
    if last.len() < 3 || !last.chars().all(|c| c.is_ascii_uppercase()) {
        return false;
    }
    parts[..parts.len() - 1]
        .iter()
        .all(|seg| !seg.is_empty() && seg.chars().all(|c| c.is_ascii_digit()))
}

/// 从镜像字节中提取形如 `V816.0.10.0.TKHCNXM` / `OS1.0.10.0.TKHCNXM` 的版本标识。
fn extract_version_tokens(data: &[u8]) -> Vec<String> {
    let mut tokens: Vec<String> = Vec::new();
    let len = data.len();
    let mut i = 0usize;
    while i < len {
        let b = data[i];
        let boundary_ok = i == 0 || !data[i - 1].is_ascii_alphanumeric();
        let starts = boundary_ok
            && (b == b'V' || (b == b'O' && i + 1 < len && data[i + 1] == b'S'));
        if !starts {
            i += 1;
            continue;
        }
        let mut j = i + 1;
        while j < len && (data[j].is_ascii_alphanumeric() || data[j] == b'.') {
            j += 1;
        }
        if let Ok(text) = std::str::from_utf8(&data[i..j]) {
            let trimmed = text.trim_end_matches('.');
            if is_version_token(trimmed) && !tokens.iter().any(|t| t == trimmed) {
                tokens.push(trimmed.to_string());
            }
        }
        i = j.max(i + 1);
    }
    tokens
}

fn parse_getprop(output: &str, key: &str) -> Option<String> {
    output.lines().find_map(|line| {
        let line = line.trim();
        if !line.starts_with('[') {
            return None;
        }
        let mut parts = line.splitn(2, ']');
        let k = parts.next()?.trim_start_matches('[').trim();
        let rest = parts.next()?.trim();
        let value = rest
            .trim_start_matches(':')
            .trim()
            .trim_start_matches('[')
            .trim_end_matches(']')
            .trim();
        (k == key && !value.is_empty()).then(|| value.to_string())
    })
}

#[tauri::command]
pub async fn root_preflight(serial: String, partition: String) -> Result<RootPreflight> {
    let mut blockers = Vec::new();
    let mut warnings = Vec::new();

    let state = adb_run(&serial, &["get-state"], 15).await;
    let connected = state
        .as_ref()
        .map(|s| s.trim().contains("device"))
        .unwrap_or(false);
    if !connected {
        blockers.push("设备未通过 ADB 连接，或尚未授权调试".to_string());
    }

    let props = if connected {
        adb_run(&serial, &["shell", "getprop"], 30)
            .await
            .unwrap_or_default()
    } else {
        String::new()
    };

    let model = parse_getprop(&props, "ro.product.model");
    let sdk = parse_getprop(&props, "ro.build.version.sdk")
        .and_then(|v| v.parse::<i32>().ok());
    let build_incremental = parse_getprop(&props, "ro.build.version.incremental")
        .or_else(|| parse_getprop(&props, "ro.build.display.id"));
    let locked = parse_getprop(&props, "ro.boot.flash.locked");
    let verified = parse_getprop(&props, "ro.boot.verifiedbootstate");
    let slot = parse_getprop(&props, "ro.boot.slot_suffix");
    let arb = parse_getprop(&props, "ro.boot.rollback_index")
        .or_else(|| parse_getprop(&props, "ro.boot.vbmeta.avb_version"));
    let avb_version = parse_getprop(&props, "ro.boot.vbmeta.avb_version")
        .or_else(|| parse_getprop(&props, "ro.boot.avb_version"));
    let avb_enabled = if connected {
        Some(avb_version.is_some() || verified.as_deref() == Some("yellow"))
    } else {
        None
    };

    let bootloader_unlocked = match locked.as_deref() {
        Some("0") => Some(true),
        Some("1") => Some(false),
        _ => match verified.as_deref() {
            Some("orange") => Some(true),
            Some("green") | Some("yellow") => Some(false),
            _ => None,
        },
    };

    match bootloader_unlocked {
        Some(false) => blockers.push("Bootloader 处于锁定状态，无法刷入第三方镜像".to_string()),
        None => warnings.push(
            "无法确认 Bootloader 解锁状态，请确认设备已解锁后再继续".to_string(),
        ),
        Some(true) => {}
    }

    if let Some(ref s) = slot {
        warnings.push(format!("检测到 A/B 槽位 {}，镜像将写入当前槽位", s));
    }
    if arb.is_some() {
        warnings.push("设备存在防回滚保护，请勿刷入低于当前安全等级的固件".to_string());
    }
    if avb_enabled == Some(true) {
        warnings.push(
            "设备启用了 AVB 校验；修补 boot 后若无法开机，需要提供 vbmeta 镜像并禁用校验后重刷"
                .to_string(),
        );
    }

    // 以设备真实分区表为准（如 Redmi K40 / alioth 只有 boot，没有 init_boot），
    // 读不到分区表时才退回按 SDK 版本推断，避免把 Android 13+ 设备误导向 init_boot。
    let partition_output = if connected {
        match adb_run(&serial, &["shell", "ls -1 /dev/block/by-name"], 15).await {
            Ok(out) if !out.trim().is_empty() => out,
            _ => adb_run(&serial, &["shell", "ls /dev/block/by-name"], 15)
                .await
                .unwrap_or_default(),
        }
    } else {
        String::new()
    };
    let available_partitions = parse_root_relevant_partitions(&partition_output);
    let partition_table_detected = !available_partitions.is_empty();
    if connected && !partition_table_detected {
        warnings.push(
            "未能读取设备分区表（/dev/block/by-name），推荐分区仅按 Android 版本推断，请人工确认"
                .to_string(),
        );
    }

    let recommended = infer_recommended_partition(
        &available_partitions,
        partition_table_detected,
        sdk,
    )
    .to_string();

    let requested = if partition == "auto" || partition.is_empty() {
        recommended.clone()
    } else {
        partition
    };
    if requested != recommended {
        warnings.push(format!(
            "当前系统建议写入 {} 分区，已选择 {}，请确认与机型一致",
            recommended, requested
        ));
    }
    if partition_table_detected && !available_partitions.iter().any(|p| p == &requested) {
        blockers.push(format!(
            "设备分区表中不存在 {} 分区（检测到：{}），请改选「自动判断」或设备实际存在的分区",
            requested,
            available_partitions.join(" / ")
        ));
    }

    Ok(RootPreflight {
        serial,
        connected,
        model,
        sdk,
        bootloader_unlocked,
        verified_boot_state: verified,
        ab_slot: slot,
        anti_rollback: arb,
        avb_enabled,
        recommended_partition: recommended,
        requested_partition: requested,
        available_partitions,
        partition_table_detected,
        build_incremental,
        blockers,
        warnings,
    })
}

/// 轮询 fastboot devices，替代固定时长的盲等。
#[tauri::command]
pub async fn root_wait_for_fastboot(serial: String, timeout_secs: Option<u64>) -> Result<bool> {
    let limit = timeout_secs.unwrap_or(60).clamp(5, 180);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(limit);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        let step_secs = remaining.as_secs().clamp(1, 5);
        if let Ok(result) = execute_fastboot_command(&["devices"], Some(step_secs)).await {
            let output = format!(
                "{} {}",
                result.output,
                result.error.clone().unwrap_or_default()
            );
            let found = output.lines().any(|line| {
                let line = line.trim();
                if line.is_empty() {
                    return false;
                }
                line.contains("fastboot")
                    && (serial.is_empty()
                        || line.split_whitespace().next() == Some(serial.as_str()))
            });
            if found {
                return Ok(true);
            }
        }
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        tokio::time::sleep(remaining.min(std::time::Duration::from_secs(1))).await;
    }
    Ok(false)
}

/// 等待设备从 fastboot 重启回 ADB 在线状态。
#[tauri::command]
pub async fn root_wait_for_adb(serial: String, timeout_secs: Option<u64>) -> Result<bool> {
    let limit = timeout_secs.unwrap_or(180).clamp(10, 600);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(limit);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        let step_secs = remaining.as_secs().clamp(1, 5);
        if let Ok(result) = execute_adb_command(&["devices"], Some(step_secs)).await {
            let online = result.output.lines().any(|line| {
                let mut parts = line.split_whitespace();
                let dev = parts.next().unwrap_or("");
                let state = parts.next().unwrap_or("");
                dev == serial && state == "device"
            });
            if online {
                return Ok(true);
            }
        }
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        tokio::time::sleep(remaining.min(std::time::Duration::from_secs(1))).await;
    }
    Ok(false)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootVerification {
    pub rooted: bool,
    pub detail: String,
    pub su_installed: bool,
    pub authorization_pending: bool,
    pub engine: Option<String>,
    pub hint: Option<String>,
}

async fn detect_root_engine(serial: &str) -> Option<String> {
    let raw = adb_run(serial, &["shell", "su -v"], 12).await.ok()?;
    raw.lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .map(str::to_string)
}

fn format_root_engine_label(raw: &str) -> String {
    if let Some(ver) = raw.strip_suffix(":MAGISKSU") {
        format!("Magisk {}", ver)
    } else if raw.to_ascii_uppercase().contains("KERNELSU") {
        "KernelSU".to_string()
    } else if raw.to_ascii_uppercase().contains("APATCH") {
        "APatch".to_string()
    } else {
        raw.to_string()
    }
}

#[tauri::command]
pub async fn root_verify_root(serial: String) -> Result<RootVerification> {
    let su_try = adb_run(&serial, &["shell", "su -c id"], 20).await;
    let id_output = su_try
        .as_ref()
        .map(|v| v.trim().to_string())
        .unwrap_or_default();

    if su_try.is_ok() && id_output.contains("uid=0") {
        let engine = detect_root_engine(&serial).await;
        return Ok(RootVerification {
            rooted: true,
            detail: "su 返回 uid=0，Root 生效".to_string(),
            su_installed: true,
            authorization_pending: false,
            engine,
            hint: None,
        });
    }

    // 刚刷入 Magisk 后首次 su 请求需要在手机上点「允许」；未授权前 su -c id 会返回
    // Permission denied。这里区分「已刷入但等待授权」与「未检测到 su」，避免把等待授权误判为失败。
    let engine_raw = detect_root_engine(&serial).await;
    let su_installed = engine_raw.is_some();
    let engine_label = engine_raw.as_deref().map(format_root_engine_label);

    if su_installed {
        let denied = if id_output.is_empty() {
            su_try
                .as_ref()
                .err()
                .map(|e| e.to_string())
                .unwrap_or_default()
        } else {
            id_output
        };
        let engine_text = engine_label.clone().unwrap_or_else(|| "su".to_string());
        let reason = if denied.trim().is_empty() {
            "等待授权".to_string()
        } else {
            denied.trim().to_string()
        };
        return Ok(RootVerification {
            rooted: false,
            detail: format!(
                "检测到 {} 已运行，但 su 尚未授权（{}）：请解锁手机，在授权弹窗中点击「允许」后重新校验",
                engine_text, reason
            ),
            su_installed: true,
            authorization_pending: true,
            engine: engine_label,
            hint: Some(
                "请保持手机亮屏并解锁：打开 Magisk（或其他 Root 管理器）→ 超级用户，给 Shell / ADB 授权；下一次 su 请求时在弹窗点「允许」。"
                    .to_string(),
            ),
        });
    }

    let reason = match su_try {
        Err(e) => e.to_string(),
        Ok(out) => out.trim().to_string(),
    };
    Ok(RootVerification {
        rooted: false,
        detail: if reason.is_empty() {
            "未检测到 su 或 Root 守护进程，Root 未生效".to_string()
        } else {
            format!("未检测到 su 或 Root 守护进程，Root 未生效：{}", reason)
        },
        su_installed: false,
        authorization_pending: false,
        engine: None,
        hint: Some(
            "请确认已刷入修补后的 boot/init_boot 镜像并重启，且设备已完成开机。".to_string(),
        ),
    })
}

// ---------------------------------------------------------------- 镜像版本匹配

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RootImageCheck {
    pub device_version: Option<String>,
    pub image_versions: Vec<String>,
    /// "match" | "mismatch" | "unknown"
    pub status: String,
    pub compatible: Option<bool>,
    pub detail: String,
    pub warnings: Vec<String>,
}

struct ImageScanResult {
    versions: Vec<String>,
    matched_device: bool,
}

async fn fetch_device_versions(serial: &str) -> Vec<String> {
    let shell = "getprop ro.build.version.incremental; getprop ro.system.build.version.incremental; getprop ro.mi.os.version.incremental; getprop ro.build.display.id";
    let mut versions: Vec<String> = Vec::new();
    if let Ok(raw) = adb_run(serial, &["shell", shell], 20).await {
        for line in raw.lines() {
            let value = line.trim();
            if !value.is_empty() && !versions.iter().any(|v| v == value) {
                versions.push(value.to_string());
            }
        }
    }
    versions
}

fn scan_image_for_versions(
    path: &Path,
    device_versions: &[String],
) -> Result<ImageScanResult> {
    let mut file = fs::File::open(path)
        .map_err(|e| AdmtError::Io(format!("打开镜像文件失败: {}", e)))?;
    let needles: Vec<Vec<u8>> = device_versions
        .iter()
        .filter(|v| !v.is_empty())
        .map(|v| v.as_bytes().to_vec())
        .collect();
    let mut versions: Vec<String> = Vec::new();
    let mut matched_device = false;
    let mut carry: Vec<u8> = Vec::new();
    let chunk_size = 4 * 1024 * 1024usize;
    let overlap = 256usize;
    let mut buf = vec![0u8; chunk_size];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| AdmtError::Io(format!("读取镜像失败: {}", e)))?;
        if n == 0 {
            break;
        }
        let mut window = Vec::with_capacity(carry.len() + n);
        window.extend_from_slice(&carry);
        window.extend_from_slice(&buf[..n]);
        for token in extract_version_tokens(&window) {
            if !versions.contains(&token) {
                versions.push(token);
            }
        }
        if !matched_device && !needles.is_empty() {
            matched_device = needles
                .iter()
                .any(|needle| window.windows(needle.len()).any(|w| w == needle.as_slice()));
        }
        let keep = window.len().min(overlap);
        carry = window[window.len() - keep..].to_vec();
    }
    Ok(ImageScanResult {
        versions,
        matched_device,
    })
}

fn evaluate_image_version(
    device_version: Option<&str>,
    image_versions: &[String],
    raw_match: bool,
) -> (String, Option<bool>, String) {
    let device = device_version.map(str::trim).filter(|s| !s.is_empty());
    if image_versions.is_empty() {
        return (
            "unknown".to_string(),
            None,
            "未能从镜像中识别到版本标识，已跳过版本匹配校验，请自行确认镜像与当前系统版本一致"
                .to_string(),
        );
    }
    let token_match = device
        .map(|d| image_versions.iter().any(|v| v.eq_ignore_ascii_case(d)))
        .unwrap_or(false);
    if raw_match || token_match {
        return (
            "match".to_string(),
            Some(true),
            format!(
                "镜像版本与设备当前系统一致（{}）",
                device.unwrap_or("-")
            ),
        );
    }
    let preview = image_versions
        .iter()
        .take(3)
        .cloned()
        .collect::<Vec<_>>()
        .join(" / ");
    match device {
        Some(d) => (
            "mismatch".to_string(),
            Some(false),
            format!(
                "镜像版本（{}）与设备当前系统版本（{}）不一致，刷入后可能无法开机，请使用与当前系统一致的原厂镜像",
                preview, d
            ),
        ),
        None => (
            "unknown".to_string(),
            None,
            format!(
                "无法读取设备当前系统版本，镜像内版本为 {}，请人工确认是否匹配",
                preview
            ),
        ),
    }
}

/// 校验待修补/刷入的镜像是否与设备当前系统版本一致，避免拿旧版本 boot.img 刷入导致无法开机。
#[tauri::command]
pub async fn root_check_image_version(
    serial: String,
    image_path: String,
) -> Result<RootImageCheck> {
    let path = PathBuf::from(&image_path);
    if !path.is_file() {
        return Err(AdmtError::Command(format!(
            "镜像文件不存在: {}",
            image_path
        )));
    }
    let device_versions = fetch_device_versions(&serial).await;
    let device_version = device_versions.first().cloned();
    let scan = scan_image_for_versions(&path, &device_versions)?;
    let (status, compatible, detail) = evaluate_image_version(
        device_version.as_deref(),
        &scan.versions,
        scan.matched_device,
    );
    let mut warnings = Vec::new();
    if status == "mismatch" {
        warnings.push(
            "继续使用版本不匹配的镜像可能导致设备无法开机，请优先使用与当前系统版本一致的原厂镜像。"
                .to_string(),
        );
    }
    if status == "unknown" {
        warnings.push(
            "未能从镜像中读取到系统版本标识，建议核对镜像来源与当前系统版本。".to_string(),
        );
    }
    Ok(RootImageCheck {
        device_version,
        image_versions: scan.versions,
        status,
        compatible,
        detail,
        warnings,
    })
}

// ---------------------------------------------------------------- 备份与日志

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RootBackupRecord {
    pub image_path: String,
    pub meta_path: String,
    pub sha256: String,
    pub size: u64,
    pub serial: String,
    pub partition: String,
    pub created_at: String,
}

fn backups_dir(app: &tauri::AppHandle) -> Result<PathBuf> {
    let dir = app_dir(app)?.join("root-backups");
    fs::create_dir_all(&dir)
        .map_err(|e| AdmtError::Io(format!("创建备份目录失败: {}", e)))?;
    Ok(dir)
}

/// 备份流程中已提取到的原始镜像（不依赖设备 root 权限）。
#[tauri::command]
pub async fn root_backup_image(
    app_handle: tauri::AppHandle,
    image_path: String,
    serial: String,
    partition: String,
) -> Result<RootBackupRecord> {
    let source = PathBuf::from(&image_path);
    validate_input_image(&source)?;
    let dir = backups_dir(&app_handle)?;
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let safe_partition = partition
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect::<String>();
    let base = format!("{}-{}", stamp, safe_partition);
    let dest = dir.join(format!("{}.img", base));
    fs::copy(&source, &dest)
        .map_err(|e| AdmtError::Io(format!("备份原镜像失败: {}", e)))?;

    let sha = sha256_file(&dest)?;
    let size = fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    let created_at = chrono::Local::now().to_rfc3339();
    let record = RootBackupRecord {
        image_path: dest.to_string_lossy().into_owned(),
        meta_path: dir.join(format!("{}.json", base)).to_string_lossy().into_owned(),
        sha256: sha,
        size,
        serial,
        partition,
        created_at,
    };
    fs::write(
        &record.meta_path,
        serde_json::to_string_pretty(&record)
            .map_err(|e| AdmtError::Io(format!("写入备份元数据失败: {}", e)))?,
    )
    .map_err(|e| AdmtError::Io(format!("写入备份元数据失败: {}", e)))?;
    Ok(record)
}

#[tauri::command]
pub async fn root_list_backups(
    app_handle: tauri::AppHandle,
) -> Result<Vec<RootBackupRecord>> {
    let dir = backups_dir(&app_handle)?;
    let mut records = Vec::new();
    let entries = fs::read_dir(&dir)
        .map_err(|e| AdmtError::Io(format!("读取备份目录失败: {}", e)))?;
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("json") {
            continue;
        }
        if let Ok(text) = fs::read_to_string(&path) {
            if let Ok(record) = serde_json::from_str::<RootBackupRecord>(&text) {
                if Path::new(&record.image_path).is_file() {
                    records.push(record);
                }
            }
        }
    }
    records.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(records)
}

#[tauri::command]
pub async fn root_append_workflow_log(
    app_handle: tauri::AppHandle,
    lines: Vec<String>,
) -> Result<String> {
    let dir = app_dir(&app_handle)?.join("logs");
    fs::create_dir_all(&dir)
        .map_err(|e| AdmtError::Io(format!("创建日志目录失败: {}", e)))?;
    let path = dir.join(format!(
        "root-workflow-{}.log",
        chrono::Local::now().format("%Y-%m-%d")
    ));
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| AdmtError::Io(format!("打开日志文件失败: {}", e)))?;
    let stamp = chrono::Local::now().format("%H:%M:%S").to_string();
    for line in lines {
        writeln!(file, "[{}] {}", stamp, line)
            .map_err(|e| AdmtError::Io(format!("写入日志失败: {}", e)))?;
    }
    Ok(path.to_string_lossy().into_owned())
}

// ---------------------------------------------------------------- 设备端辅助修补

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DevicePatchSession {
    pub device_input: String,
    pub device_dir: String,
    pub suggested_output: String,
    pub engine: String,
    pub app_package: Option<String>,
    pub hint: String,
}

fn root_app_package(engine: &str) -> Option<&'static str> {
    match engine {
        "Magisk" => Some("com.topjohnwu.magisk"),
        "KernelSU" => Some("me.weishu.kernelsu"),
        "SukiSU Ultra" => Some("com.sukisu.ultra"),
        "APatch" => Some("me.bmax.apatch"),
        _ => None,
    }
}

#[tauri::command]
pub async fn root_prepare_device_patch(
    serial: String,
    image_path: String,
    engine: String,
) -> Result<DevicePatchSession> {
    let source = PathBuf::from(&image_path);
    validate_input_image(&source)?;
    let name = source
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("boot.img")
        .to_string();
    let dir = "/sdcard/Download/ADMT";
    adb_run(&serial, &["shell", "mkdir", "-p", dir], 20).await?;

    let device_input = format!("{}/{}", dir, name);
    let push = adb_run(
        &serial,
        &["push", &image_path, &device_input],
        600,
    )
    .await?;
    log::info!("[root-device-patch] push: {}", push.trim());

    let stem = source
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("boot");
    let suggested_output = format!("{}/{}_patched.img", dir, stem);
    let package = root_app_package(&engine);
    if let Some(pkg) = package {
        let _ = adb_run(&serial, &["shell", "monkey", "-p", pkg, "1"], 20).await;
    }

    Ok(DevicePatchSession {
        device_input,
        device_dir: dir.to_string(),
        suggested_output,
        engine: engine.clone(),
        app_package: package.map(str::to_string),
        hint: format!(
            "原镜像已推送到设备。请在 {} 官方 App 内选择「安装 / 修补镜像」并选中该文件；修补完成后把产物放回 {}，然后在下方点击「取回产物」。",
            engine, dir
        ),
    })
}

/// 列出设备上疑似修补产物的镜像文件，供用户选择取回。
#[tauri::command]
pub async fn root_scan_device_patched_images(
    serial: String,
) -> Result<Vec<String>> {
    let is_candidate = |name: &str| {
        let lower = name.to_ascii_lowercase();
        lower.ends_with(".img")
            && (lower.contains("patched")
                || lower.contains("magisk")
                || lower.contains("kernelsu")
                || lower.contains("apatch")
                || lower.contains("sukisu"))
    };
    let mut full = Vec::new();
    for dir in ["/sdcard/Download", "/sdcard/Download/ADMT"] {
        if let Ok(output) = adb_run(&serial, &["shell", "ls", "-1", dir], 30).await {
            for line in output.lines() {
                let name = line.trim();
                if !name.is_empty() && is_candidate(name) {
                    full.push(format!("{}/{}", dir, name));
                }
            }
        }
    }
    full.sort();
    full.dedup();
    Ok(full)
}

#[tauri::command]
pub async fn root_collect_device_patch(
    serial: String,
    device_path: String,
    original_path: String,
    out_dir: String,
    engine: String,
) -> Result<PatchOutcome> {
    if device_path.is_empty() || !device_path.starts_with("/sdcard/") {
        return Err(patch_err("设备端产物路径无效"));
    }
    let original = PathBuf::from(&original_path);
    validate_input_image(&original)?;
    let source_sha256 = sha256_file(&original)?;

    let name = Path::new(&device_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("patched.img");
    let dest_dir = PathBuf::from(&out_dir);
    fs::create_dir_all(&dest_dir)
        .map_err(|e| AdmtError::Io(format!("创建输出目录失败: {}", e)))?;
    let dest = dest_dir.join(name);
    let _ = fs::remove_file(&dest);

    adb_run(&serial, &["pull", &device_path, &dest.to_string_lossy()], 600).await?;
    validate_patched_image(&original, &dest, &engine)?;
    let patched_sha256 = sha256_file(&dest)?;

    Ok(PatchOutcome {
        success: true,
        output: "设备端修补产物已取回并通过校验".to_string(),
        error: None,
        exit_code: Some(0),
        output_path: Some(dest.to_string_lossy().into_owned()),
        source_sha256,
        patched_sha256,
        engine,
    })
}

/// 把修补好的镜像刷入指定分区（fastboot flash）。disable_avb 为 true 时先以
/// `--disable-verification` 刷写 vbmeta，规避 AVB 校验导致的不开机。该操作高危，
/// 调用方必须已确认解锁且已备份原镜像。
#[tauri::command]
pub async fn root_flash_patched_image(
    serial: String,
    partition: String,
    image_path: String,
    disable_avb: Option<bool>,
    vbmeta_path: Option<String>,
) -> Result<crate::device::CommandResult> {
    let image = PathBuf::from(&image_path);
    validate_input_image(&image)?;
    if !partition
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(AdmtError::Command("分区名包含非法字符".to_string()));
    }

    if disable_avb.unwrap_or(false) {
        let vbmeta_file = vbmeta_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                AdmtError::Command(
                    "已启用「禁用 AVB 校验」，但未提供 vbmeta 镜像路径（vbmetaPath）。请从当前固件提取 vbmeta.img 后重试，或取消该选项直接刷入修补镜像。"
                        .to_string(),
                )
            })?;
        let vbmeta_buf = PathBuf::from(vbmeta_file);
        if !vbmeta_buf.is_file() {
            return Err(AdmtError::Command(format!(
                "vbmeta 镜像不存在：{}",
                vbmeta_buf.display()
            )));
        }
        let vbmeta_path_str = vbmeta_buf.to_string_lossy().into_owned();
        let vbmeta_args = vec![
            "-s",
            serial.as_str(),
            "--disable-verity",
            "--disable-verification",
            "flash",
            "vbmeta",
            vbmeta_path_str.as_str(),
        ];
        let vbmeta = execute_fastboot_command(&vbmeta_args, Some(120)).await?;
        if !vbmeta.success {
            return Err(AdmtError::Command(format!(
                "禁用 AVB 校验失败（vbmeta 刷写未成功），已中止刷入以免变砖：{}",
                vbmeta.error.clone().unwrap_or_default()
            )));
        }
        log::info!("[root-flash] vbmeta disabled-verification flashed");
    }

    let args = vec![
        "-s",
        serial.as_str(),
        "flash",
        partition.as_str(),
        image_path.as_str(),
    ];
    let result = execute_fastboot_command(&args, Some(600)).await?;
    log::info!(
        "[root-flash] {}",
        json!({"serial": serial, "partition": partition, "disable_avb": disable_avb})
    );
    Ok(result)
}

/// 从已连接设备读取内核版本并解析出 KMI（Kernel Module Interface）。
/// 例如 `5.10.101-android12-9-gabcd` → `5.10-android12-9`。
#[tauri::command]
pub async fn root_detect_kmi(serial: String) -> Result<String> {
    let raw = adb_run(&serial, &["shell", "uname", "-r"], 15).await?;
    let trimmed = raw.trim();
    let parts: Vec<&str> = trimmed.split('-').collect();
    if parts.len() < 3 {
        return Err(AdmtError::Command(format!(
            "无法从内核版本解析 KMI：{}",
            trimmed
        )));
    }
    let ver_segs: Vec<&str> = parts[0].split('.').collect();
    let major_minor = if ver_segs.len() >= 2 {
        format!("{}.{}", ver_segs[0], ver_segs[1])
    } else {
        parts[0].to_string()
    };
    let kmi = format!("{}-{}-{}", major_minor, parts[1], parts[2]);
    Ok(kmi)
}

/// 回滚：把备份镜像重新刷回指定分区（供前端在验证失败时调用）。
#[tauri::command]
pub async fn root_restore_backup(
    serial: String,
    backup_path: String,
    partition: String,
) -> Result<crate::device::CommandResult> {
    let backup = PathBuf::from(&backup_path);
    validate_input_image(&backup)?;
    if !partition
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_')
    {
        return Err(AdmtError::Command("分区名包含非法字符".to_string()));
    }
    let args = vec![
        "-s",
        serial.as_str(),
        "flash",
        partition.as_str(),
        backup_path.as_str(),
    ];
    let result = execute_fastboot_command(&args, Some(600)).await?;
    log::info!("[root-rollback] {}", json!({"serial": serial, "partition": partition}));
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alioth_partition_table_has_boot_without_init_boot() {
        let output = "boot_a\nboot_b\nvendor_boot_a\nvendor_boot_b\nvbmeta_a\nvbmeta_b\nvbmeta_system_a\nvbmeta_system_b\ndtb_a\ndtb_b\nsuper\nsplash_a\nsplash_b\n";
        let parsed = parse_root_relevant_partitions(output);
        assert!(parsed.contains(&"boot".to_string()));
        assert!(parsed.contains(&"vendor_boot".to_string()));
        assert!(parsed.contains(&"vbmeta".to_string()));
        assert!(!parsed.contains(&"init_boot".to_string()));
        // 重复 A/B 槽位归并后不重复
        assert_eq!(parsed.iter().filter(|p| *p == "boot").count(), 1);
    }

    #[test]
    fn recommended_partition_prefers_real_partition_table_over_sdk() {
        let alioth = vec!["boot".to_string(), "vendor_boot".to_string(), "vbmeta".to_string()];
        // Android 13 但实际没有 init_boot：必须推荐 boot
        assert_eq!(infer_recommended_partition(&alioth, true, Some(33)), "boot");

        let gki = vec!["boot".to_string(), "init_boot".to_string()];
        assert_eq!(infer_recommended_partition(&gki, true, Some(33)), "init_boot");
        // 读不到分区表时才按 SDK 版本推断
        assert_eq!(infer_recommended_partition(&[], false, Some(33)), "init_boot");
        assert_eq!(infer_recommended_partition(&[], false, Some(30)), "boot");
    }

    #[test]
    fn extracts_hyperos_version_tokens_and_ignores_noise() {
        let data = b"xx\x00ro.build.version.incremental=V816.0.10.0.TKHCNXM\x00OS1.0.10.0.TKHCNXM\x00Version 12.5.1 bad V1.2 NOTATOKEN\x00";
        let tokens = extract_version_tokens(data);
        assert!(tokens.contains(&"V816.0.10.0.TKHCNXM".to_string()));
        assert!(tokens.contains(&"OS1.0.10.0.TKHCNXM".to_string()));
        assert!(!tokens.iter().any(|t| t == "V1.2"));
    }

    #[test]
    fn image_version_check_detects_old_boot_mismatch() {
        let device = Some("V816.0.10.0.TKHCNXM");
        let (status, compatible, detail) =
            evaluate_image_version(device, &["V816.0.10.0.TKHCNXM".to_string()], false);
        assert_eq!(status, "match");
        assert_eq!(compatible, Some(true));
        assert!(detail.contains("一致"));

        let (status, compatible, detail) =
            evaluate_image_version(device, &["V816.0.6.0.TKHCNXM".to_string()], false);
        assert_eq!(status, "mismatch");
        assert_eq!(compatible, Some(false));
        assert!(detail.contains("V816.0.6.0.TKHCNXM"));
        assert!(detail.contains("V816.0.10.0.TKHCNXM"));

        let (status, compatible, _) = evaluate_image_version(device, &[], false);
        assert_eq!(status, "unknown");
        assert_eq!(compatible, None);
    }

    #[test]
    fn magisk_su_version_label_is_human_readable() {
        assert_eq!(format_root_engine_label("30.7:MAGISKSU"), "Magisk 30.7");
        assert_eq!(format_root_engine_label("KernelSU 3.1"), "KernelSU");
        assert_eq!(format_root_engine_label("APatch 0.11"), "APatch");
    }
}
